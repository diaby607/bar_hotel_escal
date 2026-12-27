import test from 'node:test';
import assert from 'node:assert/strict';
import {
  construireMessageRappelAbonnement,
  evaluerStatutAbonnement,
  prolongerDateAbonnement,
} from './abonnement';

test('evaluerStatutAbonnement détecte expiré, aujourd hui, bientôt expiré et actif', () => {
  const ref = new Date('2026-12-10T10:00:00');

  const expire = evaluerStatutAbonnement({ dateFinAbonnement: '2026-12-07' }, ref);
  assert.equal(expire.estExpire, true);
  assert.equal(expire.aRelancer, true);
  assert.equal(expire.statut, 'expire');

  const aujourdhui = evaluerStatutAbonnement({ dateFinAbonnement: '2026-12-10' }, ref);
  assert.equal(aujourdhui.estExpire, false);
  assert.equal(aujourdhui.aRelancer, true);

  const bientot = evaluerStatutAbonnement({ dateFinAbonnement: '2026-12-15' }, ref);
  assert.equal(bientot.estExpire, false);
  assert.equal(bientot.aRelancer, true);
  assert.equal(bientot.joursRestants, 5);

  const actif = evaluerStatutAbonnement({ dateFinAbonnement: '2027-01-10' }, ref);
  assert.equal(actif.estExpire, false);
  assert.equal(actif.aRelancer, false);
  assert.equal(actif.statut, 'actif');
});

test('prolongerDateAbonnement ajoute les jours à la fin future ou à aujourd hui si expirée', () => {
  const ref = new Date('2026-12-10T10:00:00');
  assert.equal(prolongerDateAbonnement('2026-12-01', 30, ref), '2027-01-09');
  assert.equal(prolongerDateAbonnement('2026-12-20', 30, ref), '2027-01-19');
  assert.equal(prolongerDateAbonnement(undefined, 30, ref), '2027-01-09');
});

test('construireMessageRappelAbonnement formate le nom, forfait et échéance', () => {
  const etat = evaluerStatutAbonnement(
    { dateFinAbonnement: '2026-12-01' },
    new Date('2026-12-10T10:00:00')
  );
  const msg = construireMessageRappelAbonnement(
    { name: 'Snack Paix', forfaitMensuel: 15000, dateFinAbonnement: '2026-12-01' },
    etat
  );
  assert.match(msg, /Snack Paix/);
  assert.match(msg, /15/);
  assert.match(msg, /2026-12-01/);
  assert.match(msg, /expiration/);
});
