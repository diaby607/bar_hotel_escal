import { DONNEES_INITIALES } from '../data/initialData';
import { BaseDonnees, Categorie } from '../types';

export const SHOP_ID_PRINCIPAL = 'principal';
export const CLE_BOUTIQUE_ACTIVE = 'flash_shop_active_shop_id';
export const REGEX_SHOP_ID = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Valide un identifiant de boutique compatible Firestore et URL.
 */
export function estShopIdValide(raw: string | null | undefined): raw is string {
  if (typeof raw !== 'string') return false;
  return REGEX_SHOP_ID.test(raw.trim());
}

/**
 * Convertit un nom libre de boutique en identifiant URL propre (slug).
 */
export function genererSlugBoutique(nom: string): string {
  const normalise = nom
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalise || `boutique-${Date.now().toString(36)}`;
}

/**
 * Génère un identifiant unique s'il existe déjà dans la liste.
 */
export function rendreSlugUnique(base: string, existants: string[]): string {
  const propre = estShopIdValide(base) ? base.trim() : genererSlugBoutique(base);
  const pris = new Set(existants.map((id) => id.toLowerCase()));
  if (!pris.has(propre.toLowerCase())) return propre;
  let n = 2;
  while (pris.has(`${propre}-${n}`.toLowerCase())) {
    n += 1;
  }
  return `${propre}-${n}`.slice(0, 64);
}

/**
 * Génère une clé de stockage isolée par boutique tout en préservant
 * exactement les anciennes clés pour la boutique historique "principal".
 */
export function cleStockagePourBoutique(cleBase: string, shopId: string): string {
  const idPropre = estShopIdValide(shopId) ? shopId.trim() : SHOP_ID_PRINCIPAL;
  if (idPropre === SHOP_ID_PRINCIPAL) {
    return cleBase;
  }
  return `${cleBase}__${idPropre}`;
}

export function estModeSuperAdminUrl(search?: string): boolean {
  if (!search) return false;
  try {
    return new URLSearchParams(search).get('mode') === 'super-admin';
  } catch {
    return false;
  }
}

/**
 * Résout l'identifiant de boutique à partir d'une URL (?boutique=... ou ?shop=...)
 * ou d'un identifiant mémorisé localement.
 */
export function resoudreShopId(
  search?: string,
  shopIdMemorise?: string | null
): { shopId: string; depuisUrl: boolean } {
  if (search) {
    try {
      const params = new URLSearchParams(search);
      if (params.get('mode') === 'super-admin') {
        return { shopId: SHOP_ID_PRINCIPAL, depuisUrl: true };
      }
      const param = params.get('boutique') ?? params.get('shop');
      if (estShopIdValide(param)) {
        return { shopId: param.trim(), depuisUrl: true };
      }
    } catch {
      // Ignore malformed query string
    }
  }
  if (estShopIdValide(shopIdMemorise)) {
    return { shopId: shopIdMemorise.trim(), depuisUrl: false };
  }
  return { shopId: SHOP_ID_PRINCIPAL, depuisUrl: false };
}

/**
 * Lit et mémorise la boutique active sur l'appareil courant.
 */
export function lireShopIdActif(): string {
  let memorise: string | null = null;
  try {
    memorise = localStorage.getItem(CLE_BOUTIQUE_ACTIVE);
  } catch {
    memorise = null;
  }
  const search = typeof window !== 'undefined' ? window.location.search : '';
  const { shopId, depuisUrl } = resoudreShopId(search, memorise);
  if (depuisUrl) {
    definirShopIdActif(shopId);
  }
  return shopId;
}

/**
 * Enregistre la boutique active sur l'appareil courant.
 */
export function definirShopIdActif(shopId: string): string {
  const idPropre = estShopIdValide(shopId) ? shopId.trim() : SHOP_ID_PRINCIPAL;
  try {
    if (idPropre === SHOP_ID_PRINCIPAL) {
      localStorage.removeItem(CLE_BOUTIQUE_ACTIVE);
    } else {
      localStorage.setItem(CLE_BOUTIQUE_ACTIVE, idPropre);
    }
  } catch {
    // Ignoré si le stockage local est bloqué
  }
  return idPropre;
}

/**
 * Construit le lien de partage direct d'une boutique sans redéploiement.
 */
export function construireLienBoutique(shopId: string, origin?: string): string {
  const baseOrigin =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://barhotelescal.vercel.app');
  const idPropre = estShopIdValide(shopId) ? shopId.trim() : SHOP_ID_PRINCIPAL;
  if (idPropre === SHOP_ID_PRINCIPAL) {
    return `${baseOrigin}/`;
  }
  return `${baseOrigin}/?boutique=${encodeURIComponent(idPropre)}`;
}

