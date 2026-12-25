import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { useEffect, useMemo, useRef, useState } from 'react';
import { auth, googleProvider } from './firebase';
import Header from './components/Header';
import MobileBottomNav from './components/MobileBottomNav';
import Sidebar from './components/Sidebar';
import { useToast } from './context/ToastContext';
import CategoriesPage from './pages/CategoriesPage';
import ConnexionPage from './pages/ConnexionPage';
import CreditsPage from './pages/CreditsPage';
import DashboardPage from './pages/DashboardPage';
import DepensesPage from './pages/DepensesPage';
import HistoriqueVentesPage from './pages/HistoriqueVentesPage';
import ParametresPage from './pages/ParametresPage';
import ProduitsPage from './pages/ProduitsPage';
import RapportsPage from './pages/RapportsPage';
import StocksPage from './pages/StocksPage';
import UtilisateursPage from './pages/UtilisateursPage';
import VentesCaissePage from './pages/VentesCaissePage';
import {
  authentifierUtilisateur,
  chargerSession,
  getPageDefautRole,
  peutAccederPage,
  sauvegarderSession,
} from './services/auth';
import {
  aSauvegardeLocalStorage,
  chargerBase,
  demanderStockagePersistant,
  sauvegarderBase,
  verifierRestaurationLocale,
} from './services/database';
import { verifierDepenseAutorisee } from './services/depenses';
import {
  EmailAutorise,
  abonnerBoutiqueTempsReel,
  etatBoutiqueCloud,
  fsAjouterApportCaisse,
  fsAjouterCategorie,
  fsAjouterDepense,
  fsAjouterEmailAutorise,
  fsAjouterProduit,
  fsAjouterUtilisateur,
  fsChangerTheme,
  fsEnregistrerMouvementStock,
  fsEnregistrerMouvementsStockLot,
  fsEnregistrerPaiementCredit,
  fsModifierCategorie,
  fsModifierEcheanceCredit,
  fsModifierProduit,
  fsModifierUtilisateur,
  fsSauvegarderParametres,
  fsSupprimerApportCaisse,
  fsSupprimerCategorie,
  fsSupprimerChiffreAffaires,
  fsSupprimerDepense,
  fsSupprimerEmailAutorise,
  fsSupprimerProduit,
  fsSupprimerUtilisateur,
  fsSupprimerVente,
  fsValiderVente,
  initialiserBoutiqueCloud,
  pousserBaseVersCloud,
  verifierAccesBoutique,
} from './services/firestoreSync';
import { prechargerLogoPdf } from './services/logoPdf';
import { genererCodeQr, obtenirCodeQrProduit } from './services/qrCode';
import {
  ApportCaisse,
  BaseDonnees,
  Categorie,
  Depense,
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

export default function App() {
  const toast = useToast();
  // Chargement initial de la base locale et de la session
  const [donnees, setDonnees] = useState<BaseDonnees>(() => chargerBase());
  const [session, setSession] = useState<SessionUtilisateur | null>(() => chargerSession());
  const [pageActive, setPageActive] = useState<PageId>(() => {
    const s = chargerSession();
    return s ? getPageDefautRole(s.role) : 'produits';
  });
  const [menuMobileOuvert, setMenuMobileOuvert] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authInitialise, setAuthInitialise] = useState(false);
  const [cloudActif, setCloudActif] = useState(false);
  const [cloudEstAdmin, setCloudEstAdmin] = useState(false);
  const [googleEnCours, setGoogleEnCours] = useState(false);
  const [googleErreur, setGoogleErreur] = useState('');
  const [emailsAutorises, setEmailsAutorises] = useState<EmailAutorise[]>([]);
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

  const pretPourSauvegardeRef = useRef<boolean>(aSauvegardeLocalStorage());
  const donneesRef = useRef<BaseDonnees>(donnees);
  donneesRef.current = donnees;

  // Demande de stockage persistant + restauration depuis IndexedDB si nécessaire
  useEffect(() => {
    void demanderStockagePersistant();
    if (pretPourSauvegardeRef.current) {
      return;
    }
    let annule = false;
    void verifierRestaurationLocale()
      .then((restauree) => {
        if (annule) return;
        pretPourSauvegardeRef.current = true;
        if (restauree) {
          setDonnees(restauree);
        } else {
          sauvegarderBase(donneesRef.current);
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
  }, []);

  // Sauvegarde automatique dans localStorage et IndexedDB à chaque modification
  useEffect(() => {
    if (!pretPourSauvegardeRef.current) return;
    sauvegarderBase(donnees);
  }, [donnees]);

  // Sauvegarde de la session active
  useEffect(() => {
    sauvegarderSession(session);
  }, [session]);

  const cloudActifRef = useRef(cloudActif);
  cloudActifRef.current = cloudActif;
  const cloudEstAdminRef = useRef(cloudEstAdmin);
  cloudEstAdminRef.current = cloudEstAdmin;
  const codeMaitreCloudRef = useRef<string | undefined>(undefined);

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
    };

    const planifierReconnexion = () => {
      if (annule || !utilisateurCourant || retryTimer !== null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!annule && utilisateurCourant) {
          void activerSynchronisation(utilisateurCourant);
        }
      }, 5000);
    };

    const activerSynchronisation = async (user: User) => {
      if (annule || tentativeEnCours) return;
      tentativeEnCours = true;
      arreterEcoute();

      try {
        const acces = await verifierAccesBoutique(user);
        if (annule || utilisateurCourant?.uid !== user.uid) return;

        if (acces.statut === 'erreur_reseau') {
          setCloudActif(false);
          setGoogleErreur('Connexion réseau interrompue — reconnexion automatique...');
          setAuthInitialise(true);
          planifierReconnexion();
          return;
        }

        if (acces.statut === 'refuse' || !acces.autorise) {
          const msg =
            "Ce compte Google n'est pas encore autorisé. Demandez à l'administrateur de l'ajouter dans Utilisateurs & rôles.";
          setCloudActif(false);
          setCloudEstAdmin(false);
          setEmailsAutorises([]);
          setGoogleErreur(msg);
          toast.erreur('Accès refusé', msg);
          await signOut(auth);
          return;
        }

        setGoogleErreur('');
        setCloudEstAdmin(acces.isShopAdmin);

        // Initialise ou termine le seeding de la boutique cloud une seule fois (admin uniquement)
        if (acces.isShopAdmin) {
          const etat = await etatBoutiqueCloud();
          if (annule || utilisateurCourant?.uid !== user.uid) return;
          if (etat === 'erreur') {
            setCloudActif(false);
            setGoogleErreur('Cloud momentanément inaccessible — reconnexion automatique...');
            setAuthInitialise(true);
            planifierReconnexion();
            return;
          }
          if (etat === 'absente' || etat === 'incomplete') {
            await initialiserBoutiqueCloud(user, donneesRef.current);
          }
        }

        if (annule || utilisateurCourant?.uid !== user.uid) return;

        // Connecte automatiquement la session applicative alignée sur le compte Google vérifié
        setSession((prev) => {
          if (prev && prev.id === user.uid && prev.role === acces.role) return prev;
          const nouvelle: SessionUtilisateur = {
            id: user.uid,
            nom: acces.nom,
            nomUtilisateur: user.email?.split('@')[0] || acces.nom,
            role: acces.role,
          };
          if (!prev || prev.role !== acces.role) {
            setPageActive(getPageDefautRole(nouvelle.role));
          }
          return nouvelle;
        });

        setCloudActif(true);

        // Abonnement temps réel à toutes les collections partagées
        desabonnerTempsReel = abonnerBoutiqueTempsReel(acces.isShopAdmin, {
          onCategories: (categories) => {
            setDonnees((prev) => ({ ...prev, categories }));
          },
          onProduits: (produits) => {
            setDonnees((prev) => ({ ...prev, produits }));
          },
          onVentes: (ventes) => {
            setDonnees((prev) => ({ ...prev, ventes }));
          },
          onMouvements: (mouvementsStock) => {
            setDonnees((prev) => ({ ...prev, mouvementsStock }));
          },
          onDepenses: (depenses) => {
            setDonnees((prev) => ({ ...prev, depenses }));
          },
          onApports: (apportsCaisse) => {
            setDonnees((prev) => ({ ...prev, apportsCaisse }));
          },
          onParametres: (parametres) => {
            setDonnees((prev) => ({
              ...prev,
              parametres: {
                ...prev.parametres,
                ...parametres,
                codeMaitreAdmin: codeMaitreCloudRef.current ?? prev.parametres.codeMaitreAdmin,
              },
            }));
          },
          onCodeMaitre: (code) => {
            codeMaitreCloudRef.current = code;
            if (code !== undefined) {
              setDonnees((prev) => ({
                ...prev,
                parametres: {
                  ...prev.parametres,
                  codeMaitreAdmin: code,
                },
              }));
            }
          },
          onUtilisateurs: (utilisateurs) => {
            setDonnees((prev) => ({ ...prev, utilisateurs }));
          },
          onEmailsAutorises: (liste) => {
            setEmailsAutorises(liste);
          },
          onSyncError: (message) => {
            setGoogleErreur(message);
            toast.erreur('Synchronisation cloud', message);
          },
        });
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
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      arreterEcoute();
      utilisateurCourant = user;
      setFirebaseUser(user);

      if (!user) {
        setCloudActif(false);
        setCloudEstAdmin(false);
        setEmailsAutorises([]);
        setAuthInitialise(true);
        return;
      }

      void activerSynchronisation(user);
    });

    const surRetourReseau = () => {
      if (utilisateurCourant && !cloudActifRef.current) {
        annulerRetry();
        void activerSynchronisation(utilisateurCourant);
      }
    };

    window.addEventListener('online', surRetourReseau);

    return () => {
      annule = true;
      window.removeEventListener('online', surRetourReseau);
      arreterEcoute();
      unsubAuth();
    };
  }, []);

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

  // Liste des produits ayant atteint ou dépassé leur seuil minimal
  const produitsEnAlerte = useMemo(
    () => donnees.produits.filter((p) => getStatutStock(p.stock, p.seuil) !== 'en_stock'),
    [donnees.produits]
  );

  // --- Authentification ---
  const gererConnexion = (nomUtilisateur: string, motDePasse: string): boolean => {
    const nouvelleSession = authentifierUtilisateur(
      nomUtilisateur,
      motDePasse,
      donnees.utilisateurs,
      donnees.parametres.codeMaitreAdmin
    );
    if (!nouvelleSession) {
      return false;
    }
    setSession(nouvelleSession);
    setPageActive(getPageDefautRole(nouvelleSession.role));
    return true;
  };

  const gererConnexionGoogle = async () => {
    setGoogleEnCours(true);
    setGoogleErreur('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setGoogleErreur('');
      } else if (code === 'auth/unauthorized-domain') {
        const msg =
          "Ce domaine n'est pas encore autorisé dans Firebase Auth (Authentication > Authorized domains).";
        setGoogleErreur(msg);
        toast.erreur('Domaine non autorisé', msg);
      } else if (code === 'auth/popup-blocked') {
        const msg = 'Fenêtre Google bloquée par le navigateur. Autorisez les pop-ups puis réessayez.';
        setGoogleErreur(msg);
        toast.erreur('Pop-up bloquée', msg);
      } else {
        const msg = 'La connexion Google a échoué. Réessayez.';
        setGoogleErreur(msg);
        toast.erreur('Connexion Google', msg);
      }
    } finally {
      setGoogleEnCours(false);
    }
  };

  const gererDeconnexion = () => {
    setSession(null);
    setMenuMobileOuvert(false);
    if (auth.currentUser) {
      void signOut(auth);
    }
  };

  const changerPage = (page: PageId) => {
    if (!session) return;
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
    if (cloudActifRef.current) {
      executerCloud(fsAjouterProduit(produitFinal), "Impossible d'ajouter le produit en ligne.");
    }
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
    if (cloudActifRef.current) {
      executerCloud(fsModifierProduit(produitFinal), 'Impossible de modifier le produit en ligne.');
    }
  };

  const supprimerProduit = (id: string) => {
    const cible = donnees.produits.find((p) => p.id === id);
    setDonnees((prev) => ({
      ...prev,
      produits: prev.produits.filter((p) => p.id !== id),
    }));
    if (cloudActifRef.current) {
      executerCloud(fsSupprimerProduit(id), 'Impossible de supprimer le produit en ligne.');
    }
    toast.succes(
      'Produit supprimé',
      cible ? `${cible.nom} a été retiré du catalogue.` : 'Produit supprimé.'
    );
  };

  // --- Opérations CRUD Catégories ---
  const ajouterCategorie = (categorie: Categorie) => {
    setDonnees((prev) => ({
      ...prev,
      categories: [...prev.categories, categorie],
    }));
    if (cloudActifRef.current) {
      executerCloud(fsAjouterCategorie(categorie), "Impossible d'ajouter la catégorie en ligne.");
    }
  };

  const modifierCategorie = (categorieModifiee: Categorie) => {
    setDonnees((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === categorieModifiee.id ? categorieModifiee : c
      ),
    }));
    if (cloudActifRef.current) {
      executerCloud(
        fsModifierCategorie(categorieModifiee),
        'Impossible de modifier la catégorie en ligne.'
      );
    }
  };

  const supprimerCategorie = (id: string) => {
    const cible = donnees.categories.find((c) => c.id === id);
    setDonnees((prev) => ({
      ...prev,
      categories: prev.categories.filter((c) => c.id !== id),
    }));
    if (cloudActifRef.current) {
      executerCloud(fsSupprimerCategorie(id), 'Impossible de supprimer la catégorie en ligne.');
    }
    toast.succes(
      'Catégorie supprimée',
      cible ? `"${cible.nom}" a été supprimée.` : 'Catégorie supprimée.'
    );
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
    if (cloudActifRef.current) {
      executerCloud(fsValiderVente(vente), "Impossible d'enregistrer la vente en ligne.");
    }
  };

  const supprimerVente = (id: string) => {
    const cible = donnees.ventes.find((v) => v.id === id);
    const maintenant = new Date().toISOString();
    const mouvementsRetour: MouvementStock[] = cible
      ? cible.lignes.map((ligne) => ({
          id: genererId('mvt'),
          produitId: ligne.produitId,
          nomProduit: ligne.nomProduit,
          type: 'entree',
          quantite: ligne.quantite,
          motif: `Annulation facture ${cible.numeroFacture}`,
          date: maintenant,
        }))
      : [];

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
    if (cloudActifRef.current) {
      executerCloud(
        fsSupprimerVente(id, mouvementsRetour),
        "Impossible d'annuler la facture en ligne."
      );
    }
    toast.succes(
      'Facture annulée',
      cible
        ? `${cible.numeroFacture} supprimée et stock restauré.`
        : 'Facture supprimée et stock restauré.'
    );
  };

  const supprimerChiffreAffaires = () => {
    setDonnees((prev) => ({
      ...prev,
      ventes: [],
    }));
    if (cloudActifRef.current) {
      executerCloud(
        fsSupprimerChiffreAffaires(),
        "Impossible de réinitialiser le chiffre d'affaires en ligne."
      );
    }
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
    if (cloudActifRef.current) {
      executerCloud(
        fsEnregistrerPaiementCredit(venteId, paiement),
        "Impossible d'enregistrer le paiement en ligne."
      );
    }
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
    if (cloudActifRef.current) {
      executerCloud(
        fsModifierEcheanceCredit(venteId, nouvelleDate),
        "Impossible de modifier l'échéance en ligne."
      );
    }
  };

  // --- Mouvement de stock manuel (entrée ou sortie) ---
  const enregistrerMouvementStock = (mouvement: MouvementStock) => {
    setDonnees((prev) => {
      const produitsMisAJour = prev.produits.map((p) => {
        if (p.id !== mouvement.produitId) return p;
        const nouveauStock =
          mouvement.type === 'entree'
            ? p.stock + mouvement.quantite
            : Math.max(0, p.stock - mouvement.quantite);
        return { ...p, stock: nouveauStock };
      });

      return {
        ...prev,
        produits: produitsMisAJour,
        mouvementsStock: [mouvement, ...prev.mouvementsStock],
      };
    });
    if (cloudActifRef.current) {
      executerCloud(
        fsEnregistrerMouvementStock(mouvement),
        "Impossible d'enregistrer le mouvement de stock en ligne."
      );
    }
    toast.succes(
      mouvement.type === 'entree' ? 'Entrée de stock enregistrée' : 'Sortie de stock enregistrée',
      `${mouvement.nomProduit} (${mouvement.type === 'entree' ? '+' : '-'}${mouvement.quantite}).`
    );
  };

  const enregistrerMouvementsStockLot = (mouvements: MouvementStock[]) => {
    if (mouvements.length === 0) return;
    setDonnees((prev) => {
      const deltas = new Map<string, number>();
      for (const m of mouvements) {
        const d = m.type === 'entree' ? m.quantite : -m.quantite;
        deltas.set(m.produitId, (deltas.get(m.produitId) ?? 0) + d);
      }
      const produitsMisAJour = prev.produits.map((p) => {
        const d = deltas.get(p.id);
        if (!d) return p;
        return { ...p, stock: Math.max(0, p.stock + d) };
      });
      return {
        ...prev,
        produits: produitsMisAJour,
        mouvementsStock: [...mouvements, ...prev.mouvementsStock],
      };
    });
    if (cloudActifRef.current) {
      executerCloud(
        fsEnregistrerMouvementsStockLot(mouvements),
        "Impossible d'enregistrer l'inventaire en ligne."
      );
    }
    toast.succes(
      'Inventaire appliqué',
      `${mouvements.length} ajustement(s) de stock enregistré(s).`
    );
  };

  // --- Dépenses & Apports de caisse ---
  const ajouterDepense = (depense: Depense) => {
    const verif = verifierDepenseAutorisee(
      depense.montant,
      donnees.ventes,
      donnees.depenses,
      donnees.parametres.devise,
      donnees.apportsCaisse ?? []
    );
    if (!verif.autorise) {
      return;
    }
    setDonnees((prev) => {
      const recheck = verifierDepenseAutorisee(
        depense.montant,
        prev.ventes,
        prev.depenses,
        prev.parametres.devise,
        prev.apportsCaisse ?? []
      );
      if (!recheck.autorise) return prev;
      return {
        ...prev,
        depenses: [depense, ...prev.depenses],
      };
    });
    if (cloudActifRef.current) {
      executerCloud(fsAjouterDepense(depense), "Impossible d'ajouter la dépense en ligne.");
    }
  };

  const supprimerDepense = (id: string) => {
    const cible = donnees.depenses.find((d) => d.id === id);
    setDonnees((prev) => ({
      ...prev,
      depenses: prev.depenses.filter((d) => d.id !== id),
    }));
    if (cloudActifRef.current) {
      executerCloud(fsSupprimerDepense(id), 'Impossible de supprimer la dépense en ligne.');
    }
    toast.succes('Dépense supprimée', cible ? `"${cible.libelle}" supprimée.` : undefined);
  };

  const ajouterApportCaisse = (apport: ApportCaisse) => {
    setDonnees((prev) => ({
      ...prev,
      apportsCaisse: [apport, ...(prev.apportsCaisse ?? [])],
    }));
    if (cloudActifRef.current) {
      executerCloud(fsAjouterApportCaisse(apport), "Impossible d'ajouter l'apport en ligne.");
    }
  };

  const supprimerApportCaisse = (id: string) => {
    const cible = (donnees.apportsCaisse ?? []).find((a) => a.id === id);
    setDonnees((prev) => ({
      ...prev,
      apportsCaisse: (prev.apportsCaisse ?? []).filter((a) => a.id !== id),
    }));
    if (cloudActifRef.current) {
      executerCloud(fsSupprimerApportCaisse(id), "Impossible de supprimer l'apport en ligne.");
    }
    toast.succes('Apport supprimé', cible ? `"${cible.libelle}" supprimé.` : undefined);
  };

  const restaurerBase = (nouvelleBase: BaseDonnees) => {
    setDonnees(nouvelleBase);
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        pousserBaseVersCloud(nouvelleBase, auth.currentUser),
        'Impossible de restaurer la base sur le cloud.'
      );
    }
  };

  // --- Utilisateurs & Paramètres ---
  const ajouterUtilisateur = (utilisateur: Utilisateur) => {
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: [...prev.utilisateurs, utilisateur],
    }));
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        fsAjouterUtilisateur(utilisateur),
        "Impossible d'ajouter l'utilisateur en ligne."
      );
    }
  };

  const modifierUtilisateur = (utilisateurModifie: Utilisateur) => {
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: prev.utilisateurs.map((u) =>
        u.id === utilisateurModifie.id ? utilisateurModifie : u
      ),
    }));
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        fsModifierUtilisateur(utilisateurModifie),
        "Impossible de modifier l'utilisateur en ligne."
      );
    }
    setSession((prev) =>
      prev && prev.id === utilisateurModifie.id
        ? {
            id: utilisateurModifie.id,
            nom: utilisateurModifie.nom,
            nomUtilisateur: utilisateurModifie.nomUtilisateur,
            role: utilisateurModifie.role,
          }
        : prev
    );
  };

  const supprimerUtilisateur = (id: string) => {
    const cible = donnees.utilisateurs.find((u) => u.id === id);
    setDonnees((prev) => ({
      ...prev,
      utilisateurs: prev.utilisateurs.filter((u) => u.id !== id),
    }));
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        fsSupprimerUtilisateur(id),
        "Impossible de supprimer l'utilisateur en ligne."
      );
    }
    toast.succes(
      'Utilisateur supprimé',
      cible ? `Compte "@${cible.nomUtilisateur || cible.nom}" supprimé.` : undefined
    );
  };

  const sauvegarderParametres = (parametres: ParametresBoutique) => {
    setDonnees((prev) => ({
      ...prev,
      parametres,
    }));
    if (cloudActifRef.current && cloudEstAdminRef.current) {
      executerCloud(
        fsSauvegarderParametres(parametres, cloudEstAdminRef.current),
        'Impossible de sauvegarder les paramètres en ligne.'
      );
    }
  };

  const changerTheme = (nouveauTheme: ThemeApparence) => {
    appliquerThemeDom(nouveauTheme);
    const themeActuel = donnees.parametres.theme ?? 'clair';
    if (themeActuel === nouveauTheme) return;
    setDonnees((prev) => ({
      ...prev,
      parametres: {
        ...prev.parametres,
        theme: nouveauTheme,
      },
    }));
    if (cloudActifRef.current) {
      void fsChangerTheme(nouveauTheme);
    }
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
      <ConnexionPage
        parametres={donnees.parametres}
        onConnexion={gererConnexion}
        onConnexionGoogle={gererConnexionGoogle}
        googleEnCours={googleEnCours}
        googleErreur={googleErreur}
      />
    );
  }

  const pageCourante = peutAccederPage(session.role, pageActive)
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
        />

        <main className="flex-1 p-2.5 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] sm:p-4 lg:pb-4">
          {authInitialise && !cloudActif && (
            <div className="no-print mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <span className="min-w-0 font-medium">
                {googleErreur ||
                  'Mode local : connectez Google une fois pour la synchronisation automatique.'}
              </span>
              {!firebaseUser && (
                <button
                  type="button"
                  disabled={googleEnCours}
                  onClick={() => void gererConnexionGoogle()}
                  className="inline-flex h-7 shrink-0 items-center justify-center rounded-md bg-[#0A3072] px-2.5 text-xs font-semibold text-white hover:bg-blue-900 disabled:opacity-60"
                >
                  {googleEnCours ? 'Connexion...' : 'Connecter Google'}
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
              parametres={donnees.parametres}
              nombreVentesExistantes={donnees.ventes.length}
              vendeurNom={session.nomUtilisateur || session.nom}
              onValiderVente={validerVente}
              onAjouterProduit={ajouterProduit}
              onModifierProduit={modifierProduit}
              peutModifierProduit={session.role !== 'caissier'}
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
              parametres={donnees.parametres}
              role={session.role}
              onSupprimerVente={supprimerVente}
              onSupprimerChiffreAffaires={supprimerChiffreAffaires}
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
              onPousserLocalVersCloud={() => pousserBaseVersCloud(donneesRef.current, firebaseUser)}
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
    </div>
  );
}
