import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normaliser } from '../menu/planner.js';

const recettes = JSON.parse(readFileSync(new URL('../menu/recipes.json', import.meta.url), 'utf8'));
const PROTEINES = ['poulet', 'boeuf', 'porc', 'poisson', 'vegetarien', 'oeufs', 'dinde'];
const UNITES = ['g', 'ml', ''];

test('chaque recette est bien formée', () => {
  const ids = new Set();
  for (const r of recettes) {
    const ou = `recette ${r.id}`;
    assert.match(r.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, ou);
    assert.ok(!ids.has(r.id), `${ou} : id en double`);
    ids.add(r.id);
    assert.ok(r.nom && r.nom.trim(), ou);
    assert.ok(r.minutes > 0 && r.minutes <= 30, `${ou} : minutes`);
    assert.equal(r.portions, 4, ou);
    assert.ok(PROTEINES.includes(r.proteine), `${ou} : protéine ${r.proteine}`);
    assert.ok(r.etapes.length >= 3 && r.etapes.length <= 6, `${ou} : étapes`);
    for (const e of r.etapes) assert.ok(e && e.trim(), ou);

    const principaux = r.ingredients.filter((i) => i.principal);
    assert.ok(principaux.length >= 1 && principaux.length <= 3, `${ou} : ${principaux.length} principaux`);
    for (const i of r.ingredients) {
      const ici = `${ou}, ingrédient ${i.nom}`;
      assert.ok(i.nom && i.nom.trim(), ici);
      assert.ok(!(i.base && i.principal), ici);
      assert.ok(UNITES.includes(i.unite), `${ici} : unité`);
      if (!i.base) assert.ok(i.quantite > 0, `${ici} : quantité`);
      if (i.principal) {
        assert.ok(Array.isArray(i.cles) && i.cles.length > 0, `${ici} : clés`);
        for (const c of i.cles) assert.ok(normaliser(c), ici);
      }
    }
    const noms = r.ingredients.map((i) => normaliser(i.nom));
    assert.equal(new Set(noms).size, noms.length, `${ou} : ingrédient en double`);
  }
});

test('la banque est assez grande et variée', () => {
  assert.ok(recettes.length >= 40, `${recettes.length} recettes`);
  const compte = (p) => recettes.filter((r) => r.proteine === p).length;
  assert.ok(compte('poulet') >= 8);
  assert.ok(compte('boeuf') >= 6);
  assert.ok(compte('porc') >= 5);
  assert.ok(compte('poisson') >= 5);
  assert.ok(compte('vegetarien') >= 8);
});

test('un même ingrédient a toujours la même unité', () => {
  const unites = new Map();
  for (const r of recettes) {
    for (const i of r.ingredients) {
      const nom = normaliser(i.nom);
      if (unites.has(nom)) assert.equal(i.unite, unites.get(nom), `${i.nom} (${r.id})`);
      else unites.set(nom, i.unite);
    }
  }
});
