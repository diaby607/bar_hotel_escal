import { ApportCaisse, Depense, ModePaiement, Produit, Vente } from '../types';
import { getStockMagasin } from './stockMagasin';

export type PeriodeStatsCa = 'tout' | 'mois' | 'semaine' | 'jour';

export interface ResumeModePaiement {
  mode: ModePaiement;
  montant: number;
  nbOperations: number;
}

export interface ResumeMensuelCa {
  mois: string; // YYYY-MM
  label: string;
  nbVentes: number;
  ca: number;
  encaisse: number;
  depenses: number;
  benefice: number;
}

export interface TopProduitCa {
  produitId: string;
  nomProduit: string;
  quantite: number;
  ca: number;
}

export interface StatsCompletesBoutique {
  nbVentesTotal: number;
  nbVentesAujourdhui: number;
  nbVentesMois: number;
  nbVentesCredit: number;
  caTotal: number;
  caAujourdhui: number;
  caSemaine: number;
  caMois: number;
  caAnnee: number;
  caEncaisse: number;
  creditsRestants: number;
  panierMoyen: number;
  margeBrute: number;
  depensesTotal: number;
  depensesMois: number;
  apportsTotal: number;
  beneficeNet: number;
  soldeCaisseEstime: number;
  valeurStockBoutiqueAchat: number;
  valeurStockBoutiqueVente: number;
  valeurStockMagasinAchat: number;
  valeurStockMagasinVente: number;
  parModePaiement: ResumeModePaiement[];
  parMois: ResumeMensuelCa[];
  topProduits: TopProduitCa[];
  dernieresVentes: Vente[];
}

const MODES: ModePaiement[] = ['Especes', 'Orange Money', 'Moov Money', 'Carte'];

function cleDateLocale(dateIso: string): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return dateIso.slice(0, 10);
  const annee = d.getFullYear();
  const mois = String(d.getMonth() + 1).padStart(2, '0');
  const jour = String(d.getDate()).padStart(2, '0');
  return `${annee}-${mois}-${jour}`;
}

function cleMoisLocale(dateIso: string): string {
  return cleDateLocale(dateIso).slice(0, 7);
}

function labelMois(cleMois: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(cleMois);
  if (!match) return cleMois;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  if (Number.isNaN(d.getTime())) return cleMois;
  return d.toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
}

function montantEncaisseVente(v: Vente): number {
  const total = Number.isFinite(v.total) && v.total > 0 ? v.total : 0;
  if (!v.estCredit) return total;
  const paye = Number.isFinite(v.montantPaye) && (v.montantPaye ?? 0) > 0 ? v.montantPaye ?? 0 : 0;
  return Math.min(total, paye);
}

function cleJourDepuisDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/**
 * Filtre les ventes selon une période (tout, mois en cours, 7 derniers jours, aujourd'hui).
 */
export function filtrerVentesParPeriode(
  ventes: Vente[],
  periode: PeriodeStatsCa,
  reference = new Date()
): Vente[] {
  if (periode === 'tout') return ventes;
  const aujourdhui = cleJourDepuisDate(reference);
  const mois = aujourdhui.slice(0, 7);
  const debutSemaineDate = new Date(reference);
  debutSemaineDate.setDate(debutSemaineDate.getDate() - 6);
  const debutSemaine = cleJourDepuisDate(debutSemaineDate);

  return ventes.filter((v) => {
    const cle = cleDateLocale(v.date);
    if (periode === 'jour') return cle === aujourdhui;
    if (periode === 'semaine') return cle >= debutSemaine && cle <= aujourdhui;
    return cle.slice(0, 7) === mois;
  });
}

/**
 * Filtre les dépenses selon la même période que les ventes.
 */
export function filtrerDepensesParPeriode(
  depenses: Depense[],
  periode: PeriodeStatsCa,
  reference = new Date()
): Depense[] {
  if (periode === 'tout') return depenses;
  const aujourdhui = cleJourDepuisDate(reference);
  const mois = aujourdhui.slice(0, 7);
  const debutSemaineDate = new Date(reference);
  debutSemaineDate.setDate(debutSemaineDate.getDate() - 6);
  const debutSemaine = cleJourDepuisDate(debutSemaineDate);

  return depenses.filter((d) => {
    const cle = cleDateLocale(d.date);
    if (periode === 'jour') return cle === aujourdhui;
    if (periode === 'semaine') return cle >= debutSemaine && cle <= aujourdhui;
    return cle.slice(0, 7) === mois;
  });
}

/**
 * Calcule le tableau financier complet d'une boutique à partir de ses ventes, dépenses, apports et stock.
 */
