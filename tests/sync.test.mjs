import test from 'node:test';
import assert from 'node:assert/strict';
import { ALPHABET, genererCode, nettoyerCode, formaterCode, adresseBase, creerSync } from '../menu/sync.js';

const CODE = 'abcdefghjkmnpqrstuvwxyz2';
const attendre = (ms = 15) => new Promise((r) => setTimeout(r, ms));

test('genererCode : 24 caractères sans ambiguïté, différents à chaque fois', () => {
  const a = genererCode();
  const b = genererCode();
  assert.equal(a.length, 24);
  assert.notEqual(a, b);
  for (const c of a) assert.ok(ALPHABET.includes(c));
  for (const c of 'ilo01') assert.ok(!ALPHABET.includes(c), c);
  assert.equal(genererCode(new Uint8Array(24)).length, 24);
});

test('nettoyerCode accepte tirets, espaces et majuscules, refuse le reste', () => {
  assert.equal(nettoyerCode(formaterCode(CODE)), CODE);
  assert.equal(nettoyerCode(`  ${CODE.toUpperCase()} `), CODE);
  assert.equal(nettoyerCode('ABCD efgh-jkmn pqrs tuvw xyz2'), CODE);
  for (const mauvais of ['', 'abc', `${CODE}a`, CODE.replace('a', '0'), CODE.replace('a', '/'), null, undefined, 42]) {
    assert.equal(nettoyerCode(mauvais), null, String(mauvais));
  }
});

test('formaterCode groupe par 4', () => {
  assert.equal(formaterCode(CODE), 'abcd-efgh-jkmn-pqrs-tuvw-xyz2');
});

test('adresseBase : https seulement, sans barre finale', () => {
  assert.equal(adresseBase('https://x-default-rtdb.firebaseio.com/'), 'https://x-default-rtdb.firebaseio.com');
  assert.equal(adresseBase(' https://x.northamerica-northeast1.firebasedatabase.app '), 'https://x.northamerica-northeast1.firebasedatabase.app');
  for (const mauvais of ['', 'http://x.firebaseio.com', 'x.firebaseio.com', 'javascript:alert(1)', null, {}, 'https://']) {
    assert.equal(adresseBase(mauvais), null, String(mauvais));
  }
});

/** Fausse base Firebase en mémoire, avec fetch et EventSource. */
function fausseBase() {
  const base = { valeur: null, enPanne: false, appels: [], flux: [] };
  base.fetch = async (url, options = {}) => {
    base.appels.push({ url, methode: options.method ?? 'GET' });
    if (base.enPanne) throw new TypeError('réseau');
    if (options.method === 'PATCH') base.valeur = { ...base.valeur, ...JSON.parse(options.body) };
    return { ok: true, status: 200, json: async () => base.valeur };
  };
  base.EventSource = class {
    constructor(url) { this.url = url; this.ecouteurs = {}; this.ferme = false; base.flux.push(this); }
    addEventListener(type, f) { this.ecouteurs[type] = f; }
    emettre(type, data) { this.ecouteurs[type]?.({ data: JSON.stringify(data) }); }
    close() { this.ferme = true; }
  };
  return base;
}

function client(base, extra = {}) {
  const recu = [];
  const recettes = [];
  const absentes = [];
  const statuts = [];
  const sync = creerSync({
    base: 'https://base.test', code: CODE, appareil: 'moi', delai: 0,
    fetch: base.fetch, EventSource: base.EventSource,
    surReception: (d) => recu.push(d), surRecettes: (d) => recettes.push(d), surRecettesAbsentes: () => absentes.push(1),
    surStatut: (s) => statuts.push(s), ...extra,
  });
  return { sync, recu, recettes, absentes, statuts };
}

test('lire : rien au début, puis ce qui a été envoyé', async () => {
  const base = fausseBase();
  const { sync, statuts } = client(base);
  assert.equal(await sync.lire(), null);
  sync.envoyer('{"portions":6}', 1000);
  await attendre();
  assert.deepEqual(base.valeur, { etat: '{"portions":6}', maj: 1000, par: 'moi' });
  assert.equal(base.appels.at(-1).url, `https://base.test/foyers/${CODE}.json`);
  assert.equal(base.appels.at(-1).methode, 'PATCH');
  assert.deepEqual(await sync.lire(), { etat: '{"portions":6}', maj: 1000, par: 'moi' });
  assert.equal(statuts.at(-1), 'synchronise');
});

test('lire ignore une valeur de mauvaise forme', async () => {
  const base = fausseBase();
  const { sync } = client(base);
  for (const v of [{ etat: 5, maj: 1 }, { etat: 'x' }, 'texte', { etat: 'x', maj: 'hier', par: 'a' }]) {
    base.valeur = v;
    assert.equal(await sync.lire(), null);
  }
});

test('envoyer regroupe les envois rapprochés et garde le dernier', async () => {
  const base = fausseBase();
  const { sync } = client(base, { delai: 10 });
  sync.envoyer('a', 1);
  sync.envoyer('b', 2);
  sync.envoyer('c', 3);
  await attendre(40);
  assert.equal(base.appels.filter((a) => a.methode === 'PATCH').length, 1);
  assert.equal(base.valeur.etat, 'c');
});

test('hors ligne : l\'envoi est gardé puis repris', async () => {
  const base = fausseBase();
  const { sync, statuts } = client(base);
  base.enPanne = true;
  sync.envoyer('a', 1);
  await attendre();
  assert.equal(base.valeur, null);
  assert.equal(statuts.at(-1), 'hors-ligne');
  assert.equal(await sync.lire(), undefined, 'hors ligne : undefined, sans erreur');
  base.enPanne = false;
  sync.reessayer();
  await attendre();
  assert.equal(base.valeur.etat, 'a');
  assert.equal(statuts.at(-1), 'synchronise');
});

