import { PageId, RoleUtilisateur, SessionUtilisateur, Utilisateur } from '../types';
import { SHOP_ID_PRINCIPAL, cleStockagePourBoutique } from './boutique';
import { estMotDePasseHache, verifierMotDePasse } from './securite';

const CLE_SESSION = 'flash_shop_session_v1';
const CLE_SESSION_VERSION = 'flash_shop_session_version_v1';
// Hash PBKDF2-SHA256 salé du mot de passe administrateur par défaut (aucun secret en clair dans le code).
const HASH_CODE_MAITRE_DEFAUT =
  'pbkdf2$6f504f9ed94bea2c006a6ab16855b972$fca8c6d0d8e210d884bd3892f41272133ce200736d987825e17778c7fde5c59b';

export const LIBELLES_ROLE: Record<RoleUtilisateur, string> = {
  super_admin: 'Administrateur',
  admin: 'Administrateur',
  comptable: 'Comptable',
  caissier: 'Caissier',
};

/**
 * Pages autorisées pour chaque rôle utilisateur.
 */
export const PAGES_PAR_ROLE: Record<RoleUtilisateur, PageId[]> = {
  super_admin: [
    'dashboard',
    'produits',
    'categories',
    'caisse',
    'credits',
    'historique',
    'stocks',
    'magasin',
    'depenses',
    'rapports',
    'utilisateurs',
    'parametres',
    'super_admin',
  ],
  admin: [
    'dashboard',
    'produits',
    'categories',
    'caisse',
    'credits',
    'historique',
    'stocks',
    'magasin',
    'depenses',
    'rapports',
    'utilisateurs',
    'parametres',
  ],
  comptable: ['dashboard', 'credits', 'historique', 'depenses', 'rapports'],
  caissier: ['produits', 'caisse', 'credits', 'historique'],
};

/**
 * Vérifie si un rôle a accès à un écran donné.
 */
export function peutAccederPage(role: RoleUtilisateur, page: PageId): boolean {
  return PAGES_PAR_ROLE[role].includes(page);
}

/**
 * Retourne la page d'accueil par défaut selon le rôle connecté.
 */
export function getPageDefautRole(role: RoleUtilisateur): PageId {
  if (role === 'comptable') return 'rapports';
  if (role === 'caissier') return 'caisse';
  return 'produits';
}

export function getCodeMaitreActif(codeMaitrePersonnalise?: string): string {
  const propre = codeMaitrePersonnalise?.trim();
  return propre || HASH_CODE_MAITRE_DEFAUT;
}

/**
 * Vérifie de façon asynchrone et sécurisée le mot de passe principal (hash PBKDF2 ou legacy).
 */
export async function verifierMotDePasseSuperAdminAsync(
  saisie: string,
  codeMaitrePersonnalise?: string
): Promise<boolean> {
  return verifierMotDePasse(saisie, getCodeMaitreActif(codeMaitrePersonnalise));
}

/**
 * Vérifie de façon synchrone uniquement lorsque le code personnalisé n'est pas haché.
 * Préférer verifierMotDePasseSuperAdminAsync pour toute vérification complète.
 */
export function verifierMotDePasseSuperAdmin(
  saisie: string,
  codeMaitrePersonnalise?: string
): boolean {
  const cible = getCodeMaitreActif(codeMaitrePersonnalise);
  if (estMotDePasseHache(cible)) {
    return false;
  }
  return saisie.trim() === cible;
}

/**
 * Authentifie avec PBKDF2 salé (et rétrocompatibilité anciens mots de passe en clair).
 */
export async function authentifierUtilisateurAsync(
  nomUtilisateur: string,
  motDePasse: string,
  utilisateurs: Utilisateur[],
  codeMaitrePersonnalise?: string
): Promise<SessionUtilisateur | null> {
  const pseudoPropre = nomUtilisateur.trim().replace(/^@/, '');
  const mdpPropre = motDePasse.trim();
  if (!pseudoPropre || !mdpPropre) return null;

  if (
    pseudoPropre === 'admin' &&
    (await verifierMotDePasseSuperAdminAsync(mdpPropre, codeMaitrePersonnalise))
  ) {
    return {
      id: 'compte-principal',
      nom: 'Admin',
      nomUtilisateur: 'admin',
      role: 'super_admin',
    };
  }

  for (const u of utilisateurs) {
    const pseudoCompte = (u.nomUtilisateur ?? u.nom).trim().replace(/^@/, '');
    if (pseudoCompte === pseudoPropre && (await verifierMotDePasse(mdpPropre, u.motDePasse))) {
      const identifiant = u.nomUtilisateur?.trim() || u.nom;
      return {
        id: u.id,
        nom: identifiant,
        nomUtilisateur: identifiant,
        role: u.role,
      };
    }
  }
  return null;
}

/**
 * Authentification synchrone de compatibilité (pour les mots de passe non hachés uniquement).
 */
