import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliser, trouverOffres, pointage, nomFrancais } from '../menu/planner.js';

test('normaliser', () => {
  assert.equal(normaliser('Poitrines de Poulet désossées'), 'poitrine de poulet desossee');
  assert.equal(normaliser('Bœuf haché, mi-maigre'), 'boeuf hache mi maigre');
  assert.equal(normaliser('Riz'), 'riz');
  assert.equal(normaliser('  '), '');
  assert.equal(normaliser(undefined), '');
});

const arts = [
  { detaillant: 'Maxi', nom: 'Porc haché maigre', prix: 3.99, unite: 'lb' },
  { detaillant: 'IGA', nom: 'Côtelettes de porc', prix: 2.99, unite: 'lb' },
  { detaillant: 'Metro', nom: 'Sporck haché', prix: 1, unite: 'ch' },
  { detaillant: 'Provigo', nom: 'PORC HACHÉ', prix: 4.49, unite: 'lb' },
];

test('trouverOffres: mots entiers, détaillants actifs', () => {
  const ing = { nom: 'Porc haché', cles: ['porc haché'] };
  assert.deepEqual(trouverOffres(ing, arts, ['Maxi', 'IGA', 'Metro']).map(a => a.detaillant), ['Maxi']);
  assert.deepEqual(trouverOffres({ nom: 'Sel' }, arts, ['Maxi']), []);
  assert.deepEqual(trouverOffres({ nom: 'x', cles: ['  '] }, arts, ['Maxi']), []);
});

test('pointage compte les ingrédients principaux en rabais', () => {
  const recette = { ingredients: [
    { nom: 'Porc haché', cles: ['porc haché'], principal: true },
    { nom: 'Côtelettes', cles: ['cotelette de porc'], principal: true },
    { nom: 'Brocoli', cles: ['brocoli'], principal: true },
    { nom: 'Truc', cles: ['sporck'] },
  ] };
  assert.equal(pointage(recette, arts, ['Maxi', 'IGA', 'Metro']), 2);
  assert.equal(pointage(recette, arts, []), 0);
});

test('trouverOffres écarte les produits qui ne sont pas l\'ingrédient', () => {
  const D = ['Maxi'];
  const a = (nom) => ({ detaillant: 'Maxi', nom, prix: 2, unite: 'ch' });
  const faux = {
    oeuf: ['Chocolat Cadbury Oeufs à la crème', 'Oeufs de Pâques Kinder', 'Nouilles aux oeufs'],
    jambon: ['Chips saveur jambon'],
    saumon: ['Nourriture pour chats au saumon'],
    thon: ['Whiskas thon pour chat'],
    poivron: ['Houmous poivron rouge'],
    cheddar: ['Craquelins Goldfish cheddar', 'Croustilles Ruffles cheddar et crème sure'],
    'pomme de terre': ['Croustilles de pommes de terre', 'FRITES, GALETTES DE POMMES DE TERRE OU RONDELLES D\'OIGNON'],
    poulet: ['Bouillon de poulet', 'Soupe poulet et nouilles'],
    mozzarella: ['BOUCHÉES AU FROMAGE MOZZARELLA PC, 454 G'],
    naan: ['BOUCHÉES NAAN PC, 200 G OU TOFU FONTAINE SANTÉ, 400 G'],
    oignon: ['FRITES, GALETTES DE POMMES DE TERRE OU RONDELLES D\'OIGNON'],
  };
  for (const [cle, noms] of Object.entries(faux)) {
    for (const nom of noms) assert.deepEqual(trouverOffres({ cles: [cle] }, [a(nom)], D), [], `${cle} ≠ ${nom}`);
  }
  const vrais = { oeuf: 'Gros œufs blancs', jambon: 'Jambon cuit tranché', cheddar: 'Fromage cheddar fort', 'sauce tomate': 'Sauce tomate Hunt\'s', 'nouille aux oeufs': 'Nouilles aux oeufs' };
  for (const [cle, nom] of Object.entries(vrais)) assert.equal(trouverOffres({ cles: [cle] }, [a(nom)], D).length, 1, `${cle} = ${nom}`);
});

test('nomFrancais ne garde que la partie française d\'un nom bilingue', () => {
  assert.equal(nomFrancais('COURONNE DE BROCOLI | BROCCOLI CROWNS'), 'COURONNE DE BROCOLI');
  assert.equal(nomFrancais('oeufs blancs Selection | Selection white eggs'), 'oeufs blancs Selection');
  assert.equal(nomFrancais('Porc haché'), 'Porc haché');
  assert.equal(nomFrancais(' | Cheese'), '| Cheese');
  assert.equal(nomFrancais(undefined), '');
});
