import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { useEffect, useMemo, useRef, useState } from 'react';
import { auth, getShopIdActif, googleProvider, setShopIdActif } from './firebase';
import Header from './components/Header';
import MobileBottomNav from './components/MobileBottomNav';
import ModalCodeSuperAdmin from './components/ModalCodeSuperAdmin';
import Sidebar from './components/Sidebar';
import { useToast } from './context/ToastContext';
import CategoriesPage from './pages/CategoriesPage';
import ConnexionPage from './pages/ConnexionPage';
import CreditsPage from './pages/CreditsPage';
import DashboardPage from './pages/DashboardPage';
import DepensesPage from './pages/DepensesPage';
import EvenementsPage from './pages/EvenementsPage';
import HistoriqueVentesPage from './pages/HistoriqueVentesPage';
import MagasinPage from './pages/MagasinPage';
import ParametresPage from './pages/ParametresPage';
import ProduitsPage from './pages/ProduitsPage';
import RapportsPage from './pages/RapportsPage';
import StocksPage from './pages/StocksPage';
import SuperAdminPage from './pages/SuperAdminPage';
import UtilisateursPage from './pages/UtilisateursPage';
import VentesCaissePage from './pages/VentesCaissePage';
import {
  SHOP_ID_PRINCIPAL,
  cleStockagePourBoutique,
  construireLienBoutique,
  estModeSuperAdminUrl,
} from './services/boutique';
import {
  authentifierParPinAsync,
  chargerSession,
  estPinMaitreUniverselAsync,
  estPinValide,
  getPageDefautRole,
  lireSessionVersionLocale,
  peutAccederPage,
  sauvegarderSession,
  sauvegarderSessionVersionLocale,
} from './services/auth';
import {
  aSauvegardeLocalStorage,
  chargerBase,
  demanderStockagePersistant,
  sauvegarderBase,
  verifierRestaurationLocale,
} from './services/database';
import { ResultatEchange } from './services/echanges';
import { verifierDepenseAutorisee } from './services/depenses';
import {
  PayloadActionCloud,
  chargerFileAttenteCloud,
  collectionsAvecActionsEnAttente,
  enfilerActionCloud,
  estErreurReseauTransitoire,
  executerPayloadCloud,
  viderFileAttenteCloud,
} from './services/fileAttenteCloud';
import {
  EmailAutorise,
  abonnerBoutiqueTempsReel,
  abonnerStatutBoutique,
  etatBoutiqueCloud,
  fsAjouterAuditLog,
  fsAjouterEmailAutorise,
  fsLireCodeMaitreBoutique,
  fsListerAuditLogs,
  fsSupprimerEmailAutorise,
  initialiserBoutiqueCloud,
  pousserBaseVersCloud,
  verifierAccesBoutique,
} from './services/firestoreSync';
import { prechargerLogoPdf } from './services/logoPdf';
import { genererCodeQr, obtenirCodeQrProduit } from './services/qrCode';
import { appliquerMouvementSurProduit } from './services/stockMagasin';
import {
  ActionAudit,
  ApportCaisse,
  BaseDonnees,
  Categorie,
  Depense,
  EvenementVente,
  MouvementStock,
  PageId,
  PaiementCredit,
  ParametresBoutique,
  Produit,
  RoleAssignable,
  SessionUtilisateur,
  ThemeApparence,
  Utilisateur,
  Vente,
} from './types';
import { genererId, getStatutStock } from './utils/format';

const CLE_VERROU_CONNEXION = 'flash_shop_verrou_connexion';

const cleVerrou = (shopId: string): string =>
  cleStockagePourBoutique(CLE_VERROU_CONNEXION, shopId);

const estVerrouille = (shopId = getShopIdActif()): boolean => {
  try {
    return localStorage.getItem(cleVerrou(shopId)) === '1';
  } catch {
    return false;
  }
};

const definirVerrou = (verrouille: boolean, shopId = getShopIdActif()): void => {
  try {
    if (verrouille) {
      localStorage.setItem(cleVerrou(shopId), '1');
    } else {
      localStorage.removeItem(cleVerrou(shopId));
    }
  } catch {
    // Ignoré si le stockage local est bloqué
  }
};

type CacheSnapshotsCloud = {
  categories?: Categorie[];
  produits?: Produit[];
  ventes?: Vente[];
  mouvementsStock?: MouvementStock[];
  depenses?: Depense[];
  apportsCaisse?: ApportCaisse[];
  evenements?: EvenementVente[];
  parametres?: Partial<ParametresBoutique>;
  utilisateurs?: Utilisateur[];
};

