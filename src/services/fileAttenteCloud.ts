import {
  ApportCaisse,
  Categorie,
  Depense,
  EchangeVente,
  EvenementVente,
  MouvementStock,
  PaiementCredit,
  ParametresBoutique,
  Produit,
  ThemeApparence,
  Utilisateur,
  Vente,
} from '../types';
import {
  fsAjouterApportCaisse,
  fsAjouterCategorie,
  fsAjouterDepense,
  fsAjouterProduit,
  fsAjouterUtilisateur,
  fsChangerTheme,
  fsEffectuerEchangeVente,
  fsEnregistrerMouvementStock,
  fsEnregistrerMouvementsStockLot,
  fsEnregistrerPaiementCredit,
  fsModifierCategorie,
  fsModifierEcheanceCredit,
  fsModifierProduit,
  fsModifierUtilisateur,
  fsSauvegarderEvenement,
  fsSauvegarderParametres,
  fsSupprimerApportCaisse,
  fsSupprimerCategorie,
  fsSupprimerChiffreAffaires,
  fsSupprimerDepense,
  fsSupprimerEvenement,
  fsSupprimerProduit,
  fsSupprimerUtilisateur,
  fsSupprimerVente,
  fsValiderVente,
} from './firestoreSync';
import { getShopIdActif } from '../firebase';
import { cleStockagePourBoutique } from './boutique';

const CLE_FILE_ATTENTE = 'flash_shop_cloud_queue_v1';
const MAX_ELEMENTS_FILE = 500;

function cleFile(shopId?: string): string {
  return cleStockagePourBoutique(CLE_FILE_ATTENTE, shopId ?? getShopIdActif());
}

export type PayloadActionCloud =
  | { type: 'ajouter_produit'; produit: Produit }
  | { type: 'modifier_produit'; produit: Produit }
  | { type: 'supprimer_produit'; id: string }
  | { type: 'ajouter_categorie'; categorie: Categorie }
  | { type: 'modifier_categorie'; categorie: Categorie }
  | { type: 'supprimer_categorie'; id: string }
  | { type: 'valider_vente'; vente: Vente }
  | {
      type: 'effectuer_echange';
      venteMiseAJour: Vente;
      echange: EchangeVente;
      mouvements: MouvementStock[];
      deltaStockParProduit: Record<string, number>;
    }
  | { type: 'supprimer_vente'; id: string; mouvementsRetour: MouvementStock[] }
  | { type: 'supprimer_ca' }
  | { type: 'paiement_credit'; venteId: string; paiement: PaiementCredit }
  | { type: 'echeance_credit'; venteId: string; nouvelleDate?: string }
  | { type: 'mouvement_stock'; mouvement: MouvementStock }
  | { type: 'mouvements_stock_lot'; mouvements: MouvementStock[] }
  | { type: 'ajouter_depense'; depense: Depense }
  | { type: 'supprimer_depense'; id: string }
  | { type: 'ajouter_apport'; apport: ApportCaisse }
  | { type: 'supprimer_apport'; id: string }
  | { type: 'sauvegarder_evenement'; evenement: EvenementVente }
  | { type: 'supprimer_evenement'; id: string }
  | { type: 'ajouter_utilisateur'; utilisateur: Utilisateur }
  | { type: 'modifier_utilisateur'; utilisateur: Utilisateur }
  | { type: 'supprimer_utilisateur'; id: string }
  | { type: 'sauvegarder_parametres'; parametres: ParametresBoutique }
  | { type: 'changer_theme'; theme: ThemeApparence };

export interface ActionCloudEnAttente {
  id: string;
  creeLe: string;
  tentatives: number;
  derniereErreur?: string;
  payload: PayloadActionCloud;
}

export interface ResultatVidageFile {
  reussies: number;
  restantes: number;
  erreurReseau: boolean;
  erreursPermanentes: string[];
}

export type CollectionSync =
  | 'categories'
  | 'produits'
  | 'ventes'
  | 'mouvementsStock'
  | 'depenses'
  | 'apportsCaisse'
  | 'evenements'
  | 'parametres'
  | 'utilisateurs';

export function collectionPourAction(type: PayloadActionCloud['type']): CollectionSync {
  switch (type) {
    case 'ajouter_produit':
    case 'modifier_produit':
    case 'supprimer_produit':
      return 'produits';
    case 'ajouter_categorie':
    case 'modifier_categorie':
    case 'supprimer_categorie':
      return 'categories';
    case 'valider_vente':
    case 'effectuer_echange':
    case 'supprimer_vente':
    case 'supprimer_ca':
    case 'paiement_credit':
    case 'echeance_credit':
      return 'ventes';
    case 'mouvement_stock':
    case 'mouvements_stock_lot':
      return 'mouvementsStock';
    case 'ajouter_depense':
    case 'supprimer_depense':
      return 'depenses';
    case 'ajouter_apport':
    case 'supprimer_apport':
      return 'apportsCaisse';
    case 'sauvegarder_evenement':
    case 'supprimer_evenement':
      return 'evenements';
    case 'ajouter_utilisateur':
    case 'modifier_utilisateur':
    case 'supprimer_utilisateur':
      return 'utilisateurs';
    case 'sauvegarder_parametres':
    case 'changer_theme':
      return 'parametres';
  }
}

