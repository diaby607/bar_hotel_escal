import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  CalendarPlus,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  History,
  KeyRound,
  LogOut,
  Mail,
  MessageCircle,
  Monitor,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import ModalCaCompletBoutique from '../components/ModalCaCompletBoutique';
import { useToast } from '../context/ToastContext';
import { ADMIN_EMAIL } from '../firebase';
import {
  UniteDureeAbonnement,
  construireMessageRappelAbonnement,
  evaluerStatutAbonnement,
  libelleDureeAbonnement,
  prolongerDateAbonnement,
  prolongerDateAbonnementParUnite,
} from '../services/abonnement';
import { validerPinBoutiqueAsync } from '../services/auth';
import {
  SHOP_ID_PRINCIPAL,
  TYPES_BOUTIQUE,
  TypeBoutiqueId,
  construireLienBoutique,
  construireMessageAccesBoutique,
  estShopIdValide,
  genererPinInitial,
  genererSlugBoutique,
  obtenirTypeBoutique,
  rendreSlugUnique,
} from '../services/boutique';
import { purgerCacheLocalBoutique } from '../services/database';
import { purgerFileAttenteBoutique } from '../services/fileAttenteCloud';
import {
  EmailAutorise,
  fsAjouterAuditLog,
  fsAjouterEmailAutorise,
  fsCompterStatsBoutique,
  fsCreerBoutique,
  fsForcerDeconnexionBoutique,
  fsListerAuditLogs,
  fsListerBoutiques,
  fsListerEmailsBoutique,
  fsModifierBoutique,
  fsModifierMotDePasseBoutique,
  fsRemplacerEmailAutorise,
  fsSupprimerBoutique,
  fsSupprimerEmailAutorise,
} from '../services/firestoreSync';
import { ActionAudit, AuditLog, InfosBoutique, RoleAssignable, StatutAbonnement } from '../types';
import { LIBELLES_ACTION_AUDIT, formaterDateAudit } from '../utils/audit';

interface SuperAdminPageProps {
  firebaseUser: User | null;
  shopIdActif: string;
  onRetourParametres: () => void;
  onOuvrirBoutique: (shopId: string) => void;
}

interface StatsBoutique {
  produits: number;
  ventes: number;
  emails: number;
  caTotal: number;
}

type FiltreBoutiques = 'toutes' | 'actives' | 'relance' | 'suspendues';

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const LIBELLE_ROLE: Record<RoleAssignable, string> = {
  admin: 'Admin boutique',
  comptable: 'Comptable',
  caissier: 'Caissier',
};

