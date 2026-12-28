import test from 'node:test';
import assert from 'node:assert/strict';
import {
  construireMessageRappelAbonnement,
  evaluerStatutAbonnement,
  libelleDureeAbonnement,
  prolongerDateAbonnement,
  prolongerDateAbonnementParUnite,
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

test('prolongerDateAbonnementParUnite gère jours, mois calendaires et années', () => {
  const ref = new Date('2026-12-10T10:00:00');
  assert.equal(prolongerDateAbonnementParUnite(undefined, 45, 'jours', ref), '2027-01-24');
  assert.equal(prolongerDateAbonnementParUnite(undefined, 6, 'mois', ref), '2027-06-10');
  assert.equal(prolongerDateAbonnementParUnite('2027-01-31', 1, 'mois', ref), '2027-02-28');
  assert.equal(prolongerDateAbonnementParUnite('2027-01-31', 2, 'ans', ref), '2029-01-31');
  assert.equal(libelleDureeAbonnement(1, 'jours'), '1 jour');
  assert.equal(libelleDureeAbonnement(45, 'jours'), '45 jours');
  assert.equal(libelleDureeAbonnement(3, 'mois'), '3 mois');
  assert.equal(libelleDureeAbonnement(1, 'ans'), '1 an');
  assert.equal(libelleDureeAbonnement(2, 'ans'), '2 ans');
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