export function actionNecessiteAdmin(type: PayloadActionCloud['type']): boolean {
  return (
    type === 'modifier_produit' ||
    type === 'supprimer_produit' ||
    type === 'modifier_categorie' ||
    type === 'supprimer_categorie' ||
    type === 'ajouter_utilisateur' ||
    type === 'modifier_utilisateur' ||
    type === 'supprimer_utilisateur' ||
    type === 'sauvegarder_evenement' ||
    type === 'supprimer_evenement' ||
    type === 'sauvegarder_parametres'
  );
}

export function estErreurReseauTransitoire(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return true;
  }
  const brut = error instanceof Error ? error.message : String(error ?? '');
  const code = (error as { code?: string })?.code ?? '';
  const texte = `${code} ${brut}`.toLowerCase();

  if (
    texte.includes('permission-denied') ||
    texte.includes('missing or insufficient permissions') ||
    texte.includes('invalid-argument') ||
    texte.includes('resource-exhausted')
  ) {
    return false;
  }

  return (
    texte.includes('offline') ||
    texte.includes('unavailable') ||
    texte.includes('network') ||
    texte.includes('failed to fetch') ||
    texte.includes('deadline-exceeded') ||
    texte.includes('aborted') ||
    texte.includes('internal') ||
    texte.includes('disconnected') ||
    texte.includes('timeout')
  );
}

export function chargerFileAttenteCloud(shopId?: string): ActionCloudEnAttente[] {
  try {
    const brut = localStorage.getItem(cleFile(shopId));
    if (!brut) return [];
    const parsed = JSON.parse(brut);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ActionCloudEnAttente =>
        Boolean(item && typeof item.id === 'string' && item.payload && typeof item.payload.type === 'string')
    );
  } catch {
    return [];
  }
}

function sauvegarderFileAttenteCloud(file: ActionCloudEnAttente[], shopId?: string): void {
  const cle = cleFile(shopId);
  try {
    if (file.length === 0) {
      localStorage.removeItem(cle);
    } else {
      localStorage.setItem(cle, JSON.stringify(file.slice(-MAX_ELEMENTS_FILE)));
    }
  } catch {
    // Stockage saturé ou bloqué
  }
}

