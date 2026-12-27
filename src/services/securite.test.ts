import test from 'node:test';
import assert from 'node:assert/strict';
import {
  comparerEnTempsConstant,
  estMotDePasseHache,
  hacherMotDePasse,
  verifierMotDePasse,
} from './securite';

test('hacherMotDePasse produit un hash PBKDF2 salé unique à chaque appel', async () => {
  const h1 = await hacherMotDePasse('Secret2026');
  const h2 = await hacherMotDePasse('Secret2026');
  assert.equal(estMotDePasseHache(h1), true);
  assert.equal(estMotDePasseHache(h2), true);
  assert.notEqual(h1, h2);
  assert.equal(h1.includes('Secret2026'), false);
  // Idempotent sur une valeur déjà hachée
  assert.equal(await hacherMotDePasse(h1), h1);
});

test('verifierMotDePasse valide les hash PBKDF2 et les anciens mots de passe en clair', async () => {
  const hash = await hacherMotDePasse('BarEscal#42');
  assert.equal(await verifierMotDePasse('BarEscal#42', hash), true);
  assert.equal(await verifierMotDePasse('barescal#42', hash), false);
  assert.equal(await verifierMotDePasse('mauvais', hash), false);

  // Rétrocompatibilité legacy
  assert.equal(await verifierMotDePasse('legacy123', 'legacy123'), true);
  assert.equal(await verifierMotDePasse('wrong', 'legacy123'), false);
});

test('comparerEnTempsConstant compare exactement les chaînes', () => {
  assert.equal(comparerEnTempsConstant('abc', 'abc'), true);
  assert.equal(comparerEnTempsConstant('abc', 'abd'), false);
  assert.equal(comparerEnTempsConstant('abc', 'ab'), false);
});
