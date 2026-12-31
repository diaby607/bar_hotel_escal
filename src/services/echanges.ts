import {
  EchangeVente,
  LigneVente,
  ModePaiement,
  MouvementStock,
  Produit,
  Vente,
} from '../types';

export interface ParametresEchange {
  vente: Vente;
  produits: Produit[];
  /** Quantité retournée par produitId à partir des lignes actuelles du reçu. */
  retoursParProduit: Record<string, number>;
  /** Nouveaux articles choisis en remplacement. */
  nouvellesLignes: LigneVente[];
  modePaiement: ModePaiement;
  motif?: string;
  vendeur?: string;
  /** Optionnel : si une vente à crédit reçoit un supplément, indique s'il est payé immédiatement. */
  supplementPayeImmediatement?: boolean;
  maintenant?: string;
  idEchange?: string;
  genererIdMvt?: (suffixe: string) => string;
}

export interface ApercuEchange {
  lignesRetournees: LigneVente[];
  lignesNouvelles: LigneVente[];
  totalRetour: number;
  totalNouveau: number;
  /** Positif = supplément à payer, négatif = montant à rembourser, 0 = échange équivalent. */
  difference: number;
  nouvellesLignesVente: LigneVente[];
  nouveauSousTotalBrut: number;
  nouvelleRemise: number;
  nouveauTotal: number;
  nouveauMontantPaye?: number;
  montantRemboursementReel: number;
  deltaStockParProduit: Record<string, number>;
  erreur?: string;
}

export interface ResultatEchange {
  venteMiseAJour: Vente;
  echange: EchangeVente;
  mouvements: MouvementStock[];
  deltaStockParProduit: Record<string, number>;
}

/**
 * Calcule le facteur de remise net d'une vente (1 s'il n'y a aucune remise).
 */
export function calculerRatioRemise(vente: Vente): number {
  const brut =
    typeof vente.sousTotalBrut === 'number' && vente.sousTotalBrut > 0
      ? vente.sousTotalBrut
      : vente.lignes.reduce((acc, l) => acc + l.sousTotal, 0);
  if (brut <= 0) return 1;
  const ratio = vente.total / brut;
  if (!Number.isFinite(ratio) || ratio < 0) return 1;
  return Math.min(1, ratio);
}

/**
 * Fusionne proprement les lignes de vente ayant le même produitId et le même prix unitaire.
 */
