import test from 'node:test';
import assert from 'node:assert/strict';
import { creerEtatClicsSecret, enregistrerClicSecret } from './tapSecret';

test('enregistrerClicSecret déclenche exactement au 5e clic rapide', () => {
  let etat = creerEtatClicsSecret();
  for (let i = 1; i <= 4; i += 1) {
    const res = enregistrerClicSecret(etat, 1000 + i * 250);
    assert.equal(res.declenche, false);
    etat = res.etatSuivant;
  }
  const cinquieme = enregistrerClicSecret(etat, 2200);
  assert.equal(cinquieme.declenche, true);
  assert.equal(cinquieme.etatSuivant.compteur, 0);
});

test('enregistrerClicSecret réinitialise après un délai trop long', () => {
  let etat = creerEtatClicsSecret();
  etat = enregistrerClicSecret(etat, 1000).etatSuivant;
  etat = enregistrerClicSecret(etat, 1200).etatSuivant;
  etat = enregistrerClicSecret(etat, 1400).etatSuivant;
  // Pause de 3 secondes (> 2500 ms)
  const apresPause = enregistrerClicSecret(etat, 4600);
  assert.equal(apresPause.declenche, false);
  assert.equal(apresPause.etatSuivant.compteur, 1);
});

test('enregistrerClicSecret réinitialise proprement après déclenchement', () => {
  let etat = creerEtatClicsSecret();
  for (let i = 1; i <= 5; i += 1) {
    etat = enregistrerClicSecret(etat, i * 200).etatSuivant;
  }
  const suivant = enregistrerClicSecret(etat, 1100);
  assert.equal(suivant.declenche, false);
  assert.equal(suivant.etatSuivant.compteur, 1);
});
