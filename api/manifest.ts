/**
 * Fonction serverless Vercel générant un manifeste PWA dynamique par boutique.
 * Exemple : /api/manifest?boutique=snack-la-paix&nom=Snack%20La%20Paix
 */
interface RequeteMinimal {
  query?: Record<string, string | string[] | undefined>;
}

interface ReponseMinimal {
  setHeader: (nom: string, valeur: string) => void;
  status: (code: number) => ReponseMinimal;
  send: (corps: string) => void;
}

const REGEX_SHOP_ID = /^[a-zA-Z0-9_-]{1,64}$/;

function premierParam(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

export default function handler(req: RequeteMinimal, res: ReponseMinimal): void {
  const brutShop = premierParam(req.query?.boutique);
  const shopValide = brutShop && REGEX_SHOP_ID.test(brutShop) ? brutShop : '';
  const nomBrut = premierParam(req.query?.nom).slice(0, 60);

  const estPrincipal = !shopValide || shopValide === 'principal';
  const nom = nomBrut || (estPrincipal ? 'GEST COM PRO' : shopValide);
  const shortName = nom.length > 12 ? nom.slice(0, 12).trim() : nom;
  const startUrl = estPrincipal ? '/' : `/?boutique=${encodeURIComponent(shopValide)}`;

  const manifest = {
    id: startUrl,
    name: estPrincipal ? `${nom} — Gestion Commerciale` : `${nom} — Point de vente`,
    short_name: shortName,
    description: estPrincipal
      ? 'Application de gestion de point de vente, stock, ventes et crédits.'
      : `Point de vente et gestion de boutique pour ${nom}.`,
    start_url: startUrl,
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0A3072',
    theme_color: '#0A3072',
    lang: 'fr',
    icons: [
      { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    ...(estPrincipal
      ? {
          shortcuts: [
            {
              name: 'Espace Super Admin',
              short_name: 'Super Admin',
              description: 'Ouvrir directement la gestion multi-boutiques GEST COM PRO',
              url: '/?mode=super-admin',
              icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
        }
      : {}),
  };

  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).send(JSON.stringify(manifest));
}
