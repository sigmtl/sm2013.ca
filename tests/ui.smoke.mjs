// Vérification de la page dans un vrai navigateur (hors « npm test »).
// Usage : node tests/ui.smoke.mjs [dossier-de-captures]
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Playwright est installé globalement : on le charge par require, qui suit NODE_PATH.
const { chromium } = createRequire(import.meta.url)('playwright');

const RACINE = fileURLToPath(new URL('..', import.meta.url));
const PORT = 8123;
const URL_PAGE = `http://127.0.0.1:${PORT}/menu/`;
const captures = process.argv[2];

const serveur = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: RACINE, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const navigateur = await chromium.launch();

async function ouvrir({ avant, schema = 'light' } = {}) {
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, colorScheme: schema });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) erreurs.push(m.text()); });
  if (avant) await avant(page, contexte);
  await page.goto(URL_PAGE);
  await page.waitForSelector('[data-jour]');
  return { page, contexte, erreurs };
}
const noms = (page) => page.locator('[data-jour] .repas-nom').allTextContents();

try {
  // 1. Premier affichage, sans spéciaux (fichier vide, comme avant la première récupération)
  {
    const vide = JSON.stringify({ semaine: null, genere: null, articles: [] });
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.route('**/data/specials.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: vide })),
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 repas');
    assert.equal(await page.locator('[data-jour] .cout').count(), 7, 'coût estimé sur chaque repas');
    assert.match(await page.locator('[data-jour="0"] .cout').innerText(), /^environ \d+,\d{2} \$\/portion$/);
    assert.match(await page.locator('#total').innerText(), /environ \d+ \$ pour 4 portions/);
    assert.ok(await page.locator('#bandeau').isVisible(), 'bandeau visible sans spéciaux');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'pas de défilement horizontal');

    // Ajout manuel d'un spécial
    await page.click('#ouvrir-reglages');
    await page.selectOption('#form-manuel [name=detaillant]', 'Maxi');
    await page.fill('#form-manuel [name=nom]', 'Poitrines de poulet');
    await page.fill('#form-manuel [name=prix]', '4,99');
    await page.selectOption('#form-manuel [name=unite]', 'lb');
    await page.click('#form-manuel button[type=submit]');
    await page.click('#fermer-reglages');
    const maxi = page.locator('section.magasin[data-detaillant="Maxi"]');
    assert.equal(await maxi.count(), 1, 'section Maxi après ajout manuel');
    assert.match(await maxi.innerText(), /4,99 \$\/lb/);
    assert.ok(await page.locator('#bandeau').isHidden(), 'bandeau masqué avec un spécial manuel');

    // Changer : un seul jour change
    const avant = await noms(page);
    await page.locator('[data-jour="0"] button.changer').click();
    const apres = await noms(page);
    assert.notEqual(apres[0], avant[0], 'le jour 1 change');
    assert.deepEqual(apres.slice(1), avant.slice(1), 'les autres jours ne changent pas');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'changer-0', 'le focus reste sur « Changer »');
    assert.match(await page.locator('#annonce').innerText(), /^Jeu : /, 'changement annoncé');

    // Verrou + reproposer
    await page.locator('[data-jour="2"] button.verrou').click();
    assert.equal(await page.locator('[data-jour="2"] button.verrou').getAttribute('aria-pressed'), 'true');
    await page.click('#reproposer');
    const repropose = await noms(page);
    assert.equal(repropose[2], apres[2], 'le jour verrouillé est conservé');
    assert.equal(new Set(repropose).size, 7, 'pas de doublon');

    // Portions : 4 → 8 double les quantités
    const ligne = page.locator('.ligne[data-quantite]').first();
    const cle = await ligne.getAttribute('data-cle');
    const q4 = Number(await ligne.getAttribute('data-quantite'));
    for (let i = 0; i < 4; i += 1) await page.click('#portions-plus');
    assert.equal(await page.locator('#portions-valeur').innerText(), '8');
    const q8 = Number(await page.locator(`.ligne[data-cle="${cle}"]`).getAttribute('data-quantite'));
    assert.ok(Math.abs(q8 - 2 * q4) < 1e-6, `quantité doublée (${q4} → ${q8})`);
    for (let i = 0; i < 4; i += 1) await page.click('#portions-plus');
    assert.equal(await page.locator('#portions-valeur').innerText(), '12');
    assert.ok(await page.locator('#portions-plus').isDisabled(), 'portions bornées à 12');

    // Case cochée + détail d'un repas
    await page.locator('.ligne input[type=checkbox]').first().check();
    await page.locator('[data-jour="1"] .repas-nom').click();
    assert.ok(await page.locator('[data-jour="1"] .details').isVisible(), 'détails dépliés');
    await page.locator('[data-jour="1"] .repas-nom').click();

    // Bouton « Voir la recette » : ingrédients et étapes de préparation
    const voir = page.locator('[data-jour="3"] button.recette');
    assert.equal((await voir.innerText()).trim(), 'Voir la recette');
    await voir.click();
    const details = page.locator('[data-jour="3"] .details');
    assert.ok(await details.isVisible(), 'recette dépliée par le bouton');
    assert.match(await details.innerText(), /Préparation/);
    assert.ok((await details.locator('ol li').count()) >= 3, 'étapes de préparation affichées');
    assert.equal((await page.locator('[data-jour="3"] button.recette').innerText()).trim(), 'Masquer la recette');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'recette-3', 'le focus reste sur le bouton');
    assert.equal(await page.locator('.details').count(), 1, 'une seule recette ouverte à la fois');

    // Rechargement : même état
    const avantRechargement = await noms(page);
    await page.reload();
    await page.waitForSelector('[data-jour]');
    assert.deepEqual(await noms(page), avantRechargement, 'menu conservé après rechargement');
    assert.equal(await page.locator('#portions-valeur').innerText(), '12');
    assert.ok(await page.locator('.ligne input[type=checkbox]').first().isChecked(), 'case conservée');
    assert.equal(await page.locator('[data-jour="2"] button.verrou').getAttribute('aria-pressed'), 'true');

    // Désactiver Maxi : sa section disparaît
    await page.click('#ouvrir-reglages');
    await page.locator('#liste-detaillants input[data-detaillant="Maxi"]').uncheck();
    await page.click('#fermer-reglages');
    assert.equal(await page.locator('section.magasin[data-detaillant="Maxi"]').count(), 0, 'Maxi désactivé');

    if (captures) await page.screenshot({ path: `${captures}/clair.png`, fullPage: true });
    assert.deepEqual(erreurs, [], 'aucune erreur console');
    await contexte.close();
  }

  // 2. État sauvegardé corrompu
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.addInitScript(() => localStorage.setItem('menu-semaine-v1', '{oops')),
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 repas malgré un état corrompu');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 3. État sauvegardé de mauvaise forme et recette disparue
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.addInitScript(() => localStorage.setItem('menu-semaine-v1', JSON.stringify({
        portions: 'beaucoup', detaillants: 'x', semaine: '2000-01-06', menu: ['recette-disparue', 42], verrous: null, coches: {},
      }))),
    });
    assert.equal(await page.locator('[data-jour]').count(), 7);
    assert.equal(new Set(await noms(page)).size, 7);
    assert.equal(await page.locator('#portions-valeur').innerText(), '4');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 4. specials.json introuvable
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.route('**/data/specials.json', (route) => route.fulfill({ status: 404, body: 'absent' })),
      schema: 'dark',
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 repas sans fichier de spéciaux');
    assert.ok(await page.locator('#bandeau').isVisible());
    if (captures) await page.screenshot({ path: `${captures}/sombre.png`, fullPage: true });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 5. localStorage inaccessible
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new Error('bloqué'); } });
      }),
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 repas sans localStorage');
    await page.locator('[data-jour="0"] button.changer').click();
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 6. Avec de vrais spéciaux : sections par détaillant, meilleur prix, « aussi chez »
  {
    const jeudi = await (await import('../menu/planner.js')).jeudiDe();
    const fin = await (await import('../menu/planner.js')).ajouterJours(jeudi, 6);
    const speciaux = { semaine: jeudi, genere: 'test', articles: [
      { detaillant: 'Maxi', nom: 'Poitrines de poulet désossées', prix: 4.99, unite: 'lb', texte: '/lb', valideJusqua: fin },
      { detaillant: 'IGA', nom: 'Poitrines de poulet', prix: 9.9, unite: 'kg', texte: '/kg', valideJusqua: fin },
      { detaillant: 'Super C', nom: 'Brocoli', prix: 1.99, unite: 'ch', texte: 'ch.', valideJusqua: fin },
      { detaillant: 'Maxi', nom: 'Brocoli de la semaine passée', prix: 0.5, unite: 'ch', texte: 'ch.', valideJusqua: '2020-01-01' },
      { detaillant: 'Maxi', nom: 'Croustilles Ruffles cheddar', prix: 2.5, unite: 'ch', texte: 'ch.', valideJusqua: fin },
      { detaillant: 'Walmart', nom: '<img src=x onerror=alert(1)> Bœuf haché', prix: null, unite: 'ch', texte: '2 pour 10 $', valideJusqua: fin },
    ] };
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.route('**/data/specials.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(speciaux) })),
    });
    assert.ok(await page.locator('#bandeau').isHidden(), 'pas de bandeau avec des spéciaux valides');
    const iga = page.locator('section.magasin[data-detaillant="IGA"]');
    assert.match(await iga.innerText(), /Poitrines de poulet/, 'poulet chez IGA (moins cher au kilo)');
    assert.match(await iga.innerText(), /aussi en spécial chez Maxi/);
    assert.match(await page.locator('section.magasin[data-detaillant="Walmart"]').innerText(), /2 pour 10 \$/);
    assert.equal(await page.locator('section.magasin[data-detaillant="Maxi"]').count(), 0, 'ni rabais expiré ni croustilles');
    assert.equal(await page.locator('section.magasin img').count(), 0, 'les noms d\'articles ne sont pas interprétés comme du HTML');
    assert.ok((await page.locator('.rabais').count()) > 0, 'pastilles de rabais');
    if (captures) await page.screenshot({ path: `${captures}/speciaux.png`, fullPage: true });
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 7. Aliments à éviter
  {
    const { readFileSync } = await import('node:fs');
    const banque = JSON.parse(readFileSync(new URL('../menu/recipes.json', import.meta.url), 'utf8'));
    const contient = (nomRecette, ingredient) => banque.find((r) => r.nom === nomRecette).ingredients.some((i) => i.nom === ingredient);
    const { page, contexte, erreurs } = await ouvrir();
    const avant = await noms(page);
    await page.click('#ouvrir-reglages');
    await page.locator('#liste-evites input[data-aliment="riz"]').check();
    await page.locator('#liste-evites input[data-aliment="poitrine de poulet"]').check();
    assert.match(await page.locator('#evites-etat').innerText(), /^\d+ recettes sur 44 encore proposées\.$/);
    await page.click('#fermer-reglages');
    const apres = await noms(page);
    assert.equal(new Set(apres).size, 7);
    for (const nom of apres) {
      assert.ok(!contient(nom, 'Riz') && !contient(nom, 'Poitrines de poulet'), `${nom} contient un aliment évité`);
    }
    avant.forEach((nom, i) => {
      if (!contient(nom, 'Riz') && !contient(nom, 'Poitrines de poulet')) assert.equal(apres[i], nom, 'les repas permis restent en place');
    });
    for (let i = 0; i < 12; i += 1) await page.locator('[data-jour="0"] button.changer').click();
    await page.click('#reproposer');
    for (const nom of await noms(page)) assert.ok(!contient(nom, 'Riz') && !contient(nom, 'Poitrines de poulet'), `${nom} après changements`);
    await page.reload();
    await page.waitForSelector('[data-jour]');
    await page.click('#ouvrir-reglages');
    assert.ok(await page.locator('#liste-evites input[data-aliment="riz"]').isChecked(), 'choix conservé');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 8. Presque tout est évité : moins de 7 recettes possibles, et prix.json absent
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: async (p) => {
        await p.route('**/prix.json', (route) => route.fulfill({ status: 404, body: 'absent' }));
        await p.addInitScript(() => localStorage.setItem('menu-semaine-v1', JSON.stringify({
          evites: ['riz', 'spaghetti', 'penne', 'macaroni', 'tortilla', 'pomme de terre', 'oeuf', 'patate douce', 'couscous', 'pain naan', 'gnocchi', 'nouille aux oeuf', 'tortellini au fromage'],
        })));
      },
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 lignes même avec peu de recettes');
    assert.ok((await noms(page)).includes('—'), 'jours sans recette affichés comme vides');
    assert.equal(await page.locator('.cout').count(), 0, 'pas de coût sans prix courants');
    assert.equal(await page.locator('#total').innerText(), '');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  console.log('Interface : toutes les vérifications passent.');
} finally {
  await navigateur.close();
  serveur.kill();
}