export type TypeBoutiqueId =
  | 'general'
  | 'alimentation'
  | 'mode'
  | 'bar_restaurant'
  | 'pharmacie'
  | 'electronique'
  | 'quincaillerie'
  | 'personnalise';

export interface TypeBoutiqueConfig {
  id: TypeBoutiqueId;
  label: string;
  sousTitreDefaut: string;
  exempleNom: string;
  categoriesDeBase: Array<{ id: string; nom: string; description: string }>;
}

export const TYPES_BOUTIQUE: ReadonlyArray<TypeBoutiqueConfig> = [
  {
    id: 'general',
    label: 'Commerce général',
    sousTitreDefaut: 'Commerce général & Point de vente',
    exempleNom: 'Boutique Étoile',
    categoriesDeBase: [
      { id: 'cat-general', nom: 'Général', description: 'Articles principaux de la boutique' },
      { id: 'cat-accessoires', nom: 'Accessoires', description: 'Accessoires et articles complémentaires' },
      { id: 'cat-divers', nom: 'Divers', description: 'Autres produits en vente' },
    ],
  },
  {
    id: 'alimentation',
    label: 'Alimentation / Épicerie',
    sousTitreDefaut: 'Alimentation & Épicerie',
    exempleNom: 'Alimentation Soleil',
    categoriesDeBase: [
      { id: 'cat-epicerie', nom: 'Épicerie sèche', description: 'Riz, pâtes, conserves, huiles et condiments' },
      { id: 'cat-frais', nom: 'Produits frais', description: 'Produits laitiers, surgelés et frais' },
      { id: 'cat-boissons', nom: 'Boissons', description: 'Eaux, sodas, jus et boissons' },
      { id: 'cat-hygiene', nom: 'Hygiène & Entretien', description: 'Savons, lessives et produits ménagers' },
    ],
  },
  {
    id: 'mode',
    label: 'Mode & Vêtements',
    sousTitreDefaut: 'Prêt-à-porter & Accessoires',
    exempleNom: 'Élégance Mode',
    categoriesDeBase: [
      { id: 'cat-vetements', nom: 'Vêtements', description: 'Hauts, bas, robes et tenues' },
      { id: 'cat-chaussures', nom: 'Chaussures', description: 'Baskets, sandales et chaussures' },
      { id: 'cat-sacs', nom: 'Sacs & Maroquinerie', description: 'Sacs, pochettes et ceintures' },
      { id: 'cat-accessoires', nom: 'Accessoires', description: 'Bijoux, montres et lunettes' },
    ],
  },
  {
    id: 'bar_restaurant',
    label: 'Bar / Restaurant / Boissons',
    sousTitreDefaut: 'Bar, Restaurant & Boissons',
    exempleNom: 'Snack La Paix',
    categoriesDeBase: [
      { id: 'cat-boissons', nom: 'Boissons', description: 'Boissons fraîches, eaux et sodas' },
      { id: 'cat-jus', nom: 'Jus naturels', description: 'Jus de fruits et infusions' },
      { id: 'cat-plats', nom: 'Plats & Snacks', description: 'Repas, grillades et accompagnements' },
      { id: 'cat-divers', nom: 'Divers', description: 'Autres consommations' },
    ],
  },
  {
    id: 'pharmacie',
    label: 'Pharmacie / Beauté',
    sousTitreDefaut: 'Santé, Parapharmacie & Beauté',
    exempleNom: 'Parapharmacie Bien-Être',
    categoriesDeBase: [
      { id: 'cat-soins', nom: 'Soins & Hygiène', description: 'Soins quotidiens et hygiène' },
      { id: 'cat-cosmetique', nom: 'Cosmétiques', description: 'Beauté, crèmes et parfums' },
      { id: 'cat-sante', nom: 'Santé', description: 'Produits de santé et premiers secours' },
      { id: 'cat-accessoires', nom: 'Accessoires', description: 'Matériel et accessoires' },
    ],
  },
  {
    id: 'electronique',
    label: 'Électronique / Téléphonie',
    sousTitreDefaut: 'Électronique & Téléphonie',
    exempleNom: 'Tech Express',
    categoriesDeBase: [
      { id: 'cat-telephones', nom: 'Téléphones', description: 'Smartphones et téléphones' },
      { id: 'cat-accessoires', nom: 'Accessoires', description: 'Coques, chargeurs et câbles' },
      { id: 'cat-audio', nom: 'Audio & Multimédia', description: 'Écouteurs, enceintes et gadgets' },
      { id: 'cat-pieces', nom: 'Pièces & Divers', description: 'Batteries, écrans et réparations' },
    ],
  },
  {
    id: 'quincaillerie',
    label: 'Quincaillerie / Matériaux',
    sousTitreDefaut: 'Quincaillerie & Outillage',
    exempleNom: 'Quincaillerie du Marché',
    categoriesDeBase: [
      { id: 'cat-outillage', nom: 'Outillage', description: 'Outils à main et électroportatifs' },
      { id: 'cat-plomberie', nom: 'Plomberie', description: 'Tuyaux, raccords et robinetterie' },
      { id: 'cat-electricite', nom: 'Électricité', description: 'Câbles, ampoules et interrupteurs' },
      { id: 'cat-peinture', nom: 'Peinture & Visserie', description: 'Peintures, vis, clous et colles' },
    ],
  },
  {
    id: 'personnalise',
    label: 'Autre / Personnalisé',
    sousTitreDefaut: 'Point de vente',
    exempleNom: 'Ma Boutique',
    categoriesDeBase: [
      { id: 'cat-general', nom: 'Général', description: 'Articles principaux de la boutique' },
    ],
  },
];