function creerIdAction(): string {
  return `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Ajoute une opération à la file persistante avec regroupement léger des préférences/thème
 * tout en conservant strictement l'ordre FIFO pour les ventes, stocks et écritures financières.
 */
export function enfilerActionCloud(
  payload: PayloadActionCloud,
  shopId?: string
): ActionCloudEnAttente[] {
  const cible = shopId ?? getShopIdActif();
  const file = chargerFileAttenteCloud(cible);

  if (payload.type === 'changer_theme') {
    const filtree = file.filter((a) => a.payload.type !== 'changer_theme');
    filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  if (payload.type === 'sauvegarder_parametres') {
    const filtree = file.filter((a) => a.payload.type !== 'sauvegarder_parametres');
    filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  if (payload.type === 'supprimer_produit') {
    // Évite d'envoyer un ajout/modification suivi aussitôt d'une suppression locale du même produit
    const filtree = file.filter(
      (a) =>
        !(
          (a.payload.type === 'ajouter_produit' || a.payload.type === 'modifier_produit') &&
          a.payload.produit.id === payload.id
        )
    );
    const avaitAjoutLocal = file.some(
      (a) => a.payload.type === 'ajouter_produit' && a.payload.produit.id === payload.id
    );
    if (!avaitAjoutLocal) {
      filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    }
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  if (payload.type === 'modifier_produit') {
    const idCible = payload.produit.id;
    let indexBloquant = -1;
    for (let i = file.length - 1; i >= 0; i--) {
      const p = file[i].payload;
      const toucheStock =
        (p.type === 'valider_vente' && p.vente.lignes.some((l) => l.produitId === idCible)) ||
        (p.type === 'effectuer_echange' && idCible in p.deltaStockParProduit) ||
        (p.type === 'supprimer_vente' &&
          p.mouvementsRetour.some((m) => m.produitId === idCible)) ||
        (p.type === 'mouvement_stock' && p.mouvement.produitId === idCible) ||
        (p.type === 'mouvements_stock_lot' && p.mouvements.some((m) => m.produitId === idCible));
      if (toucheStock) {
        indexBloquant = i;
        break;
      }
    }

    const idxAjout = file.findIndex(
      (a, idx) =>
        idx > indexBloquant &&
        a.payload.type === 'ajouter_produit' &&
        a.payload.produit.id === idCible
    );
    if (idxAjout >= 0) {
      const copie = [...file];
      copie[idxAjout] = {
        ...copie[idxAjout],
        payload: { type: 'ajouter_produit', produit: payload.produit },
      };
      sauvegarderFileAttenteCloud(copie, cible);
      return copie;
    }
    const idxModif = file.findIndex(
      (a, idx) =>
        idx > indexBloquant &&
        a.payload.type === 'modifier_produit' &&
        a.payload.produit.id === idCible
    );
    if (idxModif >= 0) {
      const copie = [...file];
      copie[idxModif] = { ...copie[idxModif], payload };
      sauvegarderFileAttenteCloud(copie, cible);
      return copie;
    }
  }

  if (payload.type === 'modifier_categorie') {
    const idxAjout = file.findIndex(
      (a) => a.payload.type === 'ajouter_categorie' && a.payload.categorie.id === payload.categorie.id
    );
    if (idxAjout >= 0) {
      const copie = [...file];
      copie[idxAjout] = {
        ...copie[idxAjout],
        payload: { type: 'ajouter_categorie', categorie: payload.categorie },
      };
      sauvegarderFileAttenteCloud(copie, cible);
      return copie;
    }
    const idxModif = file.findIndex(
      (a) => a.payload.type === 'modifier_categorie' && a.payload.categorie.id === payload.categorie.id
    );
    if (idxModif >= 0) {
      const copie = [...file];
      copie[idxModif] = { ...copie[idxModif], payload };
      sauvegarderFileAttenteCloud(copie, cible);
      return copie;
    }
  }

  if (payload.type === 'supprimer_categorie') {
    const avaitAjoutLocal = file.some(
      (a) => a.payload.type === 'ajouter_categorie' && a.payload.categorie.id === payload.id
    );
    const filtree = file.filter(
      (a) =>
        !(
          (a.payload.type === 'ajouter_categorie' || a.payload.type === 'modifier_categorie') &&
          a.payload.categorie.id === payload.id
        )
    );
    if (!avaitAjoutLocal) {
      filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    }
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  if (payload.type === 'sauvegarder_evenement') {
    const filtree = file.filter(
      (a) =>
        !(a.payload.type === 'sauvegarder_evenement' && a.payload.evenement.id === payload.evenement.id)
    );
    filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  if (payload.type === 'supprimer_evenement') {
    const filtree = file.filter(
      (a) => !(a.payload.type === 'sauvegarder_evenement' && a.payload.evenement.id === payload.id)
    );
    filtree.push({ id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload });
    sauvegarderFileAttenteCloud(filtree, cible);
    return filtree;
  }

  const suivante = [
    ...file,
    { id: creerIdAction(), creeLe: new Date().toISOString(), tentatives: 0, payload },
  ];
  sauvegarderFileAttenteCloud(suivante, cible);
  return suivante;
}

export function collectionsAvecActionsEnAttente(file?: ActionCloudEnAttente[]): Set<CollectionSync> {
  const liste = file ?? chargerFileAttenteCloud();
  const set = new Set<CollectionSync>();
  for (const item of liste) {
    const col = collectionPourAction(item.payload.type);
    set.add(col);
    // Une vente ou un mouvement de stock modifie aussi les quantités produits
    if (
      item.payload.type === 'valider_vente' ||
      item.payload.type === 'effectuer_echange' ||
      item.payload.type === 'supprimer_vente' ||
      item.payload.type === 'mouvement_stock' ||
      item.payload.type === 'mouvements_stock_lot'
    ) {
      set.add('produits');
    }
  }
  return set;
}

export async function executerPayloadCloud(
  payload: PayloadActionCloud,
  isShopAdmin: boolean
): Promise<void> {
  switch (payload.type) {
    case 'ajouter_produit':
      return fsAjouterProduit(payload.produit);
    case 'modifier_produit':
      return fsModifierProduit(payload.produit);
    case 'supprimer_produit':
      return fsSupprimerProduit(payload.id);
    case 'ajouter_categorie':
      return fsAjouterCategorie(payload.categorie);
    case 'modifier_categorie':
      return fsModifierCategorie(payload.categorie);
    case 'supprimer_categorie':
      return fsSupprimerCategorie(payload.id);
    case 'valider_vente':
      return fsValiderVente(payload.vente);
    case 'effectuer_echange':
      return fsEffectuerEchangeVente(
        payload.venteMiseAJour,
        payload.echange,
        payload.mouvements,
        payload.deltaStockParProduit
      );
    case 'supprimer_vente':
      return fsSupprimerVente(payload.id, payload.mouvementsRetour);
    case 'supprimer_ca':
      return fsSupprimerChiffreAffaires();
    case 'paiement_credit':
      return fsEnregistrerPaiementCredit(payload.venteId, payload.paiement);
    case 'echeance_credit':
      return fsModifierEcheanceCredit(payload.venteId, payload.nouvelleDate);
    case 'mouvement_stock':
      return fsEnregistrerMouvementStock(payload.mouvement);
    case 'mouvements_stock_lot':
      return fsEnregistrerMouvementsStockLot(payload.mouvements);
    case 'ajouter_depense':
      return fsAjouterDepense(payload.depense);
    case 'supprimer_depense':
      return fsSupprimerDepense(payload.id);
    case 'ajouter_apport':
      return fsAjouterApportCaisse(payload.apport);
    case 'supprimer_apport':
      return fsSupprimerApportCaisse(payload.id);
    case 'sauvegarder_evenement':
      return fsSauvegarderEvenement(payload.evenement);
    case 'supprimer_evenement':
      return fsSupprimerEvenement(payload.id);
    case 'ajouter_utilisateur':
      return fsAjouterUtilisateur(payload.utilisateur);
    case 'modifier_utilisateur':
      return fsModifierUtilisateur(payload.utilisateur);
    case 'supprimer_utilisateur':
      return fsSupprimerUtilisateur(payload.id);
    case 'sauvegarder_parametres':
      return fsSauvegarderParametres(payload.parametres, isShopAdmin);
    case 'changer_theme':
      return fsChangerTheme(payload.theme);
  }
}

let vidageEnCours = false;

/**
 * Rejoue séquentiellement toutes les actions en attente dès que le cloud est connecté et en ligne.
 * Utilise un verrou unique pour empêcher tout envoi concurrent ou doublon.
 */
export async function viderFileAttenteCloud(
  isShopAdmin: boolean,
  surProgression?: (restantes: number) => void,
  shopId?: string
): Promise<ResultatVidageFile> {
  const cible = shopId ?? getShopIdActif();
  if (vidageEnCours) {
    return {
      reussies: 0,
      restantes: chargerFileAttenteCloud(cible).length,
      erreurReseau: false,
      erreursPermanentes: [],
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      reussies: 0,
      restantes: chargerFileAttenteCloud(cible).length,
      erreurReseau: true,
      erreursPermanentes: [],
    };
  }

  vidageEnCours = true;
  let reussies = 0;
  let erreurReseau = false;
  const erreursPermanentes: string[] = [];

  try {
    let garde = 0;
    while (garde < MAX_ELEMENTS_FILE * 2) {
      if (getShopIdActif() !== cible) {
        break;
      }
      garde += 1;
      const file = chargerFileAttenteCloud(cible);
      const index = file.findIndex((item) => isShopAdmin || !actionNecessiteAdmin(item.payload.type));
      if (index === -1) break;

      const action = file[index];
      try {
        await executerPayloadCloud(action.payload, isShopAdmin);
        const miseAJour = chargerFileAttenteCloud(cible).filter((a) => a.id !== action.id);
        sauvegarderFileAttenteCloud(miseAJour, cible);
        reussies += 1;
        surProgression?.(miseAJour.length);
      } catch (err) {
        if (estErreurReseauTransitoire(err)) {
          const message = err instanceof Error ? err.message : 'Réseau indisponible';
          const tentatives = action.tentatives + 1;
          const modifiee = chargerFileAttenteCloud(cible).map((a) =>
            a.id === action.id ? { ...a, tentatives, derniereErreur: message } : a
          );
          sauvegarderFileAttenteCloud(modifiee, cible);
          erreurReseau = true;
          break;
        }

        // Erreur définitive (ex. permission refusée) : retire l'action pour ne pas bloquer le reste
        const message =
          err instanceof Error
            ? `Action "${action.payload.type}" refusée par le cloud.`
            : 'Action refusée par le cloud.';
        erreursPermanentes.push(message);
        const sansAction = chargerFileAttenteCloud(cible).filter((a) => a.id !== action.id);
        sauvegarderFileAttenteCloud(sansAction, cible);
        surProgression?.(sansAction.length);
      }
    }
  } finally {
    vidageEnCours = false;
  }

  return {
    reussies,
    restantes: chargerFileAttenteCloud(cible).length,
    erreurReseau,
    erreursPermanentes,
  };
}

export function purgerFileAttenteBoutique(shopId: string): void {
  try {
    localStorage.removeItem(cleFile(shopId));
  } catch {
    // Ignoré
  }
}
