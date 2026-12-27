import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authentifierParPinAsync,
  estPinValide,
  peutAccederPage,
  validerPinBoutiqueAsync,
  validerUtilisateurFormAsync,
} from './auth';
import { hacherMotDePasse } from './securite';
import { Utilisateur } from '../types';

const utilisateursMock: Utilisateur[] = [
  {
    id: 'usr-1',
    nom: 'Ibrahim',
    motDePasse: '2468',
    role: 'comptable',
    dateCreation: '2026-01-01T00:00:00.000Z',
  },
];

test('peutAccederPage accorde utilisateurs et parametres aux admins uniquement', () => {
  assert.equal(peutAccederPage('super_admin', 'utilisateurs'), true);
  assert.equal(peutAccederPage('super_admin', 'parametres'), true);
  assert.equal(peutAccederPage('admin', 'utilisateurs'), true);
  assert.equal(peutAccederPage('admin', 'parametres'), true);

  assert.equal(peutAccederPage('comptable', 'utilisateurs'), false);
  assert.equal(peutAccederPage('comptable', 'parametres'), false);
  assert.equal(peutAccederPage('caissier', 'utilisateurs'), false);
  assert.equal(peutAccederPage('caissier', 'parametres'), false);
});

test('estPinValide accepte uniquement 4 chiffres', () => {
  assert.equal(estPinValide('0009'), true);
  assert.equal(estPinValide('4821'), true);
  assert.equal(estPinValide('123'), false);
  assert.equal(estPinValide('12345'), false);
  assert.equal(estPinValide('abcd'), false);
  assert.equal(estPinValide('12a4'), false);
});

test('validerPinBoutiqueAsync refuse les formats invalides et le code PIN universel', async () => {
  assert.equal((await validerPinBoutiqueAsync('12')).valide, false);
  assert.equal((await validerPinBoutiqueAsync('12345')).valide, false);
  assert.equal((await validerPinBoutiqueAsync('0009')).valide, false);
  assert.equal((await validerPinBoutiqueAsync('4821')).valide, true);
});

test('validerUtilisateurFormAsync refuse nom vide, PIN non 4 chiffres, PIN universel et doublons', async () => {
  assert.equal((await validerUtilisateurFormAsync('', '4821', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('Fatou', '123', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('Fatou', '12345', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('Fatou', 'abcd', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('Fatou', '0009', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('Fatou', '2468', utilisateursMock)).valide, false);
});

test('validerUtilisateurFormAsync autorise la modification sans faux doublon et sans changer le PIN', async () => {
  const memeUser = await validerUtilisateurFormAsync(' Ibrahim ', '2468', utilisateursMock, 'usr-1');
  assert.equal(memeUser.valide, true);
  assert.equal(memeUser.nomPropre, 'Ibrahim');
  assert.equal(memeUser.pinPropre, '2468');

  const sansChangerPin = await validerUtilisateurFormAsync('Ibrahim K.', '', utilisateursMock, 'usr-1');
  assert.equal(sansChangerPin.valide, true);
  assert.equal(sansChangerPin.nomPropre, 'Ibrahim K.');
  assert.equal(sansChangerPin.pinPropre, '');

  const creationValide = await validerUtilisateurFormAsync('Fatou', '5913', utilisateursMock);
  assert.equal(creationValide.valide, true);
  assert.equal(creationValide.nomPropre, 'Fatou');
  assert.equal(creationValide.pinPropre, '5913');
});

test('authentifierParPinAsync ouvre toutes les boutiques avec 0009 sans exposer super_admin ailleurs', async () => {
  const sessionPrincipale = await authentifierParPinAsync('0009', utilisateursMock, undefined, 'principal');
  assert.equal(sessionPrincipale?.role, 'super_admin');

  const sessionBoutique = await authentifierParPinAsync('0009', utilisateursMock, undefined, 'boutique-mode');
  assert.equal(sessionBoutique?.role, 'admin');
});

test('authentifierParPinAsync connecte le code PIN boutique et les employés hachés', async () => {
  const hashBoutique = await hacherMotDePasse('7319');
  const sessionShop = await authentifierParPinAsync('7319', utilisateursMock, hashBoutique, 'boutique-mode');
  assert.equal(sessionShop?.role, 'admin');

  // 0009 ouvre toujours même si un PIN personnalisé est défini
  const sessionMaster = await authentifierParPinAsync('0009', utilisateursMock, hashBoutique, 'boutique-mode');
  assert.equal(sessionMaster?.role, 'admin');

  // Employé avec PIN haché PBKDF2
  const pinHache = await hacherMotDePasse('2468');
  const usersHaches: Utilisateur[] = [{ ...utilisateursMock[0], motDePasse: pinHache }];
  const sessionEmploye = await authentifierParPinAsync('2468', usersHaches, hashBoutique, 'boutique-mode');
  assert.equal(sessionEmploye?.role, 'comptable');
  assert.equal(sessionEmploye?.id, 'usr-1');
  assert.equal(sessionEmploye?.nom, 'Ibrahim');

  // Un autre employé ne peut pas reprendre le PIN de la boutique
  assert.equal(
    (await validerUtilisateurFormAsync('Awa', '7319', usersHaches, undefined, hashBoutique)).valide,
    false
  );

  // Mauvais PIN refusé
  assert.equal(await authentifierParPinAsync('9999', usersHaches, hashBoutique, 'boutique-mode'), null);
});
