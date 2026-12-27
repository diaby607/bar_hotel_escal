import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOP_ID_PRINCIPAL,
  cleStockagePourBoutique,
  construireLienBoutique,
  construireMessageAccesBoutique,
  creerBaseInitialePourBoutique,
  creerBaseVideBoutique,
  estShopIdValide,
  genererMotDePasseInitial,
  genererSlugBoutique,
  rendreSlugUnique,
  resoudreShopId,
} from './boutique';

test('estShopIdValide accepte uniquement les identifiants sûrs', () => {
  assert.equal(estShopIdValide('principal'), true);
  assert.equal(estShopIdValide('snack-la-paix_2'), true);
  assert.equal(estShopIdValide(''), false);
  assert.equal(estShopIdValide('bad/path'), false);
  assert.equal(estShopIdValide('espaces non'), false);
  assert.equal(estShopIdValide('a'.repeat(65)), false);
});

test('genererSlugBoutique nettoie les accents et caractères spéciaux', () => {
  assert.equal(genererSlugBoutique('Café Étoile & Jus !'), 'cafe-etoile-jus');
  assert.equal(genererSlugBoutique('  Bar Hôtel Escal  '), 'bar-hotel-escal');
});

test('rendreSlugUnique évite les collisions entre boutiques', () => {
  assert.equal(rendreSlugUnique('bar-centre', ['principal', 'bar-nord']), 'bar-centre');
  assert.equal(rendreSlugUnique('bar-centre', ['bar-centre', 'bar-centre-2']), 'bar-centre-3');
});

test('cleStockagePourBoutique préserve les clés existantes de principal et isole les autres', () => {
  assert.equal(cleStockagePourBoutique('flash_shop_db_v1', SHOP_ID_PRINCIPAL), 'flash_shop_db_v1');
  assert.equal(
    cleStockagePourBoutique('flash_shop_db_v1', 'boutique-b'),
    'flash_shop_db_v1__boutique-b'
  );
  assert.notEqual(
    cleStockagePourBoutique('flash_shop_cloud_queue_v1', 'boutique-a'),
    cleStockagePourBoutique('flash_shop_cloud_queue_v1', 'boutique-b')
  );
});

test('resoudreShopId privilégie le paramètre URL valide puis la mémoire locale', () => {
  assert.deepEqual(resoudreShopId('?boutique=depot-sud', 'depot-nord'), {
    shopId: 'depot-sud',
    depuisUrl: true,
  });
  assert.deepEqual(resoudreShopId('?shop=kiosque-1', null), {
    shopId: 'kiosque-1',
    depuisUrl: true,
  });
  assert.deepEqual(resoudreShopId('?boutique=../../hack', 'depot-nord'), {
    shopId: 'depot-nord',
    depuisUrl: false,
  });
  assert.deepEqual(resoudreShopId('', null), {
    shopId: 'principal',
    depuisUrl: false,
  });
});

test('construireLienBoutique génère une URL partageable sans redéploiement', () => {
  assert.equal(
    construireLienBoutique('principal', 'https://barhotelescal.vercel.app'),
    'https://barhotelescal.vercel.app/'
  );
  assert.equal(
    construireLienBoutique('cafe-etoile', 'https://barhotelescal.vercel.app'),
    'https://barhotelescal.vercel.app/?boutique=cafe-etoile'
  );
});

test('creerBaseInitialePourBoutique isole totalement les nouvelles boutiques de BAR ESCAL', () => {
  const principale = creerBaseInitialePourBoutique('principal');
  assert.equal(principale.parametres.nomBoutique, 'BAR ESCAL');
  assert.ok(principale.produits.length > 0);

  const nouvelle = creerBaseInitialePourBoutique('client-alpha');
  assert.equal(nouvelle.produits.length, 0);
  assert.equal(nouvelle.ventes.length, 0);
  assert.equal(nouvelle.categories.length, 0);
  assert.equal(nouvelle.depenses.length, 0);
  assert.equal(nouvelle.utilisateurs.length, 0);

  const avecCatsGeneral = creerBaseVideBoutique('Ma Boutique', {
    avecCategoriesDeBase: true,
    devise: 'EUR',
  });
  assert.equal(avecCatsGeneral.parametres.devise, 'EUR');
  assert.ok(avecCatsGeneral.categories.length >= 2);
  assert.equal(
    avecCatsGeneral.categories.some((c) => c.nom.toLowerCase().includes('boisson')),
    false
  );

  const boutiqueMode = creerBaseVideBoutique('Élégance Mode', {
    typeBoutique: 'mode',
    avecCategoriesDeBase: true,
  });
  assert.equal(boutiqueMode.parametres.sousTitre, 'Prêt-à-porter & Accessoires');
  assert.ok(boutiqueMode.categories.some((c) => c.nom === 'Vêtements'));
  assert.equal(
    boutiqueMode.categories.some((c) => c.nom.toLowerCase().includes('boisson')),
    false
  );
});

test('genererMotDePasseInitial crée un code lisible de la bonne longueur sans caractères ambigus', () => {
  const mdp = genererMotDePasseInitial(10);
  assert.equal(mdp.length, 10);
  assert.equal(/[0O1lI]/.test(mdp), false);
  const court = genererMotDePasseInitial(2);
  assert.equal(court.length, 4);
});

test('construireMessageAccesBoutique inclut le lien, identifiant, mot de passe et consigne installation', () => {
  const msg = construireMessageAccesBoutique({
    nom: 'Snack La Paix',
    lien: 'https://barhotelescal.vercel.app/?boutique=snack-la-paix',
    motDePasse: 'Abcd2345',
    emailProprietaire: 'gerant@gmail.com',
  });
  assert.match(msg, /Snack La Paix/);
  assert.match(msg, /https:\/\/barhotelescal\.vercel\.app\/\?boutique=snack-la-paix/);
  assert.match(msg, /admin/);
  assert.match(msg, /Abcd2345/);
  assert.match(msg, /gerant@gmail\.com/);
  assert.match(msg, /Installer l'application/);
});
