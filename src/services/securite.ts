/**
 * Utilitaires cryptographiques compatibles navigateur et Node.js (Web Crypto API)
 * pour protéger les mots de passe stockés (PBKDF2-SHA256 salé) tout en restant
 * rétrocompatible avec les anciens mots de passe en clair.
 */

const PREFIXE_PBKDF2 = 'pbkdf2$';
const ITERATIONS_PBKDF2 = 100_000;
const OCTETS_SEL = 16;
const BITS_CLE = 256;

function octetsVersHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexVersOctets(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function obtenirSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto API indisponible sur cet appareil.');
  }
  return c.subtle;
}

/**
 * Comparaison en temps constant pour limiter les attaques temporelles.
 */
export function comparerEnTempsConstant(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Indique si une chaîne est déjà un hash PBKDF2 produit par cette application.
 */
export function estMotDePasseHache(valeur: string | undefined | null): boolean {
  if (typeof valeur !== 'string') return false;
  const propre = valeur.trim();
  if (!propre.startsWith(PREFIXE_PBKDF2)) return false;
  const parts = propre.split('$');
  return parts.length === 3 && /^[0-9a-f]{32}$/i.test(parts[1]) && /^[0-9a-f]{64}$/i.test(parts[2]);
}

/**
 * Hache un mot de passe avec PBKDF2-SHA256 et un sel aléatoire unique.
 * Retourne directement la valeur si elle est déjà hachée.
 */
export async function hacherMotDePasse(motDePasse: string): Promise<string> {
  const propre = motDePasse.trim();
  if (!propre) throw new Error('Le mot de passe ne peut pas être vide.');
  if (estMotDePasseHache(propre)) return propre;

  const subtle = obtenirSubtle();
  const sel = new Uint8Array(OCTETS_SEL);
  globalThis.crypto.getRandomValues(sel);

  const enc = new TextEncoder();
  const cle = await subtle.importKey('raw', enc.encode(propre), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: sel,
      iterations: ITERATIONS_PBKDF2,
      hash: 'SHA-256',
    },
    cle,
    BITS_CLE
  );

  return `${PREFIXE_PBKDF2}${octetsVersHex(sel)}$${octetsVersHex(new Uint8Array(bits))}`;
}

/**
 * Vérifie une saisie par rapport à une valeur stockée (hash PBKDF2 salé ou ancien texte en clair).
 */
export async function verifierMotDePasse(saisie: string, stocke: string): Promise<boolean> {
  const saisiePropre = saisie.trim();
  const stockePropre = stocke.trim();
  if (!saisiePropre || !stockePropre) return false;

  if (!estMotDePasseHache(stockePropre)) {
    return comparerEnTempsConstant(saisiePropre, stockePropre);
  }

  const parts = stockePropre.split('$');
  const sel = hexVersOctets(parts[1]);
  const hashAttendu = parts[2].toLowerCase();
  if (!sel) return false;

  const subtle = obtenirSubtle();
  const enc = new TextEncoder();
  const cle = await subtle.importKey('raw', enc.encode(saisiePropre), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: sel as BufferSource,
      iterations: ITERATIONS_PBKDF2,
      hash: 'SHA-256',
    },
    cle,
    BITS_CLE
  );

  const hashCalcule = octetsVersHex(new Uint8Array(bits)).toLowerCase();
  return comparerEnTempsConstant(hashCalcule, hashAttendu);
}
