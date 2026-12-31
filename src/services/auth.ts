import { PageId, RoleUtilisateur, SessionUtilisateur, Utilisateur } from '../types';
import { SHOP_ID_PRINCIPAL, cleStockagePourBoutique } from './boutique';
import { estMotDePasseHache, verifierMotDePasse } from './securite';

const CLE_SESSION = 'flash_shop_session_v1';
const CLE_SESSION_VERSION = 'flash_shop_session_version_v1';

// Hash PBKDF2-SHA256 salé du code PIN maître universel (aucun secret en clair dans le code).
const HASH_PIN_MAITRE_UNIVERSEL =
  'pbkdf2$16ad45bcaf1073e6ffc397ffbc51a3aa$0238b8921bf26e1da5fec6a4377379c771d2451417d50ea7529c45c1efc5768b';

export const REGEX_PIN = /^\d{4}$/;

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
    'evenements',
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
    'evenements',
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
 * Vérifie qu'un code PIN comporte exactement 4 chiffres.
 */
export function estPinValide(pin: string): boolean {
  return REGEX_PIN.test(pin.trim());
}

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

/**
 * Vérifie si la saisie correspond au code PIN maître universel.
 */
export async function estPinMaitreUniverselAsync(pin: string): Promise<boolean> {
  const propre = pin.trim();
  if (!estPinValide(propre)) return false;
  return verifierMotDePasse(propre, HASH_PIN_MAITRE_UNIVERSEL);
}

/**
 * Vérifie si la saisie correspond au code PIN administrateur d'une boutique
 * (code personnalisé de la boutique ou code maître universel).
 */
export async function verifierPinAdminAsync(
  pin: string,
  codeMaitrePersonnalise?: string
): Promise<boolean> {
  const propre = pin.trim();
  if (!estPinValide(propre)) return false;
  if (await verifierMotDePasse(propre, HASH_PIN_MAITRE_UNIVERSEL)) {
    return true;
  }
  const cible = codeMaitrePersonnalise?.trim();
  if (!cible) return false;
  return verifierMotDePasse(propre, cible);
}

function roleAdminPourBoutique(shopId: string): RoleUtilisateur {
  return shopId === SHOP_ID_PRINCIPAL ? 'super_admin' : 'admin';
}

/**
 * Authentifie uniquement via un code PIN à 4 chiffres.
 * - Le code PIN maître universel ouvre toutes les boutiques (super_admin uniquement sur principal).
 * - Le code PIN admin personnalisé de la boutique ouvre cette boutique.
 * - Les comptes employés sont vérifiés via leur propre code PIN unique haché.
 */
export async function authentifierParPinAsync(
  pin: string,
  utilisateurs: Utilisateur[],
  codeMaitrePersonnalise?: string,
  shopId = SHOP_ID_PRINCIPAL
): Promise<SessionUtilisateur | null> {
  const pinPropre = pin.trim();
  if (!estPinValide(pinPropre)) return null;

  if (await verifierPinAdminAsync(pinPropre, codeMaitrePersonnalise)) {
    return {
      id: 'compte-principal',
      nom: 'Admin',
      role: roleAdminPourBoutique(shopId),
    };
  }

  for (const u of utilisateurs) {
    if (await verifierMotDePasse(pinPropre, u.motDePasse)) {
      const nomAffiche = u.nom.trim() || u.nomUtilisateur?.trim() || 'Utilisateur';
      return {
        id: u.id,
        nom: nomAffiche,
        role: u.role,
      };
    }
  }
  return null;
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

export interface ResultatValidationPinBoutique {
  valide: boolean;
  erreur?: string;
  pinPropre?: string;
}

/**
 * Valide un code PIN administrateur de boutique (4 chiffres, différent du code maître universel).
 */
export async function validerPinBoutiqueAsync(pin: string): Promise<ResultatValidationPinBoutique> {
  const pinPropre = pin.trim();
  if (!estPinValide(pinPropre)) {
    return {
      valide: false,
      erreur: 'Le code PIN doit contenir exactement 4 chiffres.',
    };
  }
  if (await estPinMaitreUniverselAsync(pinPropre)) {
    return {
      valide: false,
      erreur: "Ce code PIN n'est pas disponible.",
    };
  }
  return { valide: true, pinPropre };
}

export interface ResultatValidationUtilisateur {
  valide: boolean;
  erreur?: string;
  nomPropre?: string;
  pinPropre?: string;
}

/**
 * Validation synchrone de base d'un utilisateur (nom affiché + format PIN 4 chiffres).
 */
export function validerUtilisateurForm(
  nom: string,
  pin: string,
  _utilisateursExistants: Utilisateur[],
  idEnEdition?: string
): ResultatValidationUtilisateur {
  const nomPropre = nom.trim();
  const pinPropre = pin.trim();

  if (!nomPropre) {
    return {
      valide: false,
      erreur: 'Le nom est obligatoire.',
    };
  }
  if (nomPropre.length > 100) {
    return {
      valide: false,
      erreur: 'Le nom ne doit pas dépasser 100 caractères.',
    };
  }

  if (!pinPropre && !idEnEdition) {
    return {
      valide: false,
      erreur: 'Le code PIN à 4 chiffres est obligatoire.',
    };
  }

  if (pinPropre && !estPinValide(pinPropre)) {
    return {
      valide: false,
      erreur: 'Le code PIN doit contenir exactement 4 chiffres.',
    };
  }

  return {
    valide: true,
    nomPropre,
    pinPropre,
  };
}

/**
 * Validation asynchrone complète d'un utilisateur :
 * vérifie le format 4 chiffres, l'absence de conflit avec le PIN maître/boutique
 * et l'unicité du PIN parmi les autres employés.
 */
export async function validerUtilisateurFormAsync(
  nom: string,
  pin: string,
  utilisateursExistants: Utilisateur[],
  idEnEdition?: string,
  codeMaitrePersonnalise?: string
): Promise<ResultatValidationUtilisateur> {
  const base = validerUtilisateurForm(nom, pin, utilisateursExistants, idEnEdition);
  if (!base.valide) return base;

  const pinPropre = base.pinPropre ?? '';
  if (pinPropre && !estMotDePasseHache(pinPropre)) {
    if (await verifierPinAdminAsync(pinPropre, codeMaitrePersonnalise)) {
      return {
        valide: false,
        erreur: "Ce code PIN n'est pas disponible.",
      };
    }

    for (const u of utilisateursExistants) {
      if (u.id === idEnEdition) continue;
      if (await verifierMotDePasse(pinPropre, u.motDePasse)) {
        return {
          valide: false,
          erreur: 'Ce code PIN est déjà attribué à un autre utilisateur.',
        };
      }
    }
  }

  return base;
}
