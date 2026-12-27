import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authentifierUtilisateurAsync,
  peutAccederPage,
  validerUtilisateurFormAsync,
} from './auth';
import { hacherMotDePasse } from './securite';
import { Utilisateur } from '../types';

const utilisateursMock: Utilisateur[] = [
  {
    id: 'usr-1',
    nom: 'ibrahim.compta',
    nomUtilisateur: 'ibrahim.compta',
    motDePasse: 'secret123',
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

test('validerUtilisateurFormAsync refuse les champs vides, admin reserve, doublons et code maitre', async () => {
  assert.equal((await validerUtilisateurFormAsync('', 'abc', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('  @Admin ', 'abc', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('IBRAHIM.COMPTA', 'abc', utilisateursMock)).valide, false);
  assert.equal((await validerUtilisateurFormAsync('fatou', '900703', utilisateursMock)).valide, false);
});

test('validerUtilisateurFormAsync autorise la modification sans faux doublon et normalise @', async () => {
  const resEdition = await validerUtilisateurFormAsync(
    ' @ibrahim.compta ',
    'nouveau123',
    utilisateursMock,
    'usr-1'
  );
  assert.equal(resEdition.valide, true);
  assert.equal(resEdition.nomUtilisateurPropre, 'ibrahim.compta');
  assert.equal(resEdition.motDePassePropre, 'nouveau123');
});

test('authentifierUtilisateurAsync connecte le super admin (hash PBKDF2) et les utilisateurs secondaires', async () => {
  assert.equal(await authentifierUtilisateurAsync('admin', '00223', utilisateursMock), null);
  const adminSession = await authentifierUtilisateurAsync('admin', '900703', utilisateursMock);
  assert.equal(adminSession?.role, 'super_admin');

  const comptaSession = await authentifierUtilisateurAsync(
    '@ibrahim.compta',
    'secret123',
    utilisateursMock
  );
  assert.equal(comptaSession?.role, 'comptable');
  assert.equal(comptaSession?.id, 'usr-1');

  const mdpHache = await hacherMotDePasse('PassSecurise#2026');
  const usersHaches: Utilisateur[] = [
    { ...utilisateursMock[0], motDePasse: mdpHache },
  ];
  const sessionHachee = await authentifierUtilisateurAsync(
    'ibrahim.compta',
    'PassSecurise#2026',
    usersHaches
  );
  assert.equal(sessionHachee?.role, 'comptable');
  assert.equal(
    await authentifierUtilisateurAsync('ibrahim.compta', 'mauvais', usersHaches),
    null
  );
});

test('authentifierUtilisateurAsync respecte strictement les majuscules et minuscules', async () => {
  assert.equal(await authentifierUtilisateurAsync('Admin', '900703', utilisateursMock), null);
  assert.equal(await authentifierUtilisateurAsync('ADMIN', '900703', utilisateursMock), null);
  assert.equal(await authentifierUtilisateurAsync('Ibrahim.compta', 'secret123', utilisateursMock), null);
  assert.equal(await authentifierUtilisateurAsync('IBRAHIM.COMPTA', 'secret123', utilisateursMock), null);
  assert.equal(await authentifierUtilisateurAsync('ibrahim.compta', 'Secret123', utilisateursMock), null);
});

test('authentifierUtilisateurAsync utilise le mot de passe administrateur personnalisé lorsqu il est défini', async () => {
  const hashCustom = await hacherMotDePasse('Mali2026!');
  assert.equal(
    await authentifierUtilisateurAsync('admin', '900703', utilisateursMock, hashCustom),
    null
  );
  const custom = await authentifierUtilisateurAsync(
    'admin',
    'Mali2026!',
    utilisateursMock,
    hashCustom
  );
  assert.equal(custom?.role, 'super_admin');
  assert.equal(
    (await validerUtilisateurFormAsync('fatou', 'Mali2026!', utilisateursMock, undefined, hashCustom))
      .valide,
    false
  );
});
