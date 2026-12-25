import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DONNEES_INITIALES } from '../data/initialData';
import {
  ADMIN_EMAIL,
  OperationType,
  SHOP_ID,
  db,
  handleFirestoreError,
} from '../firebase';
import {
  ApportCaisse,
  BaseDonnees,
  Categorie,
  Depense,
  MouvementStock,
  PaiementCredit,
  ParametresBoutique,
  Produit,
  RoleAssignable,
  RoleUtilisateur,
  ThemeApparence,
  Utilisateur,
  Vente,
} from '../types';
import { assurerCodesQrProduits } from './qrCode';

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

export type StatutAccesBoutique = 'autorise' | 'refuse' | 'erreur_reseau';

export interface AccesBoutique {
  statut: StatutAccesBoutique;
  autorise: boolean;
  role: RoleUtilisateur;
  nom: string;
  isShopAdmin: boolean;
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

function shopRef() {
  return doc(db, 'shops', SHOP_ID);
}

function subCol(name: string) {
  return collection(db, 'shops', SHOP_ID, name);
}

function subDoc(colName: string, docId: string) {
  return doc(db, 'shops', SHOP_ID, colName, safeId(docId));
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
export async function verifierAccesBoutique(user: User): Promise<AccesBoutique> {
  const email = user.email?.trim().toLowerCase() ?? '';
  if (!user.emailVerified || !email) {
    return { statut: 'refuse', autorise: false, role: 'caissier', nom: '', isShopAdmin: false };
  }

  if (email === ADMIN_EMAIL) {
    return {
      statut: 'autorise',
      autorise: true,
      role: 'super_admin',
      nom: user.displayName?.trim() || 'Admin',
      isShopAdmin: true,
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
      };
    }
  }

  const emailHash = await hashEmailId(email);
  const path = `shops/${SHOP_ID}/authorizedEmails/${emailHash}`;
  try {
    const snap = await getDoc(doc(db, 'shops', SHOP_ID, 'authorizedEmails', emailHash));
    if (!snap.exists()) {
      return { statut: 'refuse', autorise: false, role: 'caissier', nom: '', isShopAdmin: false };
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
    };
  } catch (error) {
    console.warn('Vérification accès boutique:', path, error);
    if (estErreurPermission(error)) {
      return { statut: 'refuse', autorise: false, role: 'caissier', nom: '', isShopAdmin: false };
    }
    return {
      statut: 'erreur_reseau',
      autorise: false,
      role: 'caissier',
      nom: '',
      isShopAdmin: false,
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

function sanitizeCategorie(c: Categorie) {
  const id = safeId(c.id);
  return {
    shopId: SHOP_ID,
    id,
    nom: nonEmptyTrunc(c.nom, 'Catégorie', 100),
    description: trunc(c.description, 400),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeProduit(p: Produit) {
  const id = safeId(p.id);
  const out: Record<string, unknown> = {
    shopId: SHOP_ID,
    id,
    reference: trunc(p.reference, 80),
    codeBarre: trunc(p.codeBarre, 80),
    nom: nonEmptyTrunc(p.nom, 'Produit', 160),
    description: trunc(p.description, 600),
    categorieId: trunc(p.categorieId, 128),
    prixAchat: nonNeg(p.prixAchat),
    prixVente: nonNeg(p.prixVente),
    stock: nonNeg(p.stock),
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

function sanitizeVente(v: Vente) {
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
    shopId: SHOP_ID,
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
  return out;
}

function sanitizeMouvement(m: MouvementStock) {
  const id = safeId(m.id);
  return {
    shopId: SHOP_ID,
    id,
    produitId: nonEmptyTrunc(m.produitId, 'inconnu', 128),
    nomProduit: nonEmptyTrunc(m.nomProduit, 'Produit', 160),
    type: m.type === 'sortie' ? 'sortie' : 'entree',
    quantite: nonNeg(m.quantite),
    motif: trunc(m.motif, 240),
    date: nonEmptyTrunc(m.date, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  };
}

function sanitizeDepense(d: Depense) {
  const id = safeId(d.id);
  const out: Record<string, unknown> = {
    shopId: SHOP_ID,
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

function sanitizeApport(a: ApportCaisse) {
  const id = safeId(a.id);
  const out: Record<string, unknown> = {
    shopId: SHOP_ID,
    id,
    libelle: nonEmptyTrunc(a.libelle, 'Apport', 160),
    montant: nonNeg(a.montant),
    date: nonEmptyTrunc(a.date, new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  };
  if (a.utilisateur?.trim()) out.utilisateur = trunc(a.utilisateur.trim(), 100);
  return out;
}

function sanitizeUtilisateur(u: Utilisateur) {
  const id = safeId(u.id);
  const out: Record<string, unknown> = {
    shopId: SHOP_ID,
    id,
    nom: nonEmptyTrunc(u.nom, 'Utilisateur', 100),
    motDePasse: nonEmptyTrunc(u.motDePasse, '1234', 128),
    role: ['admin', 'comptable', 'caissier'].includes(u.role) ? u.role : 'caissier',
    dateCreation: nonEmptyTrunc(u.dateCreation, new Date().toISOString(), 40),
    updatedAt: serverTimestamp(),
  };
  if (u.nomUtilisateur?.trim()) out.nomUtilisateur = trunc(u.nomUtilisateur.trim(), 100);
  return out;
}

function sanitizeParametresPublics(p: ParametresBoutique) {
  const out: Record<string, unknown> = {
    shopId: SHOP_ID,
    nomBoutique: nonEmptyTrunc(p.nomBoutique, 'BAR ESCAL', 120),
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

export async function etatBoutiqueCloud(): Promise<EtatBoutiqueCloud> {
  try {
    const snap = await getDoc(shopRef());
    if (!snap.exists()) return 'absente';
    const data = snap.data() as { seeded?: boolean };
    return data.seeded === true ? 'prete' : 'incomplete';
  } catch {
    return 'erreur';
  }
}

export async function boutiqueCloudExiste(): Promise<boolean> {
  const etat = await etatBoutiqueCloud();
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

function construireOperationsBase(base: BaseDonnees): Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> {
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [
    {
      ref: doc(db, 'shops', SHOP_ID, 'meta', 'parametres'),
      data: sanitizeParametresPublics(base.parametres),
    },
  ];
  if (base.parametres.codeMaitreAdmin?.trim()) {
    ops.push({
      ref: doc(db, 'shops', SHOP_ID, 'secrets', 'adminConfig'),
      data: {
        shopId: SHOP_ID,
        codeMaitreAdmin: trunc(base.parametres.codeMaitreAdmin.trim(), 64),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const c of base.categories) ops.push({ ref: subDoc('categories', c.id), data: sanitizeCategorie(c) });
  for (const p of assurerCodesQrProduits(base.produits)) {
    ops.push({ ref: subDoc('produits', p.id), data: sanitizeProduit(p) });
  }
  for (const v of base.ventes) {
    if (Array.isArray(v.lignes) && v.lignes.length > 0) {
      ops.push({ ref: subDoc('ventes', v.id), data: sanitizeVente(v) });
    }
  }
  for (const m of base.mouvementsStock) {
    ops.push({ ref: subDoc('mouvementsStock', m.id), data: sanitizeMouvement(m) });
  }
  for (const d of base.depenses) ops.push({ ref: subDoc('depenses', d.id), data: sanitizeDepense(d) });
  for (const a of base.apportsCaisse ?? []) {
    ops.push({ ref: subDoc('apportsCaisse', a.id), data: sanitizeApport(a) });
  }
  for (const u of base.utilisateurs) {
    ops.push({ ref: subDoc('utilisateurs', u.id), data: sanitizeUtilisateur(u) });
  }
  return ops;
}

export async function initialiserBoutiqueCloud(user: User, baseLocale: BaseDonnees): Promise<void> {
  const path = `shops/${SHOP_ID}`;
  try {
    const snap = await getDoc(shopRef());
    const data = snap.exists() ? (snap.data() as { seeded?: boolean }) : null;
    if (snap.exists() && data?.seeded === true) {
      return;
    }

    const nomBoutique = nonEmptyTrunc(baseLocale.parametres.nomBoutique, 'BAR ESCAL', 120);
    if (!snap.exists()) {
      await setDoc(shopRef(), {
        shopId: SHOP_ID,
        name: nomBoutique,
        ownerId: user.uid,
        seeded: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const ops = construireOperationsBase({
      ...baseLocale,
      categories: baseLocale.categories.slice(0, 50),
      produits: baseLocale.produits.slice(0, 150),
      ventes: baseLocale.ventes.slice(0, 150),
      mouvementsStock: baseLocale.mouvementsStock.slice(0, 150),
      depenses: baseLocale.depenses.slice(0, 100),
      apportsCaisse: (baseLocale.apportsCaisse ?? []).slice(0, 100),
      utilisateurs: baseLocale.utilisateurs.slice(0, 50),
    });
    await committerEnLots(ops, 20);
    await updateDoc(shopRef(), {
      name: nomBoutique,
      seeded: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pousserBaseVersCloud(base: BaseDonnees, user?: User | null): Promise<void> {
  const path = `shops/${SHOP_ID}`;
  try {
    const nomBoutique = nonEmptyTrunc(base.parametres.nomBoutique, 'BAR ESCAL', 120);
    let shopExiste = false;
    let dejaSeeded = false;
    const snap = await getDoc(shopRef());
    if (snap.exists()) {
      shopExiste = true;
      dejaSeeded = (snap.data() as { seeded?: boolean }).seeded === true;
    } else if (user) {
      await setDoc(shopRef(), {
        shopId: SHOP_ID,
        name: nomBoutique,
        ownerId: user.uid,
        seeded: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      shopExiste = true;
    }
    const ops = construireOperationsBase(base);
    await committerEnLots(ops, 20);
    if (shopExiste && !dejaSeeded) {
      await updateDoc(shopRef(), {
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
  callbacks: CallbacksTempsReel
): () => void {
  const unsubs: Array<() => void> = [];

  const qCategories = query(subCol('categories'), where('shopId', '==', SHOP_ID), limit(200));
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
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/categories`, callbacks.onSyncError)
    )
  );

  const qProduits = query(subCol('produits'), where('shopId', '==', SHOP_ID), limit(500));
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
            seuil: Number(data.seuil ?? 0),
            dateAjout: String(data.dateAjout ?? ''),
          };
          if (typeof data.codeQr === 'string') p.codeQr = data.codeQr;
          if (typeof data.imageDataUrl === 'string') p.imageDataUrl = data.imageDataUrl;
          return p;
        });
        callbacks.onProduits(assurerCodesQrProduits(trierParDateDesc(list)));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/produits`, callbacks.onSyncError)
    )
  );

  const qVentes = query(subCol('ventes'), where('shopId', '==', SHOP_ID), limit(500));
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
          return v;
        });
        callbacks.onVentes(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/ventes`, callbacks.onSyncError)
    )
  );

  const qMouvements = query(subCol('mouvementsStock'), where('shopId', '==', SHOP_ID), limit(500));
  unsubs.push(
    onSnapshot(
      qMouvements,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id ?? d.id),
            produitId: String(data.produitId ?? ''),
            nomProduit: String(data.nomProduit ?? ''),
            type: data.type === 'sortie' ? 'sortie' : 'entree',
            quantite: Number(data.quantite ?? 0),
            motif: String(data.motif ?? ''),
            date: String(data.date ?? ''),
          } satisfies MouvementStock;
        });
        callbacks.onMouvements(trierParDateDesc(list));
      },
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/mouvementsStock`, callbacks.onSyncError)
    )
  );

  const qDepenses = query(subCol('depenses'), where('shopId', '==', SHOP_ID), limit(500));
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
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/depenses`, callbacks.onSyncError)
    )
  );

  const qApports = query(subCol('apportsCaisse'), where('shopId', '==', SHOP_ID), limit(300));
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
      (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/apportsCaisse`, callbacks.onSyncError)
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'shops', SHOP_ID, 'meta', 'parametres'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<ParametresBoutique>;
        const nomBoutique =
          data.nomBoutique === 'FLASH-SHOP' ? 'BAR ESCAL' : data.nomBoutique;
        const sousTitre =
          data.sousTitre === 'Matériels Électroniques' ? 'Boissons & Jus' : data.sousTitre;
        callbacks.onParametres({
          ...DONNEES_INITIALES.parametres,
          ...data,
          ...(nomBoutique !== undefined ? { nomBoutique } : {}),
          ...(sousTitre !== undefined ? { sousTitre } : {}),
          theme: data.theme === 'sombre' ? 'sombre' : 'clair',
        });
      },
      (err) => logFirestoreError(err, OperationType.GET, `shops/${SHOP_ID}/meta/parametres`, callbacks.onSyncError)
    )
  );

  if (isShopAdmin) {
    const qUsers = query(subCol('utilisateurs'), where('shopId', '==', SHOP_ID), limit(100));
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
        (err) => logFirestoreError(err, OperationType.LIST, `shops/${SHOP_ID}/utilisateurs`, callbacks.onSyncError)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'shops', SHOP_ID, 'secrets', 'adminConfig'),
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

    const qEmails = query(subCol('authorizedEmails'), where('shopId', '==', SHOP_ID), limit(100));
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
  const path = `shops/${SHOP_ID}/produits/${safeId(produit.id)}`;
  try {
    await setDoc(subDoc('produits', produit.id), sanitizeProduit(produit));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierProduit(produit: Produit): Promise<void> {
  const path = `shops/${SHOP_ID}/produits/${safeId(produit.id)}`;
  try {
    await setDoc(subDoc('produits', produit.id), sanitizeProduit(produit));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerProduit(id: string): Promise<void> {
  const path = `shops/${SHOP_ID}/produits/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('produits', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterCategorie(categorie: Categorie): Promise<void> {
  const path = `shops/${SHOP_ID}/categories/${safeId(categorie.id)}`;
  try {
    await setDoc(subDoc('categories', categorie.id), sanitizeCategorie(categorie));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierCategorie(categorie: Categorie): Promise<void> {
  const path = `shops/${SHOP_ID}/categories/${safeId(categorie.id)}`;
  try {
    await setDoc(subDoc('categories', categorie.id), sanitizeCategorie(categorie));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerCategorie(id: string): Promise<void> {
  const path = `shops/${SHOP_ID}/categories/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsValiderVente(vente: Vente): Promise<void> {
  if (!Array.isArray(vente.lignes) || vente.lignes.length === 0) return;
  const path = `shops/${SHOP_ID}/ventes/${safeId(vente.id)}`;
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
  const path = `shops/${SHOP_ID}/ventes/${safeId(id)}`;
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

export async function fsSupprimerChiffreAffaires(): Promise<void> {
  const path = `shops/${SHOP_ID}/ventes`;
  try {
    while (true) {
      const q = query(subCol('ventes'), where('shopId', '==', SHOP_ID), limit(MAX_BATCH_OPS));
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
  const path = `shops/${SHOP_ID}/ventes/${safeId(venteId)}`;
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
  const path = `shops/${SHOP_ID}/ventes/${safeId(venteId)}`;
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
  const path = `shops/${SHOP_ID}/mouvementsStock/${safeId(mouvement.id)}`;
  try {
    await runTransaction(db, async (tx) => {
      const mRef = subDoc('mouvementsStock', mouvement.id);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists()) return;

      const pRef = subDoc('produits', mouvement.produitId);
      const pSnap = await tx.get(pRef);
      if (pSnap.exists()) {
        const currentStock = nonNeg(pSnap.data().stock);
        const qte = nonNeg(mouvement.quantite);
        const newStock =
          mouvement.type === 'entree'
            ? currentStock + qte
            : Math.max(0, currentStock - qte);
        tx.update(pRef, {
          stock: newStock,
          updatedAt: serverTimestamp(),
        });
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
  const path = `shops/${SHOP_ID}/mouvementsStock`;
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

        const deltas = new Map<string, number>();
        for (const m of nouveaux) {
          const qte = nonNeg(m.quantite);
          const d = m.type === 'entree' ? qte : -qte;
          deltas.set(m.produitId, (deltas.get(m.produitId) ?? 0) + d);
        }
        const updates: Array<{ ref: ReturnType<typeof doc>; newStock: number }> = [];
        for (const [produitId, d] of deltas.entries()) {
          const pRef = subDoc('produits', produitId);
          const pSnap = await tx.get(pRef);
          if (pSnap.exists()) {
            updates.push({
              ref: pRef,
              newStock: Math.max(0, nonNeg(pSnap.data().stock) + d),
            });
          }
        }
        for (const u of updates) {
          tx.update(u.ref, { stock: u.newStock, updatedAt: serverTimestamp() });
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
  const path = `shops/${SHOP_ID}/depenses/${safeId(depense.id)}`;
  try {
    await setDoc(subDoc('depenses', depense.id), sanitizeDepense(depense));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsSupprimerDepense(id: string): Promise<void> {
  const path = `shops/${SHOP_ID}/depenses/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('depenses', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterApportCaisse(apport: ApportCaisse): Promise<void> {
  const path = `shops/${SHOP_ID}/apportsCaisse/${safeId(apport.id)}`;
  try {
    await setDoc(subDoc('apportsCaisse', apport.id), sanitizeApport(apport));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsSupprimerApportCaisse(id: string): Promise<void> {
  const path = `shops/${SHOP_ID}/apportsCaisse/${safeId(id)}`;
  try {
    await deleteDoc(subDoc('apportsCaisse', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fsAjouterUtilisateur(utilisateur: Utilisateur): Promise<void> {
  const path = `shops/${SHOP_ID}/utilisateurs/${safeId(utilisateur.id)}`;
  try {
    await setDoc(subDoc('utilisateurs', utilisateur.id), sanitizeUtilisateur(utilisateur));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fsModifierUtilisateur(utilisateur: Utilisateur): Promise<void> {
  const path = `shops/${SHOP_ID}/utilisateurs/${safeId(utilisateur.id)}`;
  try {
    await setDoc(subDoc('utilisateurs', utilisateur.id), sanitizeUtilisateur(utilisateur));
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fsSupprimerUtilisateur(id: string): Promise<void> {
  const path = `shops/${SHOP_ID}/utilisateurs/${safeId(id)}`;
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
  const path = `shops/${SHOP_ID}/meta/parametres`;
  try {
    await setDoc(
      doc(db, 'shops', SHOP_ID, 'meta', 'parametres'),
      sanitizeParametresPublics(parametres)
    );
    if (isShopAdmin && parametres.codeMaitreAdmin?.trim()) {
      await setDoc(doc(db, 'shops', SHOP_ID, 'secrets', 'adminConfig'), {
        shopId: SHOP_ID,
        codeMaitreAdmin: trunc(parametres.codeMaitreAdmin.trim(), 64),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fsChangerTheme(theme: ThemeApparence): Promise<void> {
  const path = `shops/${SHOP_ID}/meta/parametres`;
  try {
    await updateDoc(doc(db, 'shops', SHOP_ID, 'meta', 'parametres'), {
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
  addedByUid: string
): Promise<void> {
  const emailPropre = email.trim().toLowerCase();
  const emailHash = await hashEmailId(emailPropre);
  const path = `shops/${SHOP_ID}/authorizedEmails/${emailHash}`;
  const emailRef = doc(db, 'shops', SHOP_ID, 'authorizedEmails', emailHash);
  try {
    const snap = await getDoc(emailRef);
    if (snap.exists()) {
      await updateDoc(emailRef, {
        nom: trunc(nom.trim() || emailPropre, 100),
        role,
      });
    } else {
      await setDoc(emailRef, {
        shopId: SHOP_ID,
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

export async function fsSupprimerEmailAutorise(emailHash: string): Promise<void> {
  const path = `shops/${SHOP_ID}/authorizedEmails/${safeId(emailHash)}`;
  try {
    await deleteDoc(doc(db, 'shops', SHOP_ID, 'authorizedEmails', safeId(emailHash)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
