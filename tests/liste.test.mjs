import test from 'node:test';
import assert from 'node:assert/strict';
import { prixComparable, choisirOffre, listeAchats, estPerime, formaterQuantite, jeudiDe } from '../menu/planner.js';

const V = '2026-12-02';

test('prixComparable', () => {
  assert.equal(prixComparable({ prix: 4.99, unite: 'lb' }).valeur.toFixed(2), '11.00');
  assert.equal(prixComparable({ prix: 4.99, unite: 'lb' }).type, 'poids');
  assert.deepEqual(prixComparable({ prix: 9.9, unite: 'kg' }), { type: 'poids', valeur: 9.9 });
  assert.equal(prixComparable({ prix: 1.49, unite: '100g' }).valeur.toFixed(2), '14.90');
  assert.deepEqual(prixComparable({ prix: 1.99, unite: 'ch' }), { type: 'unite', valeur: 1.99 });
  for (const a of [{ prix: null, unite: 'lb' }, { prix: 'abc', unite: 'kg' }, { prix: 3, unite: 'paquet' }, { prix: 0, unite: 'kg' }])
    assert.equal(prixComparable(a), null);
});

test('choisirOffre: moins cher quand comparable', () => {
  const maxi = { detaillant: 'Maxi', nom: 'Poulet', prix: 4.99, unite: 'lb' };
  const iga = { detaillant: 'IGA', nom: 'Poulet', prix: 9.9, unite: 'kg' };
  const r = choisirOffre([maxi, iga], ['Maxi', 'IGA']);
  assert.equal(r.choisie, iga);
  assert.deepEqual(r.autres, [maxi]);
  assert.equal(choisirOffre([], ['Maxi']), null);
});

test('choisirOffre: non comparable → préférence', () => {
  const maxi = { detaillant: 'Maxi', nom: 'Poulet entier', prix: 5, unite: 'ch' };
  const iga = { detaillant: 'IGA', nom: 'Poulet', prix: 4.99, unite: 'lb' };
  const r = choisirOffre([maxi, iga], ['IGA', 'Maxi']);
  assert.equal(r.choisie, iga);
  assert.deepEqual(r.autres, [maxi]);
});

test('choisirOffre: prix nul ne plante pas', () => {
  const maxi = { detaillant: 'Maxi', nom: 'Saumon', prix: null, unite: 'lb' };
  const iga = { detaillant: 'IGA', nom: 'Saumon', prix: 9.99, unite: 'lb' };
  const r = choisirOffre([maxi, iga], ['Maxi', 'IGA']);
  assert.equal(r.choisie, maxi);
  assert.deepEqual(r.autres, [iga]);
});

test('choisirOffre: une seule autre offre par détaillant, la meilleure', () => {
  const a = { detaillant: 'Maxi', nom: 'Poulet A', prix: 3, unite: 'lb' };
  const b = { detaillant: 'IGA', nom: 'Poulet B', prix: 6, unite: 'lb' };
  const c = { detaillant: 'IGA', nom: 'Poulet C', prix: 4, unite: 'lb' };
  const r = choisirOffre([b, a, c], ['Maxi', 'IGA']);
  assert.equal(r.choisie, a);
  assert.deepEqual(r.autres, [c]);
});

const poulet = { nom: 'Poitrines de poulet', quantite: 600, unite: 'g', cles: ['poitrine de poulet'], principal: true };
const recettes = [
  { id: 'a', nom: 'A', portions: 4, ingredients: [
    poulet,
    { nom: 'Brocoli', quantite: 1, unite: '', cles: ['brocoli'], principal: true },
    { nom: 'Riz', quantite: 300, unite: 'g', cles: ['riz'] },
    { nom: 'Sauce soya', quantite: 45, unite: 'ml', base: true },
  ] },
  { id: 'b', nom: 'B', portions: 4, ingredients: [
    { ...poulet, cles: ['poulet'] },
    { nom: 'Sauce soya', quantite: 30, unite: 'ml', base: true },
  ] },
];
const articles = [
  { detaillant: 'Maxi', nom: 'Poitrines de poulet désossées', prix: 4.99, unite: 'lb', valideJusqua: V },
  { detaillant: 'IGA', nom: 'Poitrines de poulet', prix: 5.99, unite: 'lb', valideJusqua: V },
  { detaillant: 'Super C', nom: 'Brocoli', prix: 1.99, unite: 'ch', valideJusqua: V },
  { detaillant: 'Maxi', nom: 'Sauce soya', prix: 2, unite: 'ch', valideJusqua: V },
];
const TOUS = ['Maxi', 'Super C', 'Walmart', 'IGA'];
const trouver = (lignes, nom) => lignes.find(l => l.nom === nom);

test('additionne et met à l\'échelle', () => {
  const l = listeAchats({ menu: ['a', 'b', null], recettes, articles, detaillantsActifs: TOUS, portions: 6 });
  const p = trouver(l.parDetaillant.find(d => d.detaillant === 'Maxi').lignes, 'Poitrines de poulet');
  assert.equal(p.quantite, 1800);
  assert.equal(p.unite, 'g');
});