export default function SuperAdminPage({
  firebaseUser,
  shopIdActif,
  onRetourParametres,
  onOuvrirBoutique,
}: SuperAdminPageProps) {
  const toast = useToast();
  const [boutiques, setBoutiques] = useState<InfosBoutique[]>([]);
  const [stats, setStats] = useState<Record<string, StatsBoutique>>({});
  const [chargement, setChargement] = useState(true);
  const [erreurChargement, setErreurChargement] = useState('');
  const [recherche, setRecherche] = useState('');
  const [filtre, setFiltre] = useState<FiltreBoutiques>('toutes');
  const [copieId, setCopieId] = useState<string | null>(null);
  const [actionEnCoursId, setActionEnCoursId] = useState<string | null>(null);
  const [suspensionLotEnCours, setSuspensionLotEnCours] = useState(false);

  // Modal création
  const [modalCreation, setModalCreation] = useState(false);
  const [nomNew, setNomNew] = useState('');
  const [slugNew, setSlugNew] = useState('');
  const [slugModifieManuellement, setSlugModifieManuellement] = useState(false);
  const [sousTitreNew, setSousTitreNew] = useState('');
  const [deviseNew, setDeviseNew] = useState('FCFA');
  const [telephoneNew, setTelephoneNew] = useState('');
  const [adresseNew, setAdresseNew] = useState('');
  const [nomGerantNew, setNomGerantNew] = useState('');
  const [codeMaitreNew, setCodeMaitreNew] = useState('');
  const [afficherCodeNew, setAfficherCodeNew] = useState(true);
  const [emailOwnerNew, setEmailOwnerNew] = useState('');
  const [noteNew, setNoteNew] = useState('');
  const [forfaitNew, setForfaitNew] = useState('');
  const [dateFinNew, setDateFinNew] = useState('');
  const [statutAbNew, setStatutAbNew] = useState<StatutAbonnement>('actif');
  const [telGerantNew, setTelGerantNew] = useState('');
  const [typeBoutiqueNew, setTypeBoutiqueNew] = useState<TypeBoutiqueId>('general');
  const [catalogueVideNew, setCatalogueVideNew] = useState(true);
  const [creationEnCours, setCreationEnCours] = useState(false);
  const [erreurForm, setErreurForm] = useState('');
  const [boutiqueCreee, setBoutiqueCreee] = useState<{
    boutique: InfosBoutique;
    pinInitial?: string;
    emailProprietaire?: string;
  } | null>(null);
  const [copieCle, setCopieCle] = useState<string | null>(null);

  // Modal édition
  const [boutiqueEdition, setBoutiqueEdition] = useState<InfosBoutique | null>(null);
  const [nomEdit, setNomEdit] = useState('');
  const [noteEdit, setNoteEdit] = useState('');
  const [forfaitEdit, setForfaitEdit] = useState('');
  const [dateFinEdit, setDateFinEdit] = useState('');
  const [statutAbEdit, setStatutAbEdit] = useState<StatutAbonnement>('actif');
  const [telGerantEdit, setTelGerantEdit] = useState('');
  const [emailGerantEdit, setEmailGerantEdit] = useState('');
  const [emailGerantEditInitial, setEmailGerantEditInitial] = useState('');
  const [emailGerantEditHash, setEmailGerantEditHash] = useState<string | null>(null);
  const [emailGerantEditNom, setEmailGerantEditNom] = useState('');
  const [emailGerantEditChargement, setEmailGerantEditChargement] = useState(false);
  const [codeMaitreEdit, setCodeMaitreEdit] = useState('');
  const [editionEnCours, setEditionEnCours] = useState(false);

  // Modal comptes Google
  const [boutiqueEmails, setBoutiqueEmails] = useState<InfosBoutique | null>(null);
  const [emailsListe, setEmailsListe] = useState<EmailAutorise[]>([]);
  const [emailsChargement, setEmailsChargement] = useState(false);
  const [emailAjout, setEmailAjout] = useState('');
  const [nomEmailAjout, setNomEmailAjout] = useState('');
  const [roleEmailAjout, setRoleEmailAjout] = useState<RoleAssignable>('admin');
  const [emailEnCours, setEmailEnCours] = useState(false);
  const [emailEnEdition, setEmailEnEdition] = useState<EmailAutorise | null>(null);
  const [emailEditVal, setEmailEditVal] = useState('');
  const [nomEmailEdit, setNomEmailEdit] = useState('');
  const [roleEmailEdit, setRoleEmailEdit] = useState<RoleAssignable>('admin');
  const [deconnecterAncienEdit, setDeconnecterAncienEdit] = useState(true);

  // Modal journal d'audit
  const [boutiqueJournal, setBoutiqueJournal] = useState<InfosBoutique | null>(null);
  const [journalLogs, setJournalLogs] = useState<AuditLog[]>([]);
  const [journalChargement, setJournalChargement] = useState(false);

  // Modal CA complet
  const [boutiqueCa, setBoutiqueCa] = useState<InfosBoutique | null>(null);

  // Modal durée d'abonnement personnalisée
  const [boutiqueAbonnement, setBoutiqueAbonnement] = useState<InfosBoutique | null>(null);
  const [abMode, setAbMode] = useState<'duree' | 'date'>('duree');
  const [abQuantite, setAbQuantite] = useState('1');
  const [abUnite, setAbUnite] = useState<UniteDureeAbonnement>('mois');
  const [abDateDirecte, setAbDateDirecte] = useState('');
  const [abStatut, setAbStatut] = useState<StatutAbonnement>('actif');
  const [abEnCours, setAbEnCours] = useState(false);

  // Modal raccourci PC / Icône Super Admin
  const [modalRaccourci, setModalRaccourci] = useState(false);

  // Durée personnalisée dans les formulaires création / édition
  const [dureeNewNb, setDureeNewNb] = useState('1');
  const [dureeNewUnite, setDureeNewUnite] = useState<UniteDureeAbonnement>('mois');
  const [dureeEditNb, setDureeEditNb] = useState('1');
  const [dureeEditUnite, setDureeEditUnite] = useState<UniteDureeAbonnement>('mois');

  // Modal suppression
  const [boutiqueSuppression, setBoutiqueSuppression] = useState<InfosBoutique | null>(null);
  const [confirmationSuppression, setConfirmationSuppression] = useState('');
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);

  const journaliser = useCallback(
    (shopId: string, action: ActionAudit, detail: string) => {
      void fsAjouterAuditLog(
        {
          action,
          detail,
          acteur: firebaseUser?.email?.split('@')[0] || 'Super Admin',
          role: 'super_admin',
        },
        shopId
      );
    },
    [firebaseUser?.email]
  );

  const chargerBoutiques = useCallback(async () => {
    setChargement(true);
    setErreurChargement('');
    try {
      const liste = await fsListerBoutiques();
      setBoutiques(liste);
      // Charge les compteurs & CA agrégés (quota minimal : getAggregateFromServer / getCountFromServer)
      const paires = await Promise.all(
        liste.map(async (b) => [b.shopId, await fsCompterStatsBoutique(b.shopId)] as const)
      );
      setStats(Object.fromEntries(paires));
    } catch (err) {
      console.error('Erreur chargement boutiques:', err);
      setErreurChargement(
        'Impossible de charger la liste des boutiques. Vérifiez votre connexion internet.'
      );
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => {
    void chargerBoutiques();
  }, [chargerBoutiques]);

  const etatsAbonnement = useMemo(() => {
    const map: Record<string, ReturnType<typeof evaluerStatutAbonnement>> = {};
    for (const b of boutiques) {
      map[b.shopId] = evaluerStatutAbonnement(b);
    }
    return map;
  }, [boutiques]);

  const boutiquesFiltrees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return boutiques.filter((b) => {
      const etat = etatsAbonnement[b.shopId];
      if (filtre === 'actives' && !b.actif) return false;
      if (filtre === 'suspendues' && b.actif) return false;
      if (filtre === 'relance' && !(b.shopId !== SHOP_ID_PRINCIPAL && etat?.aRelancer)) return false;
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        b.shopId.toLowerCase().includes(q) ||
        (b.note ?? '').toLowerCase().includes(q) ||
        (b.telephoneGerant ?? '').toLowerCase().includes(q)
      );
    });
  }, [boutiques, recherche, filtre, etatsAbonnement]);

  const nbActives = useMemo(() => boutiques.filter((b) => b.actif).length, [boutiques]);
  const nbSuspendues = boutiques.length - nbActives;
  const caGlobalTotal = useMemo(
    () => boutiques.reduce((acc, b) => acc + (stats[b.shopId]?.caTotal ?? 0), 0),
    [boutiques, stats]
  );
  const revenusMensuelsPrevus = useMemo(
    () =>
      boutiques.reduce(
        (acc, b) => acc + (b.actif && typeof b.forfaitMensuel === 'number' ? b.forfaitMensuel : 0),
        0
      ),
    [boutiques]
  );
  const nbARelancer = useMemo(
    () =>
      boutiques.filter((b) => b.shopId !== SHOP_ID_PRINCIPAL && etatsAbonnement[b.shopId]?.aRelancer)
        .length,
    [boutiques, etatsAbonnement]
  );
  const boutiquesExpireesActives = useMemo(
    () =>
      boutiques.filter(
        (b) => b.shopId !== SHOP_ID_PRINCIPAL && b.actif && etatsAbonnement[b.shopId]?.estExpire
      ),
    [boutiques, etatsAbonnement]
  );

  const copierLien = async (shopId: string) => {
    const lien = construireLienBoutique(shopId);
    try {
      await navigator.clipboard.writeText(lien);
      setCopieId(shopId);
      toast.succes('Lien copié', lien);
      window.setTimeout(() => {
        setCopieId((prev) => (prev === shopId ? null : prev));
      }, 2200);
    } catch {
      toast.attention('Copie manuelle', lien);
    }
  };

  const copierTexte = async (cle: string, texte: string, titreToast: string) => {
    try {
      await navigator.clipboard.writeText(texte);
      setCopieCle(cle);
      toast.succes(titreToast, 'Prêt à être collé et envoyé.');
      window.setTimeout(() => {
        setCopieCle((prev) => (prev === cle ? null : prev));
      }, 2200);
    } catch {
      toast.attention('Copie manuelle', texte);
    }
  };

  const ouvrirModalCreation = () => {
    setNomNew('');
    setSlugNew('');
    setSlugModifieManuellement(false);
    setSousTitreNew('');
    setDeviseNew('FCFA');
    setTelephoneNew('');
    setAdresseNew('');
    setNomGerantNew('');
    setCodeMaitreNew('');
    setAfficherCodeNew(true);
    setEmailOwnerNew('');
    setNoteNew('');
    setForfaitNew('');
    setDateFinNew(prolongerDateAbonnement(undefined, 30));
    setStatutAbNew('actif');
    setTelGerantNew('');
    setTypeBoutiqueNew('general');
    setCatalogueVideNew(true);
    setErreurForm('');
    setBoutiqueCreee(null);
    setCopieCle(null);
    setModalCreation(true);
  };

  const gererNomNewChange = (valeur: string) => {
    setNomNew(valeur);
    if (!slugModifieManuellement) {
      const brut = genererSlugBoutique(valeur);
      const unique = rendreSlugUnique(
        brut,
        boutiques.map((b) => b.shopId)
      );
      setSlugNew(valeur.trim() ? unique : '');
    }
  };

  const soumettreCreation = async (e: FormEvent) => {
    e.preventDefault();
    setErreurForm('');
    if (!firebaseUser) {
      setErreurForm('Connexion cloud requise pour créer une boutique.');
      return;
    }
    const nomPropre = nomNew.trim();
    const slugPropre = slugNew.trim();
    if (!nomPropre) {
      setErreurForm('Le nom de la boutique est obligatoire.');
      return;
    }
    if (!estShopIdValide(slugPropre)) {
      setErreurForm(
        'Le code unique doit contenir uniquement des lettres, chiffres, tirets (-) ou underscores (_).'
      );
      return;
    }
    const pinInitial = codeMaitreNew.trim();
    if (pinInitial) {
      const checkPin = await validerPinBoutiqueAsync(pinInitial);
      if (!checkPin.valide) {
        setErreurForm(checkPin.erreur ?? 'Code PIN invalide.');
        return;
      }
    }
    if (emailOwnerNew.trim() && !REGEX_EMAIL.test(emailOwnerNew.trim())) {
      setErreurForm("L'adresse Google du gérant n'est pas valide.");
      return;
    }
    if (emailOwnerNew.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      setErreurForm(
        'Saisissez l’adresse Gmail du gérant (pas la vôtre : votre compte Super Admin a déjà accès à toutes les boutiques).'
      );
      return;
    }

    setCreationEnCours(true);
    try {
      const emailPropre = emailOwnerNew.trim().toLowerCase() || undefined;
      const forfaitNum = forfaitNew.trim() ? Number(forfaitNew.trim()) : undefined;
      const creee = await fsCreerBoutique(firebaseUser, {
        shopId: slugPropre,
        nom: nomPropre,
        sousTitre: sousTitreNew.trim() || undefined,
        devise: deviseNew.trim() || 'FCFA',
        telephone: telephoneNew.trim() || undefined,
        adresse: adresseNew.trim() || undefined,
        nomGerant: nomGerantNew.trim() || undefined,
        codeMaitreAdmin: pinInitial || undefined,
        emailProprietaire: emailPropre,
        note: noteNew.trim() || undefined,
        forfaitMensuel:
          forfaitNum !== undefined && Number.isFinite(forfaitNum) && forfaitNum >= 0
            ? forfaitNum
            : undefined,
        dateFinAbonnement: dateFinNew.trim() || undefined,
        statutAbonnement: statutAbNew,
        telephoneGerant: telGerantNew.trim() || telephoneNew.trim() || undefined,
        typeBoutique: typeBoutiqueNew,
        avecCategoriesDeBase: !catalogueVideNew,
      });
      setBoutiqueCreee({
        boutique: creee,
        pinInitial: pinInitial || undefined,
        emailProprietaire: emailPropre,
      });
      setBoutiques((prev) =>
        [...prev, creee].sort((a, b) => {
          if (a.shopId === SHOP_ID_PRINCIPAL) return -1;
          if (b.shopId === SHOP_ID_PRINCIPAL) return 1;
          return a.name.localeCompare(b.name, 'fr');
        })
      );
      setStats((prev) => ({
        ...prev,
        [creee.shopId]: {
          produits: 0,
          ventes: 0,
          emails: emailOwnerNew.trim() ? 1 : 0,
          caTotal: 0,
        },
      }));
      toast.succes('Boutique créée', `${creee.name} est prête à être utilisée.`);
    } catch (err) {
      console.error('Erreur création boutique:', err);
      setErreurForm(
        err instanceof Error ? err.message : 'Impossible de créer cette boutique.'
      );
    } finally {
      setCreationEnCours(false);
    }
  };

  const basculerStatutBoutique = async (b: InfosBoutique) => {
    const nouvelEtat = !b.actif;
    setActionEnCoursId(b.shopId);
    try {
      await fsModifierBoutique(b.shopId, { actif: nouvelEtat });
      journaliser(
        b.shopId,
        nouvelEtat ? 'boutique_reactivee' : 'boutique_suspendue',
        nouvelEtat ? `Boutique ${b.name} réactivée` : `Boutique ${b.name} suspendue`
      );
      setBoutiques((prev) =>
        prev.map((item) => (item.shopId === b.shopId ? { ...item, actif: nouvelEtat } : item))
      );
      toast.succes(
        nouvelEtat ? 'Boutique réactivée' : 'Boutique suspendue',
        nouvelEtat
          ? `${b.name} peut de nouveau accéder à ses données.`
          : `L'accès des membres de ${b.name} est bloqué.`
      );
    } catch (err) {
      console.error('Erreur statut boutique:', err);
      toast.erreur('Erreur', 'Impossible de modifier le statut de la boutique.');
    } finally {
      setActionEnCoursId(null);
    }
  };

  const ouvrirModalAbonnement = (b: InfosBoutique) => {
    setBoutiqueAbonnement(b);
    setAbMode('duree');
    setAbQuantite('1');
    setAbUnite('mois');
    setAbDateDirecte(b.dateFinAbonnement ?? prolongerDateAbonnementParUnite(undefined, 1, 'mois'));
    setAbStatut(b.statutAbonnement === 'essai' ? 'essai' : 'actif');
  };

  const soumettreAbonnementPersonnalise = async (e: FormEvent) => {
    e.preventDefault();
    if (!boutiqueAbonnement) return;

    const quantiteNum = Math.floor(Number(abQuantite));
    if (abMode === 'duree' && (!Number.isFinite(quantiteNum) || quantiteNum < 1 || quantiteNum > 3650)) {
      toast.erreur('Durée invalide', 'Entrez un nombre entre 1 et 3650.');
      return;
    }
    if (abMode === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(abDateDirecte.trim())) {
      toast.erreur('Date invalide', 'Choisissez une date de fin valide.');
      return;
    }

    const nouvelleDate =
      abMode === 'duree'
        ? prolongerDateAbonnementParUnite(boutiqueAbonnement.dateFinAbonnement, quantiteNum, abUnite)
        : abDateDirecte.trim();

    setAbEnCours(true);
    try {
      await fsModifierBoutique(boutiqueAbonnement.shopId, {
        dateFinAbonnement: nouvelleDate,
        statutAbonnement: abStatut,
      });
      const detail =
        abMode === 'duree'
          ? `Prolongé de +${libelleDureeAbonnement(quantiteNum, abUnite)} (nouvelle échéance : ${nouvelleDate})`
          : `Nouvelle échéance fixée au ${nouvelleDate} (statut : ${abStatut})`;
      journaliser(boutiqueAbonnement.shopId, 'abonnement_modifie', detail);
      setBoutiques((prev) =>
        prev.map((item) =>
          item.shopId === boutiqueAbonnement.shopId
            ? { ...item, dateFinAbonnement: nouvelleDate, statutAbonnement: abStatut }
            : item
        )
      );
      toast.succes('Abonnement mis à jour', `${boutiqueAbonnement.name} actif jusqu'au ${nouvelleDate}.`);
      setBoutiqueAbonnement(null);
    } catch (err) {
      console.error('Erreur mise à jour abonnement:', err);
      toast.erreur('Erreur', "Impossible de mettre à jour l'abonnement.");
    } finally {
      setAbEnCours(false);
    }
  };

  const forcerDeconnexionBoutique = async (b: InfosBoutique) => {
    setActionEnCoursId(b.shopId);
    try {
      const nouvelleVersion = await fsForcerDeconnexionBoutique(b.shopId);
      journaliser(
        b.shopId,
        'deconnexion_forcee',
        `Déconnexion à distance déclenchée (version de session ${nouvelleVersion})`
      );
      setBoutiques((prev) =>
        prev.map((item) =>
          item.shopId === b.shopId ? { ...item, sessionVersion: nouvelleVersion } : item
        )
      );
      toast.succes(
        'Déconnexion envoyée',
        `Les appareils connectés à ${b.name} seront déconnectés.`
      );
    } catch (err) {
      console.error('Erreur déconnexion forcée:', err);
      toast.erreur('Erreur', 'Impossible de forcer la déconnexion.');
    } finally {
      setActionEnCoursId(null);
    }
  };

  const suspendreBoutiquesExpirees = async () => {
    if (boutiquesExpireesActives.length === 0) return;
    setSuspensionLotEnCours(true);
    try {
      let nb = 0;
      const idsSuspendus = new Set<string>();
      for (const b of boutiquesExpireesActives) {
        await fsModifierBoutique(b.shopId, { actif: false, statutAbonnement: 'expire' });
        journaliser(b.shopId, 'boutique_suspendue', 'Suspension automatique (abonnement expiré)');
        idsSuspendus.add(b.shopId);
        nb += 1;
      }
      setBoutiques((prev) =>
        prev.map((item) =>
          idsSuspendus.has(item.shopId)
            ? { ...item, actif: false, statutAbonnement: 'expire' }
            : item
        )
      );
      toast.succes('Boutiques suspendues', `${nb} boutique(s) expirée(s) suspendue(s).`);
    } catch (err) {
      console.error('Erreur suspension en lot:', err);
      toast.erreur('Erreur', 'Impossible de suspendre les boutiques expirées.');
    } finally {
      setSuspensionLotEnCours(false);
    }
  };

  const ouvrirJournalBoutique = async (b: InfosBoutique) => {
    setBoutiqueJournal(b);
    setJournalLogs([]);
    setJournalChargement(true);
    try {
      const logs = await fsListerAuditLogs(b.shopId, 50);
      setJournalLogs(logs);
    } catch (err) {
      console.error('Erreur chargement journal audit:', err);
      toast.erreur('Erreur', "Impossible de charger le journal d'audit.");
    } finally {
      setJournalChargement(false);
    }
  };

  const copierRappelWhatsApp = async (b: InfosBoutique) => {
    const etat = etatsAbonnement[b.shopId] ?? evaluerStatutAbonnement(b);
    const message = construireMessageRappelAbonnement(b, etat);
    await copierTexte(`rappel-${b.shopId}`, message, 'Rappel WhatsApp copié');
  };

  const ouvrirEdition = (b: InfosBoutique) => {
    setBoutiqueEdition(b);
    setNomEdit(b.name);
    setNoteEdit(b.note ?? '');
    setForfaitEdit(typeof b.forfaitMensuel === 'number' ? String(b.forfaitMensuel) : '');
    setDateFinEdit(b.dateFinAbonnement ?? '');
    setStatutAbEdit(b.statutAbonnement ?? 'actif');
    setTelGerantEdit(b.telephoneGerant ?? '');
    setEmailGerantEdit('');
    setEmailGerantEditInitial('');
    setEmailGerantEditHash(null);
    setEmailGerantEditNom('');
    setCodeMaitreEdit('');
    if (b.shopId === SHOP_ID_PRINCIPAL) {
      setEmailGerantEditChargement(false);
      return;
    }
    const shopCible = b.shopId;
    setEmailGerantEditChargement(true);
    void fsListerEmailsBoutique(shopCible)
      .then((liste) => {
        setBoutiqueEdition((courante) => {
          if (!courante || courante.shopId !== shopCible) return courante;
          const nonSuper = liste.filter(
            (item) => item.email.trim().toLowerCase() !== ADMIN_EMAIL.toLowerCase()
          );
          const principal = nonSuper.find((item) => item.role === 'admin') ?? nonSuper[0];
          if (principal) {
            setEmailGerantEdit(principal.email);
            setEmailGerantEditInitial(principal.email.trim().toLowerCase());
            setEmailGerantEditHash(principal.id);
            setEmailGerantEditNom(principal.nom);
          }
          return courante;
        });
      })
      .catch((err) => {
        console.error('Erreur lecture email gérant:', err);
      })
      .finally(() => {
        setEmailGerantEditChargement(false);
      });
  };

  const soumettreEdition = async (e: FormEvent) => {
    e.preventDefault();
    if (!boutiqueEdition || !nomEdit.trim()) return;
    const nouveauPin = codeMaitreEdit.trim();
    if (nouveauPin) {
      const checkPin = await validerPinBoutiqueAsync(nouveauPin);
      if (!checkPin.valide) {
        toast.erreur(
          'Code PIN invalide',
          checkPin.erreur ?? 'Le code PIN doit contenir exactement 4 chiffres.'
        );
        return;
      }
    }
    const emailPropre = emailGerantEdit.trim().toLowerCase();
    const emailModifie =
      boutiqueEdition.shopId !== SHOP_ID_PRINCIPAL &&
      !emailGerantEditChargement &&
      emailPropre !== emailGerantEditInitial;
    if (emailModifie && emailPropre) {
      if (!REGEX_EMAIL.test(emailPropre)) {
        toast.erreur('Email invalide', "L'adresse Gmail du gérant n'est pas valide.");
        return;
      }
      if (emailPropre === ADMIN_EMAIL.toLowerCase()) {
        toast.attention(
          'Compte déjà administrateur',
          'Saisissez l’adresse Gmail du gérant : votre compte Super Admin a déjà accès à toutes les boutiques.'
        );
        return;
      }
    }
    setEditionEnCours(true);
    try {
      const forfaitVal = forfaitEdit.trim() ? Number(forfaitEdit.trim()) : undefined;
      const forfaitPropre =
        forfaitVal !== undefined && Number.isFinite(forfaitVal) && forfaitVal >= 0
          ? forfaitVal
          : undefined;
      await fsModifierBoutique(boutiqueEdition.shopId, {
        name: nomEdit.trim(),
        note: noteEdit.trim(),
        ...(forfaitPropre !== undefined ? { forfaitMensuel: forfaitPropre } : {}),
        dateFinAbonnement: dateFinEdit.trim(),
        statutAbonnement: statutAbEdit,
        telephoneGerant: telGerantEdit.trim(),
      });
      let sessionVerMaj: number | undefined;
      if (emailModifie && emailPropre && firebaseUser) {
        const nomContact = emailGerantEditNom.trim() || nomEdit.trim();
        if (emailGerantEditHash) {
          const { emailChange } = await fsRemplacerEmailAutorise(
            emailGerantEditHash,
            emailPropre,
            nomContact,
            'admin',
            firebaseUser.uid,
            boutiqueEdition.shopId
          );
          if (emailChange) {
            sessionVerMaj = await fsForcerDeconnexionBoutique(boutiqueEdition.shopId);
            journaliser(
              boutiqueEdition.shopId,
              'deconnexion_forcee',
              `Email gérant remplacé (${emailGerantEditInitial} → ${emailPropre})`
            );
          }
        } else {
          await fsAjouterEmailAutorise(
            emailPropre,
            nomContact,
            'admin',
            firebaseUser.uid,
            boutiqueEdition.shopId
          );
        }
        const listeEmails = await fsListerEmailsBoutique(boutiqueEdition.shopId);
        setStats((prev) => ({
          ...prev,
          [boutiqueEdition.shopId]: {
            ...(prev[boutiqueEdition.shopId] ?? { produits: 0, ventes: 0, emails: 0, caTotal: 0 }),
            emails: listeEmails.length,
          },
        }));
      }
      if (nouveauPin) {
        await fsModifierMotDePasseBoutique(boutiqueEdition.shopId, nouveauPin);
        journaliser(
          boutiqueEdition.shopId,
          'mot_de_passe_reinitialise',
          `Code PIN admin défini/modifié par le Super Admin`
        );
      }
      if (
        dateFinEdit.trim() !== (boutiqueEdition.dateFinAbonnement ?? '') ||
        statutAbEdit !== (boutiqueEdition.statutAbonnement ?? 'actif') ||
        forfaitPropre !== boutiqueEdition.forfaitMensuel
      ) {
        journaliser(
          boutiqueEdition.shopId,
          'abonnement_modifie',
          `Échéance : ${dateFinEdit.trim() || '—'}, statut : ${statutAbEdit}${
            forfaitPropre !== undefined ? `, forfait : ${forfaitPropre} FCFA` : ''
          }`
        );
      }
      setBoutiques((prev) =>
        prev.map((item) =>
          item.shopId === boutiqueEdition.shopId
            ? {
                ...item,
                name: nomEdit.trim(),
                note: noteEdit.trim() || undefined,
                ...(forfaitPropre !== undefined ? { forfaitMensuel: forfaitPropre } : {}),
                dateFinAbonnement: dateFinEdit.trim() || undefined,
                statutAbonnement: statutAbEdit,
                telephoneGerant: telGerantEdit.trim() || undefined,
                ...(sessionVerMaj !== undefined ? { sessionVersion: sessionVerMaj } : {}),
                ...(nouveauPin ? { pinDefini: true } : {}),
              }
            : item
        )
      );
      setBoutiqueEdition(null);
      setCodeMaitreEdit('');
      toast.succes(
        'Boutique mise à jour',
        emailModifie && emailPropre
          ? 'Informations et email du gérant enregistrés.'
          : nouveauPin
            ? 'Informations et code PIN admin enregistrés.'
            : 'Les informations ont été enregistrées.'
      );
    } catch (err) {
      console.error('Erreur édition boutique:', err);
      toast.erreur('Erreur', 'Impossible de mettre à jour la boutique.');
    } finally {
      setEditionEnCours(false);
    }
  };

  const ouvrirEmailsBoutique = async (b: InfosBoutique) => {
    setBoutiqueEmails(b);
    setEmailAjout('');
    setNomEmailAjout('');
    setRoleEmailAjout('admin');
    setEmailEnEdition(null);
    setEmailsChargement(true);
    try {
      const liste = await fsListerEmailsBoutique(b.shopId);
      setEmailsListe(liste);
    } catch (err) {
      console.error('Erreur lecture emails boutique:', err);
      toast.erreur('Erreur', 'Impossible de charger les comptes autorisés.');
      setEmailsListe([]);
    } finally {
      setEmailsChargement(false);
    }
  };

  const soumettreEmailBoutique = async (e: FormEvent) => {
    e.preventDefault();
    if (!boutiqueEmails || !firebaseUser) return;
    const emailPropre = emailAjout.trim().toLowerCase();
    if (!REGEX_EMAIL.test(emailPropre)) {
      toast.erreur('Email invalide', 'Saisissez une adresse Google valide.');
      return;
    }
    if (emailPropre === ADMIN_EMAIL.toLowerCase()) {
      toast.attention(
        'Compte déjà administrateur',
        'Saisissez l’adresse Gmail du gérant : votre compte Super Admin a déjà accès à toutes les boutiques.'
      );
      return;
    }
    setEmailEnCours(true);
    try {
      await fsAjouterEmailAutorise(
        emailPropre,
        nomEmailAjout.trim() || emailPropre,
        roleEmailAjout,
        firebaseUser.uid,
        boutiqueEmails.shopId
      );
      const liste = await fsListerEmailsBoutique(boutiqueEmails.shopId);
      setEmailsListe(liste);
      setStats((prev) => ({
        ...prev,
        [boutiqueEmails.shopId]: {
          ...(prev[boutiqueEmails.shopId] ?? { produits: 0, ventes: 0, emails: 0, caTotal: 0 }),
          emails: liste.length,
        },
      }));
      setEmailAjout('');
      setNomEmailAjout('');
      toast.succes('Compte autorisé', `${emailPropre} a été ajouté à ${boutiqueEmails.name}.`);
    } catch (err) {
      console.error('Erreur ajout email boutique:', err);
      toast.erreur('Erreur', "Impossible d'autoriser ce compte Google.");
    } finally {
      setEmailEnCours(false);
    }
  };

  const commencerEditionEmail = (item: EmailAutorise) => {
    setEmailEnEdition(item);
    setEmailEditVal(item.email);
    setNomEmailEdit(item.nom);
    setRoleEmailEdit(item.role);
    setDeconnecterAncienEdit(true);
  };

  const sauvegarderEditionEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!boutiqueEmails || !firebaseUser || !emailEnEdition) return;
    const emailPropre = emailEditVal.trim().toLowerCase();
    if (!REGEX_EMAIL.test(emailPropre)) {
      toast.erreur('Email invalide', 'Saisissez une adresse Google valide.');
      return;
    }
    if (emailPropre === ADMIN_EMAIL.toLowerCase()) {
      toast.attention(
        'Compte déjà administrateur',
        'Saisissez l’adresse Gmail du gérant : votre compte Super Admin a déjà accès à toutes les boutiques.'
      );
      return;
    }
    setEmailEnCours(true);
    try {
      const ancienEmail = emailEnEdition.email;
      const { emailChange } = await fsRemplacerEmailAutorise(
        emailEnEdition.id,
        emailPropre,
        nomEmailEdit.trim() || emailPropre,
        roleEmailEdit,
        firebaseUser.uid,
        boutiqueEmails.shopId
      );
      if (emailChange && deconnecterAncienEdit) {
        const nouvelleVersion = await fsForcerDeconnexionBoutique(boutiqueEmails.shopId);
        setBoutiques((prev) =>
          prev.map((b) =>
            b.shopId === boutiqueEmails.shopId
              ? { ...b, sessionVersion: nouvelleVersion }
              : b
          )
        );
        setBoutiqueEmails((prev) =>
          prev && prev.shopId === boutiqueEmails.shopId
            ? { ...prev, sessionVersion: nouvelleVersion }
            : prev
        );
        journaliser(
          boutiqueEmails.shopId,
          'deconnexion_forcee',
          `Email gérant remplacé (${ancienEmail} → ${emailPropre})`
        );
      }
      const liste = await fsListerEmailsBoutique(boutiqueEmails.shopId);
      setEmailsListe(liste);
      setStats((prev) => ({
        ...prev,
        [boutiqueEmails.shopId]: {
          ...(prev[boutiqueEmails.shopId] ?? { produits: 0, ventes: 0, emails: 0, caTotal: 0 }),
          emails: liste.length,
        },
      }));
      setEmailEnEdition(null);
      toast.succes(
        emailChange ? 'Adresse Gmail remplacée' : 'Compte mis à jour',
        emailChange
          ? `${ancienEmail} a été remplacé par ${emailPropre}.`
          : `Les informations de ${emailPropre} ont été enregistrées.`
      );
    } catch (err) {
      console.error('Erreur modification email boutique:', err);
      toast.erreur('Erreur', 'Impossible de modifier ce compte Google.');
    } finally {
      setEmailEnCours(false);
    }
  };

  const retirerEmailBoutique = async (emailHash: string, email: string) => {
    if (!boutiqueEmails) return;
    setEmailEnCours(true);
    try {
      await fsSupprimerEmailAutorise(emailHash, boutiqueEmails.shopId);
      const suivante = emailsListe.filter((item) => item.id !== emailHash);
      setEmailsListe(suivante);
      if (emailEnEdition?.id === emailHash) {
        setEmailEnEdition(null);
      }
      setStats((prev) => ({
        ...prev,
        [boutiqueEmails.shopId]: {
          ...(prev[boutiqueEmails.shopId] ?? { produits: 0, ventes: 0, emails: 0, caTotal: 0 }),
          emails: suivante.length,
        },
      }));
      toast.succes('Accès retiré', `${email} ne peut plus accéder à ${boutiqueEmails.name}.`);
    } catch (err) {
      console.error('Erreur suppression email boutique:', err);
      toast.erreur('Erreur', "Impossible de retirer ce compte.");
    } finally {
      setEmailEnCours(false);
    }
  };

  const confirmerSuppression = async () => {
    if (!boutiqueSuppression) return;
    if (confirmationSuppression.trim() !== boutiqueSuppression.shopId) return;
    setSuppressionEnCours(true);
    try {
      const id = boutiqueSuppression.shopId;
      await fsSupprimerBoutique(id);
      await purgerCacheLocalBoutique(id);
      purgerFileAttenteBoutique(id);
      setBoutiques((prev) => prev.filter((item) => item.shopId !== id));
      setStats((prev) => {
        const copie = { ...prev };
        delete copie[id];
        return copie;
      });
      setBoutiqueSuppression(null);
      setConfirmationSuppression('');
      toast.succes('Boutique supprimée', `La boutique « ${id} » et ses données ont été retirées.`);
      if (shopIdActif === id) {
        onOuvrirBoutique(SHOP_ID_PRINCIPAL);
      }
    } catch (err) {
      console.error('Erreur suppression boutique:', err);
      toast.erreur('Erreur', 'Impossible de supprimer cette boutique.');
    } finally {
      setSuppressionEnCours(false);
    }
  };

  const inputClass =
    'h-9 w-full min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500';

  return (
    <div className="space-y-3">
      {/* Barre d'actions Super Admin */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:p-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRetourParametres}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Retour aux paramètres"
            aria-label="Retour aux paramètres"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0A3072] text-white dark:bg-blue-700">
            <Shield className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base">
              Gestion multi-boutiques
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Données isolées par boutique — sans redéploiement
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalRaccourci(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Monitor className="h-3.5 w-3.5" />
            Icône PC
          </button>
          <a
            href="/Documentation_GEST_COM_PRO.docx"
            download="Documentation_GEST_COM_PRO.docx"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FileText className="h-3.5 w-3.5" />
            Doc Word
          </a>
          <button
            type="button"
            onClick={() => void chargerBoutiques()}
            disabled={chargement}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${chargement ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
          <button
            type="button"
            onClick={ouvrirModalCreation}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white hover:bg-blue-900 dark:bg-blue-700 dark:hover:bg-blue-600"
          >
            <Plus className="h-4 w-4" />
            Nouvelle boutique
          </button>
        </div>
      </div>

      {/* Résumé chiffré global SaaS */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            Boutiques actives
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-slate-900 dark:text-slate-100">
            {nbActives}
            <span className="ml-1 text-xs font-semibold text-slate-400">/ {boutiques.length}</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            CA global cumulé
          </div>
          <div className="mt-0.5 truncate text-lg font-extrabold text-[#0A3072] dark:text-blue-400 sm:text-xl">
            {Math.round(caGlobalTotal).toLocaleString('fr-FR')}
            <span className="ml-1 text-[11px] font-semibold text-slate-400">FCFA</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Revenus mensuels prévus
          </div>
          <div className="mt-0.5 truncate text-lg font-extrabold text-emerald-700 dark:text-emerald-400 sm:text-xl">
            {Math.round(revenusMensuelsPrevus).toLocaleString('fr-FR')}
            <span className="ml-1 text-[11px] font-semibold text-slate-400">FCFA</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-amber-700 dark:text-amber-400">
            Expirées / à relancer
          </div>
          <div className="mt-0.5 text-xl font-extrabold text-amber-700 dark:text-amber-400">
            {nbARelancer}
          </div>
        </div>
      </div>

      {/* Filtres & recherche */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'toutes', label: `Toutes (${boutiques.length})` },
              { id: 'actives', label: `Actives (${nbActives})` },
              { id: 'relance', label: `À relancer (${nbARelancer})` },
              { id: 'suspendues', label: `Suspendues (${nbSuspendues})` },
            ] as Array<{ id: FiltreBoutiques; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFiltre(tab.id)}
              className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                filtre === tab.id
                  ? 'bg-[#0A3072] text-white dark:bg-blue-700'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {boutiquesExpireesActives.length > 0 && (
          <button
            type="button"
            disabled={suspensionLotEnCours}
            onClick={() => void suspendreBoutiquesExpirees()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <PauseCircle className="h-3.5 w-3.5" />
            {suspensionLotEnCours
              ? 'Suspension...'
              : `Suspendre les expirées (${boutiquesExpireesActives.length})`}
          </button>
        )}
      </div>

      {/* Recherche */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={recherche}
          onChange={(e) => setRecherche(e.target.value)}
          placeholder="Rechercher une boutique par nom, code, téléphone ou note..."
          className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
      </div>

      {erreurChargement && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {erreurChargement}
        </div>
      )}

      {/* Liste des boutiques */}
      {chargement ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Chargement des boutiques...
        </div>
      ) : boutiquesFiltrees.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <Store className="mx-auto mb-2 h-8 w-8 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Aucune boutique trouvée
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Créez une nouvelle boutique pour obtenir son lien unique prêt à partager.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {boutiquesFiltrees.map((b) => {
            const st = stats[b.shopId];
            const estCourante = b.shopId === shopIdActif;
            const estPrincipale = b.shopId === SHOP_ID_PRINCIPAL;
            const occupe = actionEnCoursId === b.shopId;
            const etatAb = etatsAbonnement[b.shopId] ?? evaluerStatutAbonnement(b);
            const telNettoye = (b.telephoneGerant ?? '').replace(/[^\d]/g, '');
            const msgWa = encodeURIComponent(construireMessageRappelAbonnement(b, etatAb));

            return (
              <div
                key={b.shopId}
                className={`rounded-xl border bg-white p-3 transition-colors dark:bg-slate-900 sm:p-4 ${
                  estCourante
                    ? 'border-[#0A3072] dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {b.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {b.shopId}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            b.actif
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          • {b.actif ? 'Active' : 'Suspendue'}
                        </span>
                        {!estPrincipale && (
                          <span
                            className={`text-[11px] font-semibold ${
                              etatAb.estExpire
                                ? 'text-red-700 dark:text-red-400'
                                : etatAb.aRelancer
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            • {etatAb.libelle}
                          </span>
                        )}
                        {!estPrincipale && b.pinDefini === false && (
                          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                            • PIN à définir
                          </span>
                        )}
                        {estCourante && (
                          <span className="text-[11px] font-semibold text-[#0A3072] dark:text-blue-400">
                            • Ouverte ici
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>{st ? `${st.produits} produit(s)` : '—'}</span>
                        <span>{st ? `${st.ventes} vente(s)` : '—'}</span>
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {st ? `CA : ${Math.round(st.caTotal).toLocaleString('fr-FR')} FCFA` : '—'}
                        </span>
                        <span>{st ? `${st.emails} compte(s) Google` : '—'}</span>
                        {typeof b.forfaitMensuel === 'number' && b.forfaitMensuel > 0 && (
                          <span>
                            Forfait : {b.forfaitMensuel.toLocaleString('fr-FR')} FCFA/mois
                          </span>
                        )}
                        {b.dateFinAbonnement && (
                          <span>Échéance : {b.dateFinAbonnement}</span>
                        )}
                        {b.note && (
                          <span className="truncate text-slate-600 dark:text-slate-300">
                            Note : {b.note}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOuvrirBoutique(b.shopId)}
                      disabled={estCourante}
                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0A3072] px-2.5 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-600"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {estCourante ? 'Active' : 'Ouvrir'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void copierLien(b.shopId)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {copieId === b.shopId ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copieId === b.shopId ? 'Copié' : 'Lien'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void ouvrirEmailsBoutique(b)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Accès
                    </button>

                    <button
                      type="button"
                      onClick={() => setBoutiqueCa(b)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-[#0A3072] hover:bg-blue-100 dark:border-blue-800/70 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
                      title="Voir le chiffre d'affaires complet"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      CA complet
                    </button>

                    <button
                      type="button"
                      onClick={() => void ouvrirJournalBoutique(b)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      title="Voir le journal d'audit"
                    >
                      <History className="h-3.5 w-3.5" />
                      Journal
                    </button>

                    {!estPrincipale && (
                      <button
                        type="button"
                        disabled={occupe}
                        onClick={() => ouvrirModalAbonnement(b)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300"
                        title="Définir ou prolonger l'abonnement de la durée voulue"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        Abonnement
                      </button>
                    )}

                    {!estPrincipale && (
                      telNettoye.length >= 8 ? (
                        <a
                          href={`https://wa.me/${telNettoye}?text=${msgWa}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800/60 dark:bg-slate-800 dark:text-emerald-400"
                          title="Envoyer un rappel WhatsApp"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          Rappel WhatsApp
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void copierRappelWhatsApp(b)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          title="Copier le message de rappel WhatsApp"
                        >
                          {copieCle === `rappel-${b.shopId}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <MessageCircle className="h-3.5 w-3.5" />
                          )}
                          Rappel WhatsApp
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      disabled={occupe}
                      onClick={() => void forcerDeconnexionBoutique(b)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-amber-950/40 dark:hover:text-amber-300"
                      title="Déconnecter à distance tous les appareils de cette boutique"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Déconnecter
                    </button>

                    <button
                      type="button"
                      onClick={() => ouvrirEdition(b)}
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold ${
                        !estPrincipale && b.pinDefini === false
                          ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                      title="Modifier ou définir le code PIN"
                      aria-label={`Modifier ${b.name}`}
                    >
                      {!estPrincipale && b.pinDefini === false ? (
                        <>
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Définir PIN</span>
                        </>
                      ) : (
                        <Edit3 className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {!estPrincipale && (
                      <button
                        type="button"
                        disabled={occupe}
                        onClick={() => void basculerStatutBoutique(b)}
                        className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold disabled:opacity-50 ${
                          b.actif
                            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                        }`}
                      >
                        {b.actif ? (
                          <PauseCircle className="h-3.5 w-3.5" />
                        ) : (
                          <PlayCircle className="h-3.5 w-3.5" />
                        )}
                        {b.actif ? 'Suspendre' : 'Réactiver'}
                      </button>
                    )}

                    {!estPrincipale && (
                      <button
                        type="button"
                        onClick={() => {
                          setBoutiqueSuppression(b);
                          setConfirmationSuppression('');
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                        title="Supprimer"
                        aria-label={`Supprimer ${b.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal création de boutique */}
      {modalCreation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {boutiqueCreee ? 'Boutique prête' : 'Créer une nouvelle boutique'}
              </h3>
              <button
                type="button"
                onClick={() => setModalCreation(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {boutiqueCreee ? (
              <div className="space-y-3">
                <p className="text-sm text-slate-700 dark:text-slate-300">
                  La boutique <strong>{boutiqueCreee.boutique.name}</strong> est prête et isolée. Envoyez ces accès directement à son gérant :
                </p>

                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/70">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Lien d&apos;accès (à ouvrir dans Chrome / Safari pour installer)
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="min-w-0 font-mono text-xs break-all text-slate-900 dark:text-slate-100">
                        {construireLienBoutique(boutiqueCreee.boutique.shopId)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void copierTexte(
                            'lien',
                            construireLienBoutique(boutiqueCreee.boutique.shopId),
                            'Lien copié'
                          )
                        }
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                      >
                        {copieCle === 'lien' ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        Copier
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-2 dark:border-slate-700">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Code PIN admin (4 chiffres)
                    </div>
                    {boutiqueCreee.pinInitial ? (
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold tracking-widest text-[#0A3072] dark:text-blue-400">
                          {boutiqueCreee.pinInitial}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void copierTexte(
                              'pin',
                              boutiqueCreee.pinInitial ?? '',
                              'Code PIN copié'
                            )
                          }
                          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                        >
                          {copieCle === 'pin' ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copier
                        </button>
                      </div>
                    ) : (
                      <div className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                        Non défini — vous pourrez l&apos;attribuer plus tard via le bouton{' '}
                        <strong>Définir PIN</strong>.
                      </div>
                    )}
                  </div>

                  {boutiqueCreee.emailProprietaire && (
                    <div className="space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-600 dark:border-slate-700 dark:text-slate-300">
                      <div>
                        Compte Google autorisé :{' '}
                        <strong className="font-mono">{boutiqueCreee.emailProprietaire}</strong>
                      </div>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        Données protégées et synchronisées en temps réel sur tous les appareils du
                        gérant.
                      </p>
                    </div>
                  )}
                </div>

                {!boutiqueCreee.emailProprietaire && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                    Pour éviter de connecter votre propre compte Google sur l&apos;ordinateur du
                    client, ajoutez plutôt l&apos;email Gmail du gérant via le bouton{' '}
                    <strong>Accès</strong>.
                  </p>
                )}

                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void copierTexte(
                        'message',
                        construireMessageAccesBoutique({
                          nom: boutiqueCreee.boutique.name,
                          lien: construireLienBoutique(boutiqueCreee.boutique.shopId),
                          pin: boutiqueCreee.pinInitial,
                          emailProprietaire: boutiqueCreee.emailProprietaire,
                        }),
                        'Message complet copié'
                      )
                    }
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    {copieCle === 'message' ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copieCle === 'message' ? 'Copié' : 'Copier tout (WhatsApp)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setModalCreation(false);
                      onOuvrirBoutique(boutiqueCreee.boutique.shopId);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white hover:bg-blue-900"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Ouvrir cette boutique
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void soumettreCreation(e)} className="space-y-3">
                {erreurForm && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    {erreurForm}
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Type de boutique / commerce
                  </label>
                  <select
                    value={typeBoutiqueNew}
                    onChange={(e) => {
                      const nextId = e.target.value as TypeBoutiqueId;
                      setTypeBoutiqueNew(nextId);
                    }}
                    className={inputClass}
                  >
                    {TYPES_BOUTIQUE.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nom de la boutique *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={nomNew}
                      onChange={(e) => gererNomNewChange(e.target.value)}
                      placeholder={`Ex: ${obtenirTypeBoutique(typeBoutiqueNew).exempleNom}`}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Code unique (lien) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={slugNew}
                      onChange={(e) => {
                        setSlugModifieManuellement(true);
                        setSlugNew(e.target.value);
                      }}
                      placeholder="ma-boutique"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Sous-titre / activité
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={sousTitreNew}
                      onChange={(e) => setSousTitreNew(e.target.value)}
                      placeholder={obtenirTypeBoutique(typeBoutiqueNew).sousTitreDefaut}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Devise
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={deviseNew}
                      onChange={(e) => setDeviseNew(e.target.value)}
                      placeholder="FCFA"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Téléphone
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={telephoneNew}
                      onChange={(e) => setTelephoneNew(e.target.value)}
                      placeholder="+223 ..."
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Adresse
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={adresseNew}
                      onChange={(e) => setAdresseNew(e.target.value)}
                      placeholder="Ville / Quartier"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nom du gérant
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={nomGerantNew}
                      onChange={(e) => setNomGerantNew(e.target.value)}
                      placeholder="Admin"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Code PIN admin (4 chiffres — optionnel)
                    </label>
                    <div className="flex gap-1.5">
                      <div className="relative flex-1">
                        <input
                          type={afficherCodeNew ? 'text' : 'password'}
                          inputMode="numeric"
                          pattern="[0-9]{4}"
                          maxLength={4}
                          value={codeMaitreNew}
                          onChange={(e) =>
                            setCodeMaitreNew(e.target.value.replace(/\D/g, '').slice(0, 4))
                          }
                          placeholder="Définir maintenant ou plus tard"
                          className={`${inputClass} pr-8 font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal`}
                        />
                        <button
                          type="button"
                          onClick={() => setAfficherCodeNew((v) => !v)}
                          className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                          aria-label={afficherCodeNew ? 'Masquer' : 'Afficher'}
                        >
                          {afficherCodeNew ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCodeMaitreNew(genererPinInitial());
                          setAfficherCodeNew(true);
                        }}
                        className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                        title="Générer un code PIN à 4 chiffres"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Générer
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Email Google du gérant (recommandé)
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={emailOwnerNew}
                    onChange={(e) => setEmailOwnerNew(e.target.value)}
                    placeholder="gerant@gmail.com"
                    className={inputClass}
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Mettez le Gmail du gérant (pas le vôtre) : données isolées, protégées et
                    synchronisées en temps réel sur tous ses appareils.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Forfait mensuel (FCFA)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={500}
                      value={forfaitNew}
                      onChange={(e) => setForfaitNew(e.target.value)}
                      placeholder="Ex: 15000"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Téléphone gérant (WhatsApp)
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={telGerantNew}
                      onChange={(e) => setTelGerantNew(e.target.value)}
                      placeholder="Ex: 22370000000"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Statut d&apos;abonnement
                    </label>
                    <select
                      value={statutAbNew}
                      onChange={(e) => setStatutAbNew(e.target.value as StatutAbonnement)}
                      className={inputClass}
                    >
                      <option value="actif">Actif</option>
                      <option value="essai">Essai</option>
                      <option value="en_retard">En retard</option>
                      <option value="expire">Expiré</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Fin d&apos;abonnement
                    </label>
                    <input
                      type="date"
                      value={dateFinNew}
                      onChange={(e) => setDateFinNew(e.target.value)}
                      className={`${inputClass} block appearance-none`}
                    />
                    <div className="mt-1.5 flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={dureeNewNb}
                        onChange={(e) => setDureeNewNb(e.target.value)}
                        aria-label="Durée d'abonnement"
                        className="h-7 w-16 rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                      <select
                        value={dureeNewUnite}
                        onChange={(e) => setDureeNewUnite(e.target.value as UniteDureeAbonnement)}
                        aria-label="Unité de durée"
                        className="h-7 rounded border border-slate-200 bg-white px-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      >
                        <option value="jours">jour(s)</option>
                        <option value="mois">mois</option>
                        <option value="ans">an(s)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const n = Math.max(1, Math.floor(Number(dureeNewNb) || 1));
                          setDateFinNew(prolongerDateAbonnementParUnite(undefined, n, dureeNewUnite));
                        }}
                        className="h-7 rounded bg-[#0A3072] px-2 text-[11px] font-semibold text-white hover:bg-blue-900"
                      >
                        Appliquer
                      </button>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {[
                        { label: '+7 j', q: 7, u: 'jours' as UniteDureeAbonnement },
                        { label: '+1 mois', q: 1, u: 'mois' as UniteDureeAbonnement },
                        { label: '+3 mois', q: 3, u: 'mois' as UniteDureeAbonnement },
                        { label: '+6 mois', q: 6, u: 'mois' as UniteDureeAbonnement },
                        { label: '+1 an', q: 1, u: 'ans' as UniteDureeAbonnement },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            setDateFinNew(prolongerDateAbonnementParUnite(undefined, p.q, p.u))
                          }
                          className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Note interne (visible uniquement par vous)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={noteNew}
                    onChange={(e) => setNoteNew(e.target.value)}
                    placeholder="Ex: Modalités de paiement, contact..."
                    className={inputClass}
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={catalogueVideNew}
                    onChange={(e) => setCatalogueVideNew(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0A3072]"
                  />
                  <span>
                    Démarrer avec un catalogue vide (recommandé)
                    <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      Décoché : crée automatiquement les catégories pour «{' '}
                      {obtenirTypeBoutique(typeBoutiqueNew).label} » (
                      {obtenirTypeBoutique(typeBoutiqueNew)
                        .categoriesDeBase.map((c) => c.nom)
                        .join(', ')}
                      ).
                    </span>
                  </span>
                </label>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setModalCreation(false)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={creationEnCours}
                    className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                  >
                    {creationEnCours ? 'Création...' : 'Créer la boutique'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Modal édition rapide */}
      {boutiqueEdition && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <form
            onSubmit={(e) => void soumettreEdition(e)}
            className="max-h-[90dvh] w-full max-w-md space-y-3 overflow-y-auto overflow-x-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Modifier « {boutiqueEdition.shopId} »
              </h3>
              <button
                type="button"
                onClick={() => setBoutiqueEdition(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nom affiché
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={nomEdit}
                onChange={(e) => setNomEdit(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Forfait mensuel (FCFA)
                </label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={forfaitEdit}
                  onChange={(e) => setForfaitEdit(e.target.value)}
                  placeholder="Ex: 15000"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Téléphone gérant (WhatsApp)
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={telGerantEdit}
                  onChange={(e) => setTelGerantEdit(e.target.value)}
                  placeholder="Ex: 22370000000"
                  className={inputClass}
                />
              </div>
            </div>
            {boutiqueEdition.shopId !== SHOP_ID_PRINCIPAL && (
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Email Google du gérant
                </label>
                <input
                  type="email"
                  maxLength={160}
                  disabled={emailGerantEditChargement}
                  value={emailGerantEdit}
                  onChange={(e) => setEmailGerantEdit(e.target.value)}
                  placeholder={
                    emailGerantEditChargement ? 'Chargement...' : 'gerant@gmail.com'
                  }
                  className={`${inputClass} disabled:opacity-60`}
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {emailGerantEditHash &&
                  emailGerantEdit.trim().toLowerCase() !== emailGerantEditInitial &&
                  emailGerantEdit.trim()
                    ? 'Remplacera l’ancien Gmail et déconnectera immédiatement les anciens appareils.'
                    : 'Données isolées et synchronisées en temps réel sur tous les appareils du gérant.'}
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Statut d&apos;abonnement
                </label>
                <select
                  value={statutAbEdit}
                  onChange={(e) => setStatutAbEdit(e.target.value as StatutAbonnement)}
                  className={inputClass}
                >
                  <option value="actif">Actif</option>
                  <option value="essai">Essai</option>
                  <option value="en_retard">En retard</option>
                  <option value="expire">Expiré</option>
                </select>
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Fin d&apos;abonnement
                </label>
                <input
                  type="date"
                  value={dateFinEdit}
                  onChange={(e) => setDateFinEdit(e.target.value)}
                  className={`${inputClass} block appearance-none`}
                />
                <div className="mt-1.5 flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={dureeEditNb}
                    onChange={(e) => setDureeEditNb(e.target.value)}
                    aria-label="Durée à ajouter"
                    className="h-7 w-16 rounded border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <select
                    value={dureeEditUnite}
                    onChange={(e) => setDureeEditUnite(e.target.value as UniteDureeAbonnement)}
                    aria-label="Unité de durée"
                    className="h-7 rounded border border-slate-200 bg-white px-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    <option value="jours">jour(s)</option>
                    <option value="mois">mois</option>
                    <option value="ans">an(s)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const n = Math.max(1, Math.floor(Number(dureeEditNb) || 1));
                      setDateFinEdit(prolongerDateAbonnementParUnite(dateFinEdit, n, dureeEditUnite));
                    }}
                    className="h-7 rounded bg-[#0A3072] px-2 text-[11px] font-semibold text-white hover:bg-blue-900"
                  >
                    Ajouter
                  </button>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {[
                    { label: '+7 j', q: 7, u: 'jours' as UniteDureeAbonnement },
                    { label: '+1 mois', q: 1, u: 'mois' as UniteDureeAbonnement },
                    { label: '+3 mois', q: 3, u: 'mois' as UniteDureeAbonnement },
                    { label: '+6 mois', q: 6, u: 'mois' as UniteDureeAbonnement },
                    { label: '+1 an', q: 1, u: 'ans' as UniteDureeAbonnement },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setDateFinEdit(prolongerDateAbonnementParUnite(dateFinEdit, p.q, p.u))
                      }
                      className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Note interne
              </label>
              <input
                type="text"
                maxLength={300}
                value={noteEdit}
                onChange={(e) => setNoteEdit(e.target.value)}
                placeholder="Optionnel"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Code PIN admin (4 chiffres — optionnel)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{4}"
                  maxLength={4}
                  value={codeMaitreEdit}
                  onChange={(e) =>
                    setCodeMaitreEdit(e.target.value.replace(/\D/g, '').slice(0, 4))
                  }
                  placeholder={
                    boutiqueEdition.pinDefini === false
                      ? 'Ex: 4821 (non défini actuellement)'
                      : "Laisser vide pour conserver l'actuel"
                  }
                  className={`${inputClass} font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal`}
                />
                <button
                  type="button"
                  onClick={() => setCodeMaitreEdit(genererPinInitial())}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Générer
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBoutiqueEdition(null)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={editionEnCours}
                className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
              >
                {editionEnCours ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal gestion des comptes Google autorisés pour une boutique */}
      {boutiqueEmails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Comptes autorisés — {boutiqueEmails.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ces comptes auront accès uniquement à « {boutiqueEmails.shopId} »
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBoutiqueEmails(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void soumettreEmailBoutique(e)}
              className="mb-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/50"
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  type="email"
                  required
                  value={emailAjout}
                  onChange={(e) => setEmailAjout(e.target.value)}
                  placeholder="compte@gmail.com"
                  className={inputClass}
                />
                <input
                  type="text"
                  maxLength={100}
                  value={nomEmailAjout}
                  onChange={(e) => setNomEmailAjout(e.target.value)}
                  placeholder="Nom (ex: Gérant)"
                  className={inputClass}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={roleEmailAjout}
                  onChange={(e) => setRoleEmailAjout(e.target.value as RoleAssignable)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="admin">Admin boutique</option>
                  <option value="comptable">Comptable</option>
                  <option value="caissier">Caissier</option>
                </select>
                <button
                  type="submit"
                  disabled={emailEnCours}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0A3072] px-3.5 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Autoriser
                </button>
              </div>
            </form>

            {emailsChargement ? (
              <div className="py-4 text-center text-xs text-slate-500">Chargement...</div>
            ) : emailsListe.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Aucun compte Google autorisé pour cette boutique.
              </div>
            ) : (
              <div className="space-y-2">
                {emailsListe.map((item) => {
                  const enEdit = emailEnEdition?.id === item.id;
                  const emailModifie =
                    emailEditVal.trim().toLowerCase() !== item.email.trim().toLowerCase();
                  if (enEdit) {
                    return (
                      <form
                        key={item.id}
                        onSubmit={(e) => void sauvegarderEditionEmail(e)}
                        className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800/70 dark:bg-blue-950/30"
                      >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="email"
                            required
                            maxLength={160}
                            value={emailEditVal}
                            onChange={(e) => setEmailEditVal(e.target.value)}
                            placeholder="nouveau@gmail.com"
                            className={inputClass}
                          />
                          <input
                            type="text"
                            maxLength={100}
                            value={nomEmailEdit}
                            onChange={(e) => setNomEmailEdit(e.target.value)}
                            placeholder="Nom (ex: Gérant)"
                            className={inputClass}
                          />
                        </div>
                        <select
                          value={roleEmailEdit}
                          onChange={(e) => setRoleEmailEdit(e.target.value as RoleAssignable)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 sm:w-auto"
                        >
                          <option value="admin">Admin boutique</option>
                          <option value="comptable">Comptable</option>
                          <option value="caissier">Caissier</option>
                        </select>
                        {emailModifie && (
                          <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-300">
                            <input
                              type="checkbox"
                              checked={deconnecterAncienEdit}
                              onChange={(e) => setDeconnecterAncienEdit(e.target.checked)}
                              className="mt-0.5 rounded border-slate-300 text-[#0A3072]"
                            />
                            <span>
                              Déconnecter immédiatement les anciens appareils connectés avec{' '}
                              <strong className="font-mono">{item.email}</strong>
                            </span>
                          </label>
                        )}
                        <div className="flex justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={emailEnCours}
                            onClick={() => setEmailEnEdition(null)}
                            className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            Annuler
                          </button>
                          <button
                            type="submit"
                            disabled={emailEnCours}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0A3072] px-3 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {emailEnCours ? 'Enregistrement...' : 'Enregistrer'}
                          </button>
                        </div>
                      </form>
                    );
                  }
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.nom} ({LIBELLE_ROLE[item.role]})
                        </div>
                        <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {item.email}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={emailEnCours}
                          onClick={() => commencerEditionEmail(item)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
                          title="Modifier l'adresse Gmail"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={emailEnCours}
                          onClick={() => void retirerEmailBoutique(item.id, item.email)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/40"
                          title="Retirer l'accès"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal confirmation de suppression */}
      {boutiqueSuppression && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <div className="w-full max-w-md space-y-3 rounded-2xl border border-red-200 bg-white p-4 shadow-xl dark:border-red-900/60 dark:bg-slate-900 sm:p-5">
            <h3 className="text-base font-bold text-red-700 dark:text-red-400">
              Supprimer « {boutiqueSuppression.name} » ?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Cette action supprime définitivement tous les produits, ventes, stocks, dépenses et comptes autorisés de cette boutique. Pour confirmer, tapez son code exact :{' '}
              <strong className="font-mono">{boutiqueSuppression.shopId}</strong>
            </p>
            <input
              type="text"
              value={confirmationSuppression}
              onChange={(e) => setConfirmationSuppression(e.target.value)}
              placeholder={boutiqueSuppression.shopId}
              className={`${inputClass} font-mono`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBoutiqueSuppression(null)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={
                  suppressionEnCours ||
                  confirmationSuppression.trim() !== boutiqueSuppression.shopId
                }
                onClick={() => void confirmerSuppression()}
                className="h-9 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {suppressionEnCours ? 'Suppression...' : 'Supprimer définitivement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal journal d'audit */}
      {boutiqueJournal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Journal d&apos;audit — {boutiqueJournal.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  50 dernières actions sensibles enregistrées
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBoutiqueJournal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {journalChargement ? (
              <div className="py-6 text-center text-xs text-slate-500">Chargement du journal...</div>
            ) : journalLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Aucune action enregistrée pour cette boutique.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {journalLogs.map((log) => (
                  <li key={log.id} className="space-y-0.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {LIBELLES_ACTION_AUDIT[log.action] ?? log.action}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formaterDateAudit(log.date)}
                      </span>
                    </div>
                    {log.detail && (
                      <div className="text-slate-600 dark:text-slate-300">{log.detail}</div>
                    )}
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Par : <strong>{log.acteur}</strong> ({log.role})
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Modal durée d'abonnement personnalisée */}
      {boutiqueAbonnement && (() => {
        const qVal = Math.max(1, Math.min(3650, Math.floor(Number(abQuantite) || 1)));
        const apercuDate =
          abMode === 'duree'
            ? prolongerDateAbonnementParUnite(boutiqueAbonnement.dateFinAbonnement, qVal, abUnite)
            : abDateDirecte || '—';
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
            <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:p-5">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    Abonnement — {boutiqueAbonnement.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Échéance actuelle :{' '}
                    <strong>{boutiqueAbonnement.dateFinAbonnement || 'Non définie'}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBoutiqueAbonnement(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={(e) => void soumettreAbonnementPersonnalise(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setAbMode('duree')}
                    className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                      abMode === 'duree'
                        ? 'bg-white text-[#0A3072] shadow-sm dark:bg-slate-900 dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Ajouter une durée
                  </button>
                  <button
                    type="button"
                    onClick={() => setAbMode('date')}
                    className={`h-8 rounded-md text-xs font-semibold transition-colors ${
                      abMode === 'date'
                        ? 'bg-white text-[#0A3072] shadow-sm dark:bg-slate-900 dark:text-blue-400'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Choisir une date
                  </button>
                </div>

                {abMode === 'duree' ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-[1fr_130px] gap-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Nombre
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          required
                          value={abQuantite}
                          onChange={(e) => setAbQuantite(e.target.value)}
                          placeholder="Ex: 2, 15, 6..."
                          className={inputClass}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Unité
                        </label>
                        <select
                          value={abUnite}
                          onChange={(e) => setAbUnite(e.target.value as UniteDureeAbonnement)}
                          className={inputClass}
                        >
                          <option value="jours">Jour(s)</option>
                          <option value="mois">Mois</option>
                          <option value="ans">An(s)</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: '7 jours', q: '7', u: 'jours' as UniteDureeAbonnement },
                        { label: '15 jours', q: '15', u: 'jours' as UniteDureeAbonnement },
                        { label: '1 mois', q: '1', u: 'mois' as UniteDureeAbonnement },
                        { label: '3 mois', q: '3', u: 'mois' as UniteDureeAbonnement },
                        { label: '6 mois', q: '6', u: 'mois' as UniteDureeAbonnement },
                        { label: '1 an', q: '1', u: 'ans' as UniteDureeAbonnement },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setAbQuantite(p.q);
                            setAbUnite(p.u);
                          }}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Nouvelle date de fin
                    </label>
                    <input
                      type="date"
                      required
                      value={abDateDirecte}
                      onChange={(e) => setAbDateDirecte(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Statut
                  </label>
                  <select
                    value={abStatut}
                    onChange={(e) => setAbStatut(e.target.value as StatutAbonnement)}
                    className={inputClass}
                  >
                    <option value="actif">Actif</option>
                    <option value="essai">Essai</option>
                    <option value="en_retard">En retard</option>
                    <option value="expire">Expiré</option>
                  </select>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200">
                  Nouvelle échéance : <strong className="font-mono">{apercuDate}</strong>
                  {abMode === 'duree' && (
                    <span> (+{libelleDureeAbonnement(qVal, abUnite)})</span>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setBoutiqueAbonnement(null)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={abEnCours}
                    className="h-9 rounded-lg bg-[#0A3072] px-4 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                  >
                    {abEnCours ? 'Enregistrement...' : 'Appliquer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Modal CA complet boutique */}
      <ModalCaCompletBoutique
        ouvert={boutiqueCa !== null}
        boutique={boutiqueCa}
        onFermer={() => setBoutiqueCa(null)}
      />

      {/* Modal icône PC / raccourci Super Admin */}
      {modalRaccourci && (() => {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const urlSuperAdmin = `${origin}/?mode=super-admin`;

        const telechargerFichier = (nomFichier: string, contenu: string, mime: string) => {
          const blob = new Blob([contenu], { type: mime });
          const url = URL.createObjectURL(blob);
          const lien = document.createElement('a');
          lien.href = url;
          lien.download = nomFichier;
          document.body.appendChild(lien);
          lien.click();
          document.body.removeChild(lien);
          URL.revokeObjectURL(url);
        };

        const telechargerWindows = () => {
          const contenu = `[InternetShortcut]\r\nURL=${urlSuperAdmin}\r\nIconFile=${origin}/favicon.png\r\nIconIndex=0\r\n`;
          telechargerFichier('GEST COM PRO - Super Admin.url', contenu, 'text/plain;charset=utf-8');
          toast.succes('Raccourci Windows téléchargé !', 'Placez-le sur votre Bureau.');
        };

        const telechargerMac = () => {
          const contenu = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n  <key>URL</key>\n  <string>${urlSuperAdmin.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</string>\n</dict>\n</plist>\n`;
          telechargerFichier(
            'GEST COM PRO - Super Admin.webloc',
            contenu,
            'application/xml;charset=utf-8'
          );
          toast.succes('Raccourci Mac téléchargé !', 'Glissez-le sur votre Bureau.');
        };

        const copierUrl = async () => {
          try {
            await navigator.clipboard.writeText(urlSuperAdmin);
            setCopieCle('raccourci_sa');
            toast.succes('Lien Super Admin copié.');
            setTimeout(() => {
              setCopieCle((prev) => (prev === 'raccourci_sa' ? null : prev));
            }, 2200);
          } catch {
            toast.erreur(
              'Impossible de copier automatiquement.',
              'Sélectionnez le lien manuellement.'
            );
          }
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
            <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/pwa-192x192.png"
                    alt="GEST COM PRO"
                    className="h-12 w-12 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                  />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Icône Super Admin sur PC
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Accès direct à votre espace multi-boutiques
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setModalRaccourci(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  aria-label="Fermer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-4 text-xs text-slate-700 dark:text-slate-300">
                <div>
                  <label className="mb-1 block font-semibold text-slate-900 dark:text-slate-100">
                    Lien direct Super Admin
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={urlSuperAdmin}
                      onFocus={(e) => e.currentTarget.select()}
                      className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-800 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void copierUrl()}
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {copieCle === 'raccourci_sa' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copieCle === 'raccourci_sa' ? 'Copié' : 'Copier'}
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700/80 dark:bg-slate-800/50">
                  <div className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
                    Option 1 — Télécharger un raccourci Bureau
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={telechargerWindows}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#0A3072] px-3 font-semibold text-white hover:bg-blue-900 dark:bg-blue-700 dark:hover:bg-blue-600"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Windows (.url)
                    </button>
                    <button
                      type="button"
                      onClick={telechargerMac}
                      className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Mac (.webloc)
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                    Glissez ensuite le fichier téléchargé sur votre Bureau. Un double-clic ouvrira directement l&apos;espace Super Admin.
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700/80 dark:bg-slate-800/50">
                  <div className="mb-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    Option 2 — Installer comme application (Chrome / Edge)
                  </div>
                  <ol className="list-inside list-decimal space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    <li>Ouvrez le lien direct ci-dessus dans Chrome ou Microsoft Edge.</li>
                    <li>Cliquez sur l&apos;icône <strong>Installer</strong> dans la barre d&apos;adresse (à droite) ou menu <strong>⋮ → Cast, enregistrer et partager → Installer GEST COM PRO</strong>.</li>
                    <li>L&apos;icône <strong>GEST COM PRO</strong> s&apos;affiche sur votre Bureau et votre barre des tâches. Un clic droit dessus propose aussi le raccourci direct <strong>Espace Super Admin</strong>.</li>
                  </ol>
                </div>

                <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Par sécurité, ce raccourci reste strictement verrouillé à votre compte Google Super Admin.
                  </span>
                </p>
              </div>

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setModalRaccourci(false)}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Fermer
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
