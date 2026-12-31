import assert from 'node:assert/strict';
import test from 'node:test';
import { Produit, Vente } from '../types';
import { calculerApercuEchange, executerEchangeVente } from './echanges';

const PRODUITS: Produit[] = [
  {
    id: 'p1',
    reference: 'BOI-01',
    codeBarre: '111',
    nom: 'Coca-Cola 33cl',
    description: '',
    categorieId: 'c1',
    prixAchat: 300,
    prixVente: 500,
    stock: 10,
    seuil: 2,
    dateAjout: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p2',
    reference: 'BOI-02',
    codeBarre: '222',
    nom: 'Jus Bissap 1L',
    description: '',
    categorieId: 'c1',
    prixAchat: 600,
    prixVente: 1000,
    stock: 5,
    seuil: 2,
    dateAjout: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p3',
    reference: 'BOI-03',
    codeBarre: '333',
    nom: 'Fanta Orange 33cl',
    description: '',
    categorieId: 'c1',
    prixAchat: 300,
    prixVente: 500,
    stock: 8,
    seuil: 2,
    dateAjout: '2026-01-01T00:00:00Z',
  },
];

function creerVenteBase(overrides?: Partial<Vente>): Vente {
  return {
    id: 'v1',
    numeroFacture: 'FAC-2026-001',
    date: '2026-12-30T12:00:00Z',
    clientNom: 'Awa',
    modePaiement: 'Especes',
    lignes: [
      {
        produitId: 'p1',
        reference: 'BOI-01',
        nomProduit: 'Coca-Cola 33cl',
        quantite: 2,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 1000,
      },
    ],
    total: 1000,
    ...overrides,
  };
}

test('échange à valeur égale met à jour les lignes et crée les mouvements de stock', () => {
  const vente = creerVenteBase();
  const res = executerEchangeVente({
    vente,
    produits: PRODUITS,
    retoursParProduit: { p1: 1 },
    nouvellesLignes: [
      {
        produitId: 'p3',
        reference: 'BOI-03',
        nomProduit: 'Fanta Orange 33cl',
        quantite: 1,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 500,
      },
    ],
    modePaiement: 'Especes',
    motif: 'Changement de parfum',
    vendeur: 'Admin',
    maintenant: '2026-12-31T10:00:00Z',
    idEchange: 'ech_1',
    genererIdMvt: (s) => `m_${s}`,
  });

  assert.ok(!('erreur' in res));
  assert.equal(res.echange.difference, 0);
  assert.equal(res.venteMiseAJour.total, 1000);
  assert.equal(res.venteMiseAJour.lignes.length, 2);
  assert.equal(res.deltaStockParProduit.p1, 1);
  assert.equal(res.deltaStockParProduit.p3, -1);
  assert.equal(res.mouvements.length, 2);
  assert.equal(res.mouvements[0].type, 'entree');
  assert.equal(res.mouvements[1].type, 'sortie');
  assert.equal(res.venteMiseAJour.echanges?.length, 1);
});

test('échange avec supplément positif augmente le total du reçu', () => {
  const vente = creerVenteBase();
  const res = executerEchangeVente({
    vente,
    produits: PRODUITS,
    retoursParProduit: { p1: 1 },
    nouvellesLignes: [
      {
        produitId: 'p2',
        reference: 'BOI-02',
        nomProduit: 'Jus Bissap 1L',
        quantite: 1,
        prixAchatUnitaire: 600,
        prixUnitaire: 1000,
        sousTotal: 1000,
      },
    ],
    modePaiement: 'Orange Money',
  });

  assert.ok(!('erreur' in res));
  assert.equal(res.echange.totalRetour, 500);
  assert.equal(res.echange.totalNouveau, 1000);
  assert.equal(res.echange.difference, 500);
  assert.equal(res.venteMiseAJour.total, 1500);
});

test('échange sur vente avec remise applique le ratio de remise proportionnel', () => {
  const vente = creerVenteBase({ sousTotalBrut: 1000, remise: 100, total: 900 });
  const apercu = calculerApercuEchange({
    vente,
    produits: PRODUITS,
    retoursParProduit: { p1: 1 },
    nouvellesLignes: [
      {
        produitId: 'p2',
        reference: 'BOI-02',
        nomProduit: 'Jus Bissap 1L',
        quantite: 1,
        prixAchatUnitaire: 600,
        prixUnitaire: 1000,
        sousTotal: 1000,
      },
    ],
  });

  assert.equal(apercu.erreur, undefined);
  assert.equal(apercu.totalRetour, 450);
  assert.equal(apercu.difference, 550);
  assert.equal(apercu.nouveauTotal, 1450);
  assert.equal(apercu.nouveauSousTotalBrut - apercu.nouvelleRemise, apercu.nouveauTotal);
});

test('échange refuse un retour supérieur à la quantité ou un stock insuffisant', () => {
  const vente = creerVenteBase();
  const tropRetour = calculerApercuEchange({
    vente,
    produits: PRODUITS,
    retoursParProduit: { p1: 3 },
    nouvellesLignes: [
      {
        produitId: 'p3',
        reference: 'BOI-03',
        nomProduit: 'Fanta Orange 33cl',
        quantite: 1,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 500,
      },
    ],
  });
  assert.ok(tropRetour.erreur?.includes('dépasse'));

  const rupture = calculerApercuEchange({
    vente,
    produits: PRODUITS,
    retoursParProduit: { p1: 1 },
    nouvellesLignes: [
      {
        produitId: 'p2',
        reference: 'BOI-02',
        nomProduit: 'Jus Bissap 1L',
        quantite: 10,
        prixAchatUnitaire: 600,
        prixUnitaire: 1000,
        sousTotal: 10000,
      },
    ],
  });
  assert.ok(rupture.erreur?.includes('Stock insuffisant'));
});

test('échange avec remboursement sur vente à crédit réduit d abord la dette restante', () => {
  const venteCredit = creerVenteBase({
    lignes: [
      {
        produitId: 'p2',
        reference: 'BOI-02',
        nomProduit: 'Jus Bissap 1L',
        quantite: 2,
        prixAchatUnitaire: 600,
        prixUnitaire: 1000,
        sousTotal: 2000,
      },
    ],
    total: 2000,
    estCredit: true,
    montantPaye: 1200,
  });

  const apercu = calculerApercuEchange({
    vente: venteCredit,
    produits: PRODUITS,
    retoursParProduit: { p2: 1 },
    nouvellesLignes: [
      {
        produitId: 'p3',
        reference: 'BOI-03',
        nomProduit: 'Fanta Orange 33cl',
        quantite: 1,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 500,
      },
    ],
  });

  assert.equal(apercu.erreur, undefined);
  assert.equal(apercu.difference, -500);
  assert.equal(apercu.nouveauTotal, 1500);
  assert.equal(apercu.nouveauMontantPaye, 1200);
  assert.equal(apercu.montantRemboursementReel, 0);

  // Remboursement supérieur au solde restant -> rembourse la différence en cash
  const apercu2 = calculerApercuEchange({
    vente: venteCredit,
    produits: PRODUITS,
    retoursParProduit: { p2: 2 },
    nouvellesLignes: [
      {
        produitId: 'p3',
        reference: 'BOI-03',
        nomProduit: 'Fanta Orange 33cl',
        quantite: 1,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 500,
      },
    ],
  });
  assert.equal(apercu2.nouveauTotal, 500);
  assert.equal(apercu2.nouveauMontantPaye, 500);
  assert.equal(apercu2.montantRemboursementReel, 700);
});
