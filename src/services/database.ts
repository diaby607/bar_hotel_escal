import { DONNEES_INITIALES } from '../data/initialData';
import { BaseDonnees } from '../types';
import {
  SHOP_ID_PRINCIPAL,
  cleStockagePourBoutique,
  creerBaseInitialePourBoutique,
} from './boutique';
import { assurerCodesQrProduits } from './qrCode';

const CLE_STORAGE = 'flash_shop_db_v1';
const NOM_IDB = 'flash_shop_local_db';
const STORE_IDB = 'donnees';
const CLE_IDB = 'etat_courant';

/**
 * Fusionne proprement les données lues avec la structure initiale de la boutique.
 */
function normaliserBase(parsed: Partial<BaseDonnees>, shopId = SHOP_ID_PRINCIPAL): BaseDonnees {
  const baseDefaut =
    shopId === SHOP_ID_PRINCIPAL ? DONNEES_INITIALES : creerBaseInitialePourBoutique(shopId);
  const paramsFusionnes = {
    ...baseDefaut.parametres,
    ...(parsed.parametres ?? {}),
  };
  const nomBoutique =
    shopId === SHOP_ID_PRINCIPAL &&
    (paramsFusionnes.nomBoutique === 'FLASH-SHOP' || paramsFusionnes.nomBoutique === 'BAR ESCAL')
      ? 'GEST COM PRO'
      : paramsFusionnes.nomBoutique;
  const sousTitre =
    shopId === SHOP_ID_PRINCIPAL &&
    (paramsFusionnes.sousTitre === 'Matériels Électroniques' ||
      paramsFusionnes.sousTitre === 'Boissons & Jus')
      ? 'Gestion Commerciale'
      : paramsFusionnes.sousTitre;

  return {
    categories: parsed.categories ?? baseDefaut.categories,
    produits: assurerCodesQrProduits(parsed.produits ?? baseDefaut.produits),
    ventes: parsed.ventes ?? baseDefaut.ventes,
    mouvementsStock: parsed.mouvementsStock ?? baseDefaut.mouvementsStock,
    depenses: parsed.depenses ?? baseDefaut.depenses,
    apportsCaisse: Array.isArray(parsed.apportsCaisse) ? parsed.apportsCaisse : [],
    evenements: Array.isArray(parsed.evenements) ? parsed.evenements : [],
    utilisateurs: parsed.utilisateurs ?? baseDefaut.utilisateurs,
    parametres: {
      ...paramsFusionnes,
      nomBoutique,
      sousTitre,
      theme: parsed.parametres?.theme === 'sombre' ? 'sombre' : 'clair',
    },
  };
}

/**
 * Ouvre la base IndexedDB du navigateur (sauvegarde persistante complémentaire sur mobile).
 */
function ouvrirIndexedDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(NOM_IDB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_IDB)) {
        db.createObjectStore(STORE_IDB);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function ecrireIndexedDB(donnees: BaseDonnees, shopId = SHOP_ID_PRINCIPAL): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await ouvrirIndexedDB();
    const cleIdb = cleStockagePourBoutique(CLE_IDB, shopId);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_IDB, 'readwrite');
      tx.objectStore(STORE_IDB).put(donnees, cleIdb);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Fallback silencieux sur localStorage si IndexedDB est indisponible
  }
}

async function lireIndexedDB(shopId = SHOP_ID_PRINCIPAL): Promise<BaseDonnees | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await ouvrirIndexedDB();
    const cleIdb = cleStockagePourBoutique(CLE_IDB, shopId);
    const resultat = await new Promise<Partial<BaseDonnees> | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_IDB, 'readonly');
      const req = tx.objectStore(STORE_IDB).get(cleIdb);
      req.onsuccess = () => resolve(req.result as Partial<BaseDonnees> | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return resultat ? normaliserBase(resultat, shopId) : null;
  } catch {
    return null;
  }
}

/**
 * Demande au système (Android/iOS/Desktop) de protéger les données contre l'effacement automatique.
 */
export async function demanderStockagePersistant(): Promise<void> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      await navigator.storage.persist();
    }
  } catch {
    // Ignoré si non supporté par le navigateur
  }
}

/**
 * Indique si une sauvegarde existe déjà dans localStorage.
 */
