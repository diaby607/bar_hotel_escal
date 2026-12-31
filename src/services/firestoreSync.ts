import { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  count,
  deleteDoc,
  doc,
  getAggregateFromServer,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  sum,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DONNEES_INITIALES } from '../data/initialData';
import {
  ADMIN_EMAIL,
  OperationType,
  db,
  getShopIdActif,
  handleFirestoreError,
} from '../firebase';
import {
  ActionAudit,
  ApportCaisse,
  AuditLog,
  BaseDonnees,
  Categorie,
  Depense,
  EchangeVente,
  EvenementVente,
  InfosBoutique,
  MouvementStock,
  PaiementCredit,
  ParametresBoutique,
  Produit,
  RoleAssignable,
  RoleUtilisateur,
  StatutAbonnement,
  ThemeApparence,
  Utilisateur,
  Vente,
} from '../types';
import {
  SHOP_ID_PRINCIPAL,
  TypeBoutiqueId,
  creerBaseVideBoutique,
  estShopIdValide,
} from './boutique';
import { normaliserPrixSpeciaux } from './evenements';
import { assurerCodesQrProduits } from './qrCode';
import { hacherMotDePasse } from './securite';
import { appliquerMouvementSurProduit } from './stockMagasin';

function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  onSyncError?: (msg: string) => void
): void {
  try {
    handleFirestoreError(error, operationType, path);
  } catch (formatted) {
    const raw = formatted instanceof Error ? formatted.message : String(formatted);
    if (onSyncError) {
      let detail = error instanceof Error ? error.message : raw;
      if (detail.includes('Missing or insufficient permissions')) {
        detail = `Permission refusée sur ${path ?? 'Firestore'}. Vérifiez votre compte Google autorisé.`;
      } else if (detail.includes('the client is offline')) {
        detail = 'Appareil hors ligne : impossible de joindre le cloud.';
      }
      onSyncError(detail);
    }
  }
}

export interface EmailAutorise {
  id: string; // SHA-256 hex of lowercased email
  email: string;
  nom: string;
  role: RoleAssignable;
  addedBy: string;
}

export type StatutAccesBoutique = 'autorise' | 'refuse' | 'suspendue' | 'erreur_reseau';

export interface AccesBoutique {
  statut: StatutAccesBoutique;
  autorise: boolean;
  role: RoleUtilisateur;
  nom: string;
  isShopAdmin: boolean;
  estSuperAdminGlobal: boolean;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const MAX_ARRAY_ITEMS = 100;
const MAX_BATCH_OPS = 400;

function estErreurPermission(error: unknown): boolean {
  const code = (error as { code?: string })?.code ?? '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'permission-denied' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED')
  );
}

function safeId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned && VALID_ID_REGEX.test(cleaned) ? cleaned : `id_${Date.now()}`;
}

function trunc(val: string | undefined | null, max: number): string {
  return String(val ?? '').slice(0, max);
}