function fusionnerLignesVente(lignes: LigneVente[]): LigneVente[] {
  const map = new Map<string, LigneVente>();
  for (const ligne of lignes) {
    if (!Number.isFinite(ligne.quantite) || ligne.quantite <= 0) continue;
    const cle = `${ligne.produitId}::${ligne.prixUnitaire}`;
    const existant = map.get(cle);
    if (existant) {
      const quantite = existant.quantite + ligne.quantite;
      map.set(cle, {
        ...existant,
        quantite,
        sousTotal: quantite * existant.prixUnitaire,
      });
    } else {
      map.set(cle, {
        ...ligne,
        sousTotal: ligne.quantite * ligne.prixUnitaire,
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Agrège les lignes retournées et nouvelles pour vérifier le stock net et calculer
 * l'impact exact sur le total, la remise, la trésorerie et le stock.
 */
export function calculerApercuEchange(
  params: Pick<
    ParametresEchange,
    'vente' | 'produits' | 'retoursParProduit' | 'nouvellesLignes' | 'supplementPayeImmediatement'
  >
): ApercuEchange {
  const { vente, produits, retoursParProduit, nouvellesLignes, supplementPayeImmediatement = true } =
    params;

  const lignesRetournees: LigneVente[] = [];
  const lignesRestantes: LigneVente[] = [];
  let totalRetourBrut = 0;
  let erreur: string | undefined;

  // Regroupe les quantités demandées en retour par produitId
  const retoursRestants = new Map<string, number>();
  for (const [produitId, rawQte] of Object.entries(retoursParProduit)) {
    const qte = Math.floor(Number(rawQte) || 0);
    if (qte > 0) retoursRestants.set(produitId, qte);
  }

  for (const ligne of vente.lignes) {
    const demande = retoursRestants.get(ligne.produitId) ?? 0;
    if (demande <= 0) {
      lignesRestantes.push({ ...ligne });
      continue;
    }

    const qteRetour = Math.min(ligne.quantite, demande);
    retoursRestants.set(ligne.produitId, demande - qteRetour);

    if (qteRetour > 0) {
      const sousTotalRetour = qteRetour * ligne.prixUnitaire;
      totalRetourBrut += sousTotalRetour;
      lignesRetournees.push({
        ...ligne,
        quantite: qteRetour,
        sousTotal: sousTotalRetour,
      });
    }

    const qteGarde = ligne.quantite - qteRetour;
    if (qteGarde > 0) {
      lignesRestantes.push({
        ...ligne,
        quantite: qteGarde,
        sousTotal: qteGarde * ligne.prixUnitaire,
      });
    }
  }

  // Vérifie qu'aucune quantité retournée ne dépasse ce que contient réellement le reçu
  for (const [, surplus] of retoursRestants.entries()) {
    if (surplus > 0) {
      erreur = 'La quantité à retourner dépasse celle présente sur ce reçu.';
      break;
    }
  }

  const nouvellesPropres = fusionnerLignesVente(
    nouvellesLignes.filter((l) => Number.isFinite(l.quantite) && l.quantite > 0)
  );

  if (!erreur && lignesRetournees.length === 0) {
    erreur = 'Sélectionnez au moins un article du reçu à retourner.';
  }
  if (!erreur && nouvellesPropres.length === 0) {
    erreur = 'Ajoutez au moins un article de remplacement.';
  }

  const ratioRemise = calculerRatioRemise(vente);
  const totalRetour = Math.round(totalRetourBrut * ratioRemise);
  const totalNouveau = Math.round(nouvellesPropres.reduce((acc, l) => acc + l.sousTotal, 0));
  const difference = totalNouveau - totalRetour;

  // Deltas de stock : +qte pour les articles retournés, -qte pour les articles remis au client
  const deltaStockParProduit: Record<string, number> = {};
  for (const l of lignesRetournees) {
    deltaStockParProduit[l.produitId] = (deltaStockParProduit[l.produitId] ?? 0) + l.quantite;
  }
  for (const l of nouvellesPropres) {
    deltaStockParProduit[l.produitId] = (deltaStockParProduit[l.produitId] ?? 0) - l.quantite;
  }

  // Vérification du stock disponible net pour chaque produit sortant
  if (!erreur) {
    const produitsMap = new Map(produits.map((p) => [p.id, p]));
    for (const [produitId, delta] of Object.entries(deltaStockParProduit)) {
      if (delta >= 0) continue;
      const produit = produitsMap.get(produitId);
      if (!produit) continue;
      if (produit.stock + delta < 0) {
        erreur = `Stock insuffisant pour « ${produit.nom} » (disponible : ${produit.stock}).`;
        break;
      }
    }
  }

  const nouvellesLignesVente = fusionnerLignesVente([...lignesRestantes, ...nouvellesPropres]);
  const nouveauSousTotalBrut = Math.round(
    nouvellesLignesVente.reduce((acc, l) => acc + l.sousTotal, 0)
  );
  const nouveauTotal = Math.max(0, Math.round(vente.total + difference));
  const nouvelleRemise = Math.max(0, nouveauSousTotalBrut - nouveauTotal);

  let nouveauMontantPaye: number | undefined = vente.montantPaye;
  let montantRemboursementReel = 0;

  if (vente.estCredit) {
    const payeActuel = Math.max(0, Math.min(vente.total, vente.montantPaye ?? 0));
    if (difference > 0) {
      nouveauMontantPaye = supplementPayeImmediatement
        ? Math.min(nouveauTotal, payeActuel + difference)
        : payeActuel;
    } else if (difference < 0) {
      // Sur une vente à crédit, le surplus réduit d'abord la dette avant tout remboursement cash
      montantRemboursementReel = Math.max(0, payeActuel - nouveauTotal);
      nouveauMontantPaye = Math.min(payeActuel, nouveauTotal);
    } else {
      nouveauMontantPaye = payeActuel;
    }
  } else if (difference < 0) {
    montantRemboursementReel = Math.abs(difference);
  }

  return {
    lignesRetournees,
    lignesNouvelles: nouvellesPropres,
    totalRetour,
    totalNouveau,
    difference,
    nouvellesLignesVente,
    nouveauSousTotalBrut,
    nouvelleRemise,
    nouveauTotal,
    nouveauMontantPaye,
    montantRemboursementReel,
    deltaStockParProduit,
    erreur,
  };
}

/**
 * Construit le résultat complet d'un échange (vente mise à jour, trace d'audit et mouvements de stock).
 */
export function executerEchangeVente(params: ParametresEchange): ResultatEchange | { erreur: string } {
  const apercu = calculerApercuEchange(params);
  if (apercu.erreur) {
    return { erreur: apercu.erreur };
  }

  const maintenant = params.maintenant ?? new Date().toISOString();
  const idEchange =
    params.idEchange ?? `ech_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const mkMvtId =
    params.genererIdMvt ??
    ((suffixe: string) => `mvt_${Date.now()}_${suffixe}_${Math.random().toString(36).slice(2, 6)}`);

  const echange: EchangeVente = {
    id: idEchange,
    date: maintenant,
    modePaiement: params.modePaiement,
    lignesRetournees: apercu.lignesRetournees,
    lignesNouvelles: apercu.lignesNouvelles,
    totalRetour: apercu.totalRetour,
    totalNouveau: apercu.totalNouveau,
    difference: apercu.difference,
  };
  if (params.motif?.trim()) {
    echange.motif = params.motif.trim().slice(0, 200);
  }
  if (params.vendeur?.trim()) {
    echange.vendeur = params.vendeur.trim().slice(0, 100);
  }

  const venteMiseAJour: Vente = {
    ...params.vente,
    lignes: apercu.nouvellesLignesVente,
    sousTotalBrut: apercu.nouvelleRemise > 0 ? apercu.nouveauSousTotalBrut : apercu.nouveauTotal,
    remise: apercu.nouvelleRemise,
    total: apercu.nouveauTotal,
    echanges: [...(params.vente.echanges ?? []), echange],
  };

  if (params.vente.estCredit) {
    venteMiseAJour.montantPaye = apercu.nouveauMontantPaye;
  }

  const mouvements: MouvementStock[] = [];
  apercu.lignesRetournees.forEach((l, i) => {
    mouvements.push({
      id: mkMvtId(`ret_${i}`),
      produitId: l.produitId,
      nomProduit: l.nomProduit,
      type: 'entree',
      emplacement: 'boutique',
      quantite: l.quantite,
      motif: `Échange reçu ${params.vente.numeroFacture} (retour)`,
      date: maintenant,
    });
  });
  apercu.lignesNouvelles.forEach((l, i) => {
    mouvements.push({
      id: mkMvtId(`nouv_${i}`),
      produitId: l.produitId,
      nomProduit: l.nomProduit,
      type: 'sortie',
      emplacement: 'boutique',
      quantite: l.quantite,
      motif: `Échange reçu ${params.vente.numeroFacture} (remplacement)`,
      date: maintenant,
    });
  });

  return {
    venteMiseAJour,
    echange,
    mouvements,
    deltaStockParProduit: apercu.deltaStockParProduit,
  };
}
