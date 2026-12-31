import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Minus,
  Plus,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  EvenementVente,
  LigneVente,
  ModePaiement,
  Produit,
  Vente,
} from '../types';
import {
  ResultatEchange,
  calculerApercuEchange,
  calculerRatioRemise,
  executerEchangeVente,
} from '../services/echanges';
import { obtenirPrixEffectifProduit } from '../services/evenements';
import { obtenirCodeQrProduit, trouverProduitParCodeScanne } from '../services/qrCode';
import { formatPrix } from '../utils/format';
import ScannerCodeModal from './ScannerCodeModal';

interface EchangeVenteModalProps {
  vente: Vente;
  produits: Produit[];
  evenements?: EvenementVente[];
  devise: string;
  vendeurNom?: string;
  onFermer: () => void;
  onValiderEchange: (resultat: ResultatEchange) => void;
}

const MODES_PAIEMENT: { id: ModePaiement; label: string }[] = [
  { id: 'Especes', label: 'Espèces' },
  { id: 'Orange Money', label: 'Orange Money' },
  { id: 'Moov Money', label: 'Moov Money' },
  { id: 'Carte', label: 'Carte' },
];

export default function EchangeVenteModal({
  vente,
  produits,
  evenements = [],
  devise,
  vendeurNom,
  onFermer,
  onValiderEchange,
}: EchangeVenteModalProps) {
  const [retours, setRetours] = useState<Record<string, number>>({});
  const [nouvellesLignes, setNouvellesLignes] = useState<LigneVente[]>([]);
  const [recherche, setRecherche] = useState('');
  const [modePaiement, setModePaiement] = useState<ModePaiement>(vente.modePaiement);
  const [motif, setMotif] = useState('');
  const [supplementPayeImmediatement, setSupplementPayeImmediatement] = useState(true);
  const [scannerOuvert, setScannerOuvert] = useState(false);

  // Si la vente provient d'un événement encore présent, réapplique ses tarifs spéciaux pour rester cohérent
  const evenementOrigine = useMemo(
    () => (vente.evenementId ? evenements.find((e) => e.id === vente.evenementId) ?? null : null),
    [vente.evenementId, evenements]
  );

  const ratioRemise = useMemo(() => calculerRatioRemise(vente), [vente]);

  const produitsFiltres = useMemo(() => {
    const terme = recherche.trim().toLowerCase();
    return produits
      .filter((p) => {
        if (!terme) return true;
        return (
          p.nom.toLowerCase().includes(terme) ||
          p.reference.toLowerCase().includes(terme) ||
          p.codeBarre.toLowerCase().includes(terme) ||
          obtenirCodeQrProduit(p).toLowerCase().includes(terme)
        );
      })
      .slice(0, 24);
  }, [produits, recherche]);

  const apercu = useMemo(
    () =>
      calculerApercuEchange({
        vente,
        produits,
        retoursParProduit: retours,
        nouvellesLignes,
        supplementPayeImmediatement,
      }),
    [vente, produits, retours, nouvellesLignes, supplementPayeImmediatement]
  );

  const ajusterRetour = (produitId: string, delta: number, max: number) => {
    setRetours((prev) => {
      const actuel = prev[produitId] ?? 0;
      const suivant = Math.max(0, Math.min(max, actuel + delta));
      if (suivant === 0) {
        const { [produitId]: _, ...reste } = prev;
        return reste;
      }
      return { ...prev, [produitId]: suivant };
    });
  };

  const ajouterNouveauProduit = (produit: Produit) => {
    const { prix: prixUnitaire } = obtenirPrixEffectifProduit(produit, evenementOrigine);
    setNouvellesLignes((prev) => {
      const existant = prev.find((l) => l.produitId === produit.id);
      if (existant) {
        const quantite = existant.quantite + 1;
        return prev.map((l) =>
          l.produitId === produit.id
            ? { ...l, quantite, sousTotal: quantite * l.prixUnitaire }
            : l
        );
      }
      return [
        ...prev,
        {
          produitId: produit.id,
          reference: produit.reference,
          nomProduit: produit.nom,
          quantite: 1,
          prixAchatUnitaire: produit.prixAchat,
          prixUnitaire,
          sousTotal: prixUnitaire,
        },
      ];
    });
  };

  const ajusterNouveau = (produitId: string, delta: number) => {
    setNouvellesLignes((prev) =>
      prev
        .map((l) => {
          if (l.produitId !== produitId) return l;
          const quantite = l.quantite + delta;
          return quantite > 0 ? { ...l, quantite, sousTotal: quantite * l.prixUnitaire } : null;
        })
        .filter((l): l is LigneVente => l !== null)
    );
  };

  const supprimerNouveau = (produitId: string) => {
    setNouvellesLignes((prev) => prev.filter((l) => l.produitId !== produitId));
  };

  const confirmer = () => {
    const res = executerEchangeVente({
      vente,
      produits,
      retoursParProduit: retours,
      nouvellesLignes,
      modePaiement,
      motif,
      vendeur: vendeurNom,
      supplementPayeImmediatement,
    });
    if ('erreur' in res) return;
    onValiderEchange(res);
  };

  const aSelection = apercu.lignesRetournees.length > 0 || apercu.lignesNouvelles.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-slate-900/60 p-3 sm:p-4 dark:bg-slate-950/80">
      <div className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:border dark:border-slate-800 dark:bg-slate-900">
        {/* En-tête */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white">
                <ArrowLeftRight className="h-4 w-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Échanger des produits — {vente.numeroFacture}
              </h2>
              {vente.evenementNom && (
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">
                  {vente.evenementNom}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Client : <strong className="text-slate-700 dark:text-slate-200">{vente.clientNom}</strong> · Total actuel :{' '}
              <strong className="font-mono text-slate-900 dark:text-slate-100">
                {formatPrix(vente.total, devise)}
              </strong>
              {vente.estCredit && ' · Vente à crédit'}
            </p>
          </div>
          <button
            type="button"
            onClick={onFermer}
            aria-label="Fermer la fenêtre d'échange"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2">
          {/* Colonne 1 : Produits retournés depuis le reçu */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                1. Produits retournés (sur le reçu)
              </h3>
              <span className="font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                {formatPrix(apercu.totalRetour, devise)}
              </span>
            </div>

            {ratioRemise < 1 && (
              <div className="border-b border-amber-100 bg-amber-50 px-3.5 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-300">
                Remise appliquée sur ce reçu : la valeur de reprise est ajustée proportionnellement.
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {vente.lignes.map((ligne) => {
                const qteRetour = retours[ligne.produitId] ?? 0;
                const valeurUnitaireNet = Math.round(ligne.prixUnitaire * ratioRemise);
                return (
                  <div
                    key={`${ligne.produitId}-${ligne.prixUnitaire}`}
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 transition-colors ${
                      qteRetour > 0 ? 'bg-orange-50/70 dark:bg-orange-950/20' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {ligne.nomProduit}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Vendu : {ligne.quantite} × {formatPrix(valeurUnitaireNet, devise)}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {qteRetour < ligne.quantite && (
                        <button
                          type="button"
                          onClick={() =>
                            setRetours((prev) => ({ ...prev, [ligne.produitId]: ligne.quantite }))
                          }
                          className="rounded-md border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Tout
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={qteRetour <= 0}
                        onClick={() => ajusterRetour(ligne.produitId, -1, ligne.quantite)}
                        aria-label={`Réduire retour ${ligne.nomProduit}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {qteRetour}
                      </span>
                      <button
                        type="button"
                        disabled={qteRetour >= ligne.quantite}
                        onClick={() => ajusterRetour(ligne.produitId, 1, ligne.quantite)}
                        aria-label={`Retourner ${ligne.nomProduit}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 text-white hover:bg-orange-600 disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Colonne 2 : Produits de remplacement */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-200">
                2. Nouveaux produits remis
              </h3>
              <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                {formatPrix(apercu.totalNouveau, devise)}
              </span>
            </div>

            <div className="border-b border-slate-100 p-3 dark:border-slate-800">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={recherche}
                    onChange={(e) => setRecherche(e.target.value)}
                    placeholder="Chercher un produit de remplacement..."
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setScannerOuvert(true)}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ScanLine className="h-4 w-4" />
                  Scanner
                </button>
              </div>
            </div>

            {/* Panier de remplacement */}
            {nouvellesLignes.length > 0 && (
              <div className="divide-y divide-blue-100 border-b border-slate-200 bg-blue-50/50 dark:divide-blue-900/40 dark:border-slate-800 dark:bg-blue-950/20">
                {nouvellesLignes.map((l) => (
                  <div key={l.produitId} className="flex items-center justify-between gap-2 px-3.5 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                        {l.nomProduit}
                      </div>
                      <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                        {formatPrix(l.prixUnitaire, devise)} × {l.quantite} ={' '}
                        {formatPrix(l.sousTotal, devise)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => ajusterNouveau(l.produitId, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono text-xs font-bold tabular-nums">
                        {l.quantite}
                      </span>
                      <button
                        type="button"
                        onClick={() => ajusterNouveau(l.produitId, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-600 text-white hover:bg-blue-700"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => supprimerNouveau(l.produitId)}
                        aria-label={`Retirer ${l.nomProduit}`}
                        className="ml-1 flex h-7 w-7 items-center justify-center rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Catalogue rapide */}
            <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {produitsFiltres.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-slate-500">Aucun produit trouvé.</p>
              ) : (
                produitsFiltres.map((p) => {
                  const { prix, estSpecial } = obtenirPrixEffectifProduit(p, evenementOrigine);
                  const stockDispo = p.stock + (apercu.deltaStockParProduit[p.id] ?? 0);
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {p.nom}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span
                            className={`font-mono font-bold ${
                              estSpecial
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {formatPrix(prix, devise)}
                          </span>
                          {estSpecial && (
                            <span className="text-[10px] text-orange-600">tarif événement</span>
                          )}
                          <span>·</span>
                          <span
                            className={
                              stockDispo <= 0
                                ? 'font-semibold text-red-600'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            Stock : {stockDispo}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => ajouterNouveauProduit(p)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-[#0A3072] px-2.5 text-[11px] font-semibold text-white hover:bg-blue-900 dark:bg-blue-700 dark:hover:bg-blue-600"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Ajouter
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Résumé et validation */}
        <div className="space-y-3 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
          {apercu.erreur && aSelection && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{apercu.erreur}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="space-y-1.5 md:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Motif de l&apos;échange (optionnel)
              </label>
              <input
                type="text"
                value={motif}
                onChange={(e) => setMotif(e.target.value)}
                maxLength={200}
                placeholder="Ex. Produit défectueux, changement de modèle..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5 md:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {apercu.difference < 0 ? 'Mode de remboursement' : 'Mode de règlement'}
              </label>
              <select
                value={modePaiement}
                onChange={(e) => setModePaiement(e.target.value as ModePaiement)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {MODES_PAIEMENT.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 md:col-span-4">
              {vente.estCredit && apercu.difference > 0 && (
                <label className="mr-auto flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={supplementPayeImmediatement}
                    onChange={(e) => setSupplementPayeImmediatement(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Supplément payé maintenant
                </label>
              )}
              <button
                type="button"
                onClick={onFermer}
                className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={Boolean(apercu.erreur)}
                onClick={confirmer}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0A3072] px-4 text-xs font-bold text-white shadow-sm hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-blue-700 dark:hover:bg-blue-600"
              >
                <CheckCircle2 className="h-4 w-4" />
                Valider l&apos;échange
              </button>
            </div>
          </div>

          {/* Bandeau de différence financière */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              apercu.difference > 0
                ? 'border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-200'
                : apercu.difference < 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200'
            }`}
          >
            <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium">
              <span>
                Reprise : <strong className="font-mono">{formatPrix(apercu.totalRetour, devise)}</strong>
              </span>
              <span>
                Nouveaux : <strong className="font-mono">{formatPrix(apercu.totalNouveau, devise)}</strong>
              </span>
              <span>
                Nouveau total reçu :{' '}
                <strong className="font-mono">{formatPrix(apercu.nouveauTotal, devise)}</strong>
              </span>
            </div>

            <div className="font-mono text-sm font-extrabold">
              {apercu.difference > 0
                ? `Supplément à payer : +${formatPrix(apercu.difference, devise)}`
                : apercu.difference < 0
                  ? vente.estCredit && apercu.montantRemboursementReel === 0
                    ? `Dette réduite : ${formatPrix(apercu.difference, devise)}`
                    : `À rembourser au client : ${formatPrix(
                        vente.estCredit ? apercu.montantRemboursementReel : Math.abs(apercu.difference),
                        devise
                      )}`
                  : 'Échange égal : 0 ' + devise}
            </div>
          </div>
        </div>
      </div>

      <ScannerCodeModal
        ouvert={scannerOuvert}
        titre="Scanner un produit de remplacement"
        sousTitre="Scannez le code-barres ou le QR code du nouveau produit"
        onCodeDetecte={(code) => {
          const produit = trouverProduitParCodeScanne(produits, code);
          if (!produit) {
            return {
              statut: 'erreur',
              titre: 'Produit introuvable',
              detail: `Code : ${code}`,
            };
          }
          ajouterNouveauProduit(produit);
          return {
            statut: 'succes',
            titre: produit.nom,
            detail: formatPrix(
              obtenirPrixEffectifProduit(produit, evenementOrigine).prix,
              devise
            ),
          };
        }}
        onFermer={() => setScannerOuvert(false)}
      />
    </div>
  );
}
