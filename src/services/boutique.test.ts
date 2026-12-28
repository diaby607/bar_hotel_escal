import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOP_ID_PRINCIPAL,
  cleStockagePourBoutique,
  construireLienBoutique,
  construireMessageAccesBoutique,
  creerBaseInitialePourBoutique,
  creerBaseVideBoutique,
  estModeSuperAdminUrl,
  estShopIdValide,
  genererPinInitial,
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
  assert.deepEqual(resoudreShopId('?mode=super-admin', 'client-xyz'), {
    shopId: 'principal',
    depuisUrl: true,
  });
  assert.equal(estModeSuperAdminUrl('?mode=super-admin'), true);
  assert.equal(estModeSuperAdminUrl('?boutique=client-xyz'), false);
  assert.equal(estModeSuperAdminUrl(''), false);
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

test('creerBaseInitialePourBoutique isole totalement les nouvelles boutiques de GEST COM PRO', () => {
  const principale = creerBaseInitialePourBoutique('principal');
  assert.equal(principale.parametres.nomBoutique, 'GEST COM PRO');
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

test('genererPinInitial crée un code PIN de 4 chiffres différent de 0009', () => {
  for (let i = 0; i < 25; i += 1) {
    const pin = genererPinInitial();
    assert.match(pin, /^\d{4}$/);
    assert.notEqual(pin, '0009');
  }
});

test('construireMessageAccesBoutique inclut le lien, le code PIN optionnel et sans identifiant admin', () => {
  const msgAvecPin = construireMessageAccesBoutique({
    nom: 'Snack La Paix',
    lien: 'https://barhotelescal.vercel.app/?boutique=snack-la-paix',
    pin: '4821',
    emailProprietaire: 'gerant@gmail.com',
  });
  assert.match(msgAvecPin, /Snack La Paix/);
  assert.match(msgAvecPin, /https:\/\/barhotelescal\.vercel\.app\/\?boutique=snack-la-paix/);
  assert.doesNotMatch(msgAvecPin, /Identifiant\s*:/i);
  assert.match(msgAvecPin, /4821/);
  assert.match(msgAvecPin, /gerant@gmail\.com/);
  assert.match(msgAvecPin, /Installer l'application/);

  const msgSansPin = construireMessageAccesBoutique({
    nom: 'Boutique Mode',
    lien: 'https://barhotelescal.vercel.app/?boutique=boutique-mode',
  });
  assert.match(msgSansPin, /à définir et communiquer/i);
  assert.doesNotMatch(msgSansPin, /Identifiant\s*:/i);
});
