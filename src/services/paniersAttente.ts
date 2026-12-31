import { LigneVente, ModePaiement } from '../types';
import { cleStockagePourBoutique, SHOP_ID_PRINCIPAL } from './boutique';

const CLE_PANIERS_ATTENTE = 'flash_shop_held_carts_v1';
export const MAX_PANIERS_ATTENTE = 15;

export interface PanierEnAttente {
  id: string;
  nom: string;
  lignes: LigneVente[];
  clientNom: string;
  clientTelephone: string;
  modeRemise: 'montant' | 'pourcent';
  remiseInput: string;
  estCredit: boolean;
  acompteInput: string;
  dateEcheanceCredit: string;
  modePaiement: ModePaiement;
  evenementId: string | null;
  dateMiseEnAttente: string;
}

export function chargerPaniersEnAttente(shopId = SHOP_ID_PRINCIPAL): PanierEnAttente[] {
  try {
    const brut = localStorage.getItem(cleStockagePourBoutique(CLE_PANIERS_ATTENTE, shopId));
    if (!brut) return [];
    const parsed = JSON.parse(brut);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PanierEnAttente =>
        Boolean(item && typeof item.id === 'string' && Array.isArray(item.lignes) && item.lignes.length > 0)
    );
  } catch {
    return [];
  }
}

export function sauvegarderPaniersEnAttente(
  paniers: PanierEnAttente[],
  shopId = SHOP_ID_PRINCIPAL
): void {
  const cle = cleStockagePourBoutique(CLE_PANIERS_ATTENTE, shopId);
  try {
    if (paniers.length === 0) {
      localStorage.removeItem(cle);
    } else {
      localStorage.setItem(cle, JSON.stringify(paniers.slice(0, MAX_PANIERS_ATTENTE)));
    }
  } catch {
    // Stockage indisponible ou saturé
  }
}

export function genererNomPanierAttente(
  clientNom: string,
  paniersExistants: PanierEnAttente[]
): string {
  const propre = clientNom.trim();
  if (propre) return propre.slice(0, 40);
  const numerosPris = new Set(
    paniersExistants
      .map((p) => /^Client\s+(\d+)$/i.exec(p.nom.trim())?.[1])
      .filter((n): n is string => Boolean(n))
      .map((n) => Number(n))
  );
  let i = 1;
  while (numerosPris.has(i)) i += 1;
  return `Client ${i}`;
}

export function ajouterPanierEnAttente(
  paniers: PanierEnAttente[],
  donnees: Omit<PanierEnAttente, 'id' | 'nom' | 'dateMiseEnAttente'> & { nom?: string },
  options?: { id?: string; maintenant?: string }
): { paniers: PanierEnAttente[]; cree: PanierEnAttente } | { erreur: string } {
  if (!donnees.lignes || donnees.lignes.length === 0) {
    return { erreur: 'Le panier est vide.' };
  }
  if (paniers.length >= MAX_PANIERS_ATTENTE) {
    return {
      erreur: `Maximum ${MAX_PANIERS_ATTENTE} paniers en attente atteint. Reprenez ou supprimez un panier.`,
    };
  }
  const id = options?.id ?? `pan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nom = donnees.nom?.trim() || genererNomPanierAttente(donnees.clientNom, paniers);
  const cree: PanierEnAttente = {
    ...donnees,
    id,
    nom: nom.slice(0, 40),
    dateMiseEnAttente: options?.maintenant ?? new Date().toISOString(),
  };
  return {
    paniers: [cree, ...paniers],
    cree,
  };
}

export function reprendrePanierEnAttente(
  paniers: PanierEnAttente[],
  id: string
): { panierRepris: PanierEnAttente | null; restants: PanierEnAttente[] } {
  const cible = paniers.find((p) => p.id === id) ?? null;
  if (!cible) return { panierRepris: null, restants: paniers };
  return {
    panierRepris: cible,
    restants: paniers.filter((p) => p.id !== id),
  };
}

export function supprimerPanierEnAttente(
  paniers: PanierEnAttente[],
  id: string
): PanierEnAttente[] {
  return paniers.filter((p) => p.id !== id);
}

export function calculerResumePanierAttente(panier: Pick<PanierEnAttente, 'lignes' | 'modeRemise' | 'remiseInput'>): {
  nbArticles: number;
  totalNet: number;
} {
  const nbArticles = panier.lignes.reduce((acc, l) => acc + l.quantite, 0);
  const brut = panier.lignes.reduce((acc, l) => acc + l.sousTotal, 0);
  const valeurRemise = Math.max(0, Number(panier.remiseInput) || 0);
  const remise =
    panier.modeRemise === 'pourcent'
      ? Math.round((brut * Math.min(100, valeurRemise)) / 100)
      : Math.min(brut, Math.round(valeurRemise));
  return {
    nbArticles,
    totalNet: Math.max(0, brut - remise),
  };
}