test('répartit par détaillant, ailleurs, garde-manger', () => {
  const l = listeAchats({ menu: ['a', 'b'], recettes, articles, detaillantsActifs: TOUS, portions: 4 });
  assert.deepEqual(l.parDetaillant.map(d => d.detaillant), ['Maxi', 'Super C']);
  const p = l.parDetaillant[0].lignes[0];
  assert.equal(p.offre.prix, 4.99);
  assert.deepEqual(p.autres.map(a => a.detaillant), ['IGA']);
  assert.equal(p.cle, 'poitrine de poulet|g');
  assert.deepEqual(l.ailleurs.map(x => x.nom), ['Riz']);
  assert.equal(l.ailleurs[0].offre, null);
  assert.deepEqual(l.gardeManger.map(x => x.nom), ['Sauce soya']);
  assert.equal(l.gardeManger[0].offre, null);
});

test('détaillant désactivé → offre suivante ou ailleurs', () => {
  const l = listeAchats({ menu: ['a'], recettes, articles, detaillantsActifs: ['IGA', 'Walmart'], portions: 4 });
  assert.deepEqual(l.parDetaillant.map(d => d.detaillant), ['IGA']);
  assert.deepEqual(l.ailleurs.map(x => x.nom), ['Brocoli', 'Riz']);
});

test('aucun détaillant actif → tout dans ailleurs', () => {
  const l = listeAchats({ menu: ['a'], recettes, articles, detaillantsActifs: [], portions: 4 });
  assert.deepEqual(l.parDetaillant, []);
  assert.equal(l.ailleurs.length, 3);
});

test('identifiant de recette inconnu ignoré', () => {
  const l = listeAchats({ menu: ['zzz', 'b'], recettes, articles, detaillantsActifs: TOUS, portions: 4 });
  assert.equal(l.parDetaillant[0].lignes[0].quantite, 600);
});

test('estPerime', () => {
  assert.equal(estPerime({ semaine: null, articles: [] }, '2026-11-29'), true);
  assert.equal(estPerime(null, '2026-11-29'), true);
  const s = { semaine: '2026-11-26', articles };
  assert.equal(estPerime(s, '2026-12-02'), false);
  assert.equal(estPerime(s, '2026-12-03'), true);
});

test('formaterQuantite', () => {
  assert.equal(formaterQuantite(600, 'g'), '600 g');
  assert.equal(formaterQuantite(1200, 'g'), '1,2 kg');
  assert.equal(formaterQuantite(250, 'ml'), '250 ml');
  assert.equal(formaterQuantite(1500, 'ml'), '1,5 L');
  assert.equal(formaterQuantite(2.3, ''), '3');
  assert.equal(formaterQuantite(337.5, 'g'), '340 g');
});

test('jeudiDe', () => {
  assert.equal(jeudiDe(new Date('2026-11-29T15:00:00Z')), '2026-11-26');
  assert.equal(jeudiDe(new Date('2026-11-26T15:00:00Z')), '2026-11-26');
  assert.equal(jeudiDe(new Date('2026-11-25T15:00:00Z')), '2026-11-19');
  assert.equal(jeudiDe(new Date('2026-11-27T03:00:00Z')), '2026-11-26');
});

test('articlesValides ne garde que les rabais encore en vigueur', async () => {
  const { articlesValides } = await import('../menu/planner.js');
  const s = { semaine: '2026-11-26', articles: [
    { detaillant: 'Maxi', nom: 'A', valideJusqua: '2026-12-02' },
    { detaillant: 'IGA', nom: 'B', valideJusqua: '2026-12-09' },
    { detaillant: 'IGA', nom: 'C', valideJusqua: '' },
  ] };
  assert.deepEqual(articlesValides(s, '2026-12-02').map((a) => a.nom), ['A', 'B', 'C']);
  assert.deepEqual(articlesValides(s, '2026-12-03').map((a) => a.nom), ['B', 'C']);
  assert.deepEqual(articlesValides(null, '2026-12-03'), []);
  assert.deepEqual(articlesValides({ articles: 'x' }, '2026-12-03'), []);
});

test('unité inconnue : non comparable, la préférence décide', () => {
  const maxi = { detaillant: 'Maxi', nom: 'Poulet', prix: 9, unite: '' };
  const iga = { detaillant: 'IGA', nom: 'Poulet', prix: 3, unite: 'ch' };
  assert.equal(prixComparable(maxi), null);
  assert.equal(choisirOffre([maxi, iga], ['Maxi', 'IGA']).choisie, maxi);
});

test('requeteMagasin : nom du circulaire s\'il est simple, sinon nom de l\'ingrédient', async () => {
  const { requeteMagasin } = await import('../menu/planner.js');
  assert.equal(requeteMagasin('Hauts de cuisse de poulet Olymel', 'Hauts de cuisse de poulet'), 'Hauts de cuisse de poulet Olymel');
  assert.equal(requeteMagasin('COURONNE DE BROCOLI', 'Brocoli'), 'COURONNE DE BROCOLI');
  assert.equal(requeteMagasin('FROMAGE BOCCONCINI, RICOTTA OU FETA SAPUTO, 252-600 G', 'Feta'), 'Feta', 'plusieurs produits dans la même offre');
  assert.equal(requeteMagasin('BIFTECK ATTENDRI OU SANDWICH', 'Bifteck de surlonge'), 'Bifteck de surlonge');
  assert.equal(requeteMagasin('émincé de jambon ou de poitrine de dinde Selection', 'Jambon cuit'), 'Jambon cuit');
  assert.equal(requeteMagasin('Poitrines de poulet désossées sans peau fraîches de catégorie A format familial', 'Poitrines de poulet'), 'Poitrines de poulet', 'nom trop long');
  assert.equal(requeteMagasin('  ', 'Riz'), 'Riz');
  assert.equal(requeteMagasin(undefined, 'Riz'), 'Riz');
});