test('ecouter : reçoit les changements des autres appareils, pas les siens', async () => {
  const base = fausseBase();
  const { sync, recu } = client(base);
  sync.ecouter();
  const flux = base.flux[0];
  assert.equal(flux.url, `https://base.test/foyers/${CODE}.json`);
  flux.emettre('put', { path: '/', data: { etat: 'x', maj: 5, par: 'autre' } });
  flux.emettre('put', { path: '/', data: { etat: 'y', maj: 6, par: 'moi' } });
  flux.emettre('put', { path: '/', data: null });
  flux.emettre('put', { path: '/', data: { etat: 7 } });
  flux.emettre('keep-alive', null);
  assert.deepEqual(recu, [{ etat: 'x', maj: 5 }]);

  // Changement partiel : on relit la valeur complète
  base.valeur = { etat: 'z', maj: 9, par: 'autre' };
  flux.emettre('put', { path: '/etat', data: 'z' });
  await attendre();
  assert.deepEqual(recu.at(-1), { etat: 'z', maj: 9 });

  sync.arreter();
  assert.equal(flux.ferme, true);
  flux.emettre('put', { path: '/', data: { etat: 'tard', maj: 99, par: 'autre' } });
  assert.equal(recu.length, 2, 'plus rien après arreter');
});

test('ecouter : données illisibles ignorées, accès refusé signalé', () => {
  const base = fausseBase();
  const { sync, recu, statuts } = client(base);
  sync.ecouter();
  base.flux[0].ecouteurs.put({ data: '{oops' });
  assert.deepEqual(recu, []);
  base.flux[0].emettre('cancel', null);
  assert.equal(statuts.at(-1), 'erreur');
});

test('arreter annule un envoi en attente', async () => {
  const base = fausseBase();
  const { sync } = client(base, { delai: 20 });
  sync.envoyer('a', 1);
  sync.arreter();
  await attendre(50);
  assert.equal(base.valeur, null);
});

test('des reconnexions répétées ne retardent pas un envoi en attente', async () => {
  const base = fausseBase();
  const { sync } = client(base, { delai: 30 });
  sync.ecouter();
  sync.envoyer('a', 1);
  for (let i = 0; i < 8; i += 1) {
    await attendre(10);
    base.flux[0].ecouteurs.open?.({});
    sync.reessayer();
  }
  assert.equal(base.valeur?.etat, 'a', 'envoyé malgré les reconnexions');
  assert.equal(base.appels.filter((a) => a.methode === 'PATCH').length, 1);
});

test('recettes : envoyées à part, regroupées avec l\'état s\'ils partent ensemble', async () => {
  const base = fausseBase();
  const { sync } = client(base);
  sync.envoyer('e1', 10);
  sync.envoyerRecettes('r1', 11);
  await attendre();
  assert.equal(base.appels.filter((a) => a.methode === 'PATCH').length, 1, 'un seul envoi');
  assert.deepEqual(base.valeur, { etat: 'e1', maj: 10, recettes: 'r1', majRecettes: 11, par: 'moi' });
  sync.envoyer('e2', 12);
  await attendre();
  assert.deepEqual(base.valeur, { etat: 'e2', maj: 12, recettes: 'r1', majRecettes: 11, par: 'moi' }, 'l\'état seul ne renvoie pas les recettes');
  assert.deepEqual(await sync.lire(), base.valeur);
});

test('ecouter : recettes reçues par « put » complet ou par « patch » partiel', () => {
  const base = fausseBase();
  const { sync, recu, recettes, absentes } = client(base);
  sync.ecouter();
  const flux = base.flux[0];
  flux.emettre('put', { path: '/', data: { etat: 'x', maj: 5, par: 'autre', recettes: 'r', majRecettes: 6 } });
  assert.deepEqual(recu, [{ etat: 'x', maj: 5 }]);
  assert.deepEqual(recettes, [{ recettes: 'r', majRecettes: 6 }]);
  flux.emettre('patch', { path: '/', data: { recettes: 'r2', majRecettes: 7, par: 'autre' } });
  assert.deepEqual(recettes.at(-1), { recettes: 'r2', majRecettes: 7 });
  assert.equal(recu.length, 1, 'un patch de recettes ne touche pas l\'état');
  flux.emettre('patch', { path: '/', data: { etat: 'y', maj: 8, par: 'autre' } });
  assert.deepEqual(recu.at(-1), { etat: 'y', maj: 8 });
  assert.equal(absentes.length, 0, 'un patch partiel ne dit rien sur l\'absence de recettes');
  flux.emettre('patch', { path: '/', data: { recettes: 'r3', majRecettes: 9, par: 'moi' } });
  flux.emettre('patch', { path: '/', data: { recettes: 12, majRecettes: 9, par: 'autre' } });
  assert.equal(recettes.length, 2, 'ni les siennes, ni les invalides');
});

test('ecouter : un foyer complet sans recettes est signalé', () => {
  const base = fausseBase();
  const { sync, absentes } = client(base);
  sync.ecouter();
  base.flux[0].emettre('put', { path: '/', data: { etat: 'x', maj: 5, par: 'autre' } });
  assert.equal(absentes.length, 1);
  base.flux[0].emettre('put', { path: '/', data: null });
  assert.equal(absentes.length, 1);
});