function nonNeg(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function activeShopId(override?: string): string {
  if (override && estShopIdValide(override)) {
    return override.trim();
  }
  return getShopIdActif();
}

function formatTimestamp(val: unknown): string | undefined {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  return undefined;
}

function shopRef(shopId?: string) {
  return doc(db, 'shops', activeShopId(shopId));
}

function subCol(name: string, shopId?: string) {
  return collection(db, 'shops', activeShopId(shopId), name);
}

function subDoc(colName: string, docId: string, shopId?: string) {
  return doc(db, 'shops', activeShopId(shopId), colName, safeId(docId));
}

/**
 * Deterministic SHA-256 lowercase hex matching callerEmailHash() in firestore.rules.
 */
export async function hashEmailId(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const buf = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Vérifie si un utilisateur Google vérifié est autorisé à accéder à la boutique partagée.
 * Ne renvoie jamais "refuse" sur une simple coupure réseau afin de ne pas déconnecter un appareil hors ligne.
 */
export async function verifierAccesBoutique(
  user: User,
  shopIdOverride?: string
): Promise<AccesBoutique> {
  const cible = activeShopId(shopIdOverride);
  const email = user.email?.trim().toLowerCase() ?? '';
  if (!user.emailVerified || !email) {
    return {
      statut: 'refuse',
      autorise: false,
      role: 'caissier',
      nom: '',
      isShopAdmin: false,
      estSuperAdminGlobal: false,
    };
  }

  if (email === ADMIN_EMAIL) {
    return {
      statut: 'autorise',
      autorise: true,
      role: 'super_admin',
      nom: user.displayName?.trim() || 'Admin',
      isShopAdmin: true,
      estSuperAdminGlobal: true,
    };
  }

  try {
    const adminDoc = await getDoc(doc(db, 'admins', user.uid));
    if (adminDoc.exists()) {
      return {
        statut: 'autorise',
        autorise: true,
        role: 'super_admin',
        nom: user.displayName?.trim() || 'Admin',
        isShopAdmin: true,
        estSuperAdminGlobal: true,
      };
    }
  } catch (error) {
    if (!estErreurPermission(error)) {
      return {
        statut: 'erreur_reseau',
        autorise: false,
        role: 'caissier',
        nom: '',
        isShopAdmin: false,
        estSuperAdminGlobal: false,
      };
    }
  }

  const emailHash = await hashEmailId(email);
  const path = `shops/${cible}/authorizedEmails/${emailHash}`;
  try {
    const snap = await getDoc(doc(db, 'shops', cible, 'authorizedEmails', emailHash));
    if (!snap.exists()) {
      return {
        statut: 'refuse',
        autorise: false,
        role: 'caissier',
        nom: '',
        isShopAdmin: false,
        estSuperAdminGlobal: false,
      };
    }

    // Vérifie si la boutique est active ou suspendue par le Super Admin
    try {
      const shopSnap = await getDoc(doc(db, 'shops', cible));
      if (shopSnap.exists() && (shopSnap.data() as { actif?: boolean }).actif === false) {
        return {
          statut: 'suspendue',
          autorise: false,
          role: 'caissier',
          nom: '',
          isShopAdmin: false,
          estSuperAdminGlobal: false,
        };
      }
    } catch (shopErr) {
      if (!estErreurPermission(shopErr)) {
        return {
          statut: 'erreur_reseau',
          autorise: false,
          role: 'caissier',
          nom: '',
          isShopAdmin: false,
          estSuperAdminGlobal: false,
        };
      }
    }

    const data = snap.data() as { role?: RoleAssignable; nom?: string };
    const role: RoleAssignable =
      data.role === 'admin' || data.role === 'comptable' || data.role === 'caissier'
        ? data.role
        : 'caissier';
    return {
      statut: 'autorise',
      autorise: true,
      role,
      nom: data.nom?.trim() || user.displayName?.trim() || email,
      isShopAdmin: role === 'admin',
      estSuperAdminGlobal: false,
    };
  } catch (error) {
    console.warn('Vérification accès boutique:', path, error);
    if (estErreurPermission(error)) {
      return {
        statut: 'refuse',
        autorise: false,
        role: 'caissier',
        nom: '',
        isShopAdmin: false,
        estSuperAdminGlobal: false,
      };
    }
    return {
      statut: 'erreur_reseau',
      autorise: false,
      role: 'caissier',
      nom: '',
      isShopAdmin: false,
      estSuperAdminGlobal: false,
    };
  }
}

// -----------------------------------------------------------------------------
// Payload sanitizers (strictly matching firebase-blueprint.json & firestore.rules)
// -----------------------------------------------------------------------------

function nonEmptyTrunc(val: string | undefined | null, fallback: string, max: number): string {
  const cleaned = String(val ?? '').trim();
  return (cleaned || fallback).slice(0, max);
}

function sanitizeCategorie(c: Categorie, shopId?: string) {
  const id = safeId(c.id);
  return {
    shopId: activeShopId(shopId),
    id,
    nom: nonEmptyTrunc(c.nom, 'Catégorie', 100),
    description: trunc(c.description, 400),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeProduit(p: Produit, shopId?: string) {
  const id = safeId(p.id);
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    reference: trunc(p.reference, 80),
    codeBarre: trunc(p.codeBarre, 80),
    nom: nonEmptyTrunc(p.nom, 'Produit', 160),
    description: trunc(p.description, 600),
    categorieId: trunc(p.categorieId, 128),
    prixAchat: nonNeg(p.prixAchat),
    prixVente: nonNeg(p.prixVente),
    stock: nonNeg(p.stock),
    stockMagasin: nonNeg(p.stockMagasin ?? 0),
    seuil: nonNeg(p.seuil),
    dateAjout: nonEmptyTrunc(p.dateAjout, new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };
  if (p.codeQr?.trim()) {
    out.codeQr = trunc(p.codeQr.trim(), 120);
  }
  if (p.imageDataUrl && p.imageDataUrl.length <= 400000) {
    out.imageDataUrl = p.imageDataUrl;
  }
  return out;
}

function sanitizeVente(v: Vente, shopId?: string) {
  const id = safeId(v.id);
  const lignes = (v.lignes ?? []).slice(0, MAX_ARRAY_ITEMS).map((l) => ({
    produitId: trunc(l.produitId, 128),
    reference: trunc(l.reference, 80),
    nomProduit: nonEmptyTrunc(l.nomProduit, 'Article', 160),
    quantite: nonNeg(l.quantite),
    prixAchatUnitaire: nonNeg(l.prixAchatUnitaire),
    prixUnitaire: nonNeg(l.prixUnitaire),
    sousTotal: nonNeg(l.sousTotal),
  }));
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    numeroFacture: nonEmptyTrunc(v.numeroFacture, id, 64),
    date: nonEmptyTrunc(v.date, new Date().toISOString(), 40),
    clientNom: nonEmptyTrunc(v.clientNom, 'Client', 120),
    modePaiement: ['Especes', 'Orange Money', 'Moov Money', 'Carte'].includes(v.modePaiement)
      ? v.modePaiement
      : 'Especes',
    lignes,
    total: nonNeg(v.total),
    updatedAt: serverTimestamp(),
  };
  if (v.clientTelephone?.trim()) out.clientTelephone = trunc(v.clientTelephone.trim(), 40);
  if (typeof v.sousTotalBrut === 'number') out.sousTotalBrut = nonNeg(v.sousTotalBrut);
  if (typeof v.remise === 'number') out.remise = nonNeg(v.remise);
  if (v.vendeur?.trim()) out.vendeur = trunc(v.vendeur.trim(), 100);
  if (typeof v.estCredit === 'boolean') out.estCredit = v.estCredit;
  if (typeof v.montantPaye === 'number') out.montantPaye = nonNeg(v.montantPaye);
  if (v.dateEcheanceCredit?.trim()) out.dateEcheanceCredit = trunc(v.dateEcheanceCredit.trim(), 40);
  if (Array.isArray(v.paiementsCredit)) {
    out.paiementsCredit = v.paiementsCredit.slice(0, MAX_ARRAY_ITEMS).map((pc) => {
      const item: Record<string, unknown> = {
        id: trunc(pc.id, 128),
        date: nonEmptyTrunc(pc.date, new Date().toISOString(), 40),
        montant: nonNeg(pc.montant),
        modePaiement: ['Especes', 'Orange Money', 'Moov Money', 'Carte'].includes(pc.modePaiement)
          ? pc.modePaiement
          : 'Especes',
      };
      if (pc.note?.trim()) item.note = trunc(pc.note.trim(), 200);
      return item;
    });
  }
  if (v.evenementId?.trim()) out.evenementId = trunc(v.evenementId.trim(), 128);
  if (v.evenementNom?.trim()) out.evenementNom = trunc(v.evenementNom.trim(), 120);
  if (Array.isArray(v.echanges)) {
    out.echanges = v.echanges.slice(-50).map((e) => sanitizeEchange(e));
  }
  return out;
}

function sanitizeLignes(lignes: Vente['lignes']) {
  return (lignes ?? []).slice(0, MAX_ARRAY_ITEMS).map((l) => ({
    produitId: trunc(l.produitId, 128),
    reference: trunc(l.reference, 80),
    nomProduit: nonEmptyTrunc(l.nomProduit, 'Article', 160),
    quantite: nonNeg(l.quantite),
    prixAchatUnitaire: nonNeg(l.prixAchatUnitaire),
    prixUnitaire: nonNeg(l.prixUnitaire),
    sousTotal: nonNeg(l.sousTotal),
  }));
}

function sanitizeEchange(e: EchangeVente): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: trunc(e.id, 128),
    date: nonEmptyTrunc(e.date, new Date().toISOString(), 40),
    modePaiement: ['Especes', 'Orange Money', 'Moov Money', 'Carte'].includes(e.modePaiement)
      ? e.modePaiement
      : 'Especes',
    lignesRetournees: sanitizeLignes(e.lignesRetournees),
    lignesNouvelles: sanitizeLignes(e.lignesNouvelles),
    totalRetour: nonNeg(e.totalRetour),
    totalNouveau: nonNeg(e.totalNouveau),
    difference: Number.isFinite(Number(e.difference)) ? Math.round(Number(e.difference)) : 0,
  };
  if (e.motif?.trim()) out.motif = trunc(e.motif.trim(), 200);
  if (e.vendeur?.trim()) out.vendeur = trunc(e.vendeur.trim(), 100);
  return out;
}

function sanitizeEvenement(e: EvenementVente, shopId?: string) {
  const id = safeId(e.id);
  const prixPropres = normaliserPrixSpeciaux(e.prixSpeciaux);
  const prixLimites: Record<string, number> = {};
  for (const [k, val] of Object.entries(prixPropres).slice(0, 500)) {
    prixLimites[k] = val;
  }
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    nom: nonEmptyTrunc(e.nom, 'Vente spéciale', 120),
    description: trunc(e.description ?? '', 300),
    actif: Boolean(e.actif),
    prixSpeciaux: prixLimites,
    dateCreation: nonEmptyTrunc(e.dateCreation, new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };
  if (e.dateEvenement?.trim()) {
    out.dateEvenement = trunc(e.dateEvenement.trim(), 40);
  }
  return out;
}

function sanitizeMouvement(m: MouvementStock, shopId?: string) {
  const id = safeId(m.id);
  const typeValide: MouvementStock['type'] =
    m.type === 'sortie' || m.type === 'transfert_boutique' || m.type === 'transfert_magasin'
      ? m.type
      : 'entree';
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    produitId: nonEmptyTrunc(m.produitId, 'inconnu', 128),
    nomProduit: nonEmptyTrunc(m.nomProduit, 'Produit', 160),
    type: typeValide,
    quantite: nonNeg(m.quantite),
    motif: trunc(m.motif, 240),
    date: nonEmptyTrunc(m.date, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  };
  if (m.emplacement === 'magasin' || m.emplacement === 'boutique') {
    out.emplacement = m.emplacement;
  }
  return out;
}

function sanitizeDepense(d: Depense, shopId?: string) {
  const id = safeId(d.id);
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    libelle: nonEmptyTrunc(d.libelle, 'Dépense', 160),
    categorie: ['Loyer', 'Electricite', 'Transport', 'Salaires', 'Autre'].includes(d.categorie)
      ? d.categorie
      : 'Autre',
    montant: nonNeg(d.montant),
    date: nonEmptyTrunc(d.date, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  };
  if (d.utilisateur?.trim()) out.utilisateur = trunc(d.utilisateur.trim(), 100);
  return out;
}

function sanitizeApport(a: ApportCaisse, shopId?: string) {
  const id = safeId(a.id);
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    libelle: nonEmptyTrunc(a.libelle, 'Apport', 160),
    montant: nonNeg(a.montant),
    date: nonEmptyTrunc(a.date, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  };
  if (a.utilisateur?.trim()) out.utilisateur = trunc(a.utilisateur.trim(), 100);
  return out;
}

function sanitizeUtilisateur(u: Utilisateur, motDePasseHache: string, shopId?: string) {
  const id = safeId(u.id);
  const out: Record<string, unknown> = {
    shopId: activeShopId(shopId),
    id,
    nom: nonEmptyTrunc(u.nom, 'Utilisateur', 100),
    motDePasse: nonEmptyTrunc(motDePasseHache, 'pbkdf2$invalide', 160),
    role: ['admin', 'comptable', 'caissier'].includes(u.role) ? u.role : 'caissier',
    dateCreation: nonEmptyTrunc(u.dateCreation, new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };
  if (u.nomUtilisateur?.trim()) out.nomUtilisateur = trunc(u.nomUtilisateur.trim(), 100);
  return out;
}

function sanitizeParametresPublics(p: ParametresBoutique, shopId?: string) {
  const cible = activeShopId(shopId);
  const out: Record<string, unknown> = {
    shopId: cible,
    nomBoutique: nonEmptyTrunc(
      p.nomBoutique,
      cible === SHOP_ID_PRINCIPAL ? 'GEST COM PRO' : 'Boutique',
      120
    ),
    sousTitre: trunc(p.sousTitre, 160),
    telephone: trunc(p.telephone, 60),
    adresse: trunc(p.adresse, 200),
    nomGerant: trunc(p.nomGerant, 100),
    roleGerant: trunc(p.roleGerant, 60),
    devise: nonEmptyTrunc(p.devise, 'FCFA', 20),
    updatedAt: serverTimestamp(),
  };
  if (p.logoDataUrl && p.logoDataUrl.length <= 400000) out.logoDataUrl = p.logoDataUrl;
  if (p.piedFacture !== undefined) out.piedFacture = trunc(p.piedFacture, 240);
  if (
    p.designFactureA4 &&
    ['classique_bleu', 'moderne_emeraude', 'prestige_noir', 'minimal_epure'].includes(
      p.designFactureA4
    )
  ) {
    out.designFactureA4 = p.designFactureA4;
  }
  if (
    p.formatImpressionDefaut &&
    ['ticket_58', 'ticket_80', 'a5_compact', 'a4_pro'].includes(p.formatImpressionDefaut)
  ) {
    out.formatImpressionDefaut = p.formatImpressionDefaut;
  }
  if (typeof p.modePdv === 'boolean') out.modePdv = p.modePdv;
  if (typeof p.impressionAutoVente === 'boolean') out.impressionAutoVente = p.impressionAutoVente;
  if (typeof p.limiteCredit === 'number') out.limiteCredit = nonNeg(p.limiteCredit);
  if (p.modeLimiteCredit && ['par_client', 'globale'].includes(p.modeLimiteCredit)) {
    out.modeLimiteCredit = p.modeLimiteCredit;
  }
  if (p.theme === 'clair' || p.theme === 'sombre') out.theme = p.theme;
  return out;
}

// -----------------------------------------------------------------------------
// Initial cloud check & one-time seeding (never called inside onSnapshot)
// -----------------------------------------------------------------------------

export type EtatBoutiqueCloud = 'absente' | 'incomplete' | 'prete' | 'erreur';

async function construireOperationsBase(
  base: BaseDonnees,
  shopId?: string
): Promise<Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }>> {
  const cible = activeShopId(shopId);
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [
    {
      ref: doc(db, 'shops', cible, 'meta', 'parametres'),
      data: sanitizeParametresPublics(base.parametres, cible),
    },
  ];
  if (base.parametres.codeMaitreAdmin?.trim()) {
    const codeHache = await hacherMotDePasse(base.parametres.codeMaitreAdmin.trim());
    ops.push({
      ref: doc(db, 'shops', cible, 'secrets', 'adminConfig'),
      data: {
        shopId: cible,
        codeMaitreAdmin: trunc(codeHache, 160),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const c of base.categories) {
    ops.push({ ref: subDoc('categories', c.id, cible), data: sanitizeCategorie(c, cible) });
  }
  for (const p of assurerCodesQrProduits(base.produits)) {
    ops.push({ ref: subDoc('produits', p.id, cible), data: sanitizeProduit(p, cible) });
  }
  for (const v of base.ventes) {
    if (Array.isArray(v.lignes) && v.lignes.length > 0) {
      ops.push({ ref: subDoc('ventes', v.id, cible), data: sanitizeVente(v, cible) });
    }
  }
  for (const m of base.mouvementsStock) {
    ops.push({ ref: subDoc('mouvementsStock', m.id, cible), data: sanitizeMouvement(m, cible) });
  }
  for (const d of base.depenses) {
    ops.push({ ref: subDoc('depenses', d.id, cible), data: sanitizeDepense(d, cible) });
  }
  for (const a of base.apportsCaisse ?? []) {
    ops.push({ ref: subDoc('apportsCaisse', a.id, cible), data: sanitizeApport(a, cible) });
  }
  for (const u of base.utilisateurs) {
    const mdpHache = await hacherMotDePasse(u.motDePasse || '1234');
    ops.push({
      ref: subDoc('utilisateurs', u.id, cible),
      data: sanitizeUtilisateur(u, mdpHache, cible),
    });
  }
  return ops;
}

export async function etatBoutiqueCloud(shopId?: string): Promise<EtatBoutiqueCloud> {
  try {
    const snap = await getDoc(shopRef(shopId));
    if (!snap.exists()) return 'absente';
    const data = snap.data() as { seeded?: boolean };
    return data.seeded === true ? 'prete' : 'incomplete';
  } catch {
    return 'erreur';
  }
}

export async function boutiqueCloudExiste(shopId?: string): Promise<boolean> {
  const etat = await etatBoutiqueCloud(shopId);
  return etat === 'prete';
}

async function committerEnLots(
  ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }>,
  tailleLot = 20
): Promise<void> {
  for (let i = 0; i < ops.length; i += tailleLot) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + tailleLot)) {
      batch.set(op.ref, op.data);
    }
    await batch.commit();
  }
}

