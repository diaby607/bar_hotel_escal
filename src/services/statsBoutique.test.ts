import test from 'node:test';
import assert from 'node:assert/strict';
import { ApportCaisse, Depense, Produit, Vente } from '../types';
import {
  calculerStatsCompletesBoutique,
  filtrerDepensesParPeriode,
  filtrerVentesParPeriode,
} from './statsBoutique';

const ref = new Date('2026-12-15T12:00:00');

const produits: Produit[] = [
  {
    id: 'p1',
    reference: 'R1',
    codeBarre: '',
    nom: 'Jus Mangue',
    description: '',
    categorieId: 'c1',
    prixAchat: 300,
    prixVente: 500,
    stock: 10,
    stockMagasin: 20,
    seuil: 5,
    dateAjout: '2026-12-01T10:00:00',
  },
];

const ventes: Vente[] = [
  {
    id: 'v1',
    numeroFacture: 'F-1',
    date: '2026-12-15T10:00:00',
    clientNom: 'Client A',
    modePaiement: 'Especes',
    lignes: [
      {
        produitId: 'p1',
        reference: 'R1',
        nomProduit: 'Jus Mangue',
        quantite: 4,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 2000,
      },
    ],
    total: 2000,
  },
  {
    id: 'v2',
    numeroFacture: 'F-2',
    date: '2026-12-10T10:00:00',
    clientNom: 'Client B',
    modePaiement: 'Orange Money',
    lignes: [
      {
        produitId: 'p1',
        reference: 'R1',
        nomProduit: 'Jus Mangue',
        quantite: 10,
        prixAchatUnitaire: 300,
        prixUnitaire: 500,
        sousTotal: 5000,
      },
    ],
    remise: 500,
    total: 4500,
    estCredit: true,
    montantPaye: 2500,
    paiementsCredit: [
      { id: 'pc1', date: '2026-12-12T10:00:00', montant: 1500, modePaiement: 'Moov Money' },
    ],
  },
];

const depenses: Depense[] = [
  {
    id: 'd1',
    libelle: 'Glace',
    categorie: 'Autre',
    montant: 700,
    date: '2026-12-15T09:00:00',
  },
];

const apports: ApportCaisse[] = [
  { id: 'a1', libelle: 'Fond caisse', montant: 1000, date: '2026-12-01T08:00:00' },
];

test('calculerStatsCompletesBoutique agrège CA, encaissé, crédits, marge, bénéfice et stock', () => {
  const st = calculerStatsCompletesBoutique(ventes, depenses, produits, apports, ref);

  assert.equal(st.nbVentesTotal, 2);
  assert.equal(st.nbVentesAujourdhui, 1);
  assert.equal(st.nbVentesMois, 2);
  assert.equal(st.nbVentesCredit, 1);
  assert.equal(st.caTotal, 6500);
  assert.equal(st.caAujourdhui, 2000);
  assert.equal(st.caSemaine, 6500);
  assert.equal(st.caMois, 6500);
  assert.equal(st.caEncaisse, 4500);
  assert.equal(st.creditsRestants, 2000);
  assert.equal(st.panierMoyen, 3250);
  // Marge brute = (4*200) + (10*200 - 500) = 2300
  assert.equal(st.margeBrute, 2300);
  assert.equal(st.depensesTotal, 700);
  assert.equal(st.beneficeNet, 1600);
  assert.equal(st.soldeCaisseEstime, 4500 + 1000 - 700);
  assert.equal(st.valeurStockBoutiqueAchat, 3000);
  assert.equal(st.valeurStockBoutiqueVente, 5000);
  assert.equal(st.valeurStockMagasinAchat, 6000);
  assert.equal(st.valeurStockMagasinVente, 10000);

  const especes = st.parModePaiement.find((m) => m.mode === 'Especes');
  const om = st.parModePaiement.find((m) => m.mode === 'Orange Money');
  const moov = st.parModePaiement.find((m) => m.mode === 'Moov Money');
  assert.equal(especes?.montant, 2000);
  assert.equal(om?.montant, 1000); // acompte initial 2500 - remboursement 1500
  assert.equal(moov?.montant, 1500);

  assert.equal(st.topProduits[0]?.nomProduit, 'Jus Mangue');
  assert.equal(st.topProduits[0]?.quantite, 14);
  assert.equal(st.parMois.length, 1);
});

test('filtrerVentesParPeriode et filtrerDepensesParPeriode filtrent par jour et semaine', () => {
  assert.equal(filtrerVentesParPeriode(ventes, 'jour', ref).length, 1);
  assert.equal(filtrerVentesParPeriode(ventes, 'semaine', ref).length, 2);
  assert.equal(filtrerVentesParPeriode(ventes, 'mois', ref).length, 2);
  assert.equal(filtrerDepensesParPeriode(depenses, 'jour', ref).length, 1);
});

test('calculerStatsCompletesBoutique ventile les suppléments d échange par mode de paiement', () => {
  const ventesAvecEchange: Vente[] = [
    {
      id: 've1',
      numeroFacture: 'FAC-E1',
      date: '2026-12-15T11:00:00',
      clientNom: 'Client Echange',
      modePaiement: 'Especes',
      lignes: [
        {
          produitId: 'p1',
          reference: 'R1',
          nomProduit: 'Jus Mangue',
          quantite: 3,
          prixAchatUnitaire: 300,
          prixUnitaire: 500,
          sousTotal: 1500,
        },
      ],
      total: 1500,
      echanges: [
        {
          id: 'ech1',
          date: '2026-12-15T11:10:00',
          modePaiement: 'Orange Money',
          lignesRetournees: [
            {
              produitId: 'p1',
              reference: 'R1',
              nomProduit: 'Jus Mangue',
              quantite: 1,
              prixAchatUnitaire: 300,
              prixUnitaire: 500,
              sousTotal: 500,
            },
          ],
          lignesNouvelles: [
            {
              produitId: 'p1',
              reference: 'R1',
              nomProduit: 'Jus Mangue',
              quantite: 2,
              prixAchatUnitaire: 300,
              prixUnitaire: 500,
              sousTotal: 1000,
            },
          ],
          totalRetour: 500,
          totalNouveau: 1000,
          difference: 500,
        },
      ],
    },
  ];
  const st = calculerStatsCompletesBoutique(ventesAvecEchange, [], produits, [], ref);
  assert.equal(st.parModePaiement.find((m) => m.mode === 'Especes')?.montant, 1000);
  assert.equal(st.parModePaiement.find((m) => m.mode === 'Orange Money')?.montant, 500);
});
