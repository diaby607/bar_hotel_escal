import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpCircle,
  Package,
  Plus,
  RotateCcw,
  ScanLine,
  Search,
  Store,
  Warehouse,
  X,
} from 'lucide-react';
import ScannerCodeModal from '../components/ScannerCodeModal';
import { useToast } from '../context/ToastContext';
import { useScannerDouchette } from '../hooks/useScannerDouchette';
import { jouerBipScan } from '../services/audioScan';
import { chargerPreferencesScan } from '../services/preferencesScan';
import { obtenirCodeQrProduit, trouverProduitParCodeScanne } from '../services/qrCode';
import {
  calculerStatsMagasin,
  estMouvementMagasin,
  getStockMagasin,
  getStockTotalProduit,
  validerMouvementMagasin,
} from '../services/stockMagasin';
import { Categorie, MouvementStock, Produit } from '../types';
import { formatDateHeure, formatNombre, formatPrix, genererId, getStatutStock } from '../utils/format';

interface MagasinPageProps {
  produits: Produit[];
  categories: Categorie[];
  mouvements: MouvementStock[];
  devise?: string;
  onEnregistrerMouvement: (mouvement: MouvementStock) => void;
}

type TypeActionMagasin = 'entree' | 'sortie' | 'transfert_boutique' | 'transfert_magasin';
type FiltreMagasin = 'tous' | 'en_reserve' | 'a_reapprovisionner' | 'reserve_vide';

const LIBELLE_ACTION: Record<TypeActionMagasin, string> = {
  entree: 'Entrée au magasin',
  sortie: 'Sortie du magasin',
  transfert_boutique: 'Transfert Magasin → Boutique',
  transfert_magasin: 'Retour Boutique → Magasin',
};

const MOTIF_DEFAUT: Record<TypeActionMagasin, string> = {
  entree: 'Approvisionnement réserve magasin',
  sortie: 'Sortie réserve magasin',
  transfert_boutique: 'Réapprovisionnement boutique depuis magasin',
  transfert_magasin: 'Retour vers la réserve magasin',
};

