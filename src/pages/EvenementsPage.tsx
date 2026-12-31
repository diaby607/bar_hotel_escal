import { FormEvent, useMemo, useState } from 'react';
import {
  Calendar,
  Edit3,
  PartyPopper,
  PauseCircle,
  PlayCircle,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import {
  appliquerAjustementLotPrix,
  calculerStatsEvenement,
  compterPrixModifies,
  normaliserPrixSpeciaux,
  validerEvenementForm,
} from '../services/evenements';
import { Categorie, EvenementVente, Produit, Vente } from '../types';
import { formatDateCourte, formatPrix, genererId } from '../utils/format';

interface EvenementsPageProps {
  evenements: EvenementVente[];
  produits: Produit[];
  categories: Categorie[];
  ventes: Vente[];
  devise: string;
  onSauvegarderEvenement: (evenement: EvenementVente) => void;
  onSupprimerEvenement: (id: string) => void;
  onOuvrirEnCaisse: (evenementId: string) => void;
}

export default function EvenementsPage({
  evenements,
  produits,
  categories,
  ventes,
  devise,
  onSauvegarderEvenement,
  onSupprimerEvenement,
  onOuvrirEnCaisse,
}: EvenementsPageProps) {
  const toast = useToast();
  const [recherche, setRecherche] = useState('');

  // Modal création / édition d'informations
  const [modalFormOuvert, setModalFormOuvert] = useState(false);
  const [evenementEdition, setEvenementEdition] = useState<EvenementVente | null>(null);
  const [nomForm, setNomForm] = useState('');
  const [descriptionForm, setDescriptionForm] = useState('');
  const [dateForm, setDateForm] = useState('');
  const [actifForm, setActifForm] = useState(true);
  const [erreurForm, setErreurForm] = useState('');

  // Modal grille de prix spéciaux
  const [evenementPrix, setEvenementPrix] = useState<EvenementVente | null>(null);
  const [prixBrouillon, setPrixBrouillon] = useState<Record<string, number>>({});
  const [recherchePrix, setRecherchePrix] = useState('');
  const [filtreCatPrix, setFiltreCatPrix] = useState('toutes');
  const [modeAjustement, setModeAjustement] = useState<'montant' | 'pourcent'>('montant');
  const [valeurAjustement, setValeurAjustement] = useState('');

  // Modal suppression
  const [cibleSuppression, setCibleSuppression] = useState<EvenementVente | null>(null);

  const categoriesMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.nom])),
    [categories]
  );

  const evenementsFiltres = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return evenements.filter(
      (ev) =>
        !q ||
        ev.nom.toLowerCase().includes(q) ||
        ev.description.toLowerCase().includes(q)
    );
  }, [evenements, recherche]);

  const resumeGlobal = useMemo(() => {
    let caEvents = 0;
    let nbVentesEvents = 0;
    let actifs = 0;
    for (const ev of evenements) {
      if (ev.actif) actifs += 1;
      const st = calculerStatsEvenement(ev.id, ventes);
      caEvents += st.caTotal;
      nbVentesEvents += st.nbVentes;
    }
    return { actifs, caEvents, nbVentesEvents };
  }, [evenements, ventes]);

  const ouvrirCreation = () => {
    setEvenementEdition(null);
    setNomForm('');
    setDescriptionForm('');
    setDateForm('');
    setActifForm(true);
    setErreurForm('');
    setModalFormOuvert(true);
  };

  const ouvrirEdition = (ev: EvenementVente) => {
    setEvenementEdition(ev);
    setNomForm(ev.nom);
    setDescriptionForm(ev.description);
    setDateForm(ev.dateEvenement ?? '');
    setActifForm(ev.actif);
    setErreurForm('');
    setModalFormOuvert(true);
  };

  const soumettreForm = (e: FormEvent) => {
    e.preventDefault();
    const check = validerEvenementForm(nomForm, descriptionForm);
    if (!check.valide) {
      setErreurForm(check.erreur ?? 'Formulaire invalide.');
      return;
    }

    const estCreation = !evenementEdition;
    const evFinal: EvenementVente = {
      id: evenementEdition?.id ?? genererId('evt'),
      nom: check.nomPropre,
      description: check.descriptionPropre,
      dateEvenement: dateForm.trim() || undefined,
      actif: actifForm,
      prixSpeciaux: evenementEdition ? normaliserPrixSpeciaux(evenementEdition.prixSpeciaux) : {},
      dateCreation: evenementEdition?.dateCreation ?? new Date().toISOString(),
    };

    onSauvegarderEvenement(evFinal);
    setModalFormOuvert(false);
    setEvenementEdition(null);

    if (estCreation) {
      toast.succes(
        'Vente privée créée',
        `Définissez maintenant les prix spéciaux pour « ${evFinal.nom} ».`
      );
      ouvrirGestionPrix(evFinal);
    } else {
      toast.succes('Événement mis à jour', `« ${evFinal.nom} » a bien été enregistré.`);
    }
  };

  const basculerActif = (ev: EvenementVente) => {
    onSauvegarderEvenement({ ...ev, actif: !ev.actif });
    toast.succes(
      ev.actif ? 'Vente privée mise en pause' : 'Vente privée activée',
      ev.actif
        ? `« ${ev.nom} » n'est plus sélectionnable en caisse.`
        : `« ${ev.nom} » est prête à être utilisée en caisse.`
    );
  };

  const ouvrirGestionPrix = (ev: EvenementVente) => {
    setEvenementPrix(ev);
    setPrixBrouillon(normaliserPrixSpeciaux(ev.prixSpeciaux));
    setRecherchePrix('');
    setFiltreCatPrix('toutes');
    setValeurAjustement('');
  };

  const modifierPrixProduit = (produit: Produit, raw: string) => {
    const propre = raw.trim();
    if (!propre) {
      setPrixBrouillon((prev) => {
        const next = { ...prev };
        delete next[produit.id];
        return next;
      });
      return;
    }
    const num = Number(propre.replace(',', '.'));
    if (!Number.isFinite(num) || num < 0) return;
    const arrondi = Math.round(num * 100) / 100;
    setPrixBrouillon((prev) => {
      const next = { ...prev };
      if (arrondi === produit.prixVente) {
        delete next[produit.id];
      } else {
        next[produit.id] = arrondi;
      }
      return next;
    });
  };

  const reinitialiserPrixProduit = (produitId: string) => {
    setPrixBrouillon((prev) => {
      const next = { ...prev };
      delete next[produitId];
      return next;
    });
  };

  const appliquerLot = () => {
    const val = Number(valeurAjustement.replace(',', '.'));
    if (!Number.isFinite(val) || val === 0) {
      toast.attention('Valeur invalide', 'Saisissez un montant ou pourcentage (ex. 500 ou -10).');
      return;
    }
    const next = appliquerAjustementLotPrix({
      produits,
      prixActuels: prixBrouillon,
      mode: modeAjustement,
      valeur: val,
      categorieId: filtreCatPrix,
    });
    setPrixBrouillon(next);
    toast.succes(
      'Tarifs ajustés',
      filtreCatPrix === 'toutes'
        ? 'Tous les produits ont été mis à jour dans ce brouillon.'
        : `Catégorie « ${categoriesMap.get(filtreCatPrix) ?? ''} » mise à jour.`
    );
  };

  const enregistrerPrixSpeciaux = () => {
    if (!evenementPrix) return;
    const propres = normaliserPrixSpeciaux(prixBrouillon);
    onSauvegarderEvenement({
      ...evenementPrix,
      prixSpeciaux: propres,
    });
    const nb = compterPrixModifies({ prixSpeciaux: propres }, produits);
    toast.succes(
      'Tarifs enregistrés',
      `${nb} produit(s) ont un prix spécial pour « ${evenementPrix.nom} ». Les prix normaux restent inchangés.`
    );
    setEvenementPrix(null);
  };

  const produitsFiltresPrix = useMemo(() => {
    const q = recherchePrix.trim().toLowerCase();
    return produits.filter((p) => {
      if (filtreCatPrix !== 'toutes' && p.categorieId !== filtreCatPrix) return false;
      if (!q) return true;
      return (
        p.nom.toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q)
      );
    });
  }, [produits, recherchePrix, filtreCatPrix]);

  const nbModifiesBrouillon = useMemo(
    () => compterPrixModifies({ prixSpeciaux: prixBrouillon }, produits),
    [prixBrouillon, produits]
  );

  return (
    <div className="space-y-4">
      {/* En-tête */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <PartyPopper className="h-5 w-5 text-orange-500" />
              Ventes privées &amp; fêtes
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Créez une occasion (concert, soirée VIP, mariage, fête) et fixez des prix spéciaux sans toucher aux prix normaux de la boutique.
            </p>
          </div>
          <button
            type="button"
            onClick={ouvrirCreation}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-900 dark:bg-orange-500 dark:hover:bg-orange-600"
          >
            <Plus className="h-4 w-4" />
            Nouvelle vente privée
          </button>
        </div>

        {/* Mini résumé */}
        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800 sm:gap-3">
          <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Occasions actives
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {resumeGlobal.actifs}
              <span className="ml-1 text-xs font-normal text-slate-400">
                / {evenements.length}
              </span>
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Ventes réalisées
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-slate-900 tabular-nums dark:text-slate-100">
              {resumeGlobal.nbVentesEvents}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              CA spécial total
            </div>
            <div className="mt-0.5 truncate font-mono text-sm font-bold text-[#0A3072] tabular-nums dark:text-orange-400 sm:text-base">
              {formatPrix(resumeGlobal.caEvents, devise)}
            </div>
          </div>
        </div>
      </section>

      {/* Recherche */}
      {evenements.length > 0 && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher un événement (ex. Concert, Mariage...)"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
      )}

      {/* Liste des événements */}
      {evenements.length === 0 ? (
        <section className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-500 dark:bg-orange-950/50">
            <PartyPopper className="h-6 w-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Aucune vente privée ou fête créée
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Par exemple, créez <strong>« Concert »</strong> ou <strong>« Fête de fin d&apos;année »</strong> pour définir un prix spécial sur vos boissons uniquement pendant cet événement.
          </p>
          <button
            type="button"
            onClick={ouvrirCreation}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 dark:bg-orange-500 dark:hover:bg-orange-600"
          >
            <Plus className="h-4 w-4" />
            Créer ma première vente privée
          </button>
        </section>
      ) : evenementsFiltres.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Aucun événement ne correspond à votre recherche.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {evenementsFiltres.map((ev) => {
            const st = calculerStatsEvenement(ev.id, ventes);
            const nbPrix = compterPrixModifies(ev, produits);
            return (
              <article
                key={ev.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                        {ev.nom}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                            ev.actif
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {ev.actif ? 'Actif' : 'En pause'}
                        </span>
                        {ev.dateEvenement && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {formatDateCourte(ev.dateEvenement)}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => basculerActif(ev)}
                      title={ev.actif ? 'Mettre en pause' : 'Activer'}
                      aria-label={ev.actif ? `Mettre ${ev.nom} en pause` : `Activer ${ev.nom}`}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      {ev.actif ? (
                        <PauseCircle className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <PlayCircle className="h-4 w-4 text-slate-400" />
                      )}
                    </button>
                  </div>

                  {ev.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">
                      {ev.description}
                    </p>
                  )}

                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-center dark:bg-slate-800/60">
                    <div>
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Prix modifiés
                      </div>
                      <div className="font-mono text-xs font-bold text-orange-600 tabular-nums dark:text-orange-400">
                        {nbPrix}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        Ventes
                      </div>
                      <div className="font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {st.nbVentes}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        CA généré
                      </div>
                      <div className="truncate font-mono text-xs font-bold text-[#0A3072] tabular-nums dark:text-blue-400">
                        {formatPrix(st.caTotal, devise)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-col gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={!ev.actif}
                    onClick={() => onOuvrirEnCaisse(ev.id)}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0A3072] px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-600"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    Ouvrir en caisse
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => ouvrirGestionPrix(ev)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 text-xs font-semibold text-orange-700 hover:bg-orange-100 dark:border-orange-800/60 dark:bg-orange-950/40 dark:text-orange-300 dark:hover:bg-orange-950/70"
                    >
                      <Tag className="h-3.5 w-3.5" />
                      Prix spéciaux
                    </button>
                    <button
                      type="button"
                      onClick={() => ouvrirEdition(ev)}
                      title="Modifier"
                      aria-label={`Modifier ${ev.nom}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCibleSuppression(ev)}
                      title="Supprimer"
                      aria-label={`Supprimer ${ev.nom}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal Création / Édition d'événement */}
      {modalFormOuvert && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => setModalFormOuvert(false)}
        >
          <div
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {evenementEdition ? `Modifier « ${evenementEdition.nom} »` : 'Nouvelle vente privée / fête'}
              </h3>
              <button
                type="button"
                onClick={() => setModalFormOuvert(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={soumettreForm} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nom de l&apos;occasion *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={nomForm}
                  onChange={(e) => {
                    setNomForm(e.target.value);
                    setErreurForm('');
                  }}
                  placeholder="Ex. Concert du 31, Soirée VIP, Mariage..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Date de l&apos;événement (optionnel)
                </label>
                <input
                  type="date"
                  value={dateForm}
                  onChange={(e) => setDateForm(e.target.value)}
                  className="block h-9 w-full min-w-0 max-w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Note / description (optionnel)
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={descriptionForm}
                  onChange={(e) => setDescriptionForm(e.target.value)}
                  placeholder="Ex. Tarif spécial boissons fraîches pendant le concert"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={actifForm}
                  onChange={(e) => setActifForm(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0A3072]"
                />
                Activer immédiatement en caisse
              </label>

              {erreurForm && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {erreurForm}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalFormOuvert(false)}
                  className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 dark:bg-orange-500 dark:hover:bg-orange-600"
                >
                  {evenementEdition ? 'Enregistrer' : 'Créer et définir les prix'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal grille des prix spéciaux */}
      {evenementPrix && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 backdrop-blur-xs sm:p-4"
          onClick={() => setEvenementPrix(null)}
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                  Prix spéciaux — {evenementPrix.nom}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ces prix s&apos;appliquent uniquement lorsque vous sélectionnez « {evenementPrix.nom} » en caisse.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvenementPrix(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Outils filtre + ajustement groupé */}
            <div className="shrink-0 space-y-2.5 border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={recherchePrix}
                    onChange={(e) => setRecherchePrix(e.target.value)}
                    placeholder="Filtrer un produit..."
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <select
                  value={filtreCatPrix}
                  onChange={(e) => setFiltreCatPrix(e.target.value)}
                  aria-label="Filtrer par catégorie"
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="toutes">Toutes les catégories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nom}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Ajustement rapide :
                </span>
                <input
                  type="number"
                  value={valeurAjustement}
                  onChange={(e) => setValeurAjustement(e.target.value)}
                  placeholder="Ex. 500 ou -10"
                  className="h-8 w-36 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <select
                  value={modeAjustement}
                  onChange={(e) => setModeAjustement(e.target.value as 'montant' | 'pourcent')}
                  aria-label="Type d'ajustement"
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <option value="montant">{devise} (+/-)</option>
                  <option value="pourcent">% (+/-)</option>
                </select>
                <button
                  type="button"
                  onClick={appliquerLot}
                  className="h-8 rounded-lg bg-orange-500 px-3 text-xs font-semibold text-white hover:bg-orange-600"
                >
                  Appliquer
                </button>
                {nbModifiesBrouillon > 0 && (
                  <button
                    type="button"
                    onClick={() => setPrixBrouillon({})}
                    className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Tout réinitialiser
                  </button>
                )}
              </div>
            </div>

            {/* Liste des produits */}
            <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-slate-100 px-4 dark:divide-slate-800">
              {produitsFiltresPrix.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  Aucun produit trouvé.
                </p>
              ) : (
                produitsFiltresPrix.map((p) => {
                  const valSpecial = prixBrouillon[p.id];
                  const aUnPrixSpecial =
                    typeof valSpecial === 'number' && valSpecial !== p.prixVente;
                  const ecart = aUnPrixSpecial ? valSpecial - p.prixVente : 0;
                  return (
                    <div
                      key={p.id}
                      className={`flex flex-wrap items-center justify-between gap-2 py-2.5 sm:flex-nowrap ${
                        aUnPrixSpecial ? 'bg-orange-50/40 -mx-4 px-4 dark:bg-orange-950/15' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
                          {p.nom}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{p.reference}</span>
                          <span>•</span>
                          <span>
                            Normal :{' '}
                            <strong className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatPrix(p.prixVente, devise)}
                            </strong>
                          </span>
                          {aUnPrixSpecial && (
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                ecart > 0
                                  ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              }`}
                            >
                              {ecart > 0 ? `+${ecart}` : ecart} {devise}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label={`Prix spécial pour ${p.nom}`}
                          value={aUnPrixSpecial ? String(valSpecial) : ''}
                          placeholder={String(p.prixVente)}
                          onChange={(e) => modifierPrixProduit(p, e.target.value)}
                          className={`h-8 w-28 rounded-lg border px-2 text-right font-mono text-xs font-bold tabular-nums focus:outline-none ${
                            aUnPrixSpecial
                              ? 'border-orange-400 bg-white text-orange-700 focus:border-orange-500 dark:border-orange-600 dark:bg-slate-900 dark:text-orange-300'
                              : 'border-slate-200 bg-white text-slate-800 focus:border-blue-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                          }`}
                        />
                        <span className="w-9 text-[11px] text-slate-400">{devise}</span>
                        <button
                          type="button"
                          disabled={!aUnPrixSpecial}
                          onClick={() => reinitialiserPrixProduit(p.id)}
                          title="Revenir au prix normal"
                          aria-label={`Revenir au prix normal pour ${p.nom}`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/50">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {nbModifiesBrouillon} produit(s) avec tarif spécial
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEvenementPrix(null)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={enregistrerPrixSpeciaux}
                  className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 dark:bg-orange-500 dark:hover:bg-orange-600"
                >
                  Enregistrer les tarifs
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal confirmation suppression */}
      {cibleSuppression && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
          onClick={() => setCibleSuppression(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Supprimer « {cibleSuppression.nom} » ?
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Les ventes déjà enregistrées resteront conservées dans l&apos;historique. Seule la grille de prix spéciaux sera supprimée.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCibleSuppression(null)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  onSupprimerEvenement(cibleSuppression.id);
                  toast.succes('Événement supprimé', `« ${cibleSuppression.nom} » a été retiré.`);
                  setCibleSuppression(null);
                }}
                className="h-9 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
