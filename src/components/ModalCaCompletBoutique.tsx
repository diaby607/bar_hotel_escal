import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Download,
  RefreshCw,
  Store,
  Warehouse,
  X,
} from 'lucide-react';
import {
  DonneesFinancieresBoutique,
  fsChargerDonneesFinancieresBoutique,
} from '../services/firestoreSync';
import {
  PeriodeStatsCa,
  calculerStatsCompletesBoutique,
  filtrerDepensesParPeriode,
  filtrerVentesParPeriode,
} from '../services/statsBoutique';
import { InfosBoutique } from '../types';
import { formatDateHeure, formatNombre, formatPrix } from '../utils/format';

interface ModalCaCompletBoutiqueProps {
  ouvert: boolean;
  boutique: InfosBoutique | null;
  onFermer: () => void;
}

const PERIODES: Array<{ id: PeriodeStatsCa; label: string }> = [
  { id: 'tout', label: 'Tout' },
  { id: 'mois', label: 'Ce mois' },
  { id: 'semaine', label: '7 jours' },
  { id: 'jour', label: "Aujourd'hui" },
];

function echapperCsv(valeur: string | number): string {
  const s = String(valeur ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

export default function ModalCaCompletBoutique({
  ouvert,
  boutique,
  onFermer,
}: ModalCaCompletBoutiqueProps) {
  const [donnees, setDonnees] = useState<DonneesFinancieresBoutique | null>(null);
  const [chargement, setChargement] = useState(false);
  const [erreur, setErreur] = useState('');
  const [periode, setPeriode] = useState<PeriodeStatsCa>('tout');

  const charger = useCallback(async (shopId: string) => {
    setChargement(true);
    setErreur('');
    try {
      const res = await fsChargerDonneesFinancieresBoutique(shopId);
      setDonnees(res);
    } catch (err) {
      setErreur(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les données financières de cette boutique.'
      );
      setDonnees(null);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    if (!ouvert || !boutique) {
      setDonnees(null);
      setErreur('');
      setPeriode('tout');
      return;
    }
    void charger(boutique.shopId);
  }, [ouvert, boutique, charger]);

  const devise = donnees?.devise || 'FCFA';

  const ventesFiltrees = useMemo(() => {
    if (!donnees) return [];
    return filtrerVentesParPeriode(donnees.ventes, periode);
  }, [donnees, periode]);

  const depensesFiltrees = useMemo(() => {
    if (!donnees) return [];
    return filtrerDepensesParPeriode(donnees.depenses, periode);
  }, [donnees, periode]);

  const statsGlobales = useMemo(() => {
    if (!donnees) return null;
    return calculerStatsCompletesBoutique(
      donnees.ventes,
      donnees.depenses,
      donnees.produits,
      donnees.apportsCaisse
    );
  }, [donnees]);

  const statsPeriode = useMemo(() => {
    if (!donnees) return null;
    return calculerStatsCompletesBoutique(
      ventesFiltrees,
      depensesFiltrees,
      donnees.produits,
      periode === 'tout' ? donnees.apportsCaisse : []
    );
  }, [donnees, ventesFiltrees, depensesFiltrees, periode]);

  const totalEncaisseModes = useMemo(() => {
    if (!statsPeriode) return 0;
    return statsPeriode.parModePaiement.reduce((acc, m) => acc + m.montant, 0);
  }, [statsPeriode]);

  const exporterCsv = () => {
    if (!boutique || !donnees || ventesFiltrees.length === 0) return;
    const entete = [
      'Facture',
      'Date',
      'Client',
      'Mode de paiement',
      'Statut',
      'Sous-total brut',
      'Remise',
      'Total',
      'Encaissé',
      'Reste à payer',
      'Vendeur',
    ].join(';');

    const lignes = [...ventesFiltrees]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((v) => {
        const encaisse = v.estCredit ? Math.min(v.total, Math.max(0, v.montantPaye ?? 0)) : v.total;
        const reste = Math.max(0, v.total - encaisse);
        const statut = v.estCredit && reste > 0 ? 'Crédit' : 'Payé';
        return [
          echapperCsv(v.numeroFacture || v.id),
          echapperCsv(formatDateHeure(v.date)),
          echapperCsv(v.clientNom || 'Client de passage'),
          echapperCsv(v.modePaiement),
          echapperCsv(statut),
          echapperCsv(v.sousTotalBrut ?? v.total),
          echapperCsv(v.remise ?? 0),
          echapperCsv(v.total),
          echapperCsv(encaisse),
          echapperCsv(reste),
          echapperCsv(v.vendeur ?? ''),
        ].join(';');
      });

    const contenu = `\uFEFF${[entete, ...lignes].join('\r\n')}`;
    const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ca-${boutique.shopId}-${periode}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!ouvert || !boutique) return null;

  const labelPeriode = PERIODES.find((p) => p.id === periode)?.label ?? 'Tout';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-sm sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="titre-modal-ca-complet"
        className="flex max-h-[94dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* En-tête */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0A3072]/10 text-[#0A3072] dark:bg-blue-900/40 dark:text-blue-300">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="titre-modal-ca-complet"
                className="truncate text-base font-bold text-slate-900 dark:text-slate-100"
              >
                CA complet — {boutique.name}
              </h3>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                Identifiant : <span className="font-mono">{boutique.shopId}</span> · Devise : {devise}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={exporterCsv}
              disabled={chargement || !donnees || ventesFiltrees.length === 0}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void charger(boutique.shopId)}
              disabled={chargement}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              title="Actualiser"
              aria-label="Actualiser le chiffre d'affaires"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${chargement ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onFermer}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              aria-label="Fermer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Barre de filtres période */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {PERIODES.map((p) => {
              const actif = periode === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriode(p.id)}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    actif
                      ? 'bg-[#0A3072] text-white dark:bg-blue-700'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          {statsPeriode && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {formatNombre(statsPeriode.nbVentesTotal)} vente(s) ·{' '}
              {formatNombre(statsPeriode.nbVentesCredit)} crédit(s) ouvert(s)
            </span>
          )}
        </div>

        {/* Contenu défilable */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {chargement && !donnees ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
              <RefreshCw className="h-5 w-5 animate-spin text-[#0A3072] dark:text-blue-400" />
              Chargement des données financières...
            </div>
          ) : erreur ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <p className="font-semibold">Erreur de chargement</p>
              <p className="mt-1">{erreur}</p>
            </div>
          ) : !donnees || !statsPeriode || !statsGlobales ? (
            <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Aucune donnée disponible pour cette boutique.
            </div>
          ) : (
            <>
              {donnees.limiteVentesAtteinte && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Cette boutique dépasse 500 ventes enregistrées. Les totaux ci-dessous sont
                    calculés sur les 500 ventes récupérées (limite de lecture cloud pour préserver
                    le quota).
                  </span>
                </div>
              )}

              {/* 4 KPI principaux */}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/50">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    CA ({labelPeriode})
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {formatPrix(statsPeriode.caTotal, devise)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Marge brute : {formatPrix(statsPeriode.margeBrute, devise)}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                    CA encaissé
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-emerald-800 dark:text-emerald-200">
                    {formatPrix(statsPeriode.caEncaisse, devise)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                    {statsPeriode.caTotal > 0
                      ? `${Math.round((statsPeriode.caEncaisse / statsPeriode.caTotal) * 100)} % recouvré`
                      : '0 % recouvré'}
                  </p>
                </div>

                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 dark:border-blue-900/60 dark:bg-blue-950/30">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0A3072] dark:text-blue-300">
                    Bénéfice net estimé
                  </p>
                  <p
                    className={`mt-1 text-lg font-extrabold ${
                      statsPeriode.beneficeNet >= 0
                        ? 'text-[#0A3072] dark:text-blue-200'
                        : 'text-red-700 dark:text-red-300'
                    }`}
                  >
                    {formatPrix(statsPeriode.beneficeNet, devise)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Marge brute − dépenses
                  </p>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                    Crédits restants
                  </p>
                  <p className="mt-1 text-lg font-extrabold text-amber-900 dark:text-amber-200">
                    {formatPrix(statsPeriode.creditsRestants, devise)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-300/80">
                    {formatNombre(statsPeriode.nbVentesCredit)} vente(s) non soldée(s)
                  </p>
                </div>
              </div>

              {/* 4 KPI secondaires */}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Aujourd&apos;hui
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatPrix(statsGlobales.caAujourdhui, devise)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatNombre(statsGlobales.nbVentesAujourdhui)} vente(s)
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Ce mois
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatPrix(statsGlobales.caMois, devise)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatNombre(statsGlobales.nbVentesMois)} vente(s)
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Dépenses ({labelPeriode})
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-red-700 dark:text-red-300">
                    {formatPrix(statsPeriode.depensesTotal, devise)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Caisse estimée : {formatPrix(statsGlobales.soldeCaisseEstime, devise)}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Panier moyen ({labelPeriode})
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {formatPrix(statsPeriode.panierMoyen, devise)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    CA année : {formatPrix(statsGlobales.caAnnee, devise)}
                  </p>
                </div>
              </div>

              {/* Valorisation stock boutique vs magasin */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <Store className="h-4 w-4 text-[#0A3072] dark:text-blue-400" />
                    Stock boutique (vente immédiate)
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Valeur achat</p>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {formatPrix(statsGlobales.valeurStockBoutiqueAchat, devise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Valeur vente</p>
                      <p className="font-bold text-emerald-700 dark:text-emerald-300">
                        {formatPrix(statsGlobales.valeurStockBoutiqueVente, devise)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <Warehouse className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    Stock magasin (réserve)
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Valeur achat</p>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {formatPrix(statsGlobales.valeurStockMagasinAchat, devise)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Valeur vente</p>
                      <p className="font-bold text-indigo-700 dark:text-indigo-300">
                        {formatPrix(statsGlobales.valeurStockMagasinVente, devise)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ventilation par mode de paiement + Top 8 produits */}
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Encaissements par mode ({labelPeriode})
                  </h4>
                  <div className="space-y-2.5">
                    {statsPeriode.parModePaiement.map((m) => {
                      const pct =
                        totalEncaisseModes > 0
                          ? Math.round((m.montant / totalEncaisseModes) * 100)
                          : 0;
                      return (
                        <div key={m.mode} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-200">
                              {m.mode === 'Especes' ? 'Espèces' : m.mode}{' '}
                              <span className="text-[11px] text-slate-400">
                                ({m.nbOperations})
                              </span>
                            </span>
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {formatPrix(m.montant, devise)}{' '}
                              <span className="text-[11px] font-normal text-slate-500">
                                {pct}%
                              </span>
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-[#0A3072] dark:bg-blue-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    Top produits par CA ({labelPeriode})
                  </h4>
                  {statsPeriode.topProduits.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucune vente sur cette période.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {statsPeriode.topProduits.map((p, idx) => (
                        <li
                          key={p.produitId || `${p.nomProduit}-${idx}`}
                          className="flex items-center justify-between gap-2 py-1.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {idx + 1}
                            </span>
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {p.nomProduit}
                            </span>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="font-bold text-slate-900 dark:text-slate-100">
                              {formatPrix(p.ca, devise)}
                            </span>
                            <span className="ml-1.5 text-[11px] text-slate-500">
                              ×{formatNombre(p.quantite)}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Évolution mensuelle */}
              <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  Évolution mensuelle (12 derniers mois actifs)
                </h4>
                {statsGlobales.parMois.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucun historique mensuel disponible.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[540px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-2 font-semibold">Mois</th>
                          <th className="py-2 px-2 text-right font-semibold">Ventes</th>
                          <th className="py-2 px-2 text-right font-semibold">CA</th>
                          <th className="py-2 px-2 text-right font-semibold">Encaissé</th>
                          <th className="py-2 px-2 text-right font-semibold">Dépenses</th>
                          <th className="py-2 pl-2 text-right font-semibold">Bénéfice est.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {statsGlobales.parMois.map((m) => (
                          <tr key={m.mois} className="text-slate-700 dark:text-slate-200">
                            <td className="py-2 pr-2 font-semibold capitalize">{m.label}</td>
                            <td className="py-2 px-2 text-right">{formatNombre(m.nbVentes)}</td>
                            <td className="py-2 px-2 text-right font-semibold">
                              {formatPrix(m.ca, devise)}
                            </td>
                            <td className="py-2 px-2 text-right text-emerald-700 dark:text-emerald-300">
                              {formatPrix(m.encaisse, devise)}
                            </td>
                            <td className="py-2 px-2 text-right text-red-700 dark:text-red-300">
                              {formatPrix(m.depenses, devise)}
                            </td>
                            <td
                              className={`py-2 pl-2 text-right font-bold ${
                                m.benefice >= 0
                                  ? 'text-[#0A3072] dark:text-blue-300'
                                  : 'text-red-700 dark:text-red-300'
                              }`}
                            >
                              {formatPrix(m.benefice, devise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* 20 dernières ventes */}
              <section className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                  20 dernières ventes ({labelPeriode})
                </h4>
                {statsPeriode.dernieresVentes.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    Aucune vente trouvée pour cette période.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[600px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] uppercase text-slate-500 dark:border-slate-800 dark:text-slate-400">
                          <th className="py-2 pr-2 font-semibold">Facture</th>
                          <th className="py-2 px-2 font-semibold">Date</th>
                          <th className="py-2 px-2 font-semibold">Client</th>
                          <th className="py-2 px-2 font-semibold">Mode</th>
                          <th className="py-2 px-2 font-semibold">Statut</th>
                          <th className="py-2 pl-2 text-right font-semibold">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {statsPeriode.dernieresVentes.map((v) => {
                          const encaisse = v.estCredit
                            ? Math.min(v.total, Math.max(0, v.montantPaye ?? 0))
                            : v.total;
                          const reste = Math.max(0, v.total - encaisse);
                          const estOuvert = Boolean(v.estCredit && reste > 0);
                          return (
                            <tr key={v.id} className="text-slate-700 dark:text-slate-200">
                              <td className="py-2 pr-2 font-mono text-[11px] font-semibold">
                                {v.numeroFacture || v.id}
                              </td>
                              <td className="py-2 px-2 whitespace-nowrap text-slate-500 dark:text-slate-400">
                                {formatDateHeure(v.date)}
                              </td>
                              <td className="py-2 px-2">{v.clientNom || 'Client de passage'}</td>
                              <td className="py-2 px-2">
                                {v.modePaiement === 'Especes' ? 'Espèces' : v.modePaiement}
                              </td>
                              <td className="py-2 px-2">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    estOuvert
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                      : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  }`}
                                >
                                  {estOuvert ? `Crédit (${formatPrix(reste, devise)})` : 'Payé'}
                                </span>
                              </td>
                              <td className="py-2 pl-2 text-right font-bold text-slate-900 dark:text-slate-100">
                                {formatPrix(v.total, devise)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