export function aSauvegardeLocalStorage(shopId = SHOP_ID_PRINCIPAL): boolean {
  try {
    return localStorage.getItem(cleStockagePourBoutique(CLE_STORAGE, shopId)) !== null;
  } catch {
    return false;
  }
}

/**
 * Charge les données de manière synchrone au démarrage depuis localStorage.
 * N'écrit pas les données initiales lorsque localStorage est vide afin de laisser
 * verifierRestaurationLocale() restaurer une éventuelle sauvegarde IndexedDB intacte.
 */
export function chargerBase(shopId = SHOP_ID_PRINCIPAL): BaseDonnees {
  const cle = cleStockagePourBoutique(CLE_STORAGE, shopId);
  try {
    const brut = localStorage.getItem(cle);
    if (!brut) {
      return normaliserBase(creerBaseInitialePourBoutique(shopId), shopId);
    }
    const parsed = JSON.parse(brut) as Partial<BaseDonnees>;
    return normaliserBase(parsed, shopId);
  } catch {
    return normaliserBase(creerBaseInitialePourBoutique(shopId), shopId);
  }
}

/**
 * Vérifie au démarrage si une sauvegarde plus fiable existe dans IndexedDB
 * (utile si le navigateur mobile a vidé localStorage après un redémarrage).
 */
export async function verifierRestaurationLocale(
  shopId = SHOP_ID_PRINCIPAL
): Promise<BaseDonnees | null> {
  const cle = cleStockagePourBoutique(CLE_STORAGE, shopId);
  let brut: string | null = null;
  try {
    brut = localStorage.getItem(cle);
  } catch {
    brut = null;
  }
  const dansIdb = await lireIndexedDB(shopId);
  if (dansIdb && !brut) {
    try {
      localStorage.setItem(cle, JSON.stringify(dansIdb));
    } catch {
      // Stockage local indisponible ou plein
    }
    return dansIdb;
  }
  return null;
}

/**
 * Sauvegarde les données simultanément dans localStorage et IndexedDB.
 */
export function sauvegarderBase(donnees: BaseDonnees, shopId = SHOP_ID_PRINCIPAL): void {
  const cle = cleStockagePourBoutique(CLE_STORAGE, shopId);
  try {
    localStorage.setItem(cle, JSON.stringify(donnees));
  } catch (erreur) {
    console.error('Erreur lors de la sauvegarde locale :', erreur);
  }
  void ecrireIndexedDB(donnees, shopId);
}

/**
 * Réinitialise complètement la base locale avec les données de départ de la boutique.
 */
export function reinitialiserBase(shopId = SHOP_ID_PRINCIPAL): BaseDonnees {
  const copie = normaliserBase(creerBaseInitialePourBoutique(shopId), shopId);
  sauvegarderBase(copie, shopId);
  return copie;
}

/**
 * Valide et restaure un objet JSON importé depuis une sauvegarde.
 */
export function importerBaseJson(contenuJson: string, shopId = SHOP_ID_PRINCIPAL): BaseDonnees {
  const parsed = JSON.parse(contenuJson) as Partial<BaseDonnees>;
  if (!Array.isArray(parsed.produits) || !Array.isArray(parsed.categories)) {
    throw new Error('Format de sauvegarde invalide.');
  }
  const propre = normaliserBase(parsed, shopId);
  sauvegarderBase(propre, shopId);
  return propre;
}

/**
 * Sérialise l'ensemble de la base de données pour une sauvegarde JSON portable.
 */
export function exporterBaseJson(donnees: BaseDonnees, shopId = SHOP_ID_PRINCIPAL): string {
  return JSON.stringify(normaliserBase(donnees, shopId), null, 2);
}

/**
 * Supprime les caches locaux d'une boutique supprimée depuis le Super Admin.
 */
export async function purgerCacheLocalBoutique(shopId: string): Promise<void> {
  try {
    localStorage.removeItem(cleStockagePourBoutique(CLE_STORAGE, shopId));
  } catch {
    // Ignoré
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await ouvrirIndexedDB();
      const cleIdb = cleStockagePourBoutique(CLE_IDB, shopId);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_IDB, 'readwrite');
        tx.objectStore(STORE_IDB).delete(cleIdb);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // Ignoré
    }
  }
}
