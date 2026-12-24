import test from 'node:test';
import assert from 'node:assert/strict';
import { proposerMenu, remplacer, tirage } from '../menu/planner.js';

const rec = (id, proteine, cle = id) => ({
  id, nom: id, minutes: 20, portions: 4, proteine,
  ingredients: [{ nom: cle, quantite: 1, unite: '', cles: [cle], principal: true }],
  etapes: [],
});
const art = (nom) => ({ detaillant: 'Maxi', nom, prix: 1, unite: 'ch', valideJusqua: '2026-12-02' });
const D = ['Maxi'];
const S = '2026-11-26';

const PROTS = ['poulet', 'boeuf', 'porc', 'poisson', 'vegetarien', 'oeufs', 'dinde'];
const banque = (n) => Array.from({ length: n }, (_, i) => rec(`r${i}`, PROTS[i % PROTS.length], `cle${i}`));

test('tirage est déterministe', () => {
  assert.equal(tirage(S, 'a'), tirage(S, 'a'));
  assert.notEqual(tirage(S, 'a'), tirage('2026-12-03', 'a'));
});

test('favorise les recettes en rabais', () => {
  const recettes = banque(21);
  const articles = [art('cle15'), art('cle17'), art('cle20')];
  const menu = proposerMenu({ recettes, articles, detaillantsActifs: D, semaine: S });
  assert.equal(menu.length, 7);
  assert.equal(new Set(menu).size, 7);
  for (const id of ['r15', 'r17', 'r20']) assert.ok(menu.includes(id), id);
});

test('au plus 2 par protéine', () => {
  const recettes = [
    ...Array.from({ length: 10 }, (_, i) => rec(`p${i}`, 'poulet', `poulet${i}`)),
    rec('b0', 'boeuf'), rec('b1', 'porc'), rec('b2', 'poisson'),
    rec('b3', 'vegetarien'), rec('b4', 'oeufs'), rec('b5', 'dinde'),
  ];
  const articles = Array.from({ length: 10 }, (_, i) => art(`poulet${i}`));
  const menu = proposerMenu({ recettes, articles, detaillantsActifs: D, semaine: S });
  assert.equal(menu.filter(id => id.startsWith('p')).length, 2);
  assert.equal(menu.filter(Boolean).length, 7);
});

test('évite la semaine précédente si possible', () => {
  const recettes = banque(21);
  const precedents = ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6'];
  const articles = precedents.map(id => art('cle' + id.slice(1)));
  const menu = proposerMenu({ recettes, articles, detaillantsActifs: D, semaine: S, precedents });
  for (const id of menu) assert.ok(!precedents.includes(id), id);
});

test('relâche les règles quand la banque est petite', () => {
  const recettes = Array.from({ length: 7 }, (_, i) => rec(`p${i}`, 'poulet'));
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S, precedents: ['p0', 'p1'] });
  assert.equal(new Set(menu.filter(Boolean)).size, 7);
});

test('stable pour une même semaine, différent sinon', () => {
  const recettes = banque(42);
  const a = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S });
  const b = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S });
  const c = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: '2026-12-03' });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('conserve les verrous à leur position', () => {
  const recettes = banque(21);
  const verrouilles = [null, null, 'r9', null, null, null, null];
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S, verrouilles });
  assert.equal(menu[2], 'r9');
  assert.equal(menu.filter(id => id === 'r9').length, 1);
  assert.equal(new Set(menu).size, 7);
});

test('verrou inconnu → case reproposée', () => {
  const recettes = banque(21);
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S, verrouilles: ['disparu'] });
  assert.ok(recettes.some(r => r.id === menu[0]));
  assert.equal(new Set(menu).size, 7);
});

test('remplacer ne change que le jour visé et évite exclus', () => {
  const recettes = banque(21);
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S });
  const exclus = [menu[3]];
  const neuf = remplacer({ menu, index: 3, recettes, articles: [], detaillantsActifs: D, semaine: S, exclus });
  assert.notEqual(neuf[3], menu[3]);
  assert.ok(!menu.includes(neuf[3]));
  neuf.forEach((id, i) => { if (i !== 3) assert.equal(id, menu[i]); });
  assert.notEqual(neuf, menu);
});

test('remplacer recycle quand tout est exclu', () => {
  const recettes = banque(9);
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S });
  const exclus = recettes.map(r => r.id);
  const neuf = remplacer({ menu, index: 0, recettes, articles: [], detaillantsActifs: D, semaine: S, exclus });
  assert.ok(recettes.some(r => r.id === neuf[0]));
  assert.equal(new Set(neuf).size, 7);
});

test('moins de 7 recettes → null en fin', () => {
  const menu = proposerMenu({ recettes: banque(3), articles: [], detaillantsActifs: D, semaine: S });
  assert.equal(menu.length, 7);
  assert.equal(menu.filter(Boolean).length, 3);
  assert.deepEqual(menu.slice(3), [null, null, null, null]);
});

test('jours sans repas : laissés vides, les autres jours sont remplis normalement', () => {
  const recettes = banque(21);
  const sautes = [false, true, false, false, false, true, false];
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S, sautes });
  assert.equal(menu[1], null);
  assert.equal(menu[5], null);
  const remplis = menu.filter(Boolean);
  assert.equal(remplis.length, 5);
  assert.equal(new Set(remplis).size, 5);
  menu.forEach((id, i) => assert.equal(Boolean(id), !sautes[i], `jour ${i}`));
});

test('jours sans repas : un verrou sur un jour sauté est ignoré, les autres verrous tiennent', () => {
  const recettes = banque(21);
  const menu = proposerMenu({
    recettes, articles: [], detaillantsActifs: D, semaine: S,
    verrouilles: [null, 'r3', null, 'r9', null, null, null], sautes: [false, true, false, false, false, false, false],
  });
  assert.equal(menu[1], null);
  assert.equal(menu[3], 'r9');
  assert.ok(!menu.includes('r3') || menu.indexOf('r3') !== 1);
  assert.equal(menu.filter(Boolean).length, 6);
});

test('jours sans repas : banque trop petite, les vides ne sont pas déplacés sur un jour sauté', () => {
  const menu = proposerMenu({ recettes: banque(3), articles: [], detaillantsActifs: D, semaine: S, sautes: [true, false, false, false, false, false, false] });
  assert.equal(menu[0], null, 'le jour sauté reste vide');
  assert.deepEqual(menu.map(Boolean), [false, true, true, true, false, false, false]);
});

test('tous les jours sautés : menu vide', () => {
  const menu = proposerMenu({ recettes: banque(21), articles: [], detaillantsActifs: D, semaine: S, sautes: Array(7).fill(true) });
  assert.deepEqual(menu, Array(7).fill(null));
});

test('remplacer respecte les jours sans repas', () => {
  const recettes = banque(21);
  const sautes = [false, false, true, false, false, false, false];
  const menu = proposerMenu({ recettes, articles: [], detaillantsActifs: D, semaine: S, sautes });
  const neuf = remplacer({ menu, index: 0, recettes, articles: [], detaillantsActifs: D, semaine: S, exclus: [menu[0]], sautes });
  assert.equal(neuf[2], null);
  assert.notEqual(neuf[0], menu[0]);
  neuf.forEach((id, i) => { if (i !== 0) assert.equal(id, menu[i]); });
});