export async function initialiserBoutiqueCloud(
  user: User,
  baseLocale: BaseDonnees,
  shopId?: string
): Promise<void> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}`;
  try {
    const snap = await getDoc(shopRef(cible));
    const data = snap.exists() ? (snap.data() as { seeded?: boolean }) : null;
    if (snap.exists() && data?.seeded === true) {
      return;
    }

    const nomBoutique = nonEmptyTrunc(
      baseLocale.parametres.nomBoutique,
      cible === SHOP_ID_PRINCIPAL ? 'GEST COM PRO' : 'Boutique',
      120
    );
    if (!snap.exists()) {
      await setDoc(shopRef(cible), {
        shopId: cible,
        name: nomBoutique,
        ownerId: user.uid,
        seeded: false,
        actif: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const ops = await construireOperationsBase(
      {
        ...baseLocale,
        categories: baseLocale.categories.slice(0, 50),
        produits: baseLocale.produits.slice(0, 150),
        ventes: baseLocale.ventes.slice(0, 150),
        mouvementsStock: baseLocale.mouvementsStock.slice(0, 150),
        depenses: baseLocale.depenses.slice(0, 100),
        apportsCaisse: (baseLocale.apportsCaisse ?? []).slice(0, 100),
        utilisateurs: baseLocale.utilisateurs.slice(0, 50),
      },
      cible
    );
    await committerEnLots(ops, 20);
    await updateDoc(shopRef(cible), {
      name: nomBoutique,
      seeded: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pousserBaseVersCloud(
  base: BaseDonnees,
  user?: User | null,
  shopId?: string
): Promise<void> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}`;
  try {
    const nomBoutique = nonEmptyTrunc(
      base.parametres.nomBoutique,
      cible === SHOP_ID_PRINCIPAL ? 'GEST COM PRO' : 'Boutique',
      120
    );
    let shopExiste = false;
    let dejaSeeded = false;
    const snap = await getDoc(shopRef(cible));
    if (snap.exists()) {
      shopExiste = true;
      dejaSeeded = (snap.data() as { seeded?: boolean }).seeded === true;
    } else if (user) {
      await setDoc(shopRef(cible), {
        shopId: cible,
        name: nomBoutique,
        ownerId: user.uid,
        seeded: false,
        actif: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      shopExiste = true;
    }
    const ops = await construireOperationsBase(base, cible);
    await committerEnLots(ops, 20);
    if (shopExiste && !dejaSeeded) {
      await updateDoc(shopRef(cible), {
        name: nomBoutique,
        seeded: true,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// -----------------------------------------------------------------------------
// Real-time listeners (onSnapshot) — NO sync button needed
// -----------------------------------------------------------------------------

export interface CallbacksTempsReel {
  onCategories: (categories: Categorie[]) => void;
  onProduits: (produits: Produit[]) => void;
  onVentes: (ventes: Vente[]) => void;
  onMouvements: (mouvements: MouvementStock[]) => void;
  onDepenses: (depenses: Depense[]) => void;
  onApports: (apports: ApportCaisse[]) => void;
  onEvenements?: (evenements: EvenementVente[]) => void;
  onParametres: (parametres: Partial<ParametresBoutique>) => void;
  onCodeMaitre: (code: string | undefined) => void;
  onUtilisateurs: (utilisateurs: Utilisateur[]) => void;
  onEmailsAutorises: (emails: EmailAutorise[]) => void;
  onSyncError?: (message: string) => void;
}

function trierParDateDesc<T extends { date?: string; dateAjout?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const da = a.date ?? a.dateAjout ?? '';
    const dbStr = b.date ?? b.dateAjout ?? '';
    return dbStr.localeCompare(da);
  });
}

export function abonnerBoutiqueTempsReel(
  isShopAdmin: boolean,
  callbacks: CallbacksTempsReel,
  shopIdOverride?: string,
  estSuperAdminGlobal = false
): () => void {
  const cible = activeShopId(shopIdOverride);
  const unsubs: Array<() => void> = [];

  const qCategories = query(subCol('categories', cible), where('shopId', '==', cible), limit(200));
  unsubs.push(
    onSnapshot(
      qCategories,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id ?? d.id),
            nom: String(data.nom ?? ''),
            description: String(data.description ?? ''),
          } satisfies Categorie;
        });
        callbacks.onCategories(list);
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/categories`, callbacks.onSyncError)
    )
  );

  const qProduits = query(subCol('produits', cible), where('shopId', '==', cible), limit(500));
  unsubs.push(
    onSnapshot(
      qProduits,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const p: Produit = {
            id: String(data.id ?? d.id),
            reference: String(data.reference ?? ''),
            codeBarre: String(data.codeBarre ?? ''),
            nom: String(data.nom ?? ''),
            description: String(data.description ?? ''),
            categorieId: String(data.categorieId ?? ''),
            prixAchat: Number(data.prixAchat ?? 0),
            prixVente: Number(data.prixVente ?? 0),
            stock: Number(data.stock ?? 0),
            stockMagasin: Number(data.stockMagasin ?? 0),
            seuil: Number(data.seuil ?? 0),
            dateAjout: String(data.dateAjout ?? ''),
          };
          if (typeof data.codeQr === 'string') p.codeQr = data.codeQr;
          if (typeof data.imageDataUrl === 'string') p.imageDataUrl = data.imageDataUrl;
          return p;
        });
        callbacks.onProduits(assurerCodesQrProduits(trierParDateDesc(list)));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/produits`, callbacks.onSyncError)
    )
  );

  const qVentes = query(subCol('ventes', cible), where('shopId', '==', cible), limit(500));
  unsubs.push(
    onSnapshot(
      qVentes,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const v: Vente = {
            id: String(data.id ?? d.id),
            numeroFacture: String(data.numeroFacture ?? ''),
            date: String(data.date ?? ''),
            clientNom: String(data.clientNom ?? ''),
            modePaiement: (data.modePaiement as Vente['modePaiement']) ?? 'Especes',
            lignes: Array.isArray(data.lignes) ? (data.lignes as Vente['lignes']) : [],
            total: Number(data.total ?? 0),
          };
          if (typeof data.clientTelephone === 'string') v.clientTelephone = data.clientTelephone;
          if (typeof data.sousTotalBrut === 'number') v.sousTotalBrut = data.sousTotalBrut;
          if (typeof data.remise === 'number') v.remise = data.remise;
          if (typeof data.vendeur === 'string') v.vendeur = data.vendeur;
          if (typeof data.estCredit === 'boolean') v.estCredit = data.estCredit;
          if (typeof data.montantPaye === 'number') v.montantPaye = data.montantPaye;
          if (typeof data.dateEcheanceCredit === 'string') {
            v.dateEcheanceCredit = data.dateEcheanceCredit;
          }
          if (Array.isArray(data.paiementsCredit)) {
            v.paiementsCredit = data.paiementsCredit as PaiementCredit[];
          }
          if (typeof data.evenementId === 'string') v.evenementId = data.evenementId;
          if (typeof data.evenementNom === 'string') v.evenementNom = data.evenementNom;
          if (Array.isArray(data.echanges)) v.echanges = data.echanges as EchangeVente[];
          return v;
        });
        callbacks.onVentes(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/ventes`, callbacks.onSyncError)
    )
  );

  const qMouvements = query(subCol('mouvementsStock', cible), where('shopId', '==', cible), limit(500));
  unsubs.push(
    onSnapshot(
      qMouvements,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const typeMvt: MouvementStock['type'] =
            data.type === 'sortie' ||
            data.type === 'transfert_boutique' ||
            data.type === 'transfert_magasin'
              ? data.type
              : 'entree';
          const mvt: MouvementStock = {
            id: String(data.id ?? d.id),
            produitId: String(data.produitId ?? ''),
            nomProduit: String(data.nomProduit ?? ''),
            type: typeMvt,
            quantite: Number(data.quantite ?? 0),
            motif: String(data.motif ?? ''),
            date: String(data.date ?? ''),
          };
          if (data.emplacement === 'magasin' || data.emplacement === 'boutique') {
            mvt.emplacement = data.emplacement;
          }
          return mvt;
        });
        callbacks.onMouvements(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/mouvementsStock`, callbacks.onSyncError)
    )
  );

  const qDepenses = query(subCol('depenses', cible), where('shopId', '==', cible), limit(500));
  unsubs.push(
    onSnapshot(
      qDepenses,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const dep: Depense = {
            id: String(data.id ?? d.id),
            libelle: String(data.libelle ?? ''),
            categorie: (data.categorie as Depense['categorie']) ?? 'Autre',
            montant: Number(data.montant ?? 0),
            date: String(data.date ?? ''),
          };
          if (typeof data.utilisateur === 'string') dep.utilisateur = data.utilisateur;
          return dep;
        });
        callbacks.onDepenses(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/depenses`, callbacks.onSyncError)
    )
  );

  const qApports = query(subCol('apportsCaisse', cible), where('shopId', '==', cible), limit(300));
  unsubs.push(
    onSnapshot(
      qApports,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const app: ApportCaisse = {
            id: String(data.id ?? d.id),
            libelle: String(data.libelle ?? ''),
            montant: Number(data.montant ?? 0),
            date: String(data.date ?? ''),
          };
          if (typeof data.utilisateur === 'string') app.utilisateur = data.utilisateur;
          return app;
        });
        callbacks.onApports(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/apportsCaisse`, callbacks.onSyncError)
    )
  );

  if (callbacks.onEvenements) {
    const cbEvenements = callbacks.onEvenements;
    const qEvenements = query(
      subCol('evenements', cible),
      where('shopId', '==', cible),
      limit(100)
    );
    unsubs.push(
      onSnapshot(
        qEvenements,
        (snap) => {
          const list = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            const ev: EvenementVente = {
              id: String(data.id ?? d.id),
              nom: String(data.nom ?? ''),
              description: String(data.description ?? ''),
              actif: data.actif !== false,
              prixSpeciaux: normaliserPrixSpeciaux(data.prixSpeciaux),
              dateCreation: String(data.dateCreation ?? ''),
            };
            if (typeof data.dateEvenement === 'string' && data.dateEvenement) {
              ev.dateEvenement = data.dateEvenement;
            }
            return ev;
          });
          list.sort((a, b) => b.dateCreation.localeCompare(a.dateCreation));
          cbEvenements(list);
        },
        (err) =>
          logFirestoreError(err, OperationType.LIST, `shops/${cible}/evenements`, callbacks.onSyncError)
      )
    );
  }

  unsubs.push(
    onSnapshot(
      doc(db, 'shops', cible, 'meta', 'parametres'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<ParametresBoutique>;
        const nomBoutique =
          cible === SHOP_ID_PRINCIPAL &&
          (data.nomBoutique === 'FLASH-SHOP' || data.nomBoutique === 'BAR ESCAL')
            ? 'GEST COM PRO'
            : data.nomBoutique;
        const sousTitre =
          cible === SHOP_ID_PRINCIPAL &&
          (data.sousTitre === 'Matériels Électroniques' || data.sousTitre === 'Boissons & Jus')
            ? 'Gestion Commerciale'
            : data.sousTitre;
        const baseParams =
          cible === SHOP_ID_PRINCIPAL
            ? DONNEES_INITIALES.parametres
            : creerBaseVideBoutique('Boutique').parametres;
        callbacks.onParametres({
          ...baseParams,
          ...data,
          ...(nomBoutique !== undefined ? { nomBoutique } : {}),
          ...(sousTitre !== undefined ? { sousTitre } : {}),
          theme: data.theme === 'sombre' ? 'sombre' : 'clair',
        });
      },
      (err) => logFirestoreError(err, OperationType.GET, `shops/${cible}/meta/parametres`, callbacks.onSyncError)
    )
  );

  if (isShopAdmin) {
    const qUsers = query(subCol('utilisateurs', cible), where('shopId', '==', cible), limit(100));
    unsubs.push(
      onSnapshot(
        qUsers,
        (snap) => {
          const list = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            const u: Utilisateur = {
              id: String(data.id ?? d.id),
              nom: String(data.nom ?? ''),
              motDePasse: String(data.motDePasse ?? ''),
              role: (data.role as RoleAssignable) ?? 'caissier',
              dateCreation: String(data.dateCreation ?? ''),
            };
            if (typeof data.nomUtilisateur === 'string') u.nomUtilisateur = data.nomUtilisateur;
            return u;
          });
          callbacks.onUtilisateurs(list);
        },
        (err) => logFirestoreError(err, OperationType.LIST, `shops/${cible}/utilisateurs`, callbacks.onSyncError)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'shops', cible, 'secrets', 'adminConfig'),
        (snap) => {
          if (!snap.exists()) {
            callbacks.onCodeMaitre(undefined);
            return;
          }
          const data = snap.data() as { codeMaitreAdmin?: string };
          callbacks.onCodeMaitre(data.codeMaitreAdmin);
        },
        (err) => {
          console.warn('Lecture secrets/adminConfig ignorée:', err);
        }
      )
    );

    if (estSuperAdminGlobal) {
      const qEmails = query(subCol('authorizedEmails', cible), where('shopId', '==', cible), limit(100));
      unsubs.push(
        onSnapshot(
          qEmails,
          (snap) => {
            const list = snap.docs.map((d) => {
              const data = d.data() as Record<string, unknown>;
              return {
                id: d.id,
                email: String(data.email ?? ''),
                nom: String(data.nom ?? ''),
                role: (data.role as RoleAssignable) ?? 'caissier',
                addedBy: String(data.addedBy ?? ''),
              } satisfies EmailAutorise;
            });
            callbacks.onEmailsAutorises(list);
          },
          (err) => {
            console.warn('Lecture authorizedEmails ignorée:', err);
          }
        )
      );
    }
  }

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

