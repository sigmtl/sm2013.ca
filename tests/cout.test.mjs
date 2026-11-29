import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coutParPortion, filtrerRecettes, alimentsDe, normaliser } from '../menu/planner.js';

const lire = (f) => JSON.parse(readFileSync(new URL(`../menu/${f}`, import.meta.url), 'utf8'));
const D = ['Maxi', 'IGA'];
const recette = { id: 'r', portions: 4, ingredients: [
  { nom: 'Poitrines de poulet', quantite: 600, unite: 'g', cles: ['poitrine de poulet'], principal: true },
  { nom: 'Brocoli', quantite: 2, unite: '', cles: ['brocoli'], principal: true },
  { nom: 'Sauce tomate', quantite: 500, unite: 'ml', cles: ['sauce tomate'] },
  { nom: 'Ail', unite: '', base: true },
  { nom: 'Sel et poivre', unite: '', base: true },
] };
const prix = { 'Poitrines de poulet': 15, Brocoli: 3, 'Sauce tomate': 4 };
const proche = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('coutParPortion: prix courants, 0,20 $ par article de garde-manger', () => {
  // 0,6 kg × 15 + 2 × 3 + 0,5 L × 4 + 2 × 0,20 = 17,40 $ pour 4 portions
  proche(coutParPortion(recette, prix, [], D), 17.4 / 4);
});

test('coutParPortion: un rabais au poids moins cher remplace le prix courant', () => {
  const articles = [
    { detaillant: 'Maxi', nom: 'Poitrines de poulet', prix: 4.99, unite: 'lb' }, // 11,00 $/kg
    { detaillant: 'IGA', nom: 'Poitrines de poulet', prix: 20, unite: 'kg' }, // plus cher : ignoré
    { detaillant: 'Maxi', nom: 'Brocoli', prix: 0.5, unite: '' }, // format inconnu : ignoré
    { detaillant: 'Maxi', nom: 'Sauce tomate', prix: 1, unite: 'kg' }, // rabais au poids, ingrédient en ml : ignoré
    { detaillant: 'Walmart', nom: 'Poitrines de poulet', prix: 1, unite: 'kg' }, // magasin inactif
  ];
  proche(coutParPortion(recette, prix, articles, D), (0.6 * 4.99 * 2.20462 + 6 + 2 + 0.4) / 4);
});

test('coutParPortion: rabais à l\'unité pour un ingrédient compté', () => {
  const articles = [{ detaillant: 'Maxi', nom: 'Brocoli', prix: 1.99, unite: 'ch' }];
  proche(coutParPortion(recette, prix, articles, D), (9 + 2 * 1.99 + 2 + 0.4) / 4);
});

test('coutParPortion: prix inconnu ou table absente → null', () => {
  assert.equal(coutParPortion(recette, { Brocoli: 3 }, [], D), null);
  assert.equal(coutParPortion(recette, null, [], D), null);
  assert.equal(coutParPortion(recette, { ...prix, Brocoli: 'cher' }, [], D), null);
});

test('filtrerRecettes écarte les recettes qui contiennent un aliment à éviter', () => {
  const recettes = [
    recette,
    { id: 's', ingredients: [{ nom: 'Filets de saumon', quantite: 600, unite: 'g' }, { nom: 'Ail', base: true }] },
  ];
  assert.deepEqual(filtrerRecettes(recettes, []).map((r) => r.id), ['r', 's']);
  assert.deepEqual(filtrerRecettes(recettes, [normaliser('Brocoli')]).map((r) => r.id), ['s']);
  assert.deepEqual(filtrerRecettes(recettes, [normaliser('Filets de saumon'), 'inconnu']).map((r) => r.id), ['r']);
  assert.deepEqual(filtrerRecettes(recettes, [normaliser('Ail')]).map((r) => r.id), []);
});

test('alimentsDe liste les ingrédients hors garde-manger, sans doublon, triés', () => {
  const recettes = [recette, { id: 's', ingredients: [{ nom: 'Brocoli', quantite: 1, unite: '' }, { nom: 'Épinards', quantite: 150, unite: 'g' }] }];
  assert.deepEqual(alimentsDe(recettes), [
    { cle: 'brocoli', nom: 'Brocoli' },
    { cle: 'epinard', nom: 'Épinards' },
    { cle: 'poitrine de poulet', nom: 'Poitrines de poulet' },
    { cle: 'sauce tomate', nom: 'Sauce tomate' },
  ]);
});

test('chaque ingrédient de la banque a un prix courant, et chaque recette un coût plausible', () => {
  const recettes = lire('recipes.json');
  const table = lire('prix.json');
  for (const r of recettes) {
    const cout = coutParPortion(r, table, [], D);
    assert.ok(cout !== null, `prix manquant dans ${r.id}`);
    assert.ok(cout > 0.75 && cout < 9, `${r.id} : ${cout.toFixed(2)} $/portion`);
  }
  const noms = new Set(recettes.flatMap((r) => r.ingredients.filter((i) => !i.base).map((i) => i.nom)));
  for (const nom of Object.keys(table)) assert.ok(noms.has(nom), `prix inutilisé : ${nom}`);
});
