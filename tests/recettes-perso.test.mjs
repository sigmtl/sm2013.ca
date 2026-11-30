import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validerRecette, assainirPerso, fusionner, creerId, cataloguer, analyserIngredient, ligneIngredient,
  analyserTexte, lienSur, marquerVedettes, PROTEINES, noter, commenter, retirerCommentaire, reunirAvis, estEcartee, NOTE_MIN_PROPOSEE,
} from '../menu/recettes.js';

const banque = JSON.parse(readFileSync(new URL('../menu/recipes.json', import.meta.url), 'utf8'));
const catalogue = cataloguer(banque);
const bonne = () => ({
  id: 'perso-pates-ail', nom: '  Pâtes à l\'ail ', minutes: 15, portions: 2, proteine: 'vegetarien',
  ingredients: [
    { nom: 'Spaghetti', quantite: 200, unite: 'g', cles: ['spaghetti'] },
    { nom: 'Ail', base: true },
  ],
  etapes: ['Cuire.', '  ', 'Mélanger.'],
  source: 'https://www.instagram.com/p/abc/',
});

test('validerRecette garde une recette correcte et la nettoie', () => {
  assert.deepEqual(validerRecette(bonne()), {
    id: 'perso-pates-ail', nom: 'Pâtes à l\'ail', minutes: 15, portions: 2, proteine: 'vegetarien',
    ingredients: [
      { nom: 'Spaghetti', quantite: 200, unite: 'g', cles: ['spaghetti'] },
      { nom: 'Ail', unite: '', base: true },
    ],
    etapes: ['Cuire.', 'Mélanger.'],
    source: 'https://www.instagram.com/p/abc/',
  });
});

test('validerRecette corrige ou refuse ce qui est invalide', () => {
  const r = validerRecette({
    ...bonne(), minutes: 'vite', portions: 0, proteine: 'licorne', source: 'javascript:alert(1)',
    ingredients: [
      { nom: 'Riz', quantite: 300, unite: 'tasse' },
      { nom: 'riz', quantite: 100, unite: 'g' },
      { nom: 'Sans quantité' },
      { nom: 'Négatif', quantite: -2, unite: 'g' },
      { nom: 'Vedette', quantite: 1, unite: '', principal: true, cles: ['  ', 'vedette'] },
      null, 'texte',
    ],
    etapes: 'pas une liste',
  });
  assert.equal(r.minutes, 30);
  assert.equal(r.portions, 4);
  assert.equal(r.proteine, 'autre');
  assert.equal(r.source, undefined);
  assert.deepEqual(r.ingredients, [
    { nom: 'Riz', quantite: 300, unite: '', cles: ['riz'] },
    { nom: 'Vedette', quantite: 1, unite: '', cles: ['vedette'], principal: true },
  ]);
  assert.deepEqual(r.etapes, []);
  for (const mauvaise of [null, 'x', {}, { ...bonne(), id: 'Pas Un Id' }, { ...bonne(), nom: '  ' }, { ...bonne(), ingredients: [] }, { ...bonne(), id: '../x' }]) {
    assert.equal(validerRecette(mauvaise), null);
  }
});

test('lienSur', () => {
  assert.equal(lienSur('https://www.tiktok.com/@a/video/1'), 'https://www.tiktok.com/@a/video/1');
  for (const v of ['javascript:alert(1)', 'data:text/html,x', 'pas un lien', '', null, `https://x.test/${'a'.repeat(400)}`]) assert.equal(lienSur(v), '');
});

test('assainirPerso : recettes valides seulement, sans doublon', () => {
  const p = assainirPerso({ recettes: [bonne(), bonne(), { id: 'x' }, null], masquees: ['a', 'a', 5, 'b'] });
  assert.equal(p.recettes.length, 1);
  assert.deepEqual(p.masquees, ['a', 'b']);
  assert.deepEqual(assainirPerso(null), { recettes: [], masquees: [], avis: {} });
  assert.deepEqual(assainirPerso({ recettes: 'x', masquees: {}, avis: [] }), { recettes: [], masquees: [], avis: {} });
});