// -----------------------------------------------------------------------------
// Atomic granular mutations
// -----------------------------------------------------------------------------

export async function fsAjouterProduit(produit: Produit): Promise<void> {
  const path = `shops/${activeShopId()}/produits/${safeId(produit.id)}`;
  try {
    await setDoc(subDoc('produits', produit.id), sanitizeProduit(produit));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierProduit(produit: Produit): Promise<void> {
  const path = `shops/${activeShopId()}/produits/${safeId(produit.id)}`;
  try {
    await setDoc(subDoc('produits', produit.id), sanitizeProduit(produit));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerProduit(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/produits/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('produits', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterCategorie(categorie: Categorie): Promise<void> {
  const path = `shops/${activeShopId()}/categories/${safeId(categorie.id)}`;
  try {
    await setDoc(subDoc('categories', categorie.id), sanitizeCategorie(categorie));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierCategorie(categorie: Categorie): Promise<void> {
  const path = `shops/${activeShopId()}/categories/${safeId(categorie.id)}`;
  try {
    await setDoc(subDoc('categories', categorie.id), sanitizeCategorie(categorie));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerCategorie(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/categories/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsValiderVente(vente: Vente): Promise<void> {
  if (!Array.isArray(vente.lignes) || vente.lignes.length === 0) return;
  const path = `shops/${activeShopId()}/ventes/${safeId(vente.id)}`;
  try {
    await runTransaction(db, async (tx) => {
      const vRef = subDoc('ventes', vente.id);
      const vSnap = await tx.get(vRef);
      if (vSnap.exists()) return;

      const qtes = new Map<string, number>();
      for (const ligne of vente.lignes) {
        qtes.set(ligne.produitId, (qtes.get(ligne.produitId) ?? 0) + ligne.quantite);
      }

      const productEntries: Array<{ ref: ReturnType<typeof doc>; newStock: number }> = [];
      for (const [produitId, qte] of qtes.entries()) {
        const pRef = subDoc('produits', produitId);
        const pSnap = await tx.get(pRef);
        if (pSnap.exists()) {
          const currentStock = Number(pSnap.data().stock ?? 0);
          productEntries.push({ ref: pRef, newStock: Math.max(0, currentStock - qte) });
        }
      }

      tx.set(vRef, sanitizeVente(vente));
      for (const entry of productEntries) {
        tx.update(entry.ref, {
          stock: entry.newStock,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSupprimerVente(
  id: string,
  mouvementsRetour: MouvementStock[]
): Promise<void> {
  const path = `shops/${activeShopId()}/ventes/${safeId(id)}`;
  try {
    await runTransaction(db, async (tx) => {
      const vRef = subDoc('ventes', id);
      const vSnap = await tx.get(vRef);
      if (!vSnap.exists()) return;

      const vente = vSnap.data() as Vente;
      const qtes = new Map<string, number>();
      for (const ligne of vente.lignes ?? []) {
        qtes.set(ligne.produitId, (qtes.get(ligne.produitId) ?? 0) + ligne.quantite);
      }

      const productEntries: Array<{ ref: ReturnType<typeof doc>; newStock: number }> = [];
      for (const [produitId, qte] of qtes.entries()) {
        const pRef = subDoc('produits', produitId);
        const pSnap = await tx.get(pRef);
        if (pSnap.exists()) {
          const currentStock = Number(pSnap.data().stock ?? 0);
          productEntries.push({ ref: pRef, newStock: Math.max(0, currentStock + qte) });
        }
      }

      tx.delete(vRef);
      for (const entry of productEntries) {
        tx.update(entry.ref, {
          stock: entry.newStock,
          updatedAt: serverTimestamp(),
        });
      }
      for (const mvt of mouvementsRetour) {
        tx.set(subDoc('mouvementsStock', mvt.id), sanitizeMouvement(mvt));
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsEffectuerEchangeVente(
  venteMiseAJour: Vente,
  echange: EchangeVente,
  mouvements: MouvementStock[],
  deltaStockParProduit: Record<string, number>
): Promise<void> {
  const path = `shops/${activeShopId()}/ventes/${safeId(venteMiseAJour.id)}`;
  try {
    await runTransaction(db, async (tx) => {
      const vRef = subDoc('ventes', venteMiseAJour.id);
      const vSnap = await tx.get(vRef);
      if (!vSnap.exists()) return;

      const existant = vSnap.data() as Record<string, unknown>;
      const echangesExistants = Array.isArray(existant.echanges)
        ? (existant.echanges as EchangeVente[])
        : [];
      // Idempotence pour les reprises de la file hors ligne
      if (echangesExistants.some((e) => e.id === echange.id)) return;

      const productEntries: Array<{ ref: ReturnType<typeof doc>; newStock: number }> = [];
      for (const [produitId, delta] of Object.entries(deltaStockParProduit)) {
        if (!delta) continue;
        const pRef = subDoc('produits', produitId);
        const pSnap = await tx.get(pRef);
        if (pSnap.exists()) {
          const currentStock = Number(pSnap.data().stock ?? 0);
          productEntries.push({ ref: pRef, newStock: Math.max(0, currentStock + delta) });
        }
      }

      const maj: Record<string, unknown> = {
        lignes: sanitizeLignes(venteMiseAJour.lignes),
        sousTotalBrut: nonNeg(venteMiseAJour.sousTotalBrut ?? venteMiseAJour.total),
        remise: nonNeg(venteMiseAJour.remise ?? 0),
        total: nonNeg(venteMiseAJour.total),
        echanges: [...echangesExistants, echange].slice(-50).map((e) => sanitizeEchange(e)),
        updatedAt: serverTimestamp(),
      };
      if (venteMiseAJour.estCredit && typeof venteMiseAJour.montantPaye === 'number') {
        maj.montantPaye = nonNeg(venteMiseAJour.montantPaye);
      }

      tx.update(vRef, maj);
      for (const entry of productEntries) {
        tx.update(entry.ref, {
          stock: entry.newStock,
          updatedAt: serverTimestamp(),
        });
      }
      for (const mvt of mouvements) {
        tx.set(subDoc('mouvementsStock', mvt.id), sanitizeMouvement(mvt));
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerChiffreAffaires(): Promise<void> {
  const cible = activeShopId();
  const path = `shops/${cible}/ventes`;
  try {
    while (true) {
      const q = query(subCol('ventes', cible), where('shopId', '==', cible), limit(MAX_BATCH_OPS));
      const snap = await getDocs(q);
      if (snap.empty) break;
      const batch = writeBatch(db);
      for (const d of snap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
      if (snap.docs.length < MAX_BATCH_OPS) break;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsEnregistrerPaiementCredit(
  venteId: string,
  paiement: PaiementCredit
): Promise<void> {
  const path = `shops/${activeShopId()}/ventes/${safeId(venteId)}`;
  try {
    await runTransaction(db, async (tx) => {
      const vRef = subDoc('ventes', venteId);
      const vSnap = await tx.get(vRef);
      if (!vSnap.exists()) return;
      const v = vSnap.data() as Vente;
      const list = Array.isArray(v.paiementsCredit) ? [...v.paiementsCredit] : [];
      if (list.some((item) => item.id === paiement.id)) return;
      const montantPropre = nonNeg(paiement.montant);
      const nouveauPaye = Math.min(
        nonNeg(v.total),
        nonNeg(v.montantPaye) + montantPropre
      );
      const modeValide = ['Especes', 'Orange Money', 'Moov Money', 'Carte'].includes(
        paiement.modePaiement
      )
        ? paiement.modePaiement
        : 'Especes';
      const cleanPayment: Record<string, unknown> = {
        id: trunc(paiement.id, 128),
        date: trunc(paiement.date, 40),
        montant: montantPropre,
        modePaiement: modeValide,
      };
      if (paiement.note?.trim()) cleanPayment.note = trunc(paiement.note.trim(), 200);
      list.push(cleanPayment as unknown as PaiementCredit);
      tx.update(vRef, {
        montantPaye: nouveauPaye,
        paiementsCredit: list.slice(-MAX_ARRAY_ITEMS),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsModifierEcheanceCredit(
  venteId: string,
  nouvelleDate?: string
): Promise<void> {
  const path = `shops/${activeShopId()}/ventes/${safeId(venteId)}`;
  try {
    await updateDoc(subDoc('ventes', venteId), {
      dateEcheanceCredit: trunc(nouvelleDate?.trim() ?? '', 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsEnregistrerMouvementStock(mouvement: MouvementStock): Promise<void> {
  const path = `shops/${activeShopId()}/mouvementsStock/${safeId(mouvement.id)}`;
  try {
    await runTransaction(db, async (tx) => {
      const mRef = subDoc('mouvementsStock', mouvement.id);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists()) return;

      const pRef = subDoc('produits', mouvement.produitId);
      const pSnap = await tx.get(pRef);
      if (pSnap.exists()) {
        const pData = pSnap.data();
        const currentBoutique = nonNeg(pData.stock);
        const currentMagasin = nonNeg(pData.stockMagasin ?? 0);
        const qte = nonNeg(mouvement.quantite);

        if (mouvement.type === 'transfert_boutique') {
          const deplace = Math.min(qte, currentMagasin);
          tx.update(pRef, {
            stock: currentBoutique + deplace,
            stockMagasin: currentMagasin - deplace,
            updatedAt: serverTimestamp(),
          });
        } else if (mouvement.type === 'transfert_magasin') {
          const deplace = Math.min(qte, currentBoutique);
          tx.update(pRef, {
            stock: currentBoutique - deplace,
            stockMagasin: currentMagasin + deplace,
            updatedAt: serverTimestamp(),
          });
        } else if (mouvement.emplacement === 'magasin') {
          const newMagasin =
            mouvement.type === 'entree'
              ? currentMagasin + qte
              : Math.max(0, currentMagasin - qte);
          tx.update(pRef, {
            stockMagasin: newMagasin,
            updatedAt: serverTimestamp(),
          });
        } else {
          const newStock =
            mouvement.type === 'entree'
              ? currentBoutique + qte
              : Math.max(0, currentBoutique - qte);
          tx.update(pRef, {
            stock: newStock,
            updatedAt: serverTimestamp(),
          });
        }
      }
      tx.set(mRef, sanitizeMouvement(mouvement));
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsEnregistrerMouvementsStockLot(
  mouvements: MouvementStock[]
): Promise<void> {
  if (mouvements.length === 0) return;
  const path = `shops/${activeShopId()}/mouvementsStock`;
  const TAILLE_LOT_TX = 50;
  try {
    for (let i = 0; i < mouvements.length; i += TAILLE_LOT_TX) {
      const lot = mouvements.slice(i, i + TAILLE_LOT_TX);
      await runTransaction(db, async (tx) => {
        const nouveaux: MouvementStock[] = [];
        for (const m of lot) {
          const mSnap = await tx.get(subDoc('mouvementsStock', m.id));
          if (!mSnap.exists()) {
            nouveaux.push(m);
          }
        }
        if (nouveaux.length === 0) return;

        const mouvementsParProduit = new Map<string, MouvementStock[]>();
        for (const m of nouveaux) {
          const liste = mouvementsParProduit.get(m.produitId) ?? [];
          liste.push(m);
          mouvementsParProduit.set(m.produitId, liste);
        }

        const updates: Array<{
          ref: ReturnType<typeof doc>;
          stock: number;
          stockMagasin: number;
          changeBtq: boolean;
          changeMag: boolean;
        }> = [];
        for (const [produitId, liste] of mouvementsParProduit.entries()) {
          const pRef = subDoc('produits', produitId);
          const pSnap = await tx.get(pRef);
          if (pSnap.exists()) {
            const pData = pSnap.data();
            const stockInit = nonNeg(pData.stock);
            const magInit = nonNeg(pData.stockMagasin ?? 0);
            let etat = {
              id: produitId,
              stock: stockInit,
              stockMagasin: magInit,
            } as Produit;
            for (const m of liste) {
              etat = appliquerMouvementSurProduit(etat, m);
            }
            const changeBtq = etat.stock !== stockInit;
            const changeMag = (etat.stockMagasin ?? 0) !== magInit;
            if (changeBtq || changeMag) {
              updates.push({
                ref: pRef,
                stock: etat.stock,
                stockMagasin: etat.stockMagasin ?? 0,
                changeBtq,
                changeMag,
              });
            }
          }
        }
        for (const u of updates) {
          const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
          if (u.changeBtq) payload.stock = u.stock;
          if (u.changeMag) payload.stockMagasin = u.stockMagasin;
          tx.update(u.ref, payload);
        }
        for (const m of nouveaux) {
          tx.set(subDoc('mouvementsStock', m.id), sanitizeMouvement(m));
        }
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsAjouterDepense(depense: Depense): Promise<void> {
  const path = `shops/${activeShopId()}/depenses/${safeId(depense.id)}`;
  try {
    await setDoc(subDoc('depenses', depense.id), sanitizeDepense(depense));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsSupprimerDepense(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/depenses/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('depenses', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterApportCaisse(apport: ApportCaisse): Promise<void> {
  const path = `shops/${activeShopId()}/apportsCaisse/${safeId(apport.id)}`;
  try {
    await setDoc(subDoc('apportsCaisse', apport.id), sanitizeApport(apport));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsSupprimerApportCaisse(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/apportsCaisse/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('apportsCaisse', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsSauvegarderEvenement(evenement: EvenementVente): Promise<void> {
  const path = `shops/${activeShopId()}/evenements/${safeId(evenement.id)}`;
  try {
    await setDoc(subDoc('evenements', evenement.id), sanitizeEvenement(evenement));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSupprimerEvenement(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/evenements/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('evenements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterUtilisateur(utilisateur: Utilisateur): Promise<void> {
  const path = `shops/${activeShopId()}/utilisateurs/${safeId(utilisateur.id)}`;
  try {
    const mdpHache = await hacherMotDePasse(utilisateur.motDePasse);
    await setDoc(subDoc('utilisateurs', utilisateur.id), sanitizeUtilisateur(utilisateur, mdpHache));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierUtilisateur(utilisateur: Utilisateur): Promise<void> {
  const path = `shops/${activeShopId()}/utilisateurs/${safeId(utilisateur.id)}`;
  try {
    const mdpHache = await hacherMotDePasse(utilisateur.motDePasse);
    await setDoc(subDoc('utilisateurs', utilisateur.id), sanitizeUtilisateur(utilisateur, mdpHache));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerUtilisateur(id: string): Promise<void> {
  const path = `shops/${activeShopId()}/utilisateurs/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('utilisateurs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsSauvegarderParametres(
  parametres: ParametresBoutique,
  isShopAdmin: boolean
): Promise<void> {
  const cible = activeShopId();
  const path = `shops/${cible}/meta/parametres`;
  try {
    await setDoc(
      doc(db, 'shops', cible, 'meta', 'parametres'),
      sanitizeParametresPublics(parametres, cible)
    );
    if (isShopAdmin && parametres.codeMaitreAdmin?.trim()) {
      const codeHache = await hacherMotDePasse(parametres.codeMaitreAdmin.trim());
      await setDoc(doc(db, 'shops', cible, 'secrets', 'adminConfig'), {
        shopId: cible,
        codeMaitreAdmin: trunc(codeHache, 160),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsChangerTheme(theme: ThemeApparence): Promise<void> {
  const cible = activeShopId();
  const path = `shops/${cible}/meta/parametres`;
  try {
    await updateDoc(doc(db, 'shops', cible, 'meta', 'parametres'), {
      theme,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsAjouterEmailAutorise(
  email: string,
  nom: string,
  role: RoleAssignable,
  addedByUid: string,
  shopIdOverride?: string
): Promise<void> {
  const cible = activeShopId(shopIdOverride);
  const emailPropre = email.trim().toLowerCase();
  const emailHash = await hashEmailId(emailPropre);
  const path = `shops/${cible}/authorizedEmails/${emailHash}`;
  const emailRef = doc(db, 'shops', cible, 'authorizedEmails', emailHash);
  try {
    const snap = await getDoc(emailRef);
    if (snap.exists()) {
      await updateDoc(emailRef, {
        nom: trunc(nom.trim() || emailPropre, 100),
        role,
      });
    } else {
      await setDoc(emailRef, {
        shopId: cible,
        email: trunc(emailPropre, 160),
        nom: trunc(nom.trim() || emailPropre, 100),
        role,
        addedBy: trunc(addedByUid, 128),
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSupprimerEmailAutorise(
  emailHash: string,
  shopIdOverride?: string
): Promise<void> {
  const cible = activeShopId(shopIdOverride);
  const path = `shops/${cible}/authorizedEmails/${safeId(emailHash)}`;
  try {
    await deleteDoc(doc(db, 'shops', cible, 'authorizedEmails', safeId(emailHash)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsRemplacerEmailAutorise(
  ancienEmailHash: string,
  nouvelEmail: string,
  nom: string,
  role: RoleAssignable,
  addedByUid: string,
  shopIdOverride?: string
): Promise<{ emailChange: boolean; nouveauHash: string }> {
  const cible = activeShopId(shopIdOverride);
  const ancienHashPropre = safeId(ancienEmailHash);
  const emailPropre = nouvelEmail.trim().toLowerCase();
  const nomPropre = trunc(nom.trim() || emailPropre, 100);
  const nouveauHash = await hashEmailId(emailPropre);

  if (nouveauHash === ancienHashPropre) {
    const path = `shops/${cible}/authorizedEmails/${ancienHashPropre}`;
    try {
      await updateDoc(doc(db, 'shops', cible, 'authorizedEmails', ancienHashPropre), {
        nom: nomPropre,
        role,
      });
      return { emailChange: false, nouveauHash };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  // Crée d'abord le nouvel accès avant de supprimer l'ancien afin d'éviter toute perte d'accès en cas de coupure réseau
  await fsAjouterEmailAutorise(emailPropre, nomPropre, role, addedByUid, cible);
  await fsSupprimerEmailAutorise(ancienHashPropre, cible);
  return { emailChange: true, nouveauHash };
}

// -----------------------------------------------------------------------------
// Live shop status listener (suspension & remote forced logout)
// -----------------------------------------------------------------------------

export function abonnerStatutBoutique(
  shopId: string,
  callbacks: {
    onStatut: (etat: { actif: boolean; sessionVersion: number }) => void;
    onError?: (err: unknown) => void;
  }
): () => void {
  const cible = activeShopId(shopId);
  return onSnapshot(
    shopRef(cible),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { actif?: boolean; sessionVersion?: unknown };
      const rawVer = Number(data.sessionVersion);
      const sessionVersion = Number.isFinite(rawVer) && rawVer >= 1 ? Math.floor(rawVer) : 1;
      callbacks.onStatut({
        actif: data.actif !== false,
        sessionVersion,
      });
    },
    (err) => {
      if (callbacks.onError) {
        callbacks.onError(err);
      } else {
        console.warn(`Lecture statut boutique (${cible}) ignorée:`, err);
      }
    }
  );
}

// -----------------------------------------------------------------------------
// Audit trail (append-only; visible to shop admins & global Super Admin)
// -----------------------------------------------------------------------------

export async function fsAjouterAuditLog(
  entree: {
    action: ActionAudit;
    detail: string;
    acteur: string;
    role: string;
    id?: string;
    date?: string;
  },
  shopIdOverride?: string
): Promise<void> {
  const cible = activeShopId(shopIdOverride);
  const id = safeId(
    entree.id ?? `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const path = `shops/${cible}/auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'shops', cible, 'auditLogs', id), {
      shopId: cible,
      id,
      action: entree.action,
      detail: trunc(entree.detail, 400),
      acteur: nonEmptyTrunc(entree.acteur, 'Système', 120),
      role: nonEmptyTrunc(entree.role, 'admin', 40),
      date: nonEmptyTrunc(entree.date, new Date().toISOString(), 40),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn(`Journal d'audit non écrit (${path}):`, error);
  }
}

export async function fsListerAuditLogs(
  shopIdOverride?: string,
  maxItems = 50
): Promise<AuditLog[]> {
  const cible = activeShopId(shopIdOverride);
  const path = `shops/${cible}/auditLogs`;
  const mapDoc = (d: { id: string; data: () => Record<string, unknown> }): AuditLog => {
    const data = d.data();
    return {
      id: String(data.id ?? d.id),
      action: String(data.action ?? 'parametres_modifies') as ActionAudit,
      detail: String(data.detail ?? ''),
      acteur: String(data.acteur ?? ''),
      role: String(data.role ?? ''),
      date: String(data.date ?? formatTimestamp(data.createdAt) ?? ''),
    };
  };
  try {
    const q = query(
      subCol('auditLogs', cible),
      where('shopId', '==', cible),
      orderBy('date', 'desc'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDoc({ id: d.id, data: () => d.data() as Record<string, unknown> }));
  } catch {
    // Repli sans index composite si nécessaire
    try {
      const qFallback = query(
        subCol('auditLogs', cible),
        where('shopId', '==', cible),
        limit(Math.max(maxItems, 100))
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => mapDoc({ id: d.id, data: () => d.data() as Record<string, unknown> }))
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, maxItems);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

// -----------------------------------------------------------------------------
// Super Admin multi-shop management (strictly protected by isAdmin() in rules)
// -----------------------------------------------------------------------------

export interface NouvelleBoutiqueInput {
  shopId: string;
  nom: string;
  sousTitre?: string;
  devise?: string;
  telephone?: string;
  adresse?: string;
  nomGerant?: string;
  codeMaitreAdmin?: string;
  emailProprietaire?: string;
  note?: string;
  forfaitMensuel?: number;
  dateFinAbonnement?: string;
  statutAbonnement?: StatutAbonnement;
  telephoneGerant?: string;
  typeBoutique?: TypeBoutiqueId;
  avecCategoriesDeBase?: boolean;
}

function normaliserStatutAbonnement(val: unknown): StatutAbonnement | undefined {
  if (val === 'actif' || val === 'essai' || val === 'en_retard' || val === 'expire') {
    return val;
  }
  return undefined;
}

export async function fsListerBoutiques(): Promise<InfosBoutique[]> {
  const path = 'shops';
  try {
    const q = query(collection(db, 'shops'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const rawVer = Number(data.sessionVersion);
        const statutAb = normaliserStatutAbonnement(data.statutAbonnement);
        return {
          shopId: String(data.shopId ?? d.id),
          name: String(data.name ?? d.id),
          ownerId: String(data.ownerId ?? ''),
          seeded: data.seeded === true,
          actif: data.actif !== false,
          ...(typeof data.note === 'string' && data.note ? { note: data.note } : {}),
          ...(typeof data.forfaitMensuel === 'number' && Number.isFinite(data.forfaitMensuel)
            ? { forfaitMensuel: nonNeg(data.forfaitMensuel) }
            : {}),
          ...(typeof data.dateFinAbonnement === 'string' && data.dateFinAbonnement
            ? { dateFinAbonnement: data.dateFinAbonnement }
            : {}),
          ...(statutAb ? { statutAbonnement: statutAb } : {}),
          ...(typeof data.telephoneGerant === 'string' && data.telephoneGerant
            ? { telephoneGerant: data.telephoneGerant }
            : {}),
          sessionVersion: Number.isFinite(rawVer) && rawVer >= 1 ? Math.floor(rawVer) : 1,
          ...(typeof data.pinDefini === 'boolean' ? { pinDefini: data.pinDefini } : {}),
          createdAt: formatTimestamp(data.createdAt),
          updatedAt: formatTimestamp(data.updatedAt),
        } satisfies InfosBoutique;
      })
      .sort((a, b) => {
        if (a.shopId === SHOP_ID_PRINCIPAL) return -1;
        if (b.shopId === SHOP_ID_PRINCIPAL) return 1;
        return a.name.localeCompare(b.name, 'fr');
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsCompterStatsBoutique(
  shopId: string
): Promise<{ produits: number; ventes: number; emails: number; caTotal: number }> {
  const cible = activeShopId(shopId);
  try {
    const qVentes = query(subCol('ventes', cible), where('shopId', '==', cible));
    const [prodSnap, emailsSnap, aggResult] = await Promise.all([
      getCountFromServer(query(subCol('produits', cible), where('shopId', '==', cible))),
      getCountFromServer(query(subCol('authorizedEmails', cible), where('shopId', '==', cible))),
      getAggregateFromServer(qVentes, {
        nbVentes: count(),
        caTotal: sum('total'),
      }).catch(async () => {
        const fallback = await getCountFromServer(qVentes);
        return { data: () => ({ nbVentes: fallback.data().count, caTotal: 0 }) };
      }),
    ]);
    const ventesAgg = aggResult.data();
    return {
      produits: prodSnap.data().count,
      ventes: Number(ventesAgg.nbVentes ?? 0),
      emails: emailsSnap.data().count,
      caTotal: nonNeg(ventesAgg.caTotal ?? 0),
    };
  } catch (error) {
    console.warn(`Comptage stats boutique ${cible} ignoré:`, error);
    return { produits: 0, ventes: 0, emails: 0, caTotal: 0 };
  }
}

export interface DonneesFinancieresBoutique {
  devise: string;
  nomBoutique: string;
  ventes: Vente[];
  depenses: Depense[];
  apportsCaisse: ApportCaisse[];
  produits: Produit[];
  limiteVentesAtteinte: boolean;
}

export async function fsChargerDonneesFinancieresBoutique(
  shopId: string
): Promise<DonneesFinancieresBoutique> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}`;
  try {
    const [paramsSnap, ventesSnap, depensesSnap, apportsSnap, produitsSnap] = await Promise.all([
      getDoc(doc(db, 'shops', cible, 'meta', 'parametres')).catch(() => null),
      getDocs(query(subCol('ventes', cible), where('shopId', '==', cible), limit(500))),
      getDocs(query(subCol('depenses', cible), where('shopId', '==', cible), limit(500))),
      getDocs(query(subCol('apportsCaisse', cible), where('shopId', '==', cible), limit(300))),
      getDocs(query(subCol('produits', cible), where('shopId', '==', cible), limit(500))),
    ]);

    const paramsData = paramsSnap?.exists()
      ? (paramsSnap.data() as Partial<ParametresBoutique>)
      : {};

    const ventes: Vente[] = ventesSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const v: Vente = {
        id: String(data.id ?? d.id),
        numeroFacture: String(data.numeroFacture ?? ''),
        date: String(data.date ?? ''),
        clientNom: String(data.clientNom ?? ''),
        modePaiement: (data.modePaiement as Vente['modePaiement']) ?? 'Especes',
        lignes: Array.isArray(data.lignes) ? (data.lignes as Vente['lignes']) : [],
        total: Number(data.total ?? 0),
      };
      if (typeof data.clientTelephone === 'string') v.clientTelephone = data.clientTelephone;
      if (typeof data.sousTotalBrut === 'number') v.sousTotalBrut = data.sousTotalBrut;
      if (typeof data.remise === 'number') v.remise = data.remise;
      if (typeof data.vendeur === 'string') v.vendeur = data.vendeur;
      if (typeof data.estCredit === 'boolean') v.estCredit = data.estCredit;
      if (typeof data.montantPaye === 'number') v.montantPaye = data.montantPaye;
      if (typeof data.dateEcheanceCredit === 'string') {
        v.dateEcheanceCredit = data.dateEcheanceCredit;
      }
      if (Array.isArray(data.paiementsCredit)) {
        v.paiementsCredit = data.paiementsCredit as PaiementCredit[];
      }
      return v;
    });

    const depenses: Depense[] = depensesSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const dep: Depense = {
        id: String(data.id ?? d.id),
        libelle: String(data.libelle ?? ''),
        categorie: (data.categorie as Depense['categorie']) ?? 'Autre',
        montant: Number(data.montant ?? 0),
        date: String(data.date ?? ''),
      };
      if (typeof data.utilisateur === 'string') dep.utilisateur = data.utilisateur;
      return dep;
    });

    const apportsCaisse: ApportCaisse[] = apportsSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const app: ApportCaisse = {
        id: String(data.id ?? d.id),
        libelle: String(data.libelle ?? ''),
        montant: Number(data.montant ?? 0),
        date: String(data.date ?? ''),
      };
      if (typeof data.utilisateur === 'string') app.utilisateur = data.utilisateur;
      return app;
    });

    const produits: Produit[] = produitsSnap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: String(data.id ?? d.id),
        reference: String(data.reference ?? ''),
        codeBarre: String(data.codeBarre ?? ''),
        nom: String(data.nom ?? ''),
        description: String(data.description ?? ''),
        categorieId: String(data.categorieId ?? ''),
        prixAchat: Number(data.prixAchat ?? 0),
        prixVente: Number(data.prixVente ?? 0),
        stock: Number(data.stock ?? 0),
        stockMagasin: Number(data.stockMagasin ?? 0),
        seuil: Number(data.seuil ?? 0),
        dateAjout: String(data.dateAjout ?? ''),
      } satisfies Produit;
    });

    return {
      devise: paramsData.devise?.trim() || 'FCFA',
      nomBoutique: paramsData.nomBoutique?.trim() || cible,
      ventes: trierParDateDesc(ventes),
      depenses: trierParDateDesc(depenses),
      apportsCaisse: trierParDateDesc(apportsCaisse),
      produits,
      limiteVentesAtteinte: ventesSnap.docs.length >= 500,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsListerEmailsBoutique(shopId: string): Promise<EmailAutorise[]> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}/authorizedEmails`;
  try {
    const q = query(subCol('authorizedEmails', cible), where('shopId', '==', cible), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        email: String(data.email ?? ''),
        nom: String(data.nom ?? ''),
        role: (data.role as RoleAssignable) ?? 'caissier',
        addedBy: String(data.addedBy ?? ''),
      } satisfies EmailAutorise;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fsCreerBoutique(
  user: User,
  input: NouvelleBoutiqueInput
): Promise<InfosBoutique> {
  if (!estShopIdValide(input.shopId)) {
    throw new Error('Identifiant de boutique invalide (lettres, chiffres, tirets uniquement).');
  }
  const cible = input.shopId.trim();
  const path = `shops/${cible}`;
  let shopDocCree = false;
  try {
    const existant = await getDoc(shopRef(cible));
    if (existant.exists()) {
      throw new Error(`L'identifiant « ${cible} » est déjà utilisé par une autre boutique.`);
    }

    const nomPropre = nonEmptyTrunc(input.nom, 'Nouvelle boutique', 120);
    const notePropre = trunc(input.note?.trim() ?? '', 300);
    const dateFinPropre = trunc(input.dateFinAbonnement?.trim() ?? '', 20);
    const telGerantPropre = trunc(input.telephoneGerant?.trim() ?? '', 40);
    const forfaitPropre =
      typeof input.forfaitMensuel === 'number' && Number.isFinite(input.forfaitMensuel)
        ? nonNeg(input.forfaitMensuel)
        : undefined;
    const statutPropre = normaliserStatutAbonnement(input.statutAbonnement);

    const pinPropre = input.codeMaitreAdmin?.trim() ?? '';
    if (pinPropre && !/^\d{4}$/.test(pinPropre)) {
      throw new Error('Le code PIN doit contenir exactement 4 chiffres.');
    }

    const payloadShop: Record<string, unknown> = {
      shopId: cible,
      name: nomPropre,
      ownerId: user.uid,
      seeded: false,
      actif: true,
      sessionVersion: 1,
      pinDefini: Boolean(pinPropre),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (notePropre) payloadShop.note = notePropre;
    if (forfaitPropre !== undefined) payloadShop.forfaitMensuel = forfaitPropre;
    if (dateFinPropre) payloadShop.dateFinAbonnement = dateFinPropre;
    if (statutPropre) payloadShop.statutAbonnement = statutPropre;
    if (telGerantPropre) payloadShop.telephoneGerant = telGerantPropre;

    await setDoc(shopRef(cible), payloadShop);
    shopDocCree = true;

    const baseVide = creerBaseVideBoutique(nomPropre, {
      typeBoutique: input.typeBoutique,
      sousTitre: input.sousTitre,
      devise: input.devise,
      telephone: input.telephone,
      adresse: input.adresse,
      nomGerant: input.nomGerant,
      codeMaitreAdmin: pinPropre || undefined,
      avecCategoriesDeBase: input.avecCategoriesDeBase,
    });
    const ops = await construireOperationsBase(baseVide, cible);
    await committerEnLots(ops, 20);

    if (input.emailProprietaire?.trim()) {
      await fsAjouterEmailAutorise(
        input.emailProprietaire.trim(),
        input.nomGerant?.trim() || nomPropre,
        'admin',
        user.uid,
        cible
      );
    }

    await updateDoc(shopRef(cible), {
      name: nomPropre,
      seeded: true,
      updatedAt: serverTimestamp(),
    });

    const maintenant = new Date().toISOString();
    return {
      shopId: cible,
      name: nomPropre,
      ownerId: user.uid,
      seeded: true,
      actif: true,
      sessionVersion: 1,
      pinDefini: Boolean(pinPropre),
      ...(notePropre ? { note: notePropre } : {}),
      ...(forfaitPropre !== undefined ? { forfaitMensuel: forfaitPropre } : {}),
      ...(dateFinPropre ? { dateFinAbonnement: dateFinPropre } : {}),
      ...(statutPropre ? { statutAbonnement: statutPropre } : {}),
      ...(telGerantPropre ? { telephoneGerant: telGerantPropre } : {}),
      createdAt: maintenant,
      updatedAt: maintenant,
    };
  } catch (error) {
    if (shopDocCree) {
      await Promise.allSettled([
        deleteDoc(doc(db, 'shops', cible, 'meta', 'parametres')),
        deleteDoc(doc(db, 'shops', cible, 'secrets', 'adminConfig')),
        deleteDoc(shopRef(cible)),
      ]);
    }
    if (
      error instanceof Error &&
      (error.message.includes('déjà utilisé') || error.message.includes('invalide'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierBoutique(
  shopId: string,
  updates: {
    name?: string;
    actif?: boolean;
    note?: string;
    forfaitMensuel?: number;
    dateFinAbonnement?: string;
    statutAbonnement?: StatutAbonnement;
    telephoneGerant?: string;
    sessionVersion?: number;
  }
): Promise<void> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.name !== undefined) {
      payload.name = nonEmptyTrunc(updates.name, cible, 120);
    }
    if (typeof updates.actif === 'boolean') {
      payload.actif = updates.actif;
    }
    if (updates.note !== undefined) {
      payload.note = trunc(updates.note.trim(), 300);
    }
    if (typeof updates.forfaitMensuel === 'number' && Number.isFinite(updates.forfaitMensuel)) {
      payload.forfaitMensuel = nonNeg(updates.forfaitMensuel);
    }
    if (updates.dateFinAbonnement !== undefined) {
      payload.dateFinAbonnement = trunc(updates.dateFinAbonnement.trim(), 20);
    }
    if (updates.statutAbonnement !== undefined) {
      payload.statutAbonnement = updates.statutAbonnement;
    }
    if (updates.telephoneGerant !== undefined) {
      payload.telephoneGerant = trunc(updates.telephoneGerant.trim(), 40);
    }
    if (typeof updates.sessionVersion === 'number' && Number.isFinite(updates.sessionVersion)) {
      payload.sessionVersion = Math.max(1, Math.floor(updates.sessionVersion));
    }
    await updateDoc(shopRef(cible), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsForcerDeconnexionBoutique(shopId: string): Promise<number> {
  const cible = activeShopId(shopId);
  const path = `shops/${cible}`;
  try {
    const snap = await getDoc(shopRef(cible));
    const currentRaw = snap.exists()
      ? Number((snap.data() as { sessionVersion?: unknown }).sessionVersion)
      : 1;
    const current = Number.isFinite(currentRaw) && currentRaw >= 1 ? Math.floor(currentRaw) : 1;
    const nouvelleVersion = current + 1;
    await updateDoc(shopRef(cible), {
      sessionVersion: nouvelleVersion,
      updatedAt: serverTimestamp(),
    });
    return nouvelleVersion;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsLireCodeMaitreBoutique(shopId?: string): Promise<string | undefined> {
  const cible = activeShopId(shopId);
  try {
    const snap = await getDoc(doc(db, 'shops', cible, 'secrets', 'adminConfig'));
    if (!snap.exists()) return undefined;
    const data = snap.data() as { codeMaitreAdmin?: unknown };
    return typeof data.codeMaitreAdmin === 'string' && data.codeMaitreAdmin.trim()
      ? data.codeMaitreAdmin.trim()
      : undefined;
  } catch (error) {
    console.warn(`Lecture secrets/adminConfig (${cible}) ignorée:`, error);
    return undefined;
  }
}

export async function fsModifierMotDePasseBoutique(
  shopId: string,
  nouveauPin: string
): Promise<void> {
  const cible = activeShopId(shopId);
  const propre = nouveauPin.trim();
  if (!/^\d{4}$/.test(propre)) {
    throw new Error('Le code PIN doit contenir exactement 4 chiffres.');
  }
  const path = `shops/${cible}/secrets/adminConfig`;
  try {
    const codeHache = await hacherMotDePasse(propre);
    await setDoc(doc(db, 'shops', cible, 'secrets', 'adminConfig'), {
      shopId: cible,
      codeMaitreAdmin: trunc(codeHache, 160),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(shopRef(cible), {
      pinDefini: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsSupprimerBoutique(shopId: string): Promise<void> {
  const cible = activeShopId(shopId);
  if (cible === SHOP_ID_PRINCIPAL) {
    throw new Error('La boutique principale ne peut pas être supprimée.');
  }
  const path = `shops/${cible}`;
  try {
    const sousCollections = [
      'authorizedEmails',
      'categories',
      'produits',
      'ventes',
      'mouvementsStock',
      'depenses',
      'apportsCaisse',
      'evenements',
      'utilisateurs',
      'auditLogs',
    ];
    for (const col of sousCollections) {
      while (true) {
        const q = query(subCol(col, cible), where('shopId', '==', cible), limit(MAX_BATCH_OPS));
        const snap = await getDocs(q);
        if (snap.empty) break;
        const batch = writeBatch(db);
        for (const d of snap.docs) {
          batch.delete(d.ref);
        }
        await batch.commit();
        if (snap.docs.length < MAX_BATCH_OPS) break;
      }
    }
    // Supprime les documents uniques meta/parametres et secrets/adminConfig
    await Promise.allSettled([
      deleteDoc(doc(db, 'shops', cible, 'meta', 'parametres')),
      deleteDoc(doc(db, 'shops', cible, 'secrets', 'adminConfig')),
    ]);
    await deleteDoc(shopRef(cible));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
