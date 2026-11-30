// Numérote les fichiers de la page d'après leur contenu, pour que le
// navigateur ne mélange jamais une nouvelle page avec d'anciens fichiers en
// mémoire. À lancer après toute modification de menu/ : npm run versions
//
// planner.js ← référencé par app.js et recettes.js
// sync.js, recettes.js ← référencés par app.js
// app.js, styles.css ← référencés par index.html

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DOSSIER = new URL('../menu/', import.meta.url);
const lire = (nom) => readFileSync(new URL(nom, DOSSIER), 'utf8');
const empreinte = (texte) => createHash('sha256').update(texte).digest('hex').slice(0, 8);

/** Remplace la version de `fichier` dans `texte`; échoue si la référence est introuvable. */
function numeroter(texte, fichier, version) {
  const motif = new RegExp(`(["'](?:\\./)?${fichier.replace('.', '\\.')})(?:\\?v=[0-9a-f]+)?(["'])`);
  if (!motif.test(texte)) throw new Error(`Référence à ${fichier} introuvable`);
  return texte.replace(motif, `$1?v=${version}$2`);
}

/** Contenu attendu des fichiers qui en référencent d'autres, avec les versions à jour. */
export function fichiersNumerotes() {
  const planner = empreinte(lire('planner.js'));
  const recettes = numeroter(lire('recettes.js'), 'planner.js', planner);
  let app = numeroter(lire('app.js'), 'planner.js', planner);
  app = numeroter(app, 'sync.js', empreinte(lire('sync.js')));
  app = numeroter(app, 'recettes.js', empreinte(recettes));
  let page = numeroter(lire('index.html'), 'app.js', empreinte(app));
  page = numeroter(page, 'styles.css', empreinte(lire('styles.css')));
  return { 'recettes.js': recettes, 'app.js': app, 'index.html': page };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [nom, contenu] of Object.entries(fichiersNumerotes())) {
    if (lire(nom) === contenu) continue;
    writeFileSync(new URL(nom, DOSSIER), contenu);
    console.log(`${nom} mis à jour`);
  }
}