test('fusionner : fournies, modifiées, ajoutées, masquées', () => {
  const fournies = [{ id: 'a', nom: 'A' }, { id: 'b', nom: 'B' }];
  const perso = { recettes: [{ id: 'b', nom: 'B modifiée' }, { id: 'perso-c', nom: 'C' }], masquees: ['a', 'perso-c'] };
  assert.deepEqual(fusionner(fournies, perso), [
    { id: 'a', nom: 'A', origine: 'fournie', masquee: true },
    { id: 'b', nom: 'B modifiée', origine: 'modifiee', masquee: false },
    { id: 'perso-c', nom: 'C', origine: 'ajoutee', masquee: true },
  ]);
  assert.equal(fusionner(fournies, { recettes: [], masquees: [] }).length, 2);
});

test('creerId', () => {
  assert.equal(creerId('Pâtes à l\'ail !', []), 'perso-pate-a-l-ail');
  assert.equal(creerId('Pâtes à l\'ail', ['perso-pate-a-l-ail', 'perso-pate-a-l-ail-2']), 'perso-pate-a-l-ail-3');
  assert.equal(creerId('🍝', []), 'perso-recette');
  assert.match(creerId('x'.repeat(200), []), /^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test('analyserIngredient : quantités et unités', () => {
  const cas = [
    ['600 g poitrines de poulet', { nom: 'Poitrines de poulet', quantite: 600, unite: 'g' }],
    ['* 600 g poitrines de poulet', { nom: 'Poitrines de poulet', quantite: 600, unite: 'g', principal: true }],
    ['2 poivrons', { nom: 'Poivrons', quantite: 2, unite: '' }],
    ['1,5 kg de pommes de terre', { nom: 'Pommes de terre', quantite: 1500, unite: 'g' }],
    ['250 ml lait de coco', { nom: 'Lait de coco', quantite: 250, unite: 'ml' }],
    ['1 L de bouillon de poulet', { nom: 'Bouillon de poulet', quantite: 1000, unite: 'ml' }],
    ['2 c. à soupe de miel liquide', { nom: 'Miel liquide', quantite: 30, unite: 'ml' }],
    ['1 c. à thé d\'origan séché', { nom: 'Origan séché', quantite: 5, unite: 'ml' }],
    ['1/2 tasse de quinoa', { nom: 'Quinoa', quantite: 125, unite: 'ml' }],
    ['1 1/2 tasse de farine de blé', { nom: 'Farine de blé', quantite: 375, unite: 'ml' }],
    ['½ lb de bœuf à ragoût', { nom: 'Bœuf à ragoût', quantite: 227, unite: 'g' }],
    ['- 3 gousses d\'ail frais', { nom: 'Gousses d\'ail frais', quantite: 3, unite: '' }],
    ['• 2 tbsp olive oil', { nom: 'Olive oil', quantite: 30, unite: 'ml' }],
    ['3 limes', { nom: 'Limes', quantite: 3, unite: '' }],
    ['2 gros oignons rouges', { nom: 'Gros oignons rouges', quantite: 2, unite: '' }],
  ];
  for (const [ligne, attendu] of cas) {
    const ing = analyserIngredient(ligne, catalogue);
    for (const [cle, valeur] of Object.entries(attendu)) assert.deepEqual(ing[cle], valeur, `${ligne} → ${cle}`);
    if (!attendu.principal) assert.equal(ing.principal, undefined, ligne);
    assert.ok(ing.cles.length > 0, ligne);
  }
});

test('analyserIngredient : garde-manger, vedette, catalogue, lignes vides', () => {
  assert.deepEqual(analyserIngredient('Sel et poivre', catalogue), { nom: 'Sel et poivre', unite: '', base: true });
  assert.deepEqual(analyserIngredient('huile d\'olive', catalogue), { nom: 'Huile d\'olive', unite: '', base: true });
  assert.deepEqual(analyserIngredient('* 500 g agneau haché', catalogue), { nom: 'Agneau haché', quantite: 500, unite: 'g', cles: ['agneau haché'], principal: true });
  assert.deepEqual(analyserIngredient('* Chorizo', catalogue), { nom: 'Chorizo', quantite: 1, unite: '', cles: ['chorizo'], principal: true });
  assert.deepEqual(analyserIngredient('500 g bœuf haché', catalogue).cles, ['boeuf haché'], 'clés du catalogue');
  for (const vide of ['', '   ', '-', '* ', null, undefined, '250 g']) assert.equal(analyserIngredient(vide, catalogue), null, String(vide));
});

test('ligneIngredient est relu à l\'identique par analyserIngredient', () => {
  for (const recette of banque.slice(0, 20)) {
    for (const ing of recette.ingredients) {
      const relu = analyserIngredient(ligneIngredient(ing), catalogue);
      assert.equal(relu.nom, ing.nom);
      assert.equal(Boolean(relu.base), Boolean(ing.base), ing.nom);
      if (!ing.base) {
        assert.equal(relu.quantite, ing.quantite, ing.nom);
        assert.equal(relu.unite, ing.unite, ing.nom);
        assert.equal(Boolean(relu.principal), Boolean(ing.principal), `${recette.id} ${ing.nom}`);
      }
    }
  }
  assert.equal(ligneIngredient({ nom: 'Riz', quantite: 0.5, unite: '', cles: ['riz'] }), '0,5 Riz');
});

test('analyserTexte : publication avec titres de sections', () => {
  const texte = `🍝 Pâtes crémeuses au poulet 😍
La meilleure recette de semaine! #recette #souper @chef.exemple

INGRÉDIENTS :
- 400 g de penne
- 2 poitrines de poulet
• 1 tasse de crème
Sel et poivre

Préparation
1. Cuire les pâtes.
2) Dorer le poulet 6 minutes.
Étape 3 : Ajouter la crème et servir.

https://www.instagram.com/reel/XYZ123/?igsh=abc`;
  assert.deepEqual(analyserTexte(texte), {
    nom: 'Pâtes crémeuses au poulet',
    ingredients: ['400 g de penne', '2 poitrines de poulet', '1 tasse de crème', 'Sel et poivre'],
    etapes: ['Cuire les pâtes.', 'Dorer le poulet 6 minutes.', 'Ajouter la crème et servir.'],
    source: 'https://www.instagram.com/reel/XYZ123/?igsh=abc',
  });
});

test('analyserTexte : sans titres, on devine', () => {
  const r = analyserTexte(`Tacos express
500 g de bœuf haché
8 tortillas
1 c. à soupe de chili
Faire brunir le bœuf avec le chili pendant 8 minutes.
Garnir les tortillas et servir.`);
  assert.equal(r.nom, 'Tacos express');
  assert.deepEqual(r.ingredients, ['500 g de bœuf haché', '8 tortillas', '1 c. à soupe de chili']);
  assert.deepEqual(r.etapes, ['Faire brunir le bœuf avec le chili pendant 8 minutes.', 'Garnir les tortillas et servir.']);
  assert.equal(r.source, '');
});

test('analyserTexte : textes vides ou sans recette', () => {
  assert.deepEqual(analyserTexte(''), { nom: '', ingredients: [], etapes: [], source: '' });
  assert.deepEqual(analyserTexte(null), { nom: '', ingredients: [], etapes: [], source: '' });
  const r = analyserTexte('#miam #food 😋😋\nhttps://www.tiktok.com/@x/video/123');
  assert.deepEqual(r, { nom: '', ingredients: [], etapes: [], source: 'https://www.tiktok.com/@x/video/123' });
});

test('marquerVedettes : au plus trois ingrédients connus comme vedettes', () => {
  const lignes = ['400 g de penne', '500 g de bœuf haché', '2 poivrons', '* 1 chorizo', '300 g champignons', '200 g mozzarella', 'Sel et poivre', ''];
  assert.deepEqual(marquerVedettes(lignes, catalogue), [
    '400 g de penne', '* 500 g de bœuf haché', '* 2 poivrons', '* 1 chorizo', '* 300 g champignons', '200 g mozzarella', 'Sel et poivre', '',
  ]);
});

test('PROTEINES couvre toutes les protéines de la banque', () => {
  const cles = PROTEINES.map(([c]) => c);
  for (const r of banque) assert.ok(cles.includes(r.proteine), r.proteine);
});

const vide = () => assainirPerso(null);

test('assainirPerso : avis valides seulement', () => {
  const p = assainirPerso({ avis: {
    'tacos-boeuf': { note: 4, commentaires: [{ texte: '  Très bon  ', date: '2026-11-30' }, { texte: '', date: '2026-11-30' }, 'x', { texte: 'Sans date' }] },
    'saumon-erable': { note: 9, commentaires: 'non' },
    'riz-frit-poulet': { note: 2.5 },
    'Pas Un Id': { note: 3 },
    vide: { note: 0, commentaires: [] },
    seul: { commentaires: [{ texte: 'Juste un mot', date: 'hier' }] },
  } });
  assert.deepEqual(p.avis, {
    'tacos-boeuf': { note: 4, commentaires: [{ texte: 'Très bon', date: '2026-11-30' }, { texte: 'Sans date', date: '' }] },
    seul: { note: 0, commentaires: [{ texte: 'Juste un mot', date: '' }] },
  });
  const long = assainirPerso({ avis: { a: { note: 5, commentaires: Array.from({ length: 80 }, (_, i) => ({ texte: `c${i}${'x'.repeat(900)}`, date: '2026-01-01' })) } } });
  assert.equal(long.avis.a.commentaires.length, 30);
  assert.equal(long.avis.a.commentaires[0].texte.length, 500);
});

test('noter : fixe la note, la retire si on reclique dessus, sans toucher au reste', () => {
  let p = noter(vide(), 'tacos-boeuf', 4);
  assert.deepEqual(p.avis, { 'tacos-boeuf': { note: 4, commentaires: [] } });
  p = noter(p, 'tacos-boeuf', 5);
  assert.equal(p.avis['tacos-boeuf'].note, 5);
  p = noter(p, 'tacos-boeuf', 5);
  assert.deepEqual(p.avis, {}, 'note retirée et avis vide supprimé');
  const avant = vide();
  assert.deepEqual(noter(avant, 'x', 9).avis, {}, 'note hors limites ignorée');
  assert.deepEqual(avant, vide(), 'l\'original n\'est pas modifié');
});

test('commenter et retirerCommentaire', () => {
  let p = commenter(vide(), 'tacos-boeuf', '  Doubler le fromage.  ', '2026-11-30');
  p = commenter(p, 'tacos-boeuf', 'Les enfants adorent', '2026-12-01');
  assert.deepEqual(p.avis['tacos-boeuf'], { note: 0, commentaires: [
    { texte: 'Doubler le fromage.', date: '2026-11-30' },
    { texte: 'Les enfants adorent', date: '2026-12-01' },
  ] });
  assert.equal(commenter(p, 'tacos-boeuf', '   ', '2026-12-01'), p, 'commentaire vide ignoré');
  p = noter(p, 'tacos-boeuf', 3);
  p = retirerCommentaire(p, 'tacos-boeuf', 0);
  assert.deepEqual(p.avis['tacos-boeuf'], { note: 3, commentaires: [{ texte: 'Les enfants adorent', date: '2026-12-01' }] });
  p = retirerCommentaire(p, 'tacos-boeuf', 5);
  assert.equal(p.avis['tacos-boeuf'].commentaires.length, 1, 'index inconnu ignoré');
  p = retirerCommentaire(noter(p, 'tacos-boeuf', 3), 'tacos-boeuf', 0);
  assert.deepEqual(p.avis, {});
  assert.deepEqual(retirerCommentaire(vide(), 'inconnu', 0).avis, {});
});

test('reunirAvis : la note du premier l\'emporte, les commentaires s\'additionnent sans doublon', () => {
  const a = { r1: { note: 4, commentaires: [{ texte: 'A', date: '2026-11-01' }] }, r2: { note: 0, commentaires: [{ texte: 'B', date: '2026-11-02' }] } };
  const b = { r1: { note: 2, commentaires: [{ texte: 'A', date: '2026-11-01' }, { texte: 'C', date: '2026-11-03' }] }, r2: { note: 5, commentaires: [] }, r3: { note: 1, commentaires: [] } };
  assert.deepEqual(reunirAvis(a, b), {
    r1: { note: 4, commentaires: [{ texte: 'A', date: '2026-11-01' }, { texte: 'C', date: '2026-11-03' }] },
    r2: { note: 5, commentaires: [{ texte: 'B', date: '2026-11-02' }] },
    r3: { note: 1, commentaires: [] },
  });
  assert.deepEqual(reunirAvis({}, {}), {});
});

test('estEcartee : moins de 3 étoiles, jamais une recette sans note', () => {
  assert.equal(NOTE_MIN_PROPOSEE, 3);
  let p = vide();
  assert.equal(estEcartee(p, 'tacos-boeuf'), false, 'pas de note');
  for (const [note, attendu] of [[1, true], [2, true], [3, false], [4, false], [5, false]]) {
    p = noter(vide(), 'tacos-boeuf', note);
    assert.equal(estEcartee(p, 'tacos-boeuf'), attendu, `${note} étoile(s)`);
  }
  p = commenter(vide(), 'tacos-boeuf', 'Sans note', '2026-11-30');
  assert.equal(estEcartee(p, 'tacos-boeuf'), false, 'commentaire sans note');
  assert.equal(estEcartee(p, 'inconnue'), false);
});
