import { MouvementStock, Produit } from '../types';

export interface StatsMagasin {
  nbProduits: number;
  nbAvecReserve: number;
  unitesMagasin: number;
  unitesBoutique: number;
  unitesTotal: number;
  valeurAchatMagasin: number;
  valeurVenteMagasin: number;
  valeurAchatBoutique: number;
  aReapprovisionner: number;
}

export interface DeltaStockProduit {
  deltaBoutique: number;
  deltaMagasin: number;
}

/**
 * Retourne le stock en réserve (magasin) d'un produit, toujours >= 0.
 */
export function getStockMagasin(produit: Pick<Produit, 'stockMagasin'>): number {
  const n = Number(produit.stockMagasin ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Retourne le stock cumulé (en boutique + en réserve magasin).
 */
export function getStockTotalProduit(produit: Pick<Produit, 'stock' | 'stockMagasin'>): number {
  const boutique = Number.isFinite(produit.stock) && produit.stock > 0 ? produit.stock : 0;
  return boutique + getStockMagasin(produit);
}

/**
 * Calcule les indicateurs globaux de l'onglet Magasin.
 */
export function calculerStatsMagasin(produits: Produit[]): StatsMagasin {
  let nbAvecReserve = 0;
  let unitesMagasin = 0;
  let unitesBoutique = 0;
  let valeurAchatMagasin = 0;
  let valeurVenteMagasin = 0;
  let valeurAchatBoutique = 0;
  let aReapprovisionner = 0;

  for (const p of produits) {
    const mag = getStockMagasin(p);
    const btq = Number.isFinite(p.stock) && p.stock > 0 ? p.stock : 0;
    const pa = Number.isFinite(p.prixAchat) && p.prixAchat > 0 ? p.prixAchat : 0;
    const pv = Number.isFinite(p.prixVente) && p.prixVente > 0 ? p.prixVente : 0;

    if (mag > 0) nbAvecReserve += 1;
    unitesMagasin += mag;
    unitesBoutique += btq;
    valeurAchatMagasin += mag * pa;
    valeurVenteMagasin += mag * pv;
    valeurAchatBoutique += btq * pa;
    if (btq <= p.seuil && mag > 0) {
      aReapprovisionner += 1;
    }
  }

  return {
    nbProduits: produits.length,
    nbAvecReserve,
    unitesMagasin,
    unitesBoutique,
    unitesTotal: unitesMagasin + unitesBoutique,
    valeurAchatMagasin,
    valeurVenteMagasin,
    valeurAchatBoutique,
    aReapprovisionner,
  };
}

/**
 * Applique un mouvement de stock (boutique, magasin ou transfert) sur un produit.
 */
export function appliquerMouvementSurProduit(produit: Produit, mouvement: MouvementStock): Produit {
  if (produit.id !== mouvement.produitId) return produit;
  const qte = Number.isFinite(mouvement.quantite) && mouvement.quantite > 0 ? mouvement.quantite : 0;
  if (qte <= 0) return produit;

  const boutique = Number.isFinite(produit.stock) && produit.stock > 0 ? produit.stock : 0;
  const magasin = getStockMagasin(produit);

  if (mouvement.type === 'transfert_boutique') {
    const deplace = Math.min(qte, magasin);
    return {
      ...produit,
      stock: boutique + deplace,
      stockMagasin: magasin - deplace,
    };
  }

  if (mouvement.type === 'transfert_magasin') {
    const deplace = Math.min(qte, boutique);
    return {
      ...produit,
      stock: boutique - deplace,
      stockMagasin: magasin + deplace,
    };
  }

  if (mouvement.emplacement === 'magasin') {
    const nouveauMagasin =
      mouvement.type === 'entree' ? magasin + qte : Math.max(0, magasin - qte);
    return { ...produit, stockMagasin: nouveauMagasin };
  }

  const nouveauBoutique =
    mouvement.type === 'entree' ? boutique + qte : Math.max(0, boutique - qte);
  return { ...produit, stock: nouveauBoutique };
}

/**
 * Calcule les deltas cumulés (boutique & magasin) par produit pour un lot de mouvements.
 */
export function calculerDeltasMouvements(
  mouvements: MouvementStock[]
): Map<string, DeltaStockProduit> {
  const deltas = new Map<string, DeltaStockProduit>();
  for (const m of mouvements) {
    const qte = Number.isFinite(m.quantite) && m.quantite > 0 ? m.quantite : 0;
    if (qte <= 0) continue;
    const actuel = deltas.get(m.produitId) ?? { deltaBoutique: 0, deltaMagasin: 0 };
    if (m.type === 'transfert_boutique') {
      actuel.deltaMagasin -= qte;
      actuel.deltaBoutique += qte;
    } else if (m.type === 'transfert_magasin') {
      actuel.deltaBoutique -= qte;
      actuel.deltaMagasin += qte;
    } else if (m.emplacement === 'magasin') {
      actuel.deltaMagasin += m.type === 'entree' ? qte : -qte;
    } else {
      actuel.deltaBoutique += m.type === 'entree' ? qte : -qte;
    }
    deltas.set(m.produitId, actuel);
  }
  return deltas;
}

/**
 * Valide un mouvement magasin ou un transfert entre magasin et boutique.
 */
export function validerMouvementMagasin(
  produit: Produit | undefined,
  type: MouvementStock['type'],
  quantite: number
): { valide: boolean; erreur?: string } {
  if (!produit) {
    return { valide: false, erreur: 'Veuillez sélectionner un produit.' };
  }
  if (!Number.isFinite(quantite) || quantite <= 0) {
    return { valide: false, erreur: 'La quantité doit être supérieure à 0.' };
  }
  const magasin = getStockMagasin(produit);
  const boutique = Number.isFinite(produit.stock) && produit.stock > 0 ? produit.stock : 0;

  if (type === 'sortie' && quantite > magasin) {
    return {
      valide: false,
      erreur: `Stock magasin insuffisant : ${magasin} unité(s) disponible(s).`,
    };
  }
  if (type === 'transfert_boutique' && quantite > magasin) {
    return {
      valide: false,
      erreur: `Impossible de transférer ${quantite} : seulement ${magasin} unité(s) au magasin.`,
    };
  }
  if (type === 'transfert_magasin' && quantite > boutique) {
    return {
      valide: false,
      erreur: `Impossible de retourner ${quantite} : seulement ${boutique} unité(s) en boutique.`,
    };
  }
  return { valide: true };
}

/**
 * Indique si un mouvement concerne le magasin ou un transfert.
 */
export function estMouvementMagasin(mouvement: MouvementStock): boolean {
  return (
    mouvement.emplacement === 'magasin' ||
    mouvement.type === 'transfert_boutique' ||
    mouvement.type === 'transfert_magasin'
  );
}