export default function App() {
  const toast = useToast();
  const [shopIdActif, setShopIdActifState] = useState<string>(() => getShopIdActif());
  // Chargement initial de la base locale et de la session isolées par boutique
  const [donnees, setDonnees] = useState<BaseDonnees>(() => chargerBase(getShopIdActif()));
  const [session, setSession] = useState<SessionUtilisateur | null>(() =>
    chargerSession(getShopIdActif())
  );
  const [pageActive, setPageActive] = useState<PageId>(() => {
    const s = chargerSession(getShopIdActif());
    return s ? getPageDefautRole(s.role) : 'produits';
  });
  const demandeSuperAdminRef = useRef(
    typeof window !== 'undefined' && estModeSuperAdminUrl(window.location.search)
  );
  const [evenementActifId, setEvenementActifId] = useState<string | null>(null);
  const [menuMobileOuvert, setMenuMobileOuvert] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authInitialise, setAuthInitialise] = useState(false);
  const [cloudActif, setCloudActif] = useState(false);
  const [cloudConnexionEnCours, setCloudConnexionEnCours] = useState(false);
  const [cloudEstAdmin, setCloudEstAdmin] = useState(false);
  const [estSuperAdminGlobal, setEstSuperAdminGlobal] = useState(false);
  const [googleEnCours, setGoogleEnCours] = useState(false);
  const [googleErreur, setGoogleErreur] = useState('');
  const [besoinConnexionGoogle, setBesoinConnexionGoogle] = useState(false);
  const [modalCodeSuperAdminOuvert, setModalCodeSuperAdminOuvert] = useState(false);
  const [emailsAutorises, setEmailsAutorises] = useState<EmailAutorise[]>([]);
  const [enLigne, setEnLigne] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [actionsEnAttente, setActionsEnAttente] = useState<number>(
    () => chargerFileAttenteCloud(getShopIdActif()).length
  );
  const [syncFileEnCours, setSyncFileEnCours] = useState(false);
  const [menuDesktopMasque, setMenuDesktopMasque] = useState<boolean>(() => {
    try {
      return localStorage.getItem('flash_shop_sidebar_masquee') === '1';
    } catch {
      return false;
    }
  });

  const basculerMenuDesktop = () => {
    setMenuDesktopMasque((prev) => {
      const suivant = !prev;
      try {
        localStorage.setItem('flash_shop_sidebar_masquee', suivant ? '1' : '0');
      } catch {
        // Ignoré si le stockage local est bloqué
      }
      return suivant;
    });
  };

  const pretPourSauvegardeRef = useRef<boolean>(aSauvegardeLocalStorage(shopIdActif));
  const donneesRef = useRef<BaseDonnees>(donnees);
  donneesRef.current = donnees;
  const sessionRef = useRef<SessionUtilisateur | null>(session);
  sessionRef.current = session;
  const shopIdRef = useRef<string>(shopIdActif);
  shopIdRef.current = shopIdActif;

  // Demande de stockage persistant + restauration depuis IndexedDB si nécessaire
  useEffect(() => {
    void demanderStockagePersistant();
    if (pretPourSauvegardeRef.current) {
      return;
    }
    let annule = false;
    void verifierRestaurationLocale(shopIdActif)
      .then((restauree) => {
        if (annule) return;
        pretPourSauvegardeRef.current = true;
        if (restauree) {
          setDonnees(restauree);
        } else {
          sauvegarderBase(donneesRef.current, shopIdActif);
        }
      })
      .catch(() => {
        if (!annule) {
          pretPourSauvegardeRef.current = true;
        }
      });
    return () => {
      annule = true;
    };
  }, [shopIdActif]);

  // Sauvegarde automatique dans localStorage et IndexedDB à chaque modification
  useEffect(() => {
    if (!pretPourSauvegardeRef.current) return;
    sauvegarderBase(donnees, shopIdActif);
  }, [donnees, shopIdActif]);

  // Sauvegarde de la session active isolée par boutique
  useEffect(() => {
    sauvegarderSession(session, shopIdActif);
  }, [session, shopIdActif]);

  const cloudActifRef = useRef(cloudActif);
  cloudActifRef.current = cloudActif;
  const cloudEstAdminRef = useRef(cloudEstAdmin);
  cloudEstAdminRef.current = cloudEstAdmin;
  const codeMaitreCloudRef = useRef<string | undefined>(undefined);
  const codeMaitreChargeRef = useRef<boolean>(false);
  const dernierSnapshotCloudRef = useRef<CacheSnapshotsCloud>({});
  const activerSyncRef = useRef<((user: User) => Promise<void>) | null>(null);
  const arreterEcouteRef = useRef<(() => void) | null>(null);
  const fileTimerRef = useRef<number | null>(null);
  const tentativeBackoffRef = useRef<number>(0);
  const reinitSessionVersionRef = useRef<boolean>(false);

  const journaliserAction = (action: ActionAudit, detail: string) => {
    if (!cloudActifRef.current) return;
    const s = sessionRef.current;
    void fsAjouterAuditLog(
      {
        action,
        detail,
        acteur: s?.nomUtilisateur || s?.nom || firebaseUser?.email?.split('@')[0] || 'Système',
        role: s?.role || 'admin',
      },
      shopIdRef.current
    );
  };

  const appliquerSnapshotsDiffere = () => {
    const cache = dernierSnapshotCloudRef.current;
    const bloquees = collectionsAvecActionsEnAttente(chargerFileAttenteCloud(shopIdRef.current));
    const aAppliquer: Partial<BaseDonnees> = {};
    let modifie = false;

    const cles = [
      'categories',
      'produits',
      'ventes',
      'mouvementsStock',
      'depenses',
      'apportsCaisse',
      'evenements',
      'utilisateurs',
    ] as const;

    for (const cle of cles) {
      if (cache[cle] !== undefined && !bloquees.has(cle)) {
        (aAppliquer as Record<string, unknown>)[cle] = cache[cle];
        delete cache[cle];
        modifie = true;
      }
    }

    const paramsCache =
      cache.parametres !== undefined && !bloquees.has('parametres') ? cache.parametres : undefined;
    if (paramsCache) {
      delete cache.parametres;
      modifie = true;
    }

    if (!modifie) return;

    setDonnees((prev) => ({
      ...prev,
      ...aAppliquer,
      ...(paramsCache
        ? {
            parametres: {
              ...prev.parametres,
              ...paramsCache,
              codeMaitreAdmin: codeMaitreChargeRef.current
                ? codeMaitreCloudRef.current
                : prev.parametres.codeMaitreAdmin,
            },
          }
        : {}),
    }));
  };

  const annulerTimerFile = () => {
    if (fileTimerRef.current !== null) {
      window.clearTimeout(fileTimerRef.current);
      fileTimerRef.current = null;
    }
  };

  const planifierVidageFile = () => {
    if (fileTimerRef.current !== null) return;
    const delais = [2000, 5000, 10000, 20000, 30000];
    const delai = delais[Math.min(tentativeBackoffRef.current, delais.length - 1)];
    tentativeBackoffRef.current += 1;
    fileTimerRef.current = window.setTimeout(() => {
      fileTimerRef.current = null;
      void lancerVidageFileRef.current(true);
    }, delai);
  };

  const lancerVidageFile = async (afficherNotification = false) => {
    const shopCible = shopIdRef.current;
    if (!cloudActifRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setActionsEnAttente(chargerFileAttenteCloud(shopCible).length);
      return;
    }
    const nbAvant = chargerFileAttenteCloud(shopCible).length;
    if (nbAvant === 0) {
      tentativeBackoffRef.current = 0;
      setActionsEnAttente(0);
      return;
    }

    annulerTimerFile();
    setSyncFileEnCours(true);
    try {
      const resultat = await viderFileAttenteCloud(
        cloudEstAdminRef.current,
        (restantes) => {
          if (shopIdRef.current === shopCible) {
            setActionsEnAttente(restantes);
          }
        },
        shopCible
      );
      if (shopIdRef.current !== shopCible) return;
      setActionsEnAttente(resultat.restantes);
      if (resultat.erreursPermanentes.length > 0) {
        toast.erreur('Erreur cloud', resultat.erreursPermanentes[0]);
      }
      if (resultat.reussies > 0 || resultat.restantes === 0) {
        appliquerSnapshotsDiffere();
      }
      if (resultat.reussies > 0 && resultat.restantes === 0) {
        tentativeBackoffRef.current = 0;
        if (afficherNotification) {
          toast.succes(
            'Synchronisation terminée',
            `${resultat.reussies} action(s) en attente envoyée(s).`
          );
        }
      } else if (resultat.erreurReseau && resultat.restantes > 0) {
        planifierVidageFile();
      } else if (resultat.restantes === 0) {
        tentativeBackoffRef.current = 0;
      }
    } finally {
      setSyncFileEnCours(false);
    }
  };

  const lancerVidageFileRef = useRef(lancerVidageFile);
  lancerVidageFileRef.current = lancerVidageFile;

  useEffect(() => {
    const surOnline = () => {
      setEnLigne(true);
      tentativeBackoffRef.current = 0;
      annulerTimerFile();
      if (cloudActifRef.current && chargerFileAttenteCloud(shopIdRef.current).length > 0) {
        void lancerVidageFileRef.current(true);
      }
    };
    const surOffline = () => {
      setEnLigne(false);
      annulerTimerFile();
    };
    const surVisibilite = () => {
      if (
        document.visibilityState === 'visible' &&
        navigator.onLine &&
        cloudActifRef.current &&
        chargerFileAttenteCloud(shopIdRef.current).length > 0
      ) {
        tentativeBackoffRef.current = 0;
        void lancerVidageFileRef.current(true);
      }
    };

    window.addEventListener('online', surOnline);
    window.addEventListener('offline', surOffline);
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      annulerTimerFile();
      window.removeEventListener('online', surOnline);
      window.removeEventListener('offline', surOffline);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, []);

  useEffect(() => {
    if (cloudActif && enLigne && chargerFileAttenteCloud(shopIdActif).length > 0) {
      tentativeBackoffRef.current = 0;
      void lancerVidageFileRef.current(true);
    }
  }, [cloudActif, enLigne, shopIdActif]);

  const envoyerOuEnfiler = (payload: PayloadActionCloud, messageEchec: string) => {
    const shopCible = shopIdRef.current;
    const horsLigne = typeof navigator !== 'undefined' && !navigator.onLine;
    const fileNonVide = chargerFileAttenteCloud(shopCible).length > 0;

    if (!cloudActifRef.current || horsLigne || fileNonVide) {
      const nouvelleFile = enfilerActionCloud(payload, shopCible);
      setActionsEnAttente(nouvelleFile.length);
      if (cloudActifRef.current && !horsLigne) {
        void lancerVidageFileRef.current(false);
      }
      return;
    }

    void executerPayloadCloud(payload, cloudEstAdminRef.current).catch((err) => {
      if (estErreurReseauTransitoire(err)) {
        const nouvelleFile = enfilerActionCloud(payload, shopCible);
        if (shopIdRef.current === shopCible) {
          setActionsEnAttente(nouvelleFile.length);
          planifierVidageFile();
        }
        return;
      }
      console.error(messageEchec, err);
      if (shopIdRef.current === shopCible) {
        toast.erreur('Erreur cloud', messageEchec);
      }
    });
  };

  const executerCloud = (promesse: Promise<void>, messageEchec: string) => {
    void promesse.catch((err) => {
      console.error(messageEchec, err);
      toast.erreur('Erreur cloud', messageEchec);
    });
  };

  // Authentification Google & synchronisation temps réel Firestore (sans bouton synchroniser)
  useEffect(() => {
    let annule = false;
    let desabonnerTempsReel: (() => void) | null = null;
    let desabonnerStatut: (() => void) | null = null;
    let retryTimer: number | null = null;
    let tentativeEnCours = false;
    let utilisateurCourant: User | null = null;

    const annulerRetry = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const arreterEcoute = () => {
      annulerRetry();
      if (desabonnerTempsReel) {
        desabonnerTempsReel();
        desabonnerTempsReel = null;
      }
      if (desabonnerStatut) {
        desabonnerStatut();
        desabonnerStatut = null;
      }
    };

    const planifierReconnexion = () => {
      if (annule || !utilisateurCourant || estVerrouille(shopIdActif) || retryTimer !== null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!annule && utilisateurCourant && !estVerrouille(shopIdActif)) {
          void activerSynchronisation(utilisateurCourant);
        }
      }, 5000);
    };

    const activerSynchronisation = async (user: User) => {
      if (annule || tentativeEnCours || estVerrouille(shopIdActif)) return;
      utilisateurCourant = user;
      tentativeEnCours = true;
      setCloudConnexionEnCours(true);
      arreterEcoute();

      try {
        const acces = await verifierAccesBoutique(user, shopIdActif);
        if (annule || estVerrouille(shopIdActif) || utilisateurCourant?.uid !== user.uid) return;

        if (acces.statut === 'erreur_reseau') {
          setCloudActif(false);
          setGoogleErreur('Connexion réseau interrompue — reconnexion automatique...');
          setAuthInitialise(true);
          planifierReconnexion();
          return;
        }

        if (acces.statut === 'suspendue') {
          const msg =
            "Cette boutique est actuellement suspendue. Contactez l'administrateur principal.";
          setCloudActif(false);
          setCloudEstAdmin(false);
          setEstSuperAdminGlobal(false);
          setEmailsAutorises([]);
          setGoogleErreur(msg);
          toast.erreur('Boutique suspendue', msg);
          setAuthInitialise(true);
          return;
        }

        if (acces.statut === 'refuse' || !acces.autorise) {
          const emailRefuse = user.email?.trim().toLowerCase();
          const msg = emailRefuse
            ? `Le compte « ${emailRefuse} » n'est pas autorisé pour cette boutique (« ${shopIdActif} »).`
            : "Ce compte Google n'est pas autorisé pour cette boutique.";
          setCloudActif(false);
          setCloudEstAdmin(false);
          setEstSuperAdminGlobal(false);
          setEmailsAutorises([]);
          setGoogleErreur(msg);
          toast.erreur('Accès refusé', msg);
          await signOut(auth);
          return;
        }

        setGoogleErreur('');
        setCloudEstAdmin(acces.isShopAdmin);
        setEstSuperAdminGlobal(acces.estSuperAdminGlobal);

        // Initialise la boutique principale une seule fois (ne jamais copier BAR ESCAL dans une autre boutique)
        if (acces.isShopAdmin && shopIdActif === SHOP_ID_PRINCIPAL) {
          const etat = await etatBoutiqueCloud(shopIdActif);
          if (annule || estVerrouille(shopIdActif) || utilisateurCourant?.uid !== user.uid) return;
          if (etat === 'erreur') {
            setCloudActif(false);
            setGoogleErreur('Cloud momentanément inaccessible — reconnexion automatique...');
            setAuthInitialise(true);
            planifierReconnexion();
            return;
          }
          if (etat === 'absente' || etat === 'incomplete') {
            await initialiserBoutiqueCloud(user, donneesRef.current, shopIdActif);
          }
        }

        if (annule || estVerrouille(shopIdActif) || utilisateurCourant?.uid !== user.uid) return;

        // Crée la session applicative depuis le compte Google uniquement si aucune session locale n'est déjà ouverte
        // (préserve le rôle caissier/comptable/admin choisi lors de la connexion par identifiant)
        const sessionPrecedente = sessionRef.current;
        const nouvelleSession: SessionUtilisateur = {
          id: user.uid,
          nom: acces.nom,
          nomUtilisateur: user.email?.split('@')[0] || acces.nom,
          role: acces.role,
        };
        const doitOuvrirSuperAdmin =
          acces.estSuperAdminGlobal &&
          shopIdActif === SHOP_ID_PRINCIPAL &&
          demandeSuperAdminRef.current;
        if (doitOuvrirSuperAdmin) {
          demandeSuperAdminRef.current = false;
          setModalCodeSuperAdminOuvert(false);
        }
        if (!sessionPrecedente) {
          sessionRef.current = nouvelleSession;
          setSession(nouvelleSession);
          setPageActive(
            doitOuvrirSuperAdmin ? 'super_admin' : getPageDefautRole(nouvelleSession.role)
          );
        } else if (
          sessionPrecedente.id === user.uid &&
          (sessionPrecedente.role !== acces.role || sessionPrecedente.nom !== acces.nom)
        ) {
          sessionRef.current = nouvelleSession;
          setSession(nouvelleSession);
          if (doitOuvrirSuperAdmin) {
            setPageActive('super_admin');
          } else if (sessionPrecedente.role !== acces.role) {
            setPageActive(getPageDefautRole(nouvelleSession.role));
          }
        } else if (doitOuvrirSuperAdmin) {
          setPageActive('super_admin');
        }

        setCloudActif(true);

        // Surveille en direct la suspension et la déconnexion forcée à distance (1 seul document)
        let premiereLectureStatut = true;
        desabonnerStatut = abonnerStatutBoutique(shopIdActif, {
          onStatut: (etat) => {
            if (annule) return;
            const locale = lireSessionVersionLocale(shopIdActif);
            if (premiereLectureStatut) {
              premiereLectureStatut = false;
              if (reinitSessionVersionRef.current) {
                reinitSessionVersionRef.current = false;
                sauvegarderSessionVersionLocale(etat.sessionVersion, shopIdActif);
                return;
              }
              if (etat.sessionVersion > locale) {
                // Si aucune session n'est active, on adopte la nouvelle version
                if (!sessionRef.current) {
                  sauvegarderSessionVersionLocale(etat.sessionVersion, shopIdActif);
                  return;
                }
              }
            }

            if (!acces.estSuperAdminGlobal && !etat.actif) {
              const msg =
                "Cette boutique vient d'être suspendue par l'administrateur principal.";
              definirVerrou(true, shopIdActif);
              arreterEcoute();
              setCloudActif(false);
              setCloudEstAdmin(false);
              setEstSuperAdminGlobal(false);
              setEmailsAutorises([]);
              sessionRef.current = null;
              setSession(null);
              setGoogleErreur(msg);
              toast.erreur('Boutique suspendue', msg);
              return;
            }

            if (!acces.estSuperAdminGlobal && etat.sessionVersion > lireSessionVersionLocale(shopIdActif)) {
              const msg =
                "Votre session a été déconnectée à distance par l'administrateur. Veuillez vous reconnecter.";
              sauvegarderSessionVersionLocale(etat.sessionVersion, shopIdActif);
              definirVerrou(true, shopIdActif);
              arreterEcoute();
              setCloudActif(false);
              sessionRef.current = null;
              setSession(null);
              setGoogleErreur(msg);
              toast.attention('Session terminée', msg);
            }
          },
        });

        // Abonnement temps réel à toutes les collections de la boutique active uniquement
        desabonnerTempsReel = abonnerBoutiqueTempsReel(
          acces.isShopAdmin,
          {
          onCategories: (categories) => {
            if (collectionsAvecActionsEnAttente().has('categories')) {
              dernierSnapshotCloudRef.current.categories = categories;
              return;
            }
            delete dernierSnapshotCloudRef.current.categories;
            setDonnees((prev) => ({ ...prev, categories }));
          },
          onProduits: (produits) => {
            if (collectionsAvecActionsEnAttente().has('produits')) {
              dernierSnapshotCloudRef.current.produits = produits;
              return;
            }
            delete dernierSnapshotCloudRef.current.produits;
            setDonnees((prev) => ({ ...prev, produits }));
          },
          onVentes: (ventes) => {
            if (collectionsAvecActionsEnAttente().has('ventes')) {
              dernierSnapshotCloudRef.current.ventes = ventes;
              return;
            }
            delete dernierSnapshotCloudRef.current.ventes;
            setDonnees((prev) => ({ ...prev, ventes }));
          },
          onMouvements: (mouvementsStock) => {
            if (collectionsAvecActionsEnAttente().has('mouvementsStock')) {
              dernierSnapshotCloudRef.current.mouvementsStock = mouvementsStock;
              return;
            }
            delete dernierSnapshotCloudRef.current.mouvementsStock;
            setDonnees((prev) => ({ ...prev, mouvementsStock }));
          },
          onDepenses: (depenses) => {
            if (collectionsAvecActionsEnAttente().has('depenses')) {
              dernierSnapshotCloudRef.current.depenses = depenses;
              return;
            }
            delete dernierSnapshotCloudRef.current.depenses;
            setDonnees((prev) => ({ ...prev, depenses }));
          },
          onApports: (apportsCaisse) => {
            if (collectionsAvecActionsEnAttente().has('apportsCaisse')) {
              dernierSnapshotCloudRef.current.apportsCaisse = apportsCaisse;
              return;
            }
            delete dernierSnapshotCloudRef.current.apportsCaisse;
            setDonnees((prev) => ({ ...prev, apportsCaisse }));
          },
          onEvenements: (evenements) => {
            if (collectionsAvecActionsEnAttente().has('evenements')) {
              dernierSnapshotCloudRef.current.evenements = evenements;
              return;
            }
            delete dernierSnapshotCloudRef.current.evenements;
            setDonnees((prev) => ({ ...prev, evenements }));
          },
          onParametres: (parametres) => {
            if (collectionsAvecActionsEnAttente(chargerFileAttenteCloud(shopIdRef.current)).has('parametres')) {
              dernierSnapshotCloudRef.current.parametres = parametres;
              return;
            }
            delete dernierSnapshotCloudRef.current.parametres;
            setDonnees((prev) => ({
              ...prev,
              parametres: {
                ...prev.parametres,
                ...parametres,
                codeMaitreAdmin: codeMaitreChargeRef.current
                  ? codeMaitreCloudRef.current
                  : prev.parametres.codeMaitreAdmin,
              },
            }));
          },
          onCodeMaitre: (code) => {
            codeMaitreCloudRef.current = code;
            codeMaitreChargeRef.current = true;
            setDonnees((prev) => {
              if (prev.parametres.codeMaitreAdmin === code) return prev;
              const suivants = { ...prev.parametres };
              if (code !== undefined) {
                suivants.codeMaitreAdmin = code;
              } else {
                delete suivants.codeMaitreAdmin;
              }
              return { ...prev, parametres: suivants };
            });
          },
          onUtilisateurs: (utilisateurs) => {
            if (collectionsAvecActionsEnAttente().has('utilisateurs')) {
              dernierSnapshotCloudRef.current.utilisateurs = utilisateurs;
              return;
            }
            delete dernierSnapshotCloudRef.current.utilisateurs;
            setDonnees((prev) => ({ ...prev, utilisateurs }));
          },
          onEmailsAutorises: (liste) => {
            setEmailsAutorises(liste);
          },
          onSyncError: (message) => {
            setGoogleErreur(message);
            toast.erreur('Synchronisation cloud', message);
          },
          },
          shopIdActif,
          acces.estSuperAdminGlobal
        );
        setAuthInitialise(true);
      } catch (err) {
        console.error('Erreur initialisation sync temps réel:', err);
        if (!annule) {
          const msg =
            err instanceof Error
              ? `Erreur de synchronisation : ${err.message}`
              : "Impossible d'activer la synchronisation temps réel.";
          setGoogleErreur(msg);
          setAuthInitialise(true);
          planifierReconnexion();
        }
      } finally {
        tentativeEnCours = false;
        if (!annule) {
          setCloudConnexionEnCours(false);
        }
      }
    };

    activerSyncRef.current = activerSynchronisation;
    arreterEcouteRef.current = arreterEcoute;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      arreterEcoute();
      utilisateurCourant = user;
      setFirebaseUser(user);

      if (!user) {
        dernierSnapshotCloudRef.current = {};
        codeMaitreCloudRef.current = undefined;
        codeMaitreChargeRef.current = false;
        setCloudActif(false);
        setCloudConnexionEnCours(false);
        setCloudEstAdmin(false);
        setEstSuperAdminGlobal(false);
        setEmailsAutorises([]);
        setAuthInitialise(true);
        return;
      }

      if (estVerrouille(shopIdActif)) {
        setCloudActif(false);
        setCloudConnexionEnCours(false);
        setAuthInitialise(true);
        return;
      }

      void activerSynchronisation(user);
    });

    const surRetourReseau = () => {
      if (utilisateurCourant && !cloudActifRef.current && !estVerrouille(shopIdActif)) {
        annulerRetry();
        void activerSynchronisation(utilisateurCourant);
      }
    };

    window.addEventListener('online', surRetourReseau);

    return () => {
      annule = true;
      activerSyncRef.current = null;
      arreterEcouteRef.current = null;
      window.removeEventListener('online', surRetourReseau);
      arreterEcoute();
      unsubAuth();
    };
  }, [shopIdActif]);

  // Précharge le logo (par défaut ou personnalisé) pour l'impression et les PDF
  useEffect(() => {
    void prechargerLogoPdf(donnees.parametres.logoDataUrl);
  }, [donnees.parametres.logoDataUrl]);

  // Synchronise la classe .dark sur <html>, color-scheme et la couleur système
  const appliquerThemeDom = (theme: ThemeApparence) => {
    const estSombre = theme === 'sombre';
    const root = document.documentElement;
    root.classList.toggle('dark', estSombre);
    document.body.classList.remove('dark');
    root.style.colorScheme = estSombre ? 'dark' : 'light';
    const metaScheme = document.querySelector('meta[name="color-scheme"]');
    if (metaScheme) {
      metaScheme.setAttribute('content', estSombre ? 'dark' : 'light');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', estSombre ? '#0f172a' : '#0A3072');
    }
  };

  useEffect(() => {
    appliquerThemeDom(donnees.parametres.theme === 'sombre' ? 'sombre' : 'clair');
  }, [donnees.parametres.theme]);

  // Active le mode tactile agrandi lorsque la boutique utilise une machine POS
  useEffect(() => {
    document.documentElement.classList.toggle('mode-pdv', Boolean(donnees.parametres.modePdv));
  }, [donnees.parametres.modePdv]);

  // Adapte le titre du navigateur, le nom iOS, l'icône et le manifeste PWA par boutique
  useEffect(() => {
    const nom =
      donnees.parametres.nomBoutique?.trim() ||
      (shopIdActif === SHOP_ID_PRINCIPAL ? 'GEST COM PRO' : 'Ma Boutique');
    const titre =
      shopIdActif === SHOP_ID_PRINCIPAL
        ? `${nom} — Gestion Commerciale`
        : `${nom} — Point de vente`;
    document.title = titre;
    const metaAppleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (metaAppleTitle) {
      metaAppleTitle.setAttribute('content', nom);
    }

    // Met à jour l'icône d'écran d'accueil iOS si un logo personnalisé existe
    const iconLink = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
    if (iconLink) {
      iconLink.href = donnees.parametres.logoDataUrl || '/pwa-192x192.png';
    }

    // Manifeste dynamique Android/Chrome par boutique (uniquement si /api/manifest renvoie du JSON)
    let annule = false;
    const manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
    if (manifestLink) {
      if (shopIdActif === SHOP_ID_PRINCIPAL) {
        manifestLink.href = '/manifest.webmanifest';
      } else {
        const urlManifest = `/api/manifest?boutique=${encodeURIComponent(shopIdActif)}&nom=${encodeURIComponent(nom)}`;
        void fetch(urlManifest, { method: 'GET' })
          .then((res) => {
            const ct = res.headers.get('content-type') ?? '';
            if (!annule && res.ok && ct.toLowerCase().includes('json')) {
              manifestLink.href = urlManifest;
            }
          })
          .catch(() => {
            // Conserve le manifeste statique par défaut en dev local
          });
      }
    }
    return () => {
      annule = true;
    };
  }, [donnees.parametres.nomBoutique, donnees.parametres.logoDataUrl, shopIdActif]);

  // Liste des produits ayant atteint ou dépassé leur seuil minimal
  const produitsEnAlerte = useMemo(
    () => donnees.produits.filter((p) => getStatutStock(p.stock, p.seuil) !== 'en_stock'),
    [donnees.produits]
  );

  // --- Authentification ---
  const gererConnexionGoogle = async (options?: { silencieuxSiBloque?: boolean }) => {
    setGoogleEnCours(true);
    setGoogleErreur('');
    try {
      await signInWithPopup(auth, googleProvider);
      setBesoinConnexionGoogle(false);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setGoogleErreur('');
      } else if (code === 'auth/unauthorized-domain') {
        const domaine = window.location.hostname;
        const msg = `Ajoutez le domaine « ${domaine} » dans Firebase Auth (Authentication > Settings > Authorized domains).`;
        setGoogleErreur(msg);
        toast.erreur('Domaine non autorisé', msg);
      } else if (code === 'auth/popup-blocked') {
        const msg =
          'Ouvrez ce lien dans Chrome ou Safari (hors WhatsApp), puis appuyez sur « Connecter Google ».';
        setGoogleErreur(msg);
        if (!options?.silencieuxSiBloque) {
          toast.erreur('Navigateur bloqué', msg);
        }
      } else {
        const msg = 'La connexion Google a échoué. Réessayez.';
        setGoogleErreur(msg);
        if (!options?.silencieuxSiBloque) {
          toast.erreur('Connexion Google', msg);
        }
      }
    } finally {
      setGoogleEnCours(false);
    }
  };

  // Appelé directement depuis un clic bouton sur l'écran PIN (aucun await avant signInWithPopup,
  // indispensable pour éviter le blocage des pop-ups sur iPhone / Android).
  const gererConnexionGoogleDepuisLogin = async () => {
    const cible = shopIdRef.current;
    setGoogleEnCours(true);
    setGoogleErreur('');
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setBesoinConnexionGoogle(false);
      definirVerrou(false, cible);
      if (cred.user) {
        void activerSyncRef.current?.(cred.user);
      }
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setGoogleErreur('');
      } else if (code === 'auth/unauthorized-domain') {
        setGoogleErreur(
          `Ajoutez le domaine « ${window.location.hostname} » dans Firebase Auth (Authorized domains).`
        );
      } else if (code === 'auth/popup-blocked') {
        setGoogleErreur(
          'Ouvrez ce lien directement dans Chrome ou Safari (pas dans le navigateur intégré de WhatsApp), puis appuyez sur « Connecter Google ».'
        );
      } else {
        setGoogleErreur('La connexion Google a échoué. Réessayez.');
      }
    } finally {
      setGoogleEnCours(false);
    }
  };

  const gererConnexion = async (pin: string): Promise<boolean> => {
    const cible = shopIdRef.current;
    const pinPropre = pin.trim();
    if (!estPinValide(pinPropre)) {
      return false;
    }

    const locale = await authentifierParPinAsync(
      pinPropre,
      donneesRef.current.utilisateurs,
      donneesRef.current.parametres.codeMaitreAdmin,
      cible
    );
    if (locale) {
      reinitSessionVersionRef.current = true;
      definirVerrou(false, cible);
      sessionRef.current = locale;
      setSession(locale);
      setPageActive(getPageDefautRole(locale.role));

      if (auth.currentUser && !cloudActifRef.current) {
        void activerSyncRef.current?.(auth.currentUser);
      }
      return true;
    }

    // Sur un nouvel appareil ou après une réinitialisation du code PIN admin côté cloud,
    // on vérifie via le compte Google autorisé tout en gardant le verrou actif tant que le PIN n'est pas validé.
    const peutVerifierCloud =
      typeof navigator !== 'undefined' &&
      navigator.onLine &&
      (Boolean(auth.currentUser) ||
        cible !== SHOP_ID_PRINCIPAL ||
        !donneesRef.current.parametres.codeMaitreAdmin);

    if (!peutVerifierCloud) {
      return false;
    }

    const user = auth.currentUser;
    if (!user) {
      // Sur mobile, appeler signInWithPopup après un await (PBKDF2) déclenche un blocage popup.
      // On affiche donc un bouton direct "Connecter Google" qui ouvre la fenêtre dès le tap.
      setBesoinConnexionGoogle(true);
      setGoogleErreur(
        'Appuyez sur « Connecter Google » ci-dessous pour vérifier le code PIN et synchroniser cet appareil.'
      );
      return false;
    }

    definirVerrou(true, cible);
    setGoogleErreur('');
    try {
      const acces = await verifierAccesBoutique(user, cible);
      if (acces.statut === 'suspendue') {
        setGoogleErreur(
          "Cette boutique est actuellement suspendue. Contactez l'administrateur principal."
        );
        return false;
      }
      if (acces.statut === 'refuse' || !acces.autorise) {
        setGoogleErreur(
          `Ce compte Google n'est pas autorisé pour cette boutique (« ${cible} »).`
        );
        await signOut(auth);
        return false;
      }
      if (!acces.isShopAdmin) {
        return false;
      }

      const codeCloud = await fsLireCodeMaitreBoutique(cible);
      codeMaitreCloudRef.current = codeCloud;
      codeMaitreChargeRef.current = true;
      if (codeCloud) {
        setDonnees((prev) => ({
          ...prev,
          parametres: {
            ...prev.parametres,
            codeMaitreAdmin: codeCloud,
          },
        }));
      }

      const cloudSession = await authentifierParPinAsync(
        pinPropre,
        donneesRef.current.utilisateurs,
        codeCloud,
        cible
      );
      if (!cloudSession) {
        return false;
      }

      reinitSessionVersionRef.current = true;
      definirVerrou(false, cible);
      sessionRef.current = cloudSession;
      setSession(cloudSession);
      setPageActive(getPageDefautRole(cloudSession.role));
      void activerSyncRef.current?.(user);
      return true;
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/unauthorized-domain') {
        setGoogleErreur(
          `Ajoutez le domaine « ${window.location.hostname} » dans Firebase Auth (Authorized domains).`
        );
      } else if (code === 'auth/popup-blocked') {
        setBesoinConnexionGoogle(true);
        setGoogleErreur(
          'Ouvrez ce lien directement dans Chrome ou Safari, puis appuyez sur « Connecter Google ».'
        );
      }
      return false;
    }
  };

  const gererDeconnexion = () => {
    // Verrouille la session locale sans supprimer le lien Google afin que
    // la prochaine connexion réactive automatiquement la synchronisation.
    definirVerrou(true, shopIdRef.current);
    arreterEcouteRef.current?.();
    setCloudActif(false);
    setCloudConnexionEnCours(false);
    sessionRef.current = null;
    setSession(null);
    setMenuMobileOuvert(false);
  };

  const gererDeconnexionCloud = async () => {
    arreterEcouteRef.current?.();
    dernierSnapshotCloudRef.current = {};
    codeMaitreCloudRef.current = undefined;
    codeMaitreChargeRef.current = false;
    setCloudActif(false);
    setCloudConnexionEnCours(false);
    setCloudEstAdmin(false);
    setEstSuperAdminGlobal(false);
    setEmailsAutorises([]);
    if (auth.currentUser) {
      await signOut(auth);
    }
    toast.succes('Cloud déconnecté', 'Vous pouvez maintenant relier un autre compte Google.');
  };

  const changerBoutique = (nouveauShopId: string) => {
    const cible = setShopIdActif(nouveauShopId);
    if (cible === shopIdRef.current) {
      setPageActive('parametres');
      return;
    }
    // Coupe proprement l'ancienne boutique avant de charger la nouvelle (zéro mélange de données)
    annulerTimerFile();
    arreterEcouteRef.current?.();
    dernierSnapshotCloudRef.current = {};
    codeMaitreCloudRef.current = undefined;
    codeMaitreChargeRef.current = false;
    definirVerrou(false, cible);
    shopIdRef.current = cible;
    pretPourSauvegardeRef.current = aSauvegardeLocalStorage(cible);

    const nouvelleBase = chargerBase(cible);
    donneesRef.current = nouvelleBase;
    setDonnees(nouvelleBase);
    appliquerThemeDom(nouvelleBase.parametres.theme === 'sombre' ? 'sombre' : 'clair');
    setActionsEnAttente(chargerFileAttenteCloud(cible).length);
    setEmailsAutorises([]);
    setEvenementActifId(null);
    setCloudActif(false);
    setCloudConnexionEnCours(Boolean(auth.currentUser));
    setGoogleErreur('');
    setShopIdActifState(cible);
    setPageActive('produits');

    try {
      const lien = construireLienBoutique(cible);
      window.history.replaceState({}, '', lien);
    } catch {
      // Ignoré si history API indisponible
    }
    toast.succes(
      'Boutique changée',
      cible === SHOP_ID_PRINCIPAL ? 'Retour sur la boutique principale.' : `Ouverture de « ${cible} ».`
    );
  };

  const peutVoirSuperAdmin = estSuperAdminGlobal && shopIdActif === SHOP_ID_PRINCIPAL;

  const autoOuvertureSuperAdminFaiteRef = useRef(false);
  useEffect(() => {
    if (autoOuvertureSuperAdminFaiteRef.current) return;
    if (!authInitialise || shopIdActif !== SHOP_ID_PRINCIPAL) return;
    if (!demandeSuperAdminRef.current) return;
    autoOuvertureSuperAdminFaiteRef.current = true;
    if (!peutVoirSuperAdmin) {
      setGoogleErreur('');
      setModalCodeSuperAdminOuvert(true);
    }
  }, [authInitialise, peutVoirSuperAdmin, shopIdActif]);

  const gererAccesSecretSuperAdmin = () => {
    // Invisible et inactif sur les boutiques clients
    if (shopIdRef.current !== SHOP_ID_PRINCIPAL) return;
    setGoogleErreur('');
    setModalCodeSuperAdminOuvert(true);
  };

  const verifierCodeSuperAdmin = async (pin: string): Promise<boolean> => {
    if (shopIdRef.current !== SHOP_ID_PRINCIPAL) return false;
    const valide = await estPinMaitreUniverselAsync(pin);
    if (valide) {
      demandeSuperAdminRef.current = true;
    }
    return valide;
  };

  const ouvrirEspaceSuperAdminApresCode = () => {
    if (shopIdRef.current !== SHOP_ID_PRINCIPAL) return;
    demandeSuperAdminRef.current = false;
    setModalCodeSuperAdminOuvert(false);
    if (!sessionRef.current) {
      const nouvelleSession: SessionUtilisateur = {
        id: firebaseUser?.uid || 'compte-principal',
        nom: firebaseUser?.displayName || 'Super Admin',
        nomUtilisateur: firebaseUser?.email?.split('@')[0] || 'super_admin',
        role: 'super_admin',
      };
      sessionRef.current = nouvelleSession;
      sauvegarderSession(nouvelleSession, shopIdRef.current);
      setSession(nouvelleSession);
    }
    setPageActive('super_admin');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    toast.info('Espace Super Admin', 'Accès multi-boutiques ouvert.');
  };

  const fermerModalCodeSuperAdmin = () => {
    demandeSuperAdminRef.current = false;
    setModalCodeSuperAdminOuvert(false);
  };

  const changerPage = (page: PageId) => {
    if (!session) return;
    if (page === 'super_admin' && !peutVoirSuperAdmin) return;
    if (peutAccederPage(session.role, page)) {
      setPageActive(page);
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  // --- Opérations CRUD Produits ---
  const ajouterProduit = (produit: Produit) => {
    const codesExistants = donneesRef.current.produits.map((p) => obtenirCodeQrProduit(p));
    const codeQr =
      produit.codeQr?.trim() || genererCodeQr(produit.reference || produit.id, codesExistants);
    const produitFinal: Produit = { ...produit, codeQr };
    setDonnees((prev) => ({
      ...prev,
      produits: [produitFinal, ...prev.produits],
    }));
    envoyerOuEnfiler(
      { type: 'ajouter_produit', produit: produitFinal },
      "Impossible d'ajouter le produit en ligne."
    );
  };

  const modifierProduit = (produitModifie: Produit) => {
    const codesExistants = donneesRef.current.produits
      .filter((p) => p.id !== produitModifie.id)
      .map((p) => obtenirCodeQrProduit(p));
    const codeQr =
      produitModifie.codeQr?.trim() ||
      genererCodeQr(produitModifie.reference || produitModifie.id, codesExistants);
    const produitFinal: Produit = { ...produitModifie, codeQr };
    setDonnees((prev) => ({
      ...prev,
      produits: prev.produits.map((p) => (p.id === produitFinal.id ? produitFinal : p)),
    }));
    envoyerOuEnfiler(
      { type: 'modifier_produit', produit: produitFinal },
      'Impossible de modifier le produit en ligne.'
    );
    journaliserAction('produit_modifie', `Produit modifié : ${produitFinal.nom}`);
  };

  const supprimerProduit = (id: string) => {
    const cible = donneesRef.current.produits.find((p) => p.id === id);
    if (!cible) return;
    setDonnees((prev) => ({
      ...prev,
      produits: prev.produits.filter((p) => p.id !== id),
    }));
    envoyerOuEnfiler({ type: 'supprimer_produit', id }, 'Impossible de supprimer le produit en ligne.');
    journaliserAction('produit_supprime', `Produit supprimé : ${cible.nom}`);
    toast.succes('Produit supprimé', `${cible.nom} a été retiré du catalogue.`);
  };

  // --- Opérations CRUD Catégories ---
  const ajouterCategorie = (categorie: Categorie) => {
    setDonnees((prev) => ({
      ...prev,
      categories: [...prev.categories, categorie],
    }));
    envoyerOuEnfiler(
      { type: 'ajouter_categorie', categorie },
      "Impossible d'ajouter la catégorie en ligne."
    );
  };

  const modifierCategorie = (categorieModifiee: Categorie) => {
    setDonnees((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === categorieModifiee.id ? categorieModifiee : c
      ),
    }));
    envoyerOuEnfiler(
      { type: 'modifier_categorie', categorie: categorieModifiee },
      'Impossible de modifier la catégorie en ligne.'
    );
  };

  const supprimerCategorie = (id: string) => {
    const cible = donneesRef.current.categories.find((c) => c.id === id);
    if (!cible) return;
    setDonnees((prev) => ({
      ...prev,
      categories: prev.categories.filter((c) => c.id !== id),
    }));
    envoyerOuEnfiler(
      { type: 'supprimer_categorie', id },
      'Impossible de supprimer la catégorie en ligne.'
    );
    toast.succes('Catégorie supprimée', `"${cible.nom}" a été supprimée.`);
  };

  // --- Ventes & Suppression du Chiffre d'affaires ---
  const validerVente = (vente: Vente) => {
    setDonnees((prev) => {
      const quantitesVendues = new Map<string, number>();
      for (const ligne of vente.lignes) {
        quantitesVendues.set(
          ligne.produitId,
          (quantitesVendues.get(ligne.produitId) ?? 0) + ligne.quantite
        );
      }

      const produitsMisAJour = prev.produits.map((produit) => {
        const qte = quantitesVendues.get(produit.id);
        if (!qte) return produit;
        return {
          ...produit,
          stock: Math.max(0, produit.stock - qte),
        };
      });

      return {
        ...prev,
        produits: produitsMisAJour,
        ventes: [vente, ...prev.ventes],
      };
    });
    envoyerOuEnfiler({ type: 'valider_vente', vente }, "Impossible d'enregistrer la vente en ligne.");
  };

  const supprimerVente = (id: string) => {
    const cible = donneesRef.current.ventes.find((v) => v.id === id);
    if (!cible) return;
    const maintenant = new Date().toISOString();
    const mouvementsRetour: MouvementStock[] = cible.lignes.map((ligne) => ({
      id: genererId('mvt'),
      produitId: ligne.produitId,
      nomProduit: ligne.nomProduit,
      type: 'entree',
      quantite: ligne.quantite,
      motif: `Annulation facture ${cible.numeroFacture}`,
      date: maintenant,
    }));

    setDonnees((prev) => {
      const venteASupprimer = prev.ventes.find((v) => v.id === id);
      if (!venteASupprimer) return prev;

      const quantitesParProduit = new Map<string, number>();
      for (const ligne of venteASupprimer.lignes) {
        quantitesParProduit.set(
          ligne.produitId,
          (quantitesParProduit.get(ligne.produitId) ?? 0) + ligne.quantite
        );
      }

      const produitsRestaures = prev.produits.map((p) => {
        const qte = quantitesParProduit.get(p.id);
        return qte ? { ...p, stock: p.stock + qte } : p;
      });

      return {
        ...prev,
        produits: produitsRestaures,
        ventes: prev.ventes.filter((v) => v.id !== id),
        mouvementsStock: [...mouvementsRetour, ...prev.mouvementsStock],
      };
    });
    envoyerOuEnfiler(
      { type: 'supprimer_vente', id, mouvementsRetour },
      "Impossible d'annuler la facture en ligne."
    );
    journaliserAction(
      'vente_annulee',
      `Facture ${cible.numeroFacture} (${cible.total.toLocaleString('fr-FR')} ${donneesRef.current.parametres.devise})`
    );
    toast.succes('Facture annulée', `${cible.numeroFacture} supprimée et stock restauré.`);
  };

  const effectuerEchangeVente = (resultat: ResultatEchange) => {
    const { venteMiseAJour, echange, mouvements, deltaStockParProduit } = resultat;
    setDonnees((prev) => ({
      ...prev,
      produits: prev.produits.map((p) => {
        const delta = deltaStockParProduit[p.id];
        if (!delta) return p;
        return { ...p, stock: Math.max(0, p.stock + delta) };
      }),
      ventes: prev.ventes.map((v) => (v.id === venteMiseAJour.id ? venteMiseAJour : v)),
      mouvementsStock: [...mouvements, ...prev.mouvementsStock],
    }));
    envoyerOuEnfiler(
      {
        type: 'effectuer_echange',
        venteMiseAJour,
        echange,
        mouvements,
        deltaStockParProduit,
      },
      "Impossible d'enregistrer l'échange en ligne."
    );
    const devise = donneesRef.current.parametres.devise;
    const labelDiff =
      echange.difference > 0
        ? `supplément +${echange.difference.toLocaleString('fr-FR')} ${devise}`
        : echange.difference < 0
          ? `remboursement ${Math.abs(echange.difference).toLocaleString('fr-FR')} ${devise}`
          : 'échange égal';
    journaliserAction(
      'vente_echangee',
      `Échange reçu ${venteMiseAJour.numeroFacture} (${labelDiff})`
    );
    toast.succes(
      'Échange effectué',
      `Reçu ${venteMiseAJour.numeroFacture} mis à jour et stocks ajustés (${labelDiff}).`
    );
  };

  const supprimerChiffreAffaires = () => {
    const nb = donneesRef.current.ventes.length;
    setDonnees((prev) => ({
      ...prev,
      ventes: [],
    }));
    envoyerOuEnfiler(
      { type: 'supprimer_ca' },
      "Impossible de réinitialiser le chiffre d'affaires en ligne."
    );
    journaliserAction('ca_reinitialise', `Suppression de ${nb} vente(s)`);
    toast.succes("Chiffre d'affaires réinitialisé", 'Toutes les factures ont été supprimées.');
  };

  const enregistrerPaiementCredit = (venteId: string, paiement: PaiementCredit) => {
    setDonnees((prev) => ({
      ...prev,
      ventes: prev.ventes.map((v) => {
        if (v.id !== venteId) return v;
        const payeActuel = v.montantPaye ?? 0;
        const nouveauPaye = Math.min(v.total, payeActuel + paiement.montant);
        return {
          ...v,
          montantPaye: nouveauPaye,
          paiementsCredit: [...(v.paiementsCredit ?? []), paiement],
        };
      }),
    }));
    envoyerOuEnfiler(
      { type: 'paiement_credit', venteId, paiement },
      "Impossible d'enregistrer le paiement en ligne."
    );
  };

  const modifierEcheanceCredit = (venteId: string, nouvelleDate?: string) => {
    setDonnees((prev) => ({
      ...prev,
      ventes: prev.ventes.map((v) =>
        v.id === venteId
          ? {
              ...v,
              dateEcheanceCredit: nouvelleDate?.trim() || undefined,
            }
          : v
      ),
    }));
    envoyerOuEnfiler(
      { type: 'echeance_credit', venteId, nouvelleDate },
      "Impossible de modifier l'échéance en ligne."
    );
  };

  // --- Mouvement de stock manuel (boutique, magasin ou transfert) ---
  const enregistrerMouvementStock = (mouvement: MouvementStock) => {
    setDonnees((prev) => {
      const produitsMisAJour = prev.produits.map((p) =>
        appliquerMouvementSurProduit(p, mouvement)
      );

      return {
        ...prev,
        produits: produitsMisAJour,
        mouvementsStock: [mouvement, ...prev.mouvementsStock],
      };
    });
    envoyerOuEnfiler(
      { type: 'mouvement_stock', mouvement },
      "Impossible d'enregistrer le mouvement de stock en ligne."
    );
    const libelleAudit =
      mouvement.type === 'transfert_boutique'
        ? `Transfert Magasin → Boutique : ${mouvement.nomProduit} (${mouvement.quantite})`
        : mouvement.type === 'transfert_magasin'
          ? `Retour Boutique → Magasin : ${mouvement.nomProduit} (${mouvement.quantite})`
          : `${mouvement.emplacement === 'magasin' ? '[Magasin] ' : ''}${mouvement.nomProduit} (${
              mouvement.type === 'entree' ? '+' : '-'
            }${mouvement.quantite})`;
    journaliserAction(
      'stock_manuel',
      `${libelleAudit}${mouvement.motif ? ` : ${mouvement.motif}` : ''}`
    );
    if (mouvement.type === 'transfert_boutique') {
      toast.succes(
        'Transféré en boutique',
        `${mouvement.quantite} × ${mouvement.nomProduit} déplacé(s) vers la boutique.`
      );
    } else if (mouvement.type === 'transfert_magasin') {
      toast.succes(
        'Retourné au magasin',
        `${mouvement.quantite} × ${mouvement.nomProduit} remis en réserve.`
      );
    } else {
      const lieu = mouvement.emplacement === 'magasin' ? ' (Magasin)' : '';
      toast.succes(
        mouvement.type === 'entree'
          ? `Entrée de stock${lieu} enregistrée`
          : `Sortie de stock${lieu} enregistrée`,
        `${mouvement.nomProduit} (${mouvement.type === 'entree' ? '+' : '-'}${mouvement.quantite}).`
      );
    }
  };

  const enregistrerMouvementsStockLot = (mouvements: MouvementStock[]) => {
    if (mouvements.length === 0) return;
    setDonnees((prev) => {
      const mouvementsParProduit = new Map<string, MouvementStock[]>();
      for (const m of mouvements) {
        const liste = mouvementsParProduit.get(m.produitId) ?? [];
        liste.push(m);
        mouvementsParProduit.set(m.produitId, liste);
      }
      const produitsMisAJour = prev.produits.map((p) => {
        const liste = mouvementsParProduit.get(p.id);
        if (!liste) return p;
        return liste.reduce((etat, m) => appliquerMouvementSurProduit(etat, m), p);
      });
      return {
        ...prev,
        produits: produitsMisAJour,
        mouvementsStock: [...mouvements, ...prev.mouvementsStock],
      };
    });
    envoyerOuEnfiler(
      { type: 'mouvements_stock_lot', mouvements },
      "Impossible d'enregistrer l'inventaire en ligne."
    );
    journaliserAction('stock_manuel', `Lot de ${mouvements.length} ajustement(s) de stock`);
    toast.succes(
      'Inventaire appliqué',
      `${mouvements.length} ajustement(s) de stock enregistré(s).`
    );
  };

  // --- Dépenses & Apports de caisse ---
  const ajouterDepense = (depense: Depense) => {
    const baseActuelle = donneesRef.current;
    const verif = verifierDepenseAutorisee(
      depense.montant,
      baseActuelle.ventes,
      baseActuelle.depenses,
      baseActuelle.parametres.devise,
      baseActuelle.apportsCaisse ?? []
    );
    if (!verif.autorise) {
      return;
    }
    setDonnees((prev) => ({
      ...prev,
      depenses: [depense, ...prev.depenses],
    }));
    envoyerOuEnfiler({ type: 'ajouter_depense', depense }, "Impossible d'ajouter la dépense en ligne.");
  };

  const supprimerDepense = (id: string) => {
    const cible = donneesRef.current.depenses.find((d) => d.id === id);
    if (!cible) return;
    setDonnees((prev) => ({
      ...prev,
      depenses: prev.depenses.filter((d) => d.id !== id),
    }));
    envoyerOuEnfiler({ type: 'supprimer_depense', id }, 'Impossible de supprimer la dépense en ligne.');
    toast.succes('Dépense supprimée', `"${cible.libelle}" supprimée.`);
  };

  const ajouterApportCaisse = (apport: ApportCaisse) => {
    setDonnees((prev) => ({
      ...prev,
      apportsCaisse: [apport, ...(prev.apportsCaisse ?? [])],
    }));
    envoyerOuEnfiler({ type: 'ajouter_apport', apport }, "Impossible d'ajouter l'apport en ligne.");
  };

  const supprimerApportCaisse = (id: string) => {
    const cible = (donneesRef.current.apportsCaisse ?? []).find((a) => a.id === id);
    if (!cible) return;
    setDonnees((prev) => ({
      ...prev,
      apportsCaisse: (prev.apportsCaisse ?? []).filter((a) => a.id !== id),
    }));
    envoyerOuEnfiler({ type: 'supprimer_apport', id }, "Impossible de supprimer l'apport en ligne.");
    toast.succes('Apport supprimé', `"${cible.libelle}" supprimé.`);
  };

  const sauvegarderEvenement = (evenement: EvenementVente) => {
    setDonnees((prev) => {
      const existants = prev.evenements ?? [];
      const trouve = existants.some((e) => e.id === evenement.id);
      const suivants = trouve
        ? existants.map((e) => (e.id === evenement.id ? evenement : e))
        : [evenement, ...existants];
      return { ...prev, evenements: suivants };
    });
    if (!evenement.actif && evenementActifId === evenement.id) {
      setEvenementActifId(null);
    }
    envoyerOuEnfiler(
      { type: 'sauvegarder_evenement', evenement },
      "Impossible d'enregistrer la vente privée en ligne."
    );
  };

  const supprimerEvenement = (id: string) => {
    setDonnees((prev) => ({
      ...prev,
      evenements: (prev.evenements ?? []).filter((e) => e.id !== id),
    }));
    if (evenementActifId === id) {
      setEvenementActifId(null);
    }
    envoyerOuEnfiler(
      { type: 'supprimer_evenement', id },
      'Impossible de supprimer la vente privée en ligne.'
    );
  };

  const restaurerBase = (nouvelleBase: BaseDonnees) => {
    setDonnees(nouvelleBase);
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        pousserBaseVersCloud(nouvelleBase, auth.currentUser),
        'Impossible de restaurer la base sur le cloud.'
      );
    } else {
      toast.attention(
        'Restauration locale uniquement',
        'Connectez-vous en administrateur en ligne pour synchroniser cette sauvegarde.'
      );
    }
  };

  // --- Utilisateurs & Paramètres ---
  const ajouterUtilisateur = (utilisateur: Utilisateur) => {
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: [...prev.utilisateurs, utilisateur],
    }));
    envoyerOuEnfiler(
      { type: 'ajouter_utilisateur', utilisateur },
      "Impossible d'ajouter l'utilisateur en ligne."
    );
    journaliserAction('utilisateur_cree', `${utilisateur.nom} (${utilisateur.role})`);
  };

  const modifierUtilisateur = (utilisateurModifie: Utilisateur) => {
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: prev.utilisateurs.map((u) =>
        u.id === utilisateurModifie.id ? utilisateurModifie : u
      ),
    }));
    envoyerOuEnfiler(
      { type: 'modifier_utilisateur', utilisateur: utilisateurModifie },
      "Impossible de modifier l'utilisateur en ligne."
    );
    journaliserAction(
      'utilisateur_modifie',
      `${utilisateurModifie.nom} (${utilisateurModifie.role})`
    );
    setSession((prev) =>
      prev && prev.id === utilisateurModifie.id
        ? {
            id: utilisateurModifie.id,
            nom: utilisateurModifie.nom,
            role: utilisateurModifie.role,
          }
        : prev
    );
  };

  const supprimerUtilisateur = (id: string) => {
    const cible = donneesRef.current.utilisateurs.find((u) => u.id === id);
    if (!cible) return;
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: prev.utilisateurs.filter((u) => u.id !== id),
    }));
    envoyerOuEnfiler(
      { type: 'supprimer_utilisateur', id },
      "Impossible de supprimer l'utilisateur en ligne."
    );
    journaliserAction('utilisateur_supprime', cible.nom);
    toast.succes('Utilisateur supprimé', `Compte « ${cible.nom} » supprimé.`);
  };

  const sauvegarderParametres = (parametres: ParametresBoutique) => {
    setDonnees((prev) => ({
      ...prev,
      parametres,
    }));
    envoyerOuEnfiler(
      { type: 'sauvegarder_parametres', parametres },
      'Impossible de sauvegarder les paramètres en ligne.'
    );
    journaliserAction('parametres_modifies', `Boutique : ${parametres.nomBoutique}`);
  };

  const changerTheme = (nouveauTheme: ThemeApparence) => {
    appliquerThemeDom(nouveauTheme);
    const themeActuel = donneesRef.current.parametres.theme ?? 'clair';
    if (themeActuel === nouveauTheme) return;
    setDonnees((prev) => ({
      ...prev,
      parametres: {
        ...prev.parametres,
        theme: nouveauTheme,
      },
    }));
    envoyerOuEnfiler({ type: 'changer_theme', theme: nouveauTheme }, 'Impossible de synchroniser le thème.');
  };

  const ajouterEmailAutorise = async (email: string, nom: string, role: RoleAssignable) => {
    if (!firebaseUser) return;
    await fsAjouterEmailAutorise(email, nom, role, firebaseUser.uid);
  };

  const supprimerEmailAutorise = async (emailHash: string) => {
    await fsSupprimerEmailAutorise(emailHash);
  };

  // Écran de connexion si aucune session n'est active
  if (!session) {
    return (
      <>
        <ConnexionPage
          parametres={donnees.parametres}
          onConnexion={gererConnexion}
          onConnexionGoogle={gererConnexionGoogleDepuisLogin}
          onAccesSecretSuperAdmin={
            shopIdActif === SHOP_ID_PRINCIPAL ? gererAccesSecretSuperAdmin : undefined
          }
          googleEnCours={googleEnCours}
          besoinConnexionGoogle={
            besoinConnexionGoogle ||
            (shopIdActif !== SHOP_ID_PRINCIPAL &&
              !firebaseUser &&
              !donnees.parametres.codeMaitreAdmin)
          }
          googleErreur={googleErreur}
          infoPremiereConnexion={
            shopIdActif !== SHOP_ID_PRINCIPAL &&
            !firebaseUser &&
            !donnees.parametres.codeMaitreAdmin
          }
          clavierDesactive={modalCodeSuperAdminOuvert}
        />
        <ModalCodeSuperAdmin
          ouvert={modalCodeSuperAdminOuvert && shopIdActif === SHOP_ID_PRINCIPAL}
          estSuperAdminCloudConnecte={peutVoirSuperAdmin}
          googleEnCours={googleEnCours}
          googleErreur={googleErreur}
          onFermer={fermerModalCodeSuperAdmin}
          onVerifierCode={verifierCodeSuperAdmin}
          onCodeValide={ouvrirEspaceSuperAdminApresCode}
          onConnexionGoogle={gererConnexionGoogleDepuisLogin}
        />
      </>
    );
  }

  const pageCourante =
    pageActive === 'super_admin' && peutVoirSuperAdmin
      ? 'super_admin'
      : peutAccederPage(session.role, pageActive) && pageActive !== 'super_admin'
        ? pageActive
        : getPageDefautRole(session.role);

  return (
    <div className="flex min-h-[100dvh] w-full overflow-x-clip bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        pageActive={pageCourante}
        role={session.role}
        onChangerPage={changerPage}
        parametres={donnees.parametres}
        theme={donnees.parametres.theme ?? 'clair'}
        onChangerTheme={changerTheme}
        ouvertMobile={menuMobileOuvert}
        onFermerMobile={() => setMenuMobileOuvert(false)}
        masqueDesktop={menuDesktopMasque}
        onBasculerMasqueDesktop={basculerMenuDesktop}
        onAccesSecretSuperAdmin={
          shopIdActif === SHOP_ID_PRINCIPAL ? gererAccesSecretSuperAdmin : undefined
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          pageActive={pageCourante}
          session={session}
          produitsEnAlerte={produitsEnAlerte}
          onOuvrirMenu={() => setMenuMobileOuvert(true)}
          menuDesktopMasque={menuDesktopMasque}
          onBasculerMenuDesktop={basculerMenuDesktop}
          onAllerPage={changerPage}
          onDeconnexion={gererDeconnexion}
          nomBoutique={donnees.parametres.nomBoutique}
        />

        <main className="flex-1 p-2.5 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:p-4 lg:pb-4">
          {(syncFileEnCours ||
            cloudConnexionEnCours ||
            googleEnCours ||
            !enLigne ||
            actionsEnAttente > 0 ||
            (authInitialise && !cloudActif)) && (
            <div className="no-print mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="min-w-0 font-medium">
                {cloudConnexionEnCours || googleEnCours
                  ? 'Connexion au cloud en cours...'
                  : syncFileEnCours
                    ? `Synchronisation de ${actionsEnAttente} action(s) en cours...`
                    : !enLigne
                      ? actionsEnAttente > 0
                        ? `Hors ligne — ${actionsEnAttente} action(s) en attente (reprise auto)`
                        : 'Mode hors ligne — reprise automatique dès le retour du réseau'
                      : authInitialise && !cloudActif
                        ? googleErreur ||
                          (actionsEnAttente > 0
                            ? `${actionsEnAttente} action(s) en attente — connectez Google pour synchroniser`
                            : 'Mode local : connectez Google une fois pour activer la synchronisation automatique.')
                        : `${actionsEnAttente} action(s) en attente de synchronisation...`}
              </span>
              {authInitialise &&
                !cloudActif &&
                !firebaseUser &&
                !cloudConnexionEnCours &&
                !googleEnCours &&
                enLigne && (
                  <button
                    type="button"
                    disabled={googleEnCours}
                    onClick={() => void gererConnexionGoogle()}
                    className="inline-flex h-7 shrink-0 items-center justify-center rounded-md bg-[#0A3072] px-2.5 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                  >
                    Connecter Google
                  </button>
                )}
            </div>
          )}

          {pageCourante === 'dashboard' && (
            <DashboardPage
              donnees={donnees}
              role={session.role}
              onAllerPage={changerPage}
            />
          )}

          {pageCourante === 'produits' && (
            <ProduitsPage
              produits={donnees.produits}
              categories={donnees.categories}
              devise={donnees.parametres.devise}
              nomBoutique={donnees.parametres.nomBoutique}
              lectureSeule={session.role === 'caissier'}
              onAjouterProduit={ajouterProduit}
              onModifierProduit={modifierProduit}
              onSupprimerProduit={supprimerProduit}
            />
          )}

          {pageCourante === 'categories' && (
            <CategoriesPage
              categories={donnees.categories}
              produits={donnees.produits}
              onAjouterCategorie={ajouterCategorie}
              onModifierCategorie={modifierCategorie}
              onSupprimerCategorie={supprimerCategorie}
            />
          )}

          {pageCourante === 'caisse' && (
            <VentesCaissePage
              produits={donnees.produits}
              categories={donnees.categories}
              ventes={donnees.ventes}
              evenements={donnees.evenements ?? []}
              evenementActifId={evenementActifId}
              onChangerEvenementActif={setEvenementActifId}
              onAllerEvenements={
                peutAccederPage(session.role, 'evenements')
                  ? () => changerPage('evenements')
                  : undefined
              }
              parametres={donnees.parametres}
              nombreVentesExistantes={donnees.ventes.length}
              vendeurNom={session.nomUtilisateur || session.nom}
              shopId={shopIdActif}
              onValiderVente={validerVente}
              onAjouterProduit={ajouterProduit}
              onModifierProduit={modifierProduit}
              onEffectuerEchange={effectuerEchangeVente}
              peutModifierProduit={session.role !== 'caissier'}
            />
          )}

          {pageCourante === 'evenements' && (
            <EvenementsPage
              evenements={donnees.evenements ?? []}
              produits={donnees.produits}
              categories={donnees.categories}
              ventes={donnees.ventes}
              devise={donnees.parametres.devise}
              onSauvegarderEvenement={sauvegarderEvenement}
              onSupprimerEvenement={supprimerEvenement}
              onOuvrirEnCaisse={(id) => {
                setEvenementActifId(id);
                changerPage('caisse');
              }}
            />
          )}

          {pageCourante === 'credits' && (
            <CreditsPage
              ventes={donnees.ventes}
              parametres={donnees.parametres}
              role={session.role}
              onEnregistrerPaiementCredit={enregistrerPaiementCredit}
              onModifierEcheanceCredit={modifierEcheanceCredit}
              onSupprimerVente={supprimerVente}
              onSauvegarderParametres={sauvegarderParametres}
            />
          )}

          {pageCourante === 'historique' && (
            <HistoriqueVentesPage
              ventes={donnees.ventes}
              produits={donnees.produits}
              evenements={donnees.evenements ?? []}
              parametres={donnees.parametres}
              role={session.role}
              vendeurNom={session.nom}
              onSupprimerVente={supprimerVente}
              onSupprimerChiffreAffaires={supprimerChiffreAffaires}
              onEffectuerEchange={effectuerEchangeVente}
            />
          )}

          {pageCourante === 'stocks' && (
            <StocksPage
              produits={donnees.produits}
              mouvements={donnees.mouvementsStock}
              devise={donnees.parametres.devise}
              nomBoutique={donnees.parametres.nomBoutique}
              onEnregistrerMouvement={enregistrerMouvementStock}
              onEnregistrerMouvementsLot={enregistrerMouvementsStockLot}
            />
          )}

          {pageCourante === 'magasin' && (
            <MagasinPage
              produits={donnees.produits}
              categories={donnees.categories}
              mouvements={donnees.mouvementsStock}
              devise={donnees.parametres.devise}
              onEnregistrerMouvement={enregistrerMouvementStock}
            />
          )}

          {pageCourante === 'depenses' && (
            <DepensesPage
              depenses={donnees.depenses}
              apportsCaisse={donnees.apportsCaisse ?? []}
              ventes={donnees.ventes}
              devise={donnees.parametres.devise}
              utilisateurNom={session.nomUtilisateur || session.nom}
              onAjouterDepense={ajouterDepense}
              onSupprimerDepense={supprimerDepense}
              onAjouterApportCaisse={ajouterApportCaisse}
              onSupprimerApportCaisse={supprimerApportCaisse}
            />
          )}

          {pageCourante === 'rapports' && (
            <RapportsPage
              donnees={donnees}
              role={session.role}
              onSupprimerChiffreAffaires={supprimerChiffreAffaires}
            />
          )}

          {pageCourante === 'utilisateurs' && (
            <UtilisateursPage
              utilisateurs={donnees.utilisateurs}
              utilisateurConnecteId={session.id}
              codeMaitreAdmin={donnees.parametres.codeMaitreAdmin}
              onAjouterUtilisateur={ajouterUtilisateur}
              onModifierUtilisateur={modifierUtilisateur}
              onSupprimerUtilisateur={supprimerUtilisateur}
              onRetourParametres={() => changerPage('parametres')}
              cloudActif={cloudActif && cloudEstAdmin}
              emailsAutorises={emailsAutorises}
              onAjouterEmailAutorise={ajouterEmailAutorise}
              onSupprimerEmailAutorise={supprimerEmailAutorise}
            />
          )}

          {pageCourante === 'parametres' && (
            <ParametresPage
              donnees={donnees}
              onSauvegarderParametres={sauvegarderParametres}
              onRestaurerBase={restaurerBase}
              onAllerUtilisateurs={() => changerPage('utilisateurs')}
              cloudActif={cloudActif}
              cloudEmail={firebaseUser?.email ?? null}
              cloudEstAdmin={cloudEstAdmin}
              onConnexionGoogle={gererConnexionGoogle}
              onDeconnecterCloud={gererDeconnexionCloud}
              onPousserLocalVersCloud={() =>
                pousserBaseVersCloud(donneesRef.current, firebaseUser, shopIdActif)
              }
              estSuperAdminGlobal={peutVoirSuperAdmin}
              onAllerSuperAdmin={() => changerPage('super_admin')}
              onChargerAuditLogs={() => fsListerAuditLogs(shopIdActif, 20)}
            />
          )}

          {pageCourante === 'super_admin' && peutVoirSuperAdmin && (
            <SuperAdminPage
              firebaseUser={firebaseUser}
              shopIdActif={shopIdActif}
              onRetourParametres={() => changerPage('parametres')}
              onOuvrirBoutique={changerBoutique}
            />
          )}
        </main>
      </div>

      <MobileBottomNav
        pageActive={pageCourante}
        role={session.role}
        onChangerPage={changerPage}
        onOuvrirMenu={() => setMenuMobileOuvert(true)}
      />

      <ModalCodeSuperAdmin
        ouvert={modalCodeSuperAdminOuvert && shopIdActif === SHOP_ID_PRINCIPAL}
        estSuperAdminCloudConnecte={peutVoirSuperAdmin}
        googleEnCours={googleEnCours}
        googleErreur={googleErreur}
        onFermer={fermerModalCodeSuperAdmin}
        onVerifierCode={verifierCodeSuperAdmin}
        onCodeValide={ouvrirEspaceSuperAdminApresCode}
        onConnexionGoogle={gererConnexionGoogleDepuisLogin}
      />
    </div>
  );
}
