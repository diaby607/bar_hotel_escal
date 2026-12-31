import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ajouterPanierEnAttente,
  calculerResumePanierAttente,
  genererNomPanierAttente,
  reprendrePanierEnAttente,
  supprimerPanierEnAttente,
} from './paniersAttente';

const LIGNE_BASE = {
  produitId: 'p1',
  reference: 'BOI-01',
  nomProduit: 'Coca-Cola 33cl',
  quantite: 2,
  prixAchatUnitaire: 300,
  prixUnitaire: 500,
  sousTotal: 1000,
};

test('genererNomPanierAttente utilise le nom client ou numérote automatiquement', () => {
  assert.equal(genererNomPanierAttente('  Moussa  ', []), 'Moussa');
  assert.equal(genererNomPanierAttente('', []), 'Client 1');
  const ajout1 = ajouterPanierEnAttente(
    [],
    {
      lignes: [LIGNE_BASE],
      clientNom: '',
      clientTelephone: '',
      modeRemise: 'montant',
      remiseInput: '0',
      estCredit: false,
      acompteInput: '0',
      dateEcheanceCredit: '',
      modePaiement: 'Especes',
      evenementId: null,
    },
    { id: 'pan_1' }
  );
  assert.ok(!('erreur' in ajout1));
  assert.equal(genererNomPanierAttente('', ajout1.paniers), 'Client 2');
});

test('ajouterPanierEnAttente, reprendrePanierEnAttente et supprimerPanierEnAttente conservent les lignes', () => {
  const res = ajouterPanierEnAttente(
    [],
    {
      lignes: [LIGNE_BASE],
      clientNom: 'Fatou',
      clientTelephone: '76000000',
      modeRemise: 'pourcent',
      remiseInput: '10',
      estCredit: false,
      acompteInput: '0',
      dateEcheanceCredit: '',
      modePaiement: 'Orange Money',
      evenementId: 'evt1',
    },
    { id: 'pan_fatou', maintenant: '2026-12-31T10:00:00Z' }
  );
  assert.ok(!('erreur' in res));
  assert.equal(res.paniers.length, 1);
  assert.equal(res.cree.nom, 'Fatou');

  const resume = calculerResumePanierAttente(res.cree);
  assert.equal(resume.nbArticles, 2);
  assert.equal(resume.totalNet, 900);

  const reprise = reprendrePanierEnAttente(res.paniers, 'pan_fatou');
  assert.equal(reprise.panierRepris?.clientNom, 'Fatou');
  assert.equal(reprise.panierRepris?.evenementId, 'evt1');
  assert.equal(reprise.restants.length, 0);

  const apresSuppression = supprimerPanierEnAttente(res.paniers, 'pan_fatou');
  assert.equal(apresSuppression.length, 0);
});

test('ajouterPanierEnAttente refuse un panier vide', () => {
  const res = ajouterPanierEnAttente([], {
    lignes: [],
    clientNom: '',
    clientTelephone: '',
    modeRemise: 'montant',
    remiseInput: '0',
    estCredit: false,
    acompteInput: '0',
    dateEcheanceCredit: '',
    modePaiement: 'Especes',
    evenementId: null,
  });
  assert.ok('erreur' in res);
});