export function obtenirTypeBoutique(typeId?: TypeBoutiqueId): TypeBoutiqueConfig {
  return TYPES_BOUTIQUE.find((t) => t.id === typeId) ?? TYPES_BOUTIQUE[0];
}

/**
 * Crée une base locale vierge isolée pour une nouvelle boutique
 * afin qu'aucune donnée de démonstration de BAR ESCAL ne fuite vers un autre client.
 */
export function creerBaseVideBoutique(
  nomBoutique = 'Nouvelle boutique',
  options?: {
    typeBoutique?: TypeBoutiqueId;
    sousTitre?: string;
    devise?: string;
    telephone?: string;
    adresse?: string;
    nomGerant?: string;
    codeMaitreAdmin?: string;
    avecCategoriesDeBase?: boolean;
  }
): BaseDonnees {
  const typeConfig = obtenirTypeBoutique(options?.typeBoutique);
  const categories: Categorie[] = options?.avecCategoriesDeBase
    ? typeConfig.categoriesDeBase.map((c) => ({ ...c }))
    : [];
  const sousTitre =
    options?.sousTitre?.trim() ||
    (options?.typeBoutique ? typeConfig.sousTitreDefaut : 'Point de vente');

  return {
    categories,
    produits: [],
    ventes: [],
    mouvementsStock: [],
    depenses: [],
    apportsCaisse: [],
    utilisateurs: [],
    parametres: {
      nomBoutique: nomBoutique.trim().slice(0, 120) || 'Nouvelle boutique',
      sousTitre: sousTitre.slice(0, 160),
      telephone: (options?.telephone ?? '').trim().slice(0, 60),
      adresse: (options?.adresse ?? '').trim().slice(0, 200),
      nomGerant: (options?.nomGerant ?? 'Admin').trim().slice(0, 100),
      roleGerant: 'Administrateur',
      devise: (options?.devise ?? 'FCFA').trim().slice(0, 20) || 'FCFA',
      theme: 'clair',
      ...(options?.codeMaitreAdmin?.trim()
        ? { codeMaitreAdmin: options.codeMaitreAdmin.trim().slice(0, 64) }
        : {}),
    },
  };
}

/**
 * Retourne la base initiale appropriée selon la boutique :
 * - "principal" garde les données historiques BAR ESCAL intactes
 * - toute autre boutique démarre complètement vierge
 */
export function creerBaseInitialePourBoutique(shopId: string): BaseDonnees {
  if (!estShopIdValide(shopId) || shopId.trim() === SHOP_ID_PRINCIPAL) {
    return structuredClone(DONNEES_INITIALES);
  }
  return creerBaseVideBoutique('Boutique');
}

/**
 * Génère un code PIN initial aléatoire de 4 chiffres (1000 à 9999) sans zéro initial ambigu.
 */
export function genererPinInitial(): string {
  const buf = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
    return String(1000 + (buf[0] % 9000));
  }
  return String(1000 + Math.floor(Math.random() * 9000));
}

/**
 * Construit un message clair prêt à envoyer (WhatsApp/SMS) au gérant d'une nouvelle boutique.
 */
export function construireMessageAccesBoutique(params: {
  nom: string;
  lien: string;
  pin?: string;
  emailProprietaire?: string;
}): string {
  const pinPropre = params.pin?.trim();
  const lignes = [
    `Boutique : ${params.nom}`,
    `Lien d'accès : ${params.lien}`,
    pinPropre
      ? `Code PIN (4 chiffres) : ${pinPropre}`
      : "Code PIN : à définir et communiquer par l'administrateur",
  ];
  if (params.emailProprietaire?.trim()) {
    lignes.push(`Compte Google autorisé : ${params.emailProprietaire.trim()}`);
  }
  lignes.push(
    '',
    "Installation : ouvrez le lien dans votre navigateur (Chrome / Safari) puis appuyez sur « Installer l'application » pour l'ajouter sur votre écran d'accueil."
  );
  return lignes.join('\n');
}
