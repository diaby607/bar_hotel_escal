import test from 'node:test';
import assert from 'node:assert/strict';
import { EvenementVente, LigneVente, Produit, Vente } from '../types';
import {
  appliquerAjustementLotPrix,
  appliquerEvenementAuPanier,
  calculerStatsEvenement,
  compterPrixModifies,
  normaliserPrixSpeciaux,
  obtenirPrixEffectifProduit,
  validerEvenementForm,
} from './evenements';

const PRODUITS_TEST: Produit[] = [
  {
    id: 'p1',
    reference: 'BOIS-01',
    codeBarre: '',
    nom: 'Coca-Cola 33cl',
    description: '',
    categorieId: 'cat-boissons',
    prixAchat: 350,
    prixVente: 500,
    stock: 40,
    seuil: 5,
    dateAjout: '2026-01-01',
  },
  {
    id: 'p2',
    reference: 'BOIS-02',
    codeBarre: '',
    nom: 'Bière locale',
    description: '',
    categorieId: 'cat-boissons',
    prixAchat: 500,
    prixVente: 800,
    stock: 30,
    seuil: 5,
    dateAjout: '2026-01-01',
  },
  {
    id: 'p3',
    reference: 'SNK-01',
    codeBarre: '',
    nom: 'Sandwich poulet',
    description: '',
    categorieId: 'cat-snacks',
    prixAchat: 800,
    prixVente: 1200,
    stock: 20,
    seuil: 5,
    dateAjout: '2026-01-01',
  },
];

const EVT_CONCERT: EvenementVente = {
  id: 'evt-concert',
  nom: 'Concert Grand Stade',
  description: 'Tarif soirée spéciale',
  dateEvenement: '2026-12-31',
  actif: true,
  prixSpeciaux: { p1: 1000, p2: 1500 },
  dateCreation: '2026-12-30T10:00:00.000Z',
};

test('obtenirPrixEffectifProduit applique le prix spécial uniquement pendant l événement', () => {
  assert.deepEqual(obtenirPrixEffectifProduit(PRODUITS_TEST[0], null), {
    prix: 500,
    prixNormal: 500,
    estSpecial: false,
    ecart: 0,
  });

  assert.deepEqual(obtenirPrixEffectifProduit(PRODUITS_TEST[0], EVT_CONCERT), {
    prix: 1000,
    prixNormal: 500,
    estSpecial: true,
    ecart: 500,
  });

  // Produit sans prix redéfini garde son tarif normal
  assert.deepEqual(obtenirPrixEffectifProduit(PRODUITS_TEST[2], EVT_CONCERT), {
    prix: 1200,
    prixNormal: 1200,
    estSpecial: false,
    ecart: 0,
  });
});

test('appliquerEvenementAuPanier recalcule les prix sans muter le catalogue', () => {
  const panierInitial: LigneVente[] = [
    {
      produitId: 'p1',
      reference: 'BOIS-01',
      nomProduit: 'Coca-Cola 33cl',
      quantite: 3,
      prixAchatUnitaire: 350,
      prixUnitaire: 500,
      sousTotal: 1500,
    },
    {
      produitId: 'p3',
      reference: 'SNK-01',
      nomProduit: 'Sandwich poulet',
      quantite: 1,
      prixAchatUnitaire: 800,
      prixUnitaire: 1200,
      sousTotal: 1200,
    },
  ];

  const panierConcert = appliquerEvenementAuPanier(panierInitial, PRODUITS_TEST, EVT_CONCERT);
  assert.equal(panierConcert[0].prixUnitaire, 1000);
  assert.equal(panierConcert[0].sousTotal, 3000);
  assert.equal(panierConcert[1].prixUnitaire, 1200);
  assert.equal(panierConcert[1].sousTotal, 1200);
  // Le prix catalogue reste intact
  assert.equal(PRODUITS_TEST[0].prixVente, 500);

  // Retour en vente normale
  const panierNormal = appliquerEvenementAuPanier(panierConcert, PRODUITS_TEST, null);
  assert.equal(panierNormal[0].prixUnitaire, 500);
  assert.equal(panierNormal[0].sousTotal, 1500);
});

test('appliquerAjustementLotPrix ajuste uniquement la catégorie choisie', () => {
  const maj = appliquerAjustementLotPrix({
    produits: PRODUITS_TEST,
    prixActuels: {},
    mode: 'montant',
    valeur: 200,
    categorieId: 'cat-boissons',
  });
  assert.equal(maj.p1, 700);
  assert.equal(maj.p2, 1000);
  assert.equal(maj.p3, undefined);

  const majPct = appliquerAjustementLotPrix({
    produits: PRODUITS_TEST,
    prixActuels: {},
    mode: 'pourcent',
    valeur: 50,
    categorieId: 'toutes',
  });
  assert.equal(majPct.p1, 750);
  assert.equal(majPct.p2, 1200);
  assert.equal(majPct.p3, 1800);

  // Si on revient exactement au prix normal, la surcharge est retirée
  const retour = appliquerAjustementLotPrix({
    produits: PRODUITS_TEST,
    prixActuels: maj,
    mode: 'montant',
    valeur: -200,
    categorieId: 'cat-boissons',
  });
  assert.equal(Object.keys(retour).length, 0);
});

test('calculerStatsEvenement isole les ventes par occasion', () => {
  const ventes: Vente[] = [
    {
      id: 'v1',
      numeroFacture: 'FAC-2026-001',
      date: '2026-12-31T20:00:00.000Z',
      clientNom: 'Client 1',
      modePaiement: 'Especes',
      lignes: [
        {
          produitId: 'p1',
          reference: 'BOIS-01',
          nomProduit: 'Coca-Cola 33cl',
          quantite: 4,
          prixAchatUnitaire: 350,
          prixUnitaire: 1000,
          sousTotal: 4000,
        },
      ],
      total: 4000,
      evenementId: 'evt-concert',
      evenementNom: 'Concert Grand Stade',
    },
    {
      id: 'v2',
      numeroFacture: 'FAC-2026-002',
      date: '2026-12-31T21:00:00.000Z',
      clientNom: 'Client normal',
      modePaiement: 'Especes',
      lignes: [
        {
          produitId: 'p1',
          reference: 'BOIS-01',
          nomProduit: 'Coca-Cola 33cl',
          quantite: 2,
          prixAchatUnitaire: 350,
          prixUnitaire: 500,
          sousTotal: 1000,
        },
      ],
      total: 1000,
    },
  ];

  const stats = calculerStatsEvenement('evt-concert', ventes);
  assert.deepEqual(stats, {
    nbVentes: 1,
    nbArticles: 4,
    caTotal: 4000,
    encaisse: 4000,
    beneficeEstime: 2600,
  });
});

test('validerEvenementForm, normaliserPrixSpeciaux et compterPrixModifies fonctionnent proprement', () => {
  assert.equal(validerEvenementForm('   ').valide, false);
  assert.equal(validerEvenementForm('Soirée VIP', 'Tarif concert').valide, true);
  assert.deepEqual(normaliserPrixSpeciaux({ p1: 1200, p2: -10, p3: NaN, '': 500 }), {
    p1: 1200,
  });
  assert.equal(compterPrixModifies(EVT_CONCERT, PRODUITS_TEST), 2);
});