export function calculerStatsCompletesBoutique(
  ventes: Vente[],
  depenses: Depense[],
  produits: Produit[],
  apportsCaisse: ApportCaisse[] = [],
  reference = new Date()
): StatsCompletesBoutique {
  const aujourdhui = cleJourDepuisDate(reference);
  const moisActuel = aujourdhui.slice(0, 7);
  const anneeActuelle = aujourdhui.slice(0, 4);
  const debutSemaineDate = new Date(reference);
  debutSemaineDate.setDate(debutSemaineDate.getDate() - 6);
  const debutSemaine = cleJourDepuisDate(debutSemaineDate);

  let nbVentesAujourdhui = 0;
  let nbVentesMois = 0;
  let nbVentesCredit = 0;
  let caTotal = 0;
  let caAujourdhui = 0;
  let caSemaine = 0;
  let caMois = 0;
  let caAnnee = 0;
  let caEncaisse = 0;
  let creditsRestants = 0;
  let margeBrute = 0;

  const modesMap = new Map<ModePaiement, { montant: number; nbOperations: number }>();
  for (const mode of MODES) {
    modesMap.set(mode, { montant: 0, nbOperations: 0 });
  }

  const moisMap = new Map<
    string,
    { nbVentes: number; ca: number; encaisse: number; depenses: number; marge: number }
  >();
  const topMap = new Map<string, TopProduitCa>();

  for (const v of ventes) {
    const total = Number.isFinite(v.total) && v.total > 0 ? v.total : 0;
    const encaisse = montantEncaisseVente(v);
    const reste = Math.max(0, total - encaisse);
    const cleJour = cleDateLocale(v.date);
    const cleMois = cleJour.slice(0, 7);
    const cleAnnee = cleJour.slice(0, 4);

    caTotal += total;
    caEncaisse += encaisse;
    creditsRestants += reste;
    if (v.estCredit && reste > 0) nbVentesCredit += 1;

    if (cleJour === aujourdhui) {
      caAujourdhui += total;
      nbVentesAujourdhui += 1;
    }
    if (cleJour >= debutSemaine && cleJour <= aujourdhui) {
      caSemaine += total;
    }
    if (cleMois === moisActuel) {
      caMois += total;
      nbVentesMois += 1;
    }
    if (cleAnnee === anneeActuelle) {
      caAnnee += total;
    }

    let margeVente = 0;
    for (const ligne of v.lignes ?? []) {
      const qte = Number.isFinite(ligne.quantite) && ligne.quantite > 0 ? ligne.quantite : 0;
      const pv = Number.isFinite(ligne.prixUnitaire) ? ligne.prixUnitaire : 0;
      const pa = Number.isFinite(ligne.prixAchatUnitaire) ? ligne.prixAchatUnitaire : 0;
      const caLigne = Number.isFinite(ligne.sousTotal) && ligne.sousTotal >= 0 ? ligne.sousTotal : qte * pv;
      margeVente += (pv - pa) * qte;

      const existant = topMap.get(ligne.produitId) ?? {
        produitId: ligne.produitId,
        nomProduit: ligne.nomProduit,
        quantite: 0,
        ca: 0,
      };
      existant.quantite += qte;
      existant.ca += caLigne;
      topMap.set(ligne.produitId, existant);
    }
    const remise = Number.isFinite(v.remise) && (v.remise ?? 0) > 0 ? v.remise ?? 0 : 0;
    margeVente -= remise;
    margeBrute += margeVente;

    // Ventilation des encaissements par mode de paiement (inclut acompte, remboursements crédit et échanges)
    if (!v.estCredit) {
      const mode: ModePaiement = MODES.includes(v.modePaiement) ? v.modePaiement : 'Especes';
      const echanges = Array.isArray(v.echanges) ? v.echanges : [];
      if (echanges.length === 0) {
        const entry = modesMap.get(mode)!;
        entry.montant += encaisse;
        entry.nbOperations += 1;
      } else {
        const netEchanges = echanges.reduce(
          (acc, e) => acc + (Number.isFinite(Number(e.difference)) ? Number(e.difference) : 0),
          0
        );
        const montantBase = Math.max(0, encaisse - netEchanges);
        const entryBase = modesMap.get(mode)!;
        entryBase.montant += montantBase;
        entryBase.nbOperations += 1;
        for (const ech of echanges) {
          const diff = Number.isFinite(Number(ech.difference)) ? Number(ech.difference) : 0;
          if (diff === 0) continue;
          const modeEch: ModePaiement = MODES.includes(ech.modePaiement) ? ech.modePaiement : mode;
          const entryEch = modesMap.get(modeEch)!;
          entryEch.montant += diff;
          if (diff > 0) entryEch.nbOperations += 1;
        }
      }
    } else if (Array.isArray(v.paiementsCredit) && v.paiementsCredit.length > 0) {
      const totalRembourse = v.paiementsCredit.reduce(
        (acc, p) => acc + (Number.isFinite(p.montant) && p.montant > 0 ? p.montant : 0),
        0
      );
      const acompteInitial = Math.max(0, encaisse - totalRembourse);
      if (acompteInitial > 0) {
        const modeInit: ModePaiement = MODES.includes(v.modePaiement) ? v.modePaiement : 'Especes';
        const entryInit = modesMap.get(modeInit)!;
        entryInit.montant += acompteInitial;
        entryInit.nbOperations += 1;
      }
      for (const p of v.paiementsCredit) {
        const m: ModePaiement = MODES.includes(p.modePaiement) ? p.modePaiement : 'Especes';
        const montantP = Number.isFinite(p.montant) && p.montant > 0 ? p.montant : 0;
        if (montantP > 0) {
          const entry = modesMap.get(m)!;
          entry.montant += montantP;
          entry.nbOperations += 1;
        }
      }
    } else if (encaisse > 0) {
      const mode: ModePaiement = MODES.includes(v.modePaiement) ? v.modePaiement : 'Especes';
      const entry = modesMap.get(mode)!;
      entry.montant += encaisse;
      entry.nbOperations += 1;
    }

    const moisEntry = moisMap.get(cleMois) ?? {
      nbVentes: 0,
      ca: 0,
      encaisse: 0,
      depenses: 0,
      marge: 0,
    };
    moisEntry.nbVentes += 1;
    moisEntry.ca += total;
    moisEntry.encaisse += encaisse;
    moisEntry.marge += margeVente;
    moisMap.set(cleMois, moisEntry);
  }

  let depensesTotal = 0;
  let depensesMois = 0;
  for (const d of depenses) {
    const m = Number.isFinite(d.montant) && d.montant > 0 ? d.montant : 0;
    depensesTotal += m;
    const cleMois = cleMoisLocale(d.date);
    if (cleMois === moisActuel) depensesMois += m;
    const moisEntry = moisMap.get(cleMois) ?? {
      nbVentes: 0,
      ca: 0,
      encaisse: 0,
      depenses: 0,
      marge: 0,
    };
    moisEntry.depenses += m;
    moisMap.set(cleMois, moisEntry);
  }

  const apportsTotal = apportsCaisse.reduce(
    (acc, a) => acc + (Number.isFinite(a.montant) && a.montant > 0 ? a.montant : 0),
    0
  );

  let valeurStockBoutiqueAchat = 0;
  let valeurStockBoutiqueVente = 0;
  let valeurStockMagasinAchat = 0;
  let valeurStockMagasinVente = 0;
  for (const p of produits) {
    const btq = Number.isFinite(p.stock) && p.stock > 0 ? p.stock : 0;
    const mag = getStockMagasin(p);
    const pa = Number.isFinite(p.prixAchat) && p.prixAchat > 0 ? p.prixAchat : 0;
    const pv = Number.isFinite(p.prixVente) && p.prixVente > 0 ? p.prixVente : 0;
    valeurStockBoutiqueAchat += btq * pa;
    valeurStockBoutiqueVente += btq * pv;
    valeurStockMagasinAchat += mag * pa;
    valeurStockMagasinVente += mag * pv;
  }

  const parModePaiement: ResumeModePaiement[] = MODES.map((mode) => ({
    mode,
    montant: modesMap.get(mode)!.montant,
    nbOperations: modesMap.get(mode)!.nbOperations,
  }));

  const parMois: ResumeMensuelCa[] = Array.from(moisMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([mois, vals]) => ({
      mois,
      label: labelMois(mois),
      nbVentes: vals.nbVentes,
      ca: vals.ca,
      encaisse: vals.encaisse,
      depenses: vals.depenses,
      benefice: vals.marge - vals.depenses,
    }));

  const topProduits: TopProduitCa[] = Array.from(topMap.values())
    .sort((a, b) => b.ca - a.ca)
    .slice(0, 8);

  const dernieresVentes = [...ventes]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);

  return {
    nbVentesTotal: ventes.length,
    nbVentesAujourdhui,
    nbVentesMois,
    nbVentesCredit,
    caTotal,
    caAujourdhui,
    caSemaine,
    caMois,
    caAnnee,
    caEncaisse,
    creditsRestants,
    panierMoyen: ventes.length > 0 ? caTotal / ventes.length : 0,
    margeBrute,
    depensesTotal,
    depensesMois,
    apportsTotal,
    beneficeNet: margeBrute - depensesTotal,
    soldeCaisseEstime: caEncaisse + apportsTotal - depensesTotal,
    valeurStockBoutiqueAchat,
    valeurStockBoutiqueVente,
    valeurStockMagasinAchat,
    valeurStockMagasinVente,
    parModePaiement,
    parMois,
    topProduits,
    dernieresVentes,
  };
}
