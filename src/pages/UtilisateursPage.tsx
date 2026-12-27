import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { LIBELLES_ROLE, validerUtilisateurFormAsync } from '../services/auth';
import { EmailAutorise } from '../services/firestoreSync';
import { estMotDePasseHache, hacherMotDePasse } from '../services/securite';
import { RoleAssignable, Utilisateur } from '../types';
import { genererId } from '../utils/format';

interface UtilisateursPageProps {
  utilisateurs: Utilisateur[];
  utilisateurConnecteId: string;
  codeMaitreAdmin?: string;
  onAjouterUtilisateur: (utilisateur: Utilisateur) => void;
  onModifierUtilisateur: (utilisateur: Utilisateur) => void;
  onSupprimerUtilisateur: (id: string) => void;
  onRetourParametres: () => void;
  cloudActif?: boolean;
  emailsAutorises?: EmailAutorise[];
  onAjouterEmailAutorise?: (email: string, nom: string, role: RoleAssignable) => Promise<void>;
  onSupprimerEmailAutorise?: (emailHash: string) => Promise<void>;
}

export default function UtilisateursPage({
  utilisateurs,
  utilisateurConnecteId,
  codeMaitreAdmin,
  onAjouterUtilisateur,
  onModifierUtilisateur,
  onSupprimerUtilisateur,
  onRetourParametres,
  cloudActif = false,
  emailsAutorises = [],
  onAjouterEmailAutorise,
  onSupprimerEmailAutorise,
}: UtilisateursPageProps) {
  const toast = useToast();
  const [nomUser, setNomUser] = useState('');
  const [pinUser, setPinUser] = useState('');
  const [afficherPinForm, setAfficherPinForm] = useState(false);
  const [pinsVisibles, setPinsVisibles] = useState<Record<string, boolean>>({});
  const [roleUser, setRoleUser] = useState<RoleAssignable>('caissier');
  const [userEnEdition, setUserEnEdition] = useState<Utilisateur | null>(null);
  const [erreurUser, setErreurUser] = useState('');
  const [messageSucces, setMessageSucces] = useState('');
  const [nouvelEmail, setNouvelEmail] = useState('');
  const [nomEmail, setNomEmail] = useState('');
  const [roleEmail, setRoleEmail] = useState<RoleAssignable>('caissier');
  const [ajoutEmailEnCours, setAjoutEmailEnCours] = useState(false);
  const timerSuccesRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerSuccesRef.current) clearTimeout(timerSuccesRef.current);
    };
  }, []);

  const afficherSucces = (msg: string) => {
    setErreurUser('');
    setMessageSucces(msg);
    if (timerSuccesRef.current) clearTimeout(timerSuccesRef.current);
    timerSuccesRef.current = setTimeout(() => setMessageSucces(''), 3500);
  };

  const reinitialiserFormUser = () => {
    setUserEnEdition(null);
    setNomUser('');
    setPinUser('');
    setAfficherPinForm(false);
    setRoleUser('caissier');
    setErreurUser('');
  };

  const togglePinVisible = (id: string) => {
    setPinsVisibles((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const chargerEditionUser = (u: Utilisateur) => {
    setUserEnEdition(u);
    setNomUser(u.nom);
    setPinUser(estMotDePasseHache(u.motDePasse) ? '' : u.motDePasse);
    setRoleUser(u.role);
    setErreurUser('');
  };

  const soumettreUtilisateur = async (e: FormEvent) => {
    e.preventDefault();

    const validation = await validerUtilisateurFormAsync(
      nomUser,
      pinUser,
      utilisateurs,
      userEnEdition?.id,
      codeMaitreAdmin
    );

    if (!validation.valide || !validation.nomPropre) {
      setErreurUser(validation.erreur ?? 'Données invalides.');
      return;
    }

    const { nomPropre, pinPropre } = validation;

    try {
      if (userEnEdition) {
        const pinFinal = pinPropre
          ? await hacherMotDePasse(pinPropre)
          : userEnEdition.motDePasse;
        onModifierUtilisateur({
          ...userEnEdition,
          nom: nomPropre,
          motDePasse: pinFinal,
          role: roleUser,
        });
        afficherSucces(`Compte « ${nomPropre} » mis à jour.`);
      } else {
        if (!pinPropre) {
          setErreurUser('Le code PIN à 4 chiffres est obligatoire.');
          return;
        }
        const pinFinal = await hacherMotDePasse(pinPropre);
        onAjouterUtilisateur({
          id: genererId('usr'),
          nom: nomPropre,
          motDePasse: pinFinal,
          role: roleUser,
          dateCreation: new Date().toISOString(),
        });
        afficherSucces(
          `Utilisateur « ${nomPropre} » créé avec le rôle ${LIBELLES_ROLE[roleUser]}.`
        );
      }

      reinitialiserFormUser();
    } catch {
      setErreurUser('Impossible de sécuriser le code PIN sur cet appareil.');
    }
  };

  const tenterSuppressionUser = (u: Utilisateur) => {
    if (u.id === utilisateurConnecteId) {
      const msg = 'Vous ne pouvez pas supprimer votre propre compte actif.';
      setErreurUser(msg);
      toast.erreur('Action refusée', msg);
      return;
    }
    setErreurUser('');
    onSupprimerUtilisateur(u.id);
    if (userEnEdition?.id === u.id) {
      reinitialiserFormUser();
    }
    afficherSucces(`Compte « ${u.nom} » supprimé.`);
  };

  return (
    <div className="space-y-3">
      <div>
        <button
          type="button"
          onClick={onRetourParametres}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span>Retour aux paramètres</span>
        </button>
      </div>

      {messageSucces && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {messageSucces}
        </div>
      )}

      {/* Formulaire de création / modification des utilisateurs */}
      <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#0A3072] dark:text-blue-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Équipe &amp; codes PIN
            </h2>
          </div>
          {userEnEdition && (
            <button
              type="button"
              onClick={reinitialiserFormUser}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              Annuler l&apos;édition
            </button>
          )}
        </div>

        <form onSubmit={(e) => void soumettreUtilisateur(e)} className="space-y-3">
          {userEnEdition && (
            <div className="flex items-center justify-between rounded-lg bg-blue-50 px-3 py-1.5 dark:bg-blue-950/40">
              <span className="text-xs font-semibold text-blue-800 dark:text-blue-300">
                Modification de : {userEnEdition.nom}
              </span>
              <button
                type="button"
                onClick={reinitialiserFormUser}
                className="rounded-md p-1 text-blue-600 hover:bg-blue-100 dark:text-blue-400 dark:hover:bg-blue-900/50"
                aria-label="Annuler la modification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {erreurUser && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-800/70 dark:bg-red-950/40 dark:text-red-300">
              {erreurUser}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="user-nom"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nom *
              </label>
              <input
                id="user-nom"
                type="text"
                required
                maxLength={100}
                value={nomUser}
                onChange={(e) => setNomUser(e.target.value)}
                placeholder="Ex: Moussa"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="user-role"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Rôle *
              </label>
              <select
                id="user-role"
                value={roleUser}
                onChange={(e) => setRoleUser(e.target.value as RoleAssignable)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="admin">Administrateur</option>
                <option value="comptable">Comptable</option>
                <option value="caissier">Caissier</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="user-pin"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Code PIN (4 chiffres) {userEnEdition ? '(optionnel)' : '*'}
              </label>
              <div className="relative">
                <input
                  id="user-pin"
                  type={afficherPinForm ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  required={!userEnEdition}
                  value={pinUser}
                  onChange={(e) => setPinUser(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder={userEnEdition ? 'Laisser vide pour garder' : '4 chiffres uniques'}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-2.5 pr-8 font-mono text-sm tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setAfficherPinForm((v) => !v)}
                  className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                  aria-label={afficherPinForm ? 'Masquer le code PIN' : 'Afficher le code PIN'}
                  title={afficherPinForm ? 'Masquer' : 'Afficher'}
                >
                  {afficherPinForm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-end sm:col-span-2 lg:col-span-1">
              <button
                type="submit"
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 sm:text-sm"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span className="truncate">{userEnEdition ? 'Mettre à jour' : 'Créer'}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Liste des utilisateurs */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#0A3072] dark:text-blue-400" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Utilisateurs ({utilisateurs.length})
            </h2>
          </div>
        </div>

        {utilisateurs.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500 dark:text-slate-400">
            Aucun utilisateur secondaire.
          </div>
        ) : (
          <>
            {/* Vue mobile */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 md:hidden">
              {utilisateurs.map((u) => {
                const visible = !!pinsVisibles[u.id];
                return (
                  <div key={u.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {u.nom}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs">
                        <span className="font-medium text-blue-700 dark:text-blue-400">
                          {LIBELLES_ROLE[u.role]}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        {estMotDePasseHache(u.motDePasse) ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <Lock className="h-3 w-3" />
                            PIN chiffré
                          </span>
                        ) : (
                          <>
                            <span className="font-mono text-slate-600 dark:text-slate-400">
                              {visible ? u.motDePasse : '••••'}
                            </span>
                            <button
                              type="button"
                              onClick={() => togglePinVisible(u.id)}
                              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                              aria-label={
                                visible
                                  ? `Masquer le code PIN de ${u.nom}`
                                  : `Afficher le code PIN de ${u.nom}`
                              }
                            >
                              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => chargerEditionUser(u)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
                        aria-label={`Modifier ${u.nom}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => tenterSuppressionUser(u)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
                        aria-label={`Supprimer ${u.nom}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vue desktop */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="bg-[#0D357A] text-xs font-semibold text-white dark:bg-slate-800 dark:text-slate-100">
                    <th className="px-3 py-2">Nom</th>
                    <th className="px-3 py-2">Rôle</th>
                    <th className="px-3 py-2">Code PIN</th>
                    <th className="px-3 py-2 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {utilisateurs.map((u) => {
                    const visible = !!pinsVisibles[u.id];
                    return (
                      <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="px-3 py-2">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 sm:text-sm">
                            {u.nom}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                            {LIBELLES_ROLE[u.role]}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-300">
                          {estMotDePasseHache(u.motDePasse) ? (
                            <span className="inline-flex items-center gap-1 font-sans text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <Lock className="h-3.5 w-3.5" />
                              PIN chiffré
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span>{visible ? u.motDePasse : '••••'}</span>
                              <button
                                type="button"
                                onClick={() => togglePinVisible(u.id)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                aria-label={
                                  visible
                                    ? `Masquer le code PIN de ${u.nom}`
                                    : `Afficher le code PIN de ${u.nom}`
                                }
                                title={visible ? 'Masquer' : 'Afficher'}
                              >
                                {visible ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => chargerEditionUser(u)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white hover:bg-indigo-700"
                              title="Modifier"
                              aria-label={`Modifier ${u.nom}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => tenterSuppressionUser(u)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
                              title="Supprimer"
                              aria-label={`Supprimer ${u.nom}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Accès Google temps réel multi-appareils */}
      {cloudActif && onAjouterEmailAutorise && onSupprimerEmailAutorise && (
        <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:p-4">
          <div className="mb-2.5 border-b border-slate-100 pb-2 dark:border-slate-800">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Comptes Google autorisés
            </h2>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const emailPropre = nouvelEmail.trim().toLowerCase();
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPropre)) {
                setErreurUser('Veuillez saisir une adresse Google valide.');
                return;
              }
              setAjoutEmailEnCours(true);
              try {
                await onAjouterEmailAutorise(
                  emailPropre,
                  nomEmail.trim() || emailPropre,
                  roleEmail
                );
                setNouvelEmail('');
                setNomEmail('');
                setRoleEmail('caissier');
                afficherSucces(`Accès temps réel accordé à ${emailPropre}.`);
              } catch {
                setErreurUser("Impossible d'ajouter ce compte Google.");
              } finally {
                setAjoutEmailEnCours(false);
              }
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <label
                htmlFor="email-autorise"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Email Google *
              </label>
              <input
                id="email-autorise"
                type="email"
                required
                value={nouvelEmail}
                onChange={(e) => setNouvelEmail(e.target.value)}
                placeholder="employe@gmail.com"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="nom-email-autorise"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Nom affiché
              </label>
              <input
                id="nom-email-autorise"
                type="text"
                value={nomEmail}
                onChange={(e) => setNomEmail(e.target.value)}
                placeholder="Ex: Moussa"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <div>
              <label
                htmlFor="role-email-autorise"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Rôle *
              </label>
              <select
                id="role-email-autorise"
                value={roleEmail}
                onChange={(e) => setRoleEmail(e.target.value as RoleAssignable)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="admin">Administrateur</option>
                <option value="comptable">Comptable</option>
                <option value="caissier">Caissier</option>
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={ajoutEmailEnCours}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0A3072] px-3 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60 sm:text-sm"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>{ajoutEmailEnCours ? 'Ajout...' : 'Autoriser'}</span>
              </button>
            </div>
          </form>

          {emailsAutorises.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
              {emailsAutorises.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs sm:text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                      {item.nom}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="truncate">{item.email}</span>
                      <span>·</span>
                      <span className="font-semibold text-blue-700 dark:text-blue-400">
                        {LIBELLES_ROLE[item.role]}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await onSupprimerEmailAutorise(item.id);
                        afficherSucces(`Accès retiré pour ${item.email}.`);
                      } catch {
                        setErreurUser(`Impossible de retirer l'accès de ${item.email}.`);
                      }
                    }}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-600 text-white hover:bg-red-700"
                    title="Retirer l'accès"
                    aria-label={`Retirer l'accès de ${item.email}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
