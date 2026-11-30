import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fichiersNumerotes } from '../scripts/versions.mjs';

test('les fichiers de la page portent la version de leur contenu', () => {
  for (const [nom, attendu] of Object.entries(fichiersNumerotes())) {
    const reel = readFileSync(new URL(`../menu/${nom}`, import.meta.url), 'utf8');
    assert.ok(reel === attendu, `${nom} n'est pas à jour : lancez « npm run versions »`);
  }
});

test('index.html et app.js référencent des fichiers numérotés', () => {
  const page = readFileSync(new URL('../menu/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../menu/app.js', import.meta.url), 'utf8');
  assert.match(page, /href="styles\.css\?v=[0-9a-f]{8}"/);
  assert.match(page, /src="app\.js\?v=[0-9a-f]{8}"/);
  assert.match(app, /from '\.\/planner\.js\?v=[0-9a-f]{8}'/);
  assert.match(app, /from '\.\/sync\.js\?v=[0-9a-f]{8}'/);
  assert.match(app, /from '\.\/recettes\.js\?v=[0-9a-f]{8}'/);
  const recettes = readFileSync(new URL('../menu/recettes.js', import.meta.url), 'utf8');
  assert.match(recettes, /from '\.\/planner\.js\?v=[0-9a-f]{8}'/);
});
