import test from 'node:test';
import assert from 'node:assert/strict';
import { MouvementStock, Produit } from '../types';
import {
  appliquerMouvementSurProduit,
  calculerDeltasMouvements,
  calculerStatsMagasin,
  getStockMagasin,
  getStockTotalProduit,
  validerMouvementMagasin,
} from './stockMagasin';

const produitBase: Produit = {
  id: 'p1',
  reference: 'REF-1',
  codeBarre: '123',
  nom: 'Coca-Cola',
  description: '',
  categorieId: 'c1',
  prixAchat: 300,
  prixVente: 500,
  stock: 5,
  stockMagasin: 20,
  seuil: 6,
  dateAjout: '2026-12-01T10:00:00.000Z',
};

test('getStockMagasin et getStockTotalProduit gèrent les valeurs manquantes ou négatives', () => {
  assert.equal(getStockMagasin({ stockMagasin: undefined }), 0);
  assert.equal(getStockMagasin({ stockMagasin: -3 }), 0);
  assert.equal(getStockMagasin(produitBase), 20);
  assert.equal(getStockTotalProduit(produitBase), 25);
});

test('calculerStatsMagasin calcule correctement unités, valeurs et réapprovisionnements', () => {
  const produits: Produit[] = [
    produitBase, // btq=5 <= seuil=6 et mag=20 => à réapprovisionner
    { ...produitBase, id: 'p2', stock: 12, stockMagasin: 10, seuil: 4, prixAchat: 200, prixVente: 400 },
    { ...produitBase, id: 'p3', stock: 0, stockMagasin: 0, seuil: 5 },
  ];
  const st = calculerStatsMagasin(produits);
  assert.equal(st.nbProduits, 3);
  assert.equal(st.nbAvecReserve, 2);
  assert.equal(st.unitesMagasin, 30);
  assert.equal(st.unitesBoutique, 17);
  assert.equal(st.unitesTotal, 47);
  assert.equal(st.valeurAchatMagasin, 20 * 300 + 10 * 200);
  assert.equal(st.valeurVenteMagasin, 20 * 500 + 10 * 400);
  assert.equal(st.aReapprovisionner, 1);
});

test('appliquerMouvementSurProduit gère entrée, sortie et transferts bidirectionnels', () => {
  const entreeMag: MouvementStock = {
    id: 'm1',
    produitId: 'p1',
    nomProduit: 'Coca-Cola',
    type: 'entree',
    emplacement: 'magasin',
    quantite: 10,
    motif: 'Livraison',
    date: '2026-12-02T10:00:00.000Z',
  };
  const apresEntree = appliquerMouvementSurProduit(produitBase, entreeMag);
  assert.equal(apresEntree.stockMagasin, 30);
  assert.equal(apresEntree.stock, 5);

  const transfertBtq: MouvementStock = {
    ...entreeMag,
    id: 'm2',
    type: 'transfert_boutique',
    quantite: 12,
  };
  const apresTransfert = appliquerMouvementSurProduit(apresEntree, transfertBtq);
  assert.equal(apresTransfert.stockMagasin, 18);
  assert.equal(apresTransfert.stock, 17);

  const retourMag: MouvementStock = {
    ...entreeMag,
    id: 'm3',
    type: 'transfert_magasin',
    quantite: 4,
  };
  const apresRetour = appliquerMouvementSurProduit(apresTransfert, retourMag);
  assert.equal(apresRetour.stockMagasin, 22);
  assert.equal(apresRetour.stock, 13);

  const sortieMag: MouvementStock = {
    ...entreeMag,
    id: 'm4',
    type: 'sortie',
    quantite: 5,
  };
  const apresSortie = appliquerMouvementSurProduit(apresRetour, sortieMag);
  assert.equal(apresSortie.stockMagasin, 17);
  assert.equal(apresSortie.stock, 13);
});

test('calculerDeltasMouvements agrège les deltas boutique et magasin', () => {
  const deltas = calculerDeltasMouvements([
    { id: '1', produitId: 'p1', nomProduit: 'A', type: 'entree', emplacement: 'magasin', quantite: 10, motif: '', date: '' },
    { id: '2', produitId: 'p1', nomProduit: 'A', type: 'transfert_boutique', quantite: 6, motif: '', date: '' },
    { id: '3', produitId: 'p1', nomProduit: 'A', type: 'sortie', emplacement: 'boutique', quantite: 2, motif: '', date: '' },
  ]);
  assert.deepEqual(deltas.get('p1'), { deltaBoutique: 4, deltaMagasin: 4 });
});

test('validerMouvementMagasin refuse les quantités invalides ou insuffisantes', () => {
  assert.equal(validerMouvementMagasin(produitBase, 'transfert_boutique', 25).valide, false);
  assert.equal(validerMouvementMagasin(produitBase, 'transfert_boutique', 10).valide, true);
  assert.equal(validerMouvementMagasin(produitBase, 'transfert_magasin', 6).valide, false);
  assert.equal(validerMouvementMagasin(produitBase, 'sortie', 21).valide, false);
  assert.equal(validerMouvementMagasin(produitBase, 'entree', 0).valide, false);
});