export default function MagasinPage({
  produits,
  categories,
  mouvements,
  devise = 'FCFA',
  onEnregistrerMouvement,
}: MagasinPageProps) {
  const toast = useToast();
  const [recherche, setRecherche] = useState('');
  const [filtreCategorie, setFiltreCategorie] = useState('toutes');
  const [filtreStatut, setFiltreStatut] = useState<FiltreMagasin>('tous');
  const [scannerOuvert, setScannerOuvert] = useState(false);

  // Modale d'action (entrée magasin, sortie magasin, transfert -> boutique, retour -> magasin)
  const [actionOuverte, setActionOuverte] = useState(false);
  const [produitCibleId, setProduitCibleId] = useState<string>('');
  const [typeAction, setTypeAction] = useState<TypeActionMagasin>('entree');
  const [quantite, setQuantite] = useState('1');
  const [motif, setMotif] = useState('');
  const [erreurAction, setErreurAction] = useState('');

  // Filtre journal du magasin
  const [filtreJournal, setFiltreJournal] = useState<'tous' | TypeActionMagasin>('tous');

  const stats = useMemo(() => calculerStatsMagasin(produits), [produits]);

  const nomCategorieParId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of categories) map[c.id] = c.nom;
    return map;
  }, [categories]);

  const produitsFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return produits.filter((p) => {
      if (filtreCategorie !== 'toutes' && p.categorieId !== filtreCategorie) return false;
      const mag = getStockMagasin(p);
      if (filtreStatut === 'en_reserve' && mag <= 0) return false;
      if (filtreStatut === 'reserve_vide' && mag > 0) return false;
      if (filtreStatut === 'a_reapprovisionner' && !(p.stock <= p.seuil && mag > 0)) return false;
      if (!q) return true;
      return (
        p.nom.toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q) ||
        p.codeBarre.toLowerCase().includes(q) ||
        obtenirCodeQrProduit(p).toLowerCase().includes(q)
      );
    });
  }, [produits, recherche, filtreCategorie, filtreStatut]);

  const mouvementsMagasin = useMemo(() => {
    return mouvements.filter((m) => {
      if (!estMouvementMagasin(m)) return false;
      if (filtreJournal !== 'tous' && m.type !== filtreJournal) return false;
      return true;
    });
  }, [mouvements, filtreJournal]);

  const ouvrirAction = (produit: Produit | undefined, type: TypeActionMagasin) => {
    const cible = produit ?? produits[0];
    setProduitCibleId(cible?.id ?? '');
    setTypeAction(type);
    setQuantite('1');
    setMotif('');
    setErreurAction('');
    setActionOuverte(true);
  };

  useScannerDouchette({
    actif: !scannerOuvert && !actionOuverte,
    onScan: (code) => {
      const trouve = trouverProduitParCodeScanne(produits, code);
      if (chargerPreferencesScan().sonActif) {
        jouerBipScan(trouve ? 'succes' : 'erreur');
      }
      if (trouve) {
        setRecherche(trouve.reference);
        ouvrirAction(trouve, getStockMagasin(trouve) > 0 && trouve.stock <= trouve.seuil ? 'transfert_boutique' : 'entree');
      } else {
        toast.erreur('Produit introuvable', `Aucun produit pour le code "${code.trim()}".`);
      }
    },
  });

  const produitSelectionne = useMemo(
    () => produits.find((p) => p.id === produitCibleId),
    [produits, produitCibleId]
  );

  const soumettreAction = (e: FormEvent) => {
    e.preventDefault();
    const qte = Number(quantite);
    const check = validerMouvementMagasin(produitSelectionne, typeAction, qte);
    if (!check.valide || !produitSelectionne) {
      const msg = check.erreur ?? 'Opération invalide.';
      setErreurAction(msg);
      toast.erreur('Opération refusée', msg);
      return;
    }

    const mouvement: MouvementStock = {
      id: genererId('mvt'),
      produitId: produitSelectionne.id,
      nomProduit: produitSelectionne.nom,
      type: typeAction,
      quantite: qte,
      motif: motif.trim() || MOTIF_DEFAUT[typeAction],
      date: new Date().toISOString(),
    };
    if (typeAction === 'entree' || typeAction === 'sortie') {
      mouvement.emplacement = 'magasin';
    }
    onEnregistrerMouvement(mouvement);

    setActionOuverte(false);
    setMotif('');
    setQuantite('1');
    setErreurAction('');
  };

  const magActuel = produitSelectionne ? getStockMagasin(produitSelectionne) : 0;
  const btqActuel = produitSelectionne ? Math.max(0, produitSelectionne.stock) : 0;
  const qtePreview = Number.isFinite(Number(quantite)) && Number(quantite) > 0 ? Number(quantite) : 0;
  const magApres =
    typeAction === 'entree'
      ? magActuel + qtePreview
      : typeAction === 'sortie'
        ? Math.max(0, magActuel - qtePreview)
        : typeAction === 'transfert_boutique'
          ? Math.max(0, magActuel - qtePreview)
          : magActuel + Math.min(qtePreview, btqActuel);
  const btqApres =
    typeAction === 'transfert_boutique'
      ? btqActuel + Math.min(qtePreview, magActuel)
      : typeAction === 'transfert_magasin'
        ? Math.max(0, btqActuel - qtePreview)
        : btqActuel;

  const filtresActifs =
    recherche.trim() !== '' || filtreCategorie !== 'toutes' || filtreStatut !== 'tous';

  return (
    <div className="space-y-3">
      {/* Cartes KPI */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="flex items-center gap-2.5 rounded-xl border border-blue-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0A3072] text-white dark:bg-blue-700">
            <Warehouse className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium leading-tight text-slate-600 dark:text-slate-400">
              Magasin <span className="hidden sm:inline">(réserve)</span>
            </div>
            <div className="text-lg font-bold text-slate-900 tabular-nums sm:text-xl dark:text-slate-100">
              {formatNombre(stats.unitesMagasin)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Store className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-medium leading-tight text-slate-600 dark:text-slate-400">
              Boutique <span className="hidden sm:inline">(vente)</span>
            </div>
            <div className="text-lg font-bold text-emerald-700 tabular-nums sm:text-xl dark:text-emerald-400">
              {formatNombre(stats.unitesBoutique)}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="truncate text-xs font-medium text-slate-600 dark:text-slate-400">
            Valeur réserve (achat)
          </div>
          <div className="mt-0.5 truncate text-base font-bold text-slate-900 tabular-nums sm:text-lg dark:text-slate-100">
            {formatPrix(stats.valeurAchatMagasin, devise)}
          </div>
          <div className="truncate text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            <span className="hidden sm:inline">Vente potentielle : </span>
            <span className="sm:hidden">Vente : </span>
            {formatPrix(stats.valeurVenteMagasin, devise)}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setFiltreStatut((prev) => (prev === 'a_reapprovisionner' ? 'tous' : 'a_reapprovisionner'))
          }
          className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors ${
            filtreStatut === 'a_reapprovisionner'
              ? 'border-amber-500 bg-amber-50 dark:border-amber-500 dark:bg-amber-950/40'
              : 'border-amber-100 bg-white hover:bg-amber-50/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/80'
          }`}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-white">
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-slate-600 dark:text-slate-400">
              À transférer
            </div>
            <div className="text-lg font-bold text-amber-700 tabular-nums sm:text-xl dark:text-amber-400">
              {stats.aReapprovisionner}
            </div>
          </div>
        </button>
      </div>

      {/* Barre d'explication + recherche + actions principales */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Réserve du magasin vs Stock en boutique
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Le magasin stocke la réserve. Les ventes en caisse déduisent uniquement le stock présent en boutique.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => ouvrirAction(undefined, 'transfert_boutique')}
              disabled={produits.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-[#0A3072] hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800/70 dark:bg-blue-950/50 dark:text-blue-300"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Transférer → Boutique
            </button>
            <button
              type="button"
              onClick={() => ouvrirAction(undefined, 'entree')}
              disabled={produits.length === 0}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-600"
            >
              <Plus className="h-4 w-4" />
              Entrée magasin
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className={`relative ${filtresActifs ? 'sm:col-span-5' : 'sm:col-span-6'}`}>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              placeholder="Rechercher un produit..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-10 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={() => setScannerOuvert(true)}
              aria-label="Scanner un produit"
              title="Scanner un produit"
              className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/80 hover:text-[#0A3072] dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-blue-300"
            >
              <ScanLine className="h-4 w-4" />
            </button>
          </div>

          <select
            value={filtreCategorie}
            onChange={(e) => setFiltreCategorie(e.target.value)}
            aria-label="Filtrer par catégorie"
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none sm:col-span-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="toutes">Toutes catégories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nom}
              </option>
            ))}
          </select>

          <select
            value={filtreStatut}
            onChange={(e) => setFiltreStatut(e.target.value as FiltreMagasin)}
            aria-label="Filtrer par état magasin"
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none sm:col-span-3 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="tous">Tous les produits ({produits.length})</option>
            <option value="en_reserve">Avec réserve magasin ({stats.nbAvecReserve})</option>
            <option value="a_reapprovisionner">
              Boutique basse / dispo magasin ({stats.aReapprovisionner})
            </option>
            <option value="reserve_vide">
              Réserve vide ({produits.length - stats.nbAvecReserve})
            </option>
          </select>

          {filtresActifs && (
            <button
              type="button"
              onClick={() => {
                setRecherche('');
                setFiltreCategorie('toutes');
                setFiltreStatut('tous');
              }}
              className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 sm:col-span-1 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              title="Réinitialiser les filtres"
              aria-label="Réinitialiser les filtres"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Liste mobile (< md) */}
      <div className="space-y-2 md:hidden">
        {produitsFiltres.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            Aucun produit trouvé.
          </div>
        ) : (
          produitsFiltres.map((p) => {
            const mag = getStockMagasin(p);
            const total = getStockTotalProduit(p);
            const statutBtq = getStatutStock(p.stock, p.seuil);
            const besoinTransfert = p.stock <= p.seuil && mag > 0;
            return (
              <div
                key={p.id}
                className={`rounded-xl border bg-white p-3 dark:bg-slate-900 ${
                  besoinTransfert
                    ? 'border-amber-300 dark:border-amber-700/70'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                    {p.imageDataUrl ? (
                      <img src={p.imageDataUrl} alt={p.nom} className="h-full w-full object-cover" />
                    ) : (
                      <Package className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {p.reference} · {nomCategorieParId[p.categorieId] ?? 'Non classé'}
                    </div>
                    <div className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                      {p.nom}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-xs dark:bg-slate-800/70">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Magasin</div>
                    <div className="font-mono text-sm font-bold text-[#0A3072] tabular-nums dark:text-blue-400">
                      {mag}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Boutique</div>
                    <div
                      className={`font-mono text-sm font-bold tabular-nums ${
                        statutBtq === 'rupture'
                          ? 'text-red-600 dark:text-red-400'
                          : statutBtq === 'stock_faible'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {p.stock}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Total</div>
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {total}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => ouvrirAction(p, 'entree')}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[#0A3072] px-2 text-xs font-semibold text-white hover:bg-blue-900"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Entrée
                  </button>
                  <button
                    type="button"
                    disabled={mag <= 0}
                    onClick={() => ouvrirAction(p, 'transfert_boutique')}
                    className={`inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold disabled:opacity-40 ${
                      besoinTransfert
                        ? 'bg-amber-500 text-white hover:bg-amber-600'
                        : 'border border-blue-200 bg-blue-50 text-[#0A3072] hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                    }`}
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Boutique
                  </button>
                  <button
                    type="button"
                    onClick={() => ouvrirAction(p, p.stock > 0 ? 'transfert_magasin' : 'sortie')}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Autre
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Tableau desktop (>= md) */}
      <div className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:block">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="bg-[#0D357A] text-xs font-semibold text-white dark:bg-slate-800 dark:text-slate-100">
                <th className="px-3 py-2.5">Produit</th>
                <th className="px-3 py-2.5">Catégorie</th>
                <th className="px-3 py-2.5 text-right">Magasin (réserve)</th>
                <th className="px-3 py-2.5 text-right">Boutique (vente)</th>
                <th className="px-3 py-2.5 text-right">Total</th>
                <th className="px-3 py-2.5 text-right">Valeur réserve</th>
                <th className="px-3 py-2.5 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {produitsFiltres.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    {produits.length === 0
                      ? "Aucun produit enregistré pour le moment. Ajoutez d'abord vos produits dans l'onglet Produits."
                      : 'Aucun produit trouvé.'}
                  </td>
                </tr>
              ) : (
                produitsFiltres.map((p) => {
                  const mag = getStockMagasin(p);
                  const total = getStockTotalProduit(p);
                  const statutBtq = getStatutStock(p.stock, p.seuil);
                  const besoinTransfert = p.stock <= p.seuil && mag > 0;
                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                        besoinTransfert ? 'bg-amber-50/40 dark:bg-amber-950/15' : ''
                      }`}
                    >
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800">
                            {p.imageDataUrl ? (
                              <img src={p.imageDataUrl} alt={p.nom} className="h-full w-full object-cover" />
                            ) : (
                              <Package className="h-3.5 w-3.5 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {p.nom}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {p.reference}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600 dark:text-slate-300">
                        {nomCategorieParId[p.categorieId] ?? 'Non classé'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-sm font-bold text-[#0A3072] tabular-nums dark:text-blue-400">
                        {mag}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        <span
                          className={`font-mono text-sm font-bold tabular-nums ${
                            statutBtq === 'rupture'
                              ? 'text-red-600 dark:text-red-400'
                              : statutBtq === 'stock_faible'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {p.stock}
                        </span>
                        <span className="ml-1 text-[11px] text-slate-400">/ {p.seuil}</span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono font-bold text-slate-800 tabular-nums dark:text-slate-200">
                        {total}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-mono text-slate-700 tabular-nums dark:text-slate-300">
                        {formatPrix(mag * p.prixAchat, devise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => ouvrirAction(p, 'entree')}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0A3072] px-2 text-[11px] font-semibold text-white hover:bg-blue-900 dark:bg-blue-700"
                            title={`Entrée magasin pour ${p.nom}`}
                          >
                            <Plus className="h-3 w-3" />
                            Entrée
                          </button>
                          <button
                            type="button"
                            disabled={mag <= 0}
                            onClick={() => ouvrirAction(p, 'transfert_boutique')}
                            className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold disabled:opacity-40 ${
                              besoinTransfert
                                ? 'bg-amber-500 text-white hover:bg-amber-600'
                                : 'border border-blue-200 bg-blue-50 text-[#0A3072] hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                            }`}
                            title={`Transférer ${p.nom} vers la boutique`}
                          >
                            <ArrowRight className="h-3 w-3" />
                            Boutique
                          </button>
                          <button
                            type="button"
                            onClick={() => ouvrirAction(p, p.stock > 0 ? 'transfert_magasin' : 'sortie')}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                            title={`Retour ou sortie magasin pour ${p.nom}`}
                          >
                            <ArrowRightLeft className="h-3 w-3" />
                            Gérer
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Journal des mouvements magasin et transferts */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Journal du magasin &amp; transferts ({mouvementsMagasin.length})
          </h3>
          <select
            value={filtreJournal}
            onChange={(e) => setFiltreJournal(e.target.value as 'tous' | TypeActionMagasin)}
            aria-label="Filtrer le journal magasin"
            className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="tous">Tous les mouvements magasin</option>
            <option value="entree">Entrées magasin (+)</option>
            <option value="sortie">Sorties magasin (-)</option>
            <option value="transfert_boutique">Magasin → Boutique</option>
            <option value="transfert_magasin">Boutique → Magasin</option>
          </select>
        </div>

        {mouvementsMagasin.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Aucun mouvement de réserve ou transfert enregistré pour le moment.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {mouvementsMagasin.slice(0, 40).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {m.nomProduit}
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {m.motif || '—'} · {formatDateHeure(m.date)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {m.type === 'entree' && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                      <ArrowDownCircle className="h-3.5 w-3.5" /> Magasin +{m.quantite}
                    </span>
                  )}
                  {m.type === 'sortie' && (
                    <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-400">
                      <ArrowUpCircle className="h-3.5 w-3.5" /> Magasin -{m.quantite}
                    </span>
                  )}
                  {m.type === 'transfert_boutique' && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#0A3072] dark:text-blue-400">
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Magasin → Boutique ({m.quantite})
                    </span>
                  )}
                  {m.type === 'transfert_magasin' && (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                      <ArrowRightLeft className="h-3.5 w-3.5" /> Boutique → Magasin ({m.quantite})
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modale d'action magasin / transfert */}
      {actionOuverte && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <form
            onSubmit={soumettreAction}
            className="w-full max-w-md space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {LIBELLE_ACTION[typeAction]}
              </h3>
              <button
                type="button"
                onClick={() => setActionOuverte(false)}
                aria-label="Fermer"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {erreurAction && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {erreurAction}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Produit *
              </label>
              <select
                value={produitCibleId}
                onChange={(e) => {
                  setProduitCibleId(e.target.value);
                  setErreurAction('');
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {produits.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom} (Mag: {getStockMagasin(p)} | Btq: {p.stock})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Opération
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'entree', label: '+ Entrée magasin' },
                    { id: 'transfert_boutique', label: '→ Vers boutique' },
                    { id: 'transfert_magasin', label: '← Retour magasin' },
                    { id: 'sortie', label: '- Sortie magasin' },
                  ] as Array<{ id: TypeActionMagasin; label: string }>
                ).map((op) => (
                  <button
                    key={op.id}
                    type="button"
                    onClick={() => {
                      setTypeAction(op.id);
                      setErreurAction('');
                    }}
                    className={`h-8 rounded-lg border px-2 text-xs font-semibold transition-colors ${
                      typeAction === op.id
                        ? 'border-[#0A3072] bg-[#0A3072] text-white dark:border-blue-600 dark:bg-blue-700'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {op.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Quantité *
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                required
                value={quantite}
                onChange={(e) => {
                  setQuantite(e.target.value);
                  setErreurAction('');
                }}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[6, 12, 24].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setQuantite(String(n))}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {n}
                  </button>
                ))}
                {(typeAction === 'transfert_boutique' || typeAction === 'sortie') && magActuel > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuantite(String(magActuel))}
                    className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#0A3072] hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                  >
                    Tout ({magActuel})
                  </button>
                )}
                {typeAction === 'transfert_magasin' && btqActuel > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuantite(String(btqActuel))}
                    className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                  >
                    Tout ({btqActuel})
                  </button>
                )}
              </div>
            </div>

            {produitSelectionne && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/70">
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Magasin (réserve)</div>
                    <div className="font-mono font-bold text-[#0A3072] tabular-nums dark:text-blue-400">
                      {magActuel} → {magApres}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Boutique (vente)</div>
                    <div className="font-mono font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {btqActuel} → {btqApres}
                    </div>
                  </div>
                </div>
                {((typeAction === 'sortie' || typeAction === 'transfert_boutique') &&
                  qtePreview > magActuel) && (
                  <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                    Quantité supérieure au stock magasin disponible ({magActuel}).
                  </p>
                )}
                {typeAction === 'transfert_magasin' && qtePreview > btqActuel && (
                  <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                    Quantité supérieure au stock boutique disponible ({btqActuel}).
                  </p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Motif (optionnel)
              </label>
              <input
                type="text"
                maxLength={240}
                value={motif}
                onChange={(e) => setMotif(e.target.value)}
                placeholder={MOTIF_DEFAUT[typeAction]}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActionOuverte(false)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900"
              >
                Valider
              </button>
            </div>
          </form>
        </div>
      )}

      <ScannerCodeModal
        ouvert={scannerOuvert}
        titre="Scanner un produit (magasin)"
        sousTitre="Ouvre directement la fiche d'entrée ou de transfert"
        onCodeDetecte={(code) => {
          const trouve = trouverProduitParCodeScanne(produits, code);
          if (!trouve) {
            return { statut: 'erreur', titre: 'Produit introuvable', detail: `Code : ${code}` };
          }
          setRecherche(trouve.reference);
          ouvrirAction(
            trouve,
            getStockMagasin(trouve) > 0 && trouve.stock <= trouve.seuil ? 'transfert_boutique' : 'entree'
          );
          return {
            statut: 'succes',
            titre: trouve.nom,
            detail: `Magasin : ${getStockMagasin(trouve)} | Boutique : ${trouve.stock}`,
            produitId: trouve.id,
          };
        }}
        onFermer={() => setScannerOuvert(false)}
      />
    </div>
  );
}