export function authentifierUtilisateur(
  nomUtilisateur: string,
  motDePasse: string,
  utilisateurs: Utilisateur[],
  codeMaitrePersonnalise?: string
): SessionUtilisateur | null {
  const pseudoPropre = nomUtilisateur.trim().replace(/^@/, '');
  const mdpPropre = motDePasse.trim();
  if (!pseudoPropre || !mdpPropre) return null;

  if (
    pseudoPropre === 'admin' &&
    verifierMotDePasseSuperAdmin(mdpPropre, codeMaitrePersonnalise)
  ) {
    return {
      id: 'compte-principal',
      nom: 'Admin',
      nomUtilisateur: 'admin',
      role: 'super_admin',
    };
  }

  const trouve = utilisateurs.find((u) => {
    const pseudoCompte = (u.nomUtilisateur ?? u.nom).trim().replace(/^@/, '');
    return !estMotDePasseHache(u.motDePasse) && pseudoCompte === pseudoPropre && u.motDePasse === mdpPropre;
  });
  if (!trouve) return null;

  const identifiant = trouve.nomUtilisateur?.trim() || trouve.nom;
  return {
    id: trouve.id,
    nom: identifiant,
    nomUtilisateur: identifiant,
    role: trouve.role,
  };
}

export function chargerSession(shopId = SHOP_ID_PRINCIPAL): SessionUtilisateur | null {
  try {
    const brut = localStorage.getItem(cleStockagePourBoutique(CLE_SESSION, shopId));
    if (!brut) return null;
    return JSON.parse(brut) as SessionUtilisateur;
  } catch {
    return null;
  }
}

export function sauvegarderSession(
  session: SessionUtilisateur | null,
  shopId = SHOP_ID_PRINCIPAL
): void {
  const cle = cleStockagePourBoutique(CLE_SESSION, shopId);
  try {
    if (!session) {
      localStorage.removeItem(cle);
    } else {
      localStorage.setItem(cle, JSON.stringify(session));
    }
  } catch {
    // Ignoré si le stockage est bloqué
  }
}

export function lireSessionVersionLocale(shopId = SHOP_ID_PRINCIPAL): number {
  try {
    const raw = localStorage.getItem(cleStockagePourBoutique(CLE_SESSION_VERSION, shopId));
    const n = raw ? Number(raw) : 1;
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  } catch {
    return 1;
  }
}

export function sauvegarderSessionVersionLocale(version: number, shopId = SHOP_ID_PRINCIPAL): void {
  try {
    const safe = Number.isFinite(version) && version >= 1 ? Math.floor(version) : 1;
    localStorage.setItem(cleStockagePourBoutique(CLE_SESSION_VERSION, shopId), String(safe));
  } catch {
    // Ignoré
  }
}

export interface ResultatValidationUtilisateur {
  valide: boolean;
  erreur?: string;
  nomUtilisateurPropre?: string;
  motDePassePropre?: string;
}

/**
 * Valide et normalise les champs d'un formulaire de création ou modification d'utilisateur.
 */
export function validerUtilisateurForm(
  nomUtilisateur: string,
  motDePasse: string,
  utilisateursExistants: Utilisateur[],
  idEnEdition?: string,
  codeMaitrePersonnalise?: string
): ResultatValidationUtilisateur {
  const nomUtilisateurPropre = nomUtilisateur.trim().replace(/^@/, '');
  const motDePassePropre = motDePasse.trim();

  if (!nomUtilisateurPropre || (!motDePassePropre && !idEnEdition)) {
    return {
      valide: false,
      erreur: "Le nom d'utilisateur et le mot de passe sont obligatoires.",
    };
  }

  if (nomUtilisateurPropre.toLowerCase() === 'admin') {
    return {
      valide: false,
      erreur: "Ce nom d'utilisateur est réservé.",
    };
  }

  const doublonPseudo = utilisateursExistants.some(
    (u) =>
      (u.nomUtilisateur ?? u.nom).trim().replace(/^@/, '').toLowerCase() ===
        nomUtilisateurPropre.toLowerCase() && u.id !== idEnEdition
  );
  if (doublonPseudo) {
    return {
      valide: false,
      erreur: "Ce nom d'utilisateur est déjà attribué à un autre utilisateur.",
    };
  }

  if (
    motDePassePropre &&
    verifierMotDePasseSuperAdmin(motDePassePropre, codeMaitrePersonnalise)
  ) {
    return {
      valide: false,
      erreur: "Ce mot de passe n'est pas disponible.",
    };
  }

  return {
    valide: true,
    nomUtilisateurPropre,
    motDePassePropre,
  };
}

export async function validerUtilisateurFormAsync(
  nomUtilisateur: string,
  motDePasse: string,
  utilisateursExistants: Utilisateur[],
  idEnEdition?: string,
  codeMaitrePersonnalise?: string
): Promise<ResultatValidationUtilisateur> {
  const base = validerUtilisateurForm(
    nomUtilisateur,
    motDePasse,
    utilisateursExistants,
    idEnEdition,
    codeMaitrePersonnalise
  );
  if (!base.valide) return base;
  if (
    base.motDePassePropre &&
    !estMotDePasseHache(base.motDePassePropre) &&
    (await verifierMotDePasseSuperAdminAsync(base.motDePassePropre, codeMaitrePersonnalise))
  ) {
    return {
      valide: false,
      erreur: "Ce mot de passe n'est pas disponible.",
    };
  }
  return base;
}
