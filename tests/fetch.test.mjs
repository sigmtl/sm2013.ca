import test from 'node:test';
import assert from 'node:assert/strict';
import { DETAILLANTS, motsCles, versArticles, tropDechecs } from '../scripts/fetch-specials.mjs';

test('DETAILLANTS', () => {
  assert.deepEqual(DETAILLANTS, ['Maxi', 'Super C', 'Walmart', 'IGA']);
});

test('motsCles: clés des ingrédients principaux, sans doublon, triée', () => {
  const recettes = [
    { ingredients: [
      { nom: 'Poulet', cles: ['Poulet', 'volaille'], principal: true },
      { nom: 'Riz', cles: ['riz'] },
    ] },
    { ingredients: [
      { nom: 'Poulet', cles: ['poulet'], principal: true },
      { nom: 'Brocoli', cles: ['brocoli'], principal: true },
      { nom: 'Sel', base: true },
    ] },
  ];
  assert.deepEqual(motsCles(recettes), ['brocoli', 'poulet', 'volaille']);
});

test('versArticles', () => {
  const items = [
    { merchant_name: 'MAXI', name: 'Poitrines de poulet', current_price: 4.99, post_price_text: '/lb', valid_to: '2026-12-02T23:59:59-05:00' },
    { merchant_name: 'MAXI', name: 'Poitrines de poulet', current_price: 4.99, post_price_text: '/lb', valid_to: '2026-12-02T23:59:59-05:00' },
    { merchant_name: 'Super C', name: 'Brocoli', current_price: '1.99', post_price_text: 'ch.', valid_to: '2026-12-02T23:59:59-05:00' },
    { merchant_name: 'Canadian Tire', name: 'Pneus', current_price: 99, valid_to: '2026-12-02' },
    { merchant_name: 'IGA', name: 'Saumon', current_price: null, post_price_text: '', valid_to: '2026-12-02' },
    { merchant_name: 'Walmart', name: 'Jambon', current_price: 1.49, post_price_text: '/100 g', valid_to: '2026-12-02' },
    { merchant_name: 'IGA Extra', name: '  ', current_price: 2 },
    null,
  ];
  const articles = versArticles(items, DETAILLANTS);
  assert.equal(articles.length, 4);
  const de = (d) => articles.find((a) => a.detaillant === d);
  assert.deepEqual(de('Maxi'), { detaillant: 'Maxi', nom: 'Poitrines de poulet', prix: 4.99, unite: 'lb', texte: '/lb', valideJusqua: '2026-12-02' });
  assert.equal(de('Super C').prix, 1.99);
  assert.equal(de('Super C').unite, 'ch');
  assert.equal(de('IGA').prix, null);
  assert.equal(de('Walmart').unite, '100g');
  assert.deepEqual(versArticles(undefined, DETAILLANTS), []);
});

test('versArticles: enseignes apparentées reconnues, prix au kilo', () => {
  const articles = versArticles([
    { merchant_name: 'IGA Extra', name: 'Bœuf haché', current_price: 11, post_price_text: '/kg', valid_to: '2026-12-02' },
    { merchant_name: 'Maxi & Cie', name: 'PORC HACHÉ | GROUND PORK', current_price: 3, post_price_text: 'lb', valid_to: '2026-12-02' },
    { merchant_name: 'Walmart Canada', name: 'Œufs', current_price: 3.5, valid_to: null },
  ], DETAILLANTS);
  assert.deepEqual(articles.map((a) => [a.detaillant, a.unite, a.valideJusqua]),
    [['IGA', 'kg', '2026-12-02'], ['Maxi', 'lb', '2026-12-02'], ['Walmart', '', '']]);
});

test('versArticles: unité inconnue ou offre multiple → non comparable', () => {
  const articles = versArticles([
    { merchant_name: 'Maxi', name: 'Fromage', current_price: 5, post_price_text: '/454 g', valid_to: '2026-12-02' },
    { merchant_name: 'Maxi', name: 'Yogourt', current_price: 5, pre_price_text: '2/', post_price_text: 'ch.', valid_to: '2026-12-02' },
    { merchant_name: 'Maxi', name: 'Brocoli', current_price: 2, post_price_text: 'chacun', valid_to: '2026-12-03T04:59:59Z' },
    { merchant_name: 'Maxi', name: { x: 1 }, current_price: 2 },
  ], DETAILLANTS);
  assert.deepEqual(articles.map((a) => [a.nom, a.unite, a.texte]),
    [['Fromage', '', '/454 g'], ['Yogourt', '', '2/ ch.'], ['Brocoli', 'ch', 'chacun']]);
  assert.equal(articles[2].valideJusqua, '2026-12-02', 'fin de validité en heure de l\'est');
  assert.deepEqual(versArticles({ pas: 'un tableau' }, DETAILLANTS), []);
});

test('tropDechecs', () => {
  assert.equal(tropDechecs(0, 45), false);
  assert.equal(tropDechecs(11, 45), false);
  assert.equal(tropDechecs(12, 45), true);
  assert.equal(tropDechecs(0, 0), true);
});

test('versArticles: nom bilingue réduit au français', () => {
  const [a] = versArticles([{ merchant_name: 'Maxi', name: 'COURONNE DE BROCOLI | BROCCOLI CROWNS', current_price: 2.49, valid_to: '2026-12-02' }], DETAILLANTS);
  assert.equal(a.nom, 'COURONNE DE BROCOLI');
});
