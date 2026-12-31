import { EvenementVente, LigneVente, Produit, Vente } from '../types';

export interface PrixEffectifProduit {
  prix: number;
  prixNormal: number;
  estSpecial: boolean;
  ecart: number;
}

export interface StatsEvenement {
  nbVentes: number;
  nbArticles: number;
  caTotal: number;
  encaisse: number;
  beneficeEstime: number;
}

/**
 * Nettoie une table de prix spéciaux (uniquement clés valides et nombres >= 0).
 */
export function normaliserPrixSpeciaux(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const resultat: Record<string, number> = {};
  for (const [produitId, valeur] of Object.entries(raw as Record<string, unknown>)) {
    const idPropre = produitId.trim();
    if (!idPropre || idPropre.length > 128) continue;
    const prix = Number(valeur);
    if (!Number.isFinite(prix) || prix < 0) continue;
    resultat[idPropre] = Math.round(prix * 100) / 100;
  }
  return resultat;
}

/**
 * Retourne le prix de vente applicable pour un produit selon l'événement sélectionné.
 * Sans événement (ou sans prix redéfini pour ce produit), le prix normal du catalogue reste appliqué.
 */
export function obtenirPrixEffectifProduit(
  produit: Pick<Produit, 'id' | 'prixVente'>,
  evenement?: EvenementVente | null
): PrixEffectifProduit {
  const prixNormal = Math.max(0, Number(produit.prixVente) || 0);
  if (!evenement || !evenement.prixSpeciaux) {
    return { prix: prixNormal, prixNormal, estSpecial: false, ecart: 0 };
  }
  const specifique = evenement.prixSpeciaux[produit.id];
  if (typeof specifique !== 'number' || !Number.isFinite(specifique) || specifique < 0) {
    return { prix: prixNormal, prixNormal, estSpecial: false, ecart: 0 };
  }
  const prix = Math.round(specifique * 100) / 100;
  return {
    prix,
    prixNormal,
    estSpecial: prix !== prixNormal,
    ecart: Math.round((prix - prixNormal) * 100) / 100,
  };
}

/**
 * Recalcule les prix unitaires et sous-totaux d'un panier lorsqu'on change d'occasion
 * (passage de Vente normale vers un événement ou inversement).
 */
export function appliquerEvenementAuPanier(
  panier: LigneVente[],
  produits: Produit[],
  evenement?: EvenementVente | null
): LigneVente[] {
  if (panier.length === 0) return panier;
  const produitMap = new Map(produits.map((p) => [p.id, p]));
  return panier.map((ligne) => {
    const produit = produitMap.get(ligne.produitId);
    if (!produit) return ligne;
    const { prix } = obtenirPrixEffectifProduit(produit, evenement);
    return {
      ...ligne,
      prixUnitaire: prix,
      sousTotal: Math.round(ligne.quantite * prix * 100) / 100,
    };
  });
}

/**
 * Calcule les indicateurs de vente pour un événement donné à partir de l'historique des ventes.
 */
export function calculerStatsEvenement(evenementId: string, ventes: Vente[]): StatsEvenement {
  let nbVentes = 0;
  let nbArticles = 0;
  let caTotal = 0;
  let encaisse = 0;
  let coutTotal = 0;

  for (const v of ventes) {
    if (v.evenementId !== evenementId) continue;
    nbVentes += 1;
    caTotal += v.total;
    encaisse += v.estCredit ? Math.min(v.total, v.montantPaye ?? 0) : v.total;
    for (const l of v.lignes) {
      nbArticles += l.quantite;
      coutTotal += (l.prixAchatUnitaire ?? 0) * l.quantite;
    }
  }

  return {
    nbVentes,
    nbArticles,
    caTotal: Math.round(caTotal * 100) / 100,
    encaisse: Math.round(encaisse * 100) / 100,
    beneficeEstime: Math.round((caTotal - coutTotal) * 100) / 100,
  };
}

/**
 * Applique un ajustement groupé (ex: +500 FCFA ou +20%) aux prix spéciaux d'une catégorie ou de tous les produits.
 */
export function appliquerAjustementLotPrix(params: {
  produits: Produit[];
  prixActuels: Record<string, number>;
  mode: 'montant' | 'pourcent';
  valeur: number;
  categorieId?: string;
}): Record<string, number> {
  const { produits, prixActuels, mode, valeur, categorieId } = params;
  if (!Number.isFinite(valeur) || valeur === 0) return { ...prixActuels };

  const suivant: Record<string, number> = { ...prixActuels };
  for (const p of produits) {
    if (categorieId && categorieId !== 'toutes' && p.categorieId !== categorieId) {
      continue;
    }
    const base =
      typeof suivant[p.id] === 'number' && Number.isFinite(suivant[p.id])
        ? suivant[p.id]
        : p.prixVente;
    const calcule =
      mode === 'pourcent'
        ? Math.round(base * (1 + valeur / 100))
        : Math.round(base + valeur);
    const prixFinal = Math.max(0, calcule);
    if (prixFinal === p.prixVente) {
      delete suivant[p.id];
    } else {
      suivant[p.id] = prixFinal;
    }
  }
  return suivant;
}

/**
 * Valide le formulaire de création/modification d'un événement de vente privée/fête.
 */
export function validerEvenementForm(
  nom: string,
  description = ''
): { valide: boolean; erreur?: string; nomPropre: string; descriptionPropre: string } {
  const nomPropre = nom.trim();
  const descriptionPropre = description.trim();
  if (!nomPropre) {
    return {
      valide: false,
      erreur: "Veuillez saisir un nom pour cette vente privée ou fête (ex. Concert, Soirée VIP).",
      nomPropre,
      descriptionPropre,
    };
  }
  if (nomPropre.length > 120) {
    return {
      valide: false,
      erreur: 'Le nom ne doit pas dépasser 120 caractères.',
      nomPropre,
      descriptionPropre,
    };
  }
  if (descriptionPropre.length > 300) {
    return {
      valide: false,
      erreur: 'La description ne doit pas dépasser 300 caractères.',
      nomPropre,
      descriptionPropre,
    };
  }
  return { valide: true, nomPropre, descriptionPropre };
}

/**
 * Compte le nombre de produits dont le prix diffère du prix normal du catalogue.
 */
export function compterPrixModifies(
  evenement: Pick<EvenementVente, 'prixSpeciaux'>,
  produits: Produit[]
): number {
  let count = 0;
  for (const p of produits) {
    const spec = evenement.prixSpeciaux?.[p.id];
    if (typeof spec === 'number' && Number.isFinite(spec) && spec >= 0 && spec !== p.prixVente) {
      count += 1;
    }
  }
  return count;
}
