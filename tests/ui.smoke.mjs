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

async function ouvrir({ avant, schema = 'light', adresse = URL_PAGE } = {}) {
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, colorScheme: schema });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) erreurs.push(m.text()); });
  // Par défaut, aucun spécial : les scénarios ne dépendent pas des circulaires de la semaine.
  // Un scénario qui veut des spéciaux pose sa propre route dans `avant` (la dernière posée l'emporte).
  await page.route('**/data/specials.json', (route) => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify({ semaine: null, genere: null, articles: [] }),
  }));
  if (avant) await avant(page, contexte);
  await page.goto(adresse);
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

    // Article coché chez Walmart : un lien ouvre la recherche de cet article sur walmart.ca
    const ligneWalmart = page.locator('section.magasin[data-detaillant="Walmart"] .ligne').first();
    const lienWalmart = ligneWalmart.locator('a.commander');
    assert.ok(await lienWalmart.isHidden(), 'pas de lien tant que l\'article n\'est pas coché');
    await ligneWalmart.locator('input[type=checkbox]').check();
    assert.ok(await lienWalmart.isVisible(), 'lien visible une fois l\'article coché');
    assert.equal(await lienWalmart.getAttribute('href'), `https://www.walmart.ca/fr/search?q=${encodeURIComponent('<img src=x onerror=alert(1)> Bœuf haché')}`);
    assert.equal(await lienWalmart.getAttribute('target'), '_blank');
    assert.equal(await lienWalmart.getAttribute('rel'), 'noopener noreferrer');
    assert.match(await lienWalmart.innerText(), /walmart\.ca/i);
    await ligneWalmart.locator('input[type=checkbox]').uncheck();
    assert.ok(await lienWalmart.isHidden(), 'lien masqué quand on décoche');
    await ligneWalmart.locator('input[type=checkbox]').check();
    // Les autres magasins ont leur propre lien, vers leur propre site
    const lienDe = async (detaillant) => {
      const ligne = page.locator(`section.magasin[data-detaillant="${detaillant}"] .ligne`).first();
      await ligne.locator('input[type=checkbox]').check();
      const lien = ligne.locator('a.commander');
      assert.ok(await lien.isVisible(), `${detaillant} : lien une fois coché`);
      assert.equal(await lien.getAttribute('rel'), 'noopener noreferrer');
      return { href: await lien.getAttribute('href'), texte: (await lien.innerText()).trim() };
    };
    assert.deepEqual(await lienDe('IGA'), { href: `https://voila.ca/search?q=${encodeURIComponent('Poitrines de poulet')}`, texte: 'Commander sur voila.ca (IGA)' });
    assert.deepEqual(await lienDe('Super C'), { href: 'https://www.superc.ca/recherche?filter=Brocoli', texte: 'Commander sur superc.ca' });

    // Articles pas en spécial et garde-manger : lien vers le premier de mes magasins, avec le nom de l'ingrédient
    const groupes = page.locator('section.groupe');
    assert.equal(await groupes.count(), 2, 'sections « pas en spécial » et « garde-manger »');
    const verifierGroupes = async (debut, site) => {
      for (let g = 0; g < 2; g += 1) {
        const ligne = groupes.nth(g).locator('.ligne').first();
        const nom = (await ligne.locator('.quoi').innerText()).trim();
        const lien = ligne.locator('a.commander');
        await ligne.locator('input[type=checkbox]').check();
        assert.ok(await lien.isVisible(), `${nom} : lien une fois coché`);
        assert.equal(await lien.getAttribute('href'), `${debut}${encodeURIComponent(nom)}`);
        assert.equal((await lien.innerText()).trim(), `Commander sur ${site}`);
        assert.equal(await lien.getAttribute('rel'), 'noopener noreferrer');
      }
      assert.equal(await page.locator('section.groupe .ligne a.commander').count(), await page.locator('section.groupe .ligne').count(), 'chaque article hors spécial a son lien');
    };
    const basculer = async (detaillant, actif) => {
      await page.click('#ouvrir-reglages');
      await page.locator(`#liste-detaillants input[data-detaillant="${detaillant}"]`).setChecked(actif);
      await page.click('#fermer-reglages');
    };
    const premiereLigneHorsSpecial = groupes.first().locator('.ligne').first();
    assert.ok(await premiereLigneHorsSpecial.locator('a.commander').isHidden(), 'pas de lien avant de cocher');
    await verifierGroupes('https://www.maxi.ca/fr/search?search-bar=', 'maxi.ca');

    // Maxi désactivé : les articles hors spécial passent au magasin suivant; tous désactivés : plus aucun lien
    await basculer('Maxi', false);
    await verifierGroupes('https://www.superc.ca/recherche?filter=', 'superc.ca');
    await basculer('Super C', false);
    await verifierGroupes('https://www.walmart.ca/fr/search?q=', 'walmart.ca');
    await basculer('Walmart', false);
    await verifierGroupes('https://voila.ca/search?q=', 'voila.ca (IGA)');
    await basculer('IGA', false);
    assert.equal(await page.locator('a.commander').count(), 0, 'aucun lien sans magasin');
    for (const d of ['Maxi', 'Super C', 'Walmart', 'IGA']) await basculer(d, true);
    // Après rechargement, l'article est toujours coché et le lien toujours là
    await page.reload();
    await page.waitForSelector('[data-jour]');
    assert.ok(await page.locator('section.magasin[data-detaillant="Walmart"] .ligne a.commander').first().isVisible());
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
    assert.match(await page.locator('#evites-etat').innerText(), /^\d+ recettes sur 85 encore proposées\.$/);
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
    // On évite tous les aliments sauf ceux des trois premières recettes : il en reste moins de 7.
    const { readFileSync } = await import('node:fs');
    const { alimentsDe, filtrerRecettes, normaliser } = await import('../menu/planner.js');
    const banque = JSON.parse(readFileSync(new URL('../menu/recipes.json', import.meta.url), 'utf8'));
    const gardes = new Set(banque.slice(0, 3).flatMap((r) => r.ingredients.map((i) => normaliser(i.nom))));
    const evites = alimentsDe(banque).map((a) => a.cle).filter((cle) => !gardes.has(cle));
    const restantes = filtrerRecettes(banque, evites).length;
    assert.ok(restantes >= 3 && restantes < 7, `${restantes} recettes restantes pour ce scénario`);
    const { page, contexte, erreurs } = await ouvrir({
      avant: async (p) => {
        await p.route('**/prix.json', (route) => route.fulfill({ status: 404, body: 'absent' }));
        await p.addInitScript((liste) => localStorage.setItem('menu-semaine-v1', JSON.stringify({ evites: liste })), evites);
      },
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 lignes même avec peu de recettes');
    assert.ok((await noms(page)).includes('—'), 'jours sans recette affichés comme vides');
    assert.equal(await page.locator('.cout').count(), 0, 'pas de coût sans prix courants');
    assert.equal(await page.locator('#total').innerText(), '');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 9. Synchronisation entre deux appareils, avec une fausse base Firebase en mémoire
  {
    const base = { valeur: null };
    const brancherBase = async (page, contexte) => {
      await contexte.route('**/menu/sync.json', (route) => route.fulfill({ json: { url: 'https://fausse-base.test' } }));
      await contexte.route('https://fausse-base.test/**', (route) => {
        const requete = route.request();
        // Autre origine que la page : il faut les en-têtes CORS, comme Firebase les envoie.
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, PUT, PATCH', 'access-control-allow-headers': 'content-type, cache-control' };
        if (requete.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
        assert.match(requete.url(), /^https:\/\/fausse-base\.test\/foyers\/[a-z2-9]{24}\.json$/);
        if (requete.method() === 'PATCH') {
          base.valeur = { ...base.valeur, ...JSON.parse(requete.postData()) };
          return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(base.valeur) });
        }
        if ((requete.headers().accept ?? '').includes('text/event-stream')) {
          // Le flux se referme aussitôt : le navigateur se reconnecte et reçoit la valeur du moment.
          return route.fulfill({ status: 200, headers: cors, contentType: 'text/event-stream', body: `retry: 300\nevent: put\ndata: ${JSON.stringify({ path: '/', data: base.valeur })}\n\n` });
        }
        // Comme Firebase : un foyer vide répond « null ».
        return route.fulfill({ headers: cors, contentType: 'application/json', body: JSON.stringify(base.valeur) });
      });
    };
    const etatDistant = () => (base.valeur ? JSON.parse(base.valeur.etat) : null);
    const jusqua = async (condition, quoi) => {
      for (let i = 0; i < 100; i += 1) {
        if (await condition()) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.fail(`délai dépassé : ${quoi}`);
    };

    // Appareil A crée le foyer
    const A = await ouvrir({ avant: brancherBase });
    await A.page.click('#ouvrir-reglages');
    assert.ok(await A.page.locator('#section-sync').isVisible(), 'section de synchronisation visible quand la base est configurée');
    await A.page.click('#sync-creer');
    await A.page.waitForSelector('#sync-en-foyer:not([hidden])');
    const codeAffiche = await A.page.locator('#sync-code').innerText();
    assert.match(codeAffiche, /^([a-z2-9]{4}-){5}[a-z2-9]{4}$/);
    await jusqua(() => base.valeur !== null, 'premier envoi de A');
    await A.page.locator('#liste-evites input[data-aliment="riz"]').check();
    await A.page.click('#fermer-reglages');
    await A.page.click('#portions-plus');
    await A.page.click('#portions-plus');
    await A.page.locator('[data-jour="4"] button.verrou').click();
    const jeudiParDefaut = (await noms(A.page))[0];
    await A.page.locator('[data-jour="0"] button.changer').click();
    const menuA = await noms(A.page);
    assert.notEqual(menuA[0], jeudiParDefaut);
    await jusqua(() => etatDistant()?.portions === 6 && etatDistant()?.verrous[4] === true && etatDistant()?.menu[0] !== undefined
      && JSON.stringify(etatDistant().exclus[0]) !== '[]', 'changements de A envoyés');

    // Appareil B rejoint avec le code : il reçoit tout
    const B = await ouvrir({ avant: brancherBase });
    assert.notDeepEqual(await noms(B.page), menuA, 'B part d\'un menu différent de celui de A');
    await B.page.click('#ouvrir-reglages');
    await B.page.fill('#sync-form [name=code]', 'pas un code');
    await B.page.click('#sync-form button[type=submit]');
    assert.match(await B.page.locator('#sync-message').innerText(), /pas valide/);
    await B.page.fill('#sync-form [name=code]', codeAffiche.toUpperCase());
    await B.page.click('#sync-form button[type=submit]');
    await B.page.waitForSelector('#sync-en-foyer:not([hidden])');
    assert.ok(await B.page.locator('#liste-evites input[data-aliment="riz"]').isChecked(), 'B reçoit les aliments à éviter');
    await B.page.click('#fermer-reglages');
    assert.equal(await B.page.locator('#portions-valeur').innerText(), '6', 'B reçoit les portions');
    assert.deepEqual(await noms(B.page), menuA, 'B reçoit le menu');
    assert.equal(await B.page.locator('[data-jour="4"] button.verrou').getAttribute('aria-pressed'), 'true');

    // B change un repas et coche un achat : A le voit sans recharger
    await B.page.locator('[data-jour="0"] button.changer').click();
    await B.page.locator('.ligne input[type=checkbox]').first().check();
    const menuB = await noms(B.page);
    assert.notEqual(menuB[0], menuA[0]);
    await jusqua(async () => (await noms(A.page))[0] === menuB[0], 'A reçoit le changement de B');
    assert.deepEqual(await noms(A.page), menuB);
    await jusqua(() => A.page.locator('.ligne input[type=checkbox]').first().isChecked(), 'A reçoit la case cochée');

    // B ajoute une recette : A la reçoit dans son livre, sans recharger
    await B.page.click('#ouvrir-livre');
    await B.page.click('#nouvelle-recette');
    await B.page.fill('#editeur [name=nom]', 'Recette partagée du foyer');
    await B.page.fill('#editeur [name=ingredients]', '* 500 g agneau haché\n2 pitas\nSel et poivre');
    await B.page.click('#editeur button[type=submit]');
    await B.page.click('#fermer-livre');
    await jusqua(() => typeof base.valeur.recettes === 'string' && base.valeur.recettes.includes('Recette partagée du foyer'), 'recette de B envoyée');
    assert.ok(base.valeur.etat, 'l\'envoi des recettes ne supprime pas l\'état du foyer');
    await A.page.click('#ouvrir-livre');
    await jusqua(async () => (await A.page.locator('#liste-recettes [data-recette="perso-recette-partagee-du-foyer"]').count()) === 1, 'A reçoit la recette de B');
    await A.page.click('#fermer-livre');

    // Rien ne tourne en boucle : la base ne reçoit plus d'écriture une fois stable
    const stable = JSON.stringify(base.valeur);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(JSON.stringify(base.valeur), stable, 'aucun envoi sans changement');

    // Rechargement de A : toujours membre, même état
    await A.page.reload();
    await A.page.waitForSelector('[data-jour]');
    assert.deepEqual(await noms(A.page), menuB);
    assert.equal(JSON.stringify(base.valeur), stable, 'recharger n\'écrase rien');

    // Appareil C arrive par le lien d'invitation
    const C = await ouvrir({
      avant: async (page, contexte) => { await brancherBase(page, contexte); page.on('dialog', (d) => d.accept()); },
      adresse: `${URL_PAGE}#foyer=${codeAffiche.replaceAll('-', '')}`,
    });
    await jusqua(async () => (await C.page.locator('#portions-valeur').innerText()) === '6', 'C rejoint par le lien');
    assert.deepEqual(await noms(C.page), menuB);
    await C.page.click('#ouvrir-livre');
    assert.equal(await C.page.locator('#liste-recettes [data-recette="perso-recette-partagee-du-foyer"]').count(), 1, 'C reçoit aussi les recettes du foyer');
    await C.page.click('#fermer-livre');
    assert.ok(!C.page.url().includes('foyer='), 'le code est retiré de la barre d\'adresse');

    // Quitter le foyer : les changements ne partent plus
    await A.page.click('#ouvrir-reglages');
    await A.page.click('#sync-quitter');
    assert.ok(await A.page.locator('#sync-hors-foyer').isVisible());
    await A.page.click('#fermer-reglages');
    await A.page.click('#portions-moins');
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(etatDistant().portions, 6, 'A ne modifie plus le foyer après l\'avoir quitté');

    for (const appareil of [A, B, C]) {
      assert.deepEqual(appareil.erreurs, []);
      await appareil.contexte.close();
    }
  }

  // 10. Base injoignable : l'app démarre quand même et le dit
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: async (p, c) => {
        await c.route('**/menu/sync.json', (route) => route.fulfill({ json: { url: 'https://fausse-base.test' } }));
        await c.route('https://fausse-base.test/**', (route) => route.abort());
        await p.addInitScript(() => localStorage.setItem('menu-semaine-foyer', JSON.stringify({ code: 'abcdefghjkmnpqrstuvwxyz2', appareil: 'abcdefghjkmn', maj: 5 })));
      },
    });
    assert.equal(await page.locator('[data-jour]').count(), 7, '7 repas même si la base est injoignable');
    await page.click('#portions-plus');
    await page.click('#ouvrir-reglages');
    await page.waitForFunction(() => document.getElementById('sync-etat').textContent.startsWith('Hors ligne'));
    assert.deepEqual(erreurs.filter((e) => !/fausse-base|ERR_FAILED|Failed to load resource/.test(e)), []);
    await contexte.close();
  }

  // 11. Livre de recettes : consulter, chercher, modifier, ajouter, importer, masquer, supprimer
  {
    const { page, contexte, erreurs } = await ouvrir();
    page.on('dialog', (d) => d.accept());
    const lignesLivre = page.locator('#liste-recettes li');
    const ouvrirLivre = async () => { await page.click('#ouvrir-livre'); await page.waitForSelector('#livre[open]'); };

    await ouvrirLivre();
    assert.equal(await lignesLivre.count(), 85, 'toutes les recettes sont listées');
    assert.equal(await page.locator('#compte-recettes').innerText(), '85 recettes');
    await page.fill('#recherche-recettes', 'saumon');
    const trouvees = await lignesLivre.count();
    assert.ok(trouvees >= 4 && trouvees < 20, `recherche « saumon » : ${trouvees}`);
    assert.match(await page.locator('#compte-recettes').innerText(), /^\d+ recettes sur 85$/);
    await page.fill('#recherche-recettes', 'zzzz');
    assert.equal(await lignesLivre.count(), 0);
    await page.fill('#recherche-recettes', '');

    // Consulter une recette fournie : les champs sont remplis, l'enregistrer telle quelle ne la « modifie » pas
    await page.click('[data-recette="tacos-boeuf"]');
    assert.equal(await page.inputValue('#editeur [name=nom]'), 'Tacos au bœuf haché');
    assert.match(await page.inputValue('#editeur [name=ingredients]'), /^\* 500 g Bœuf haché\n8 Tortillas\n/);
    assert.ok((await page.inputValue('#editeur [name=etapes]')).split('\n').length >= 3);
    assert.ok(await page.locator('#import').isHidden(), 'pas d\'import pour une recette existante');
    await page.click('#editeur button[type=submit]');
    assert.equal(await page.locator('.etiquette').count(), 0, 'aucune étiquette après un enregistrement sans changement');

    // Modifier, puis rétablir
    await page.click('[data-recette="tacos-boeuf"]');
    await page.fill('#editeur [name=nom]', 'Tacos de la maison');
    await page.fill('#editeur [name=minutes]', '45');
    await page.click('#editeur button[type=submit]');
    assert.match(await page.locator('[data-recette="tacos-boeuf"]').innerText(), /Tacos de la maison[\s\S]*45 min[\s\S]*Modifiée/);
    await page.click('[data-recette="tacos-boeuf"]');
    assert.ok(await page.locator('#retablir-recette').isVisible());
    assert.ok(await page.locator('#supprimer-recette').isHidden(), 'on ne supprime pas une recette fournie');
    await page.click('#retablir-recette');
    assert.match(await page.locator('[data-recette="tacos-boeuf"]').innerText(), /Tacos au bœuf haché/);
    assert.equal(await page.locator('.etiquette').count(), 0);

    // Nouvelle recette : erreurs de saisie
    await page.click('#nouvelle-recette');
    await page.click('#editeur button[type=submit]');
    assert.match(await page.locator('#editeur-erreur').innerText(), /un nom et au moins un ingrédient/);
    await page.fill('#editeur [name=nom]', 'Essai');
    await page.fill('#editeur [name=ingredients]', '2 Œufs');
    await page.fill('#editeur [name=source]', 'pas un lien');
    await page.click('#editeur button[type=submit]');
    assert.match(await page.locator('#editeur-erreur').innerText(), /https/);
    await page.click('#annuler-recette');
    assert.equal(await lignesLivre.count(), 85, 'annuler n\'ajoute rien');

    // Nouvelle recette importée d'un texte collé
    await page.click('#nouvelle-recette');
    await page.click('#import summary');
    await page.fill('#import-texte', '#miam 😋');
    await page.click('#import-analyser');
    assert.match(await page.locator('#import-message').innerText(), /Aucune recette reconnue/);
    await page.fill('#import-texte', `Poulet <b>collant</b> au miel 🍯 #recette
INGRÉDIENTS
- 800 g de hauts de cuisse de poulet
- 2 c. à soupe de miel
- 300 g de riz
- <img src=x onerror=alert(1)> sel
PRÉPARATION
1. Cuire le riz.
2. Dorer le poulet 10 minutes.
3. Ajouter le miel et servir.
https://www.tiktok.com/@chef/video/123456`);
    await page.click('#import-analyser');
    assert.equal(await page.inputValue('#editeur [name=nom]'), 'Poulet <b>collant</b> au miel');
    assert.equal(await page.inputValue('#editeur [name=ingredients]'), '* 800 g de hauts de cuisse de poulet\n2 c. à soupe de miel\n300 g de riz\n<img src=x onerror=alert(1)> sel');
    assert.equal(await page.inputValue('#editeur [name=etapes]'), 'Cuire le riz.\nDorer le poulet 10 minutes.\nAjouter le miel et servir.');
    assert.equal(await page.inputValue('#editeur [name=source]'), 'https://www.tiktok.com/@chef/video/123456');
    assert.match(await page.locator('#import-message').innerText(), /4 ingrédients et 3 étapes reconnus/);
    await page.fill('#editeur [name=minutes]', '25');
    await page.selectOption('#editeur [name=proteine]', 'poulet');
    await page.click('#editeur button[type=submit]');
    assert.equal(await lignesLivre.count(), 86);
    const ajoutee = page.locator('#liste-recettes li', { hasText: 'Poulet <b>collant</b> au miel' });
    assert.match(await ajoutee.innerText(), /25 min · Poulet[\s\S]*Ajoutée/);
    assert.equal(await page.locator('#livre img, #livre b').count(), 0, 'le texte importé n\'est jamais interprété comme du HTML');
    const idAjoutee = await ajoutee.locator('button').getAttribute('data-recette');
    assert.match(idAjoutee, /^perso-[a-z0-9-]+$/);

    // Elle peut être proposée au menu : on évite presque tout le reste pour la forcer
    await page.click('#fermer-livre');
    const { readFileSync } = await import('node:fs');
    const banque = JSON.parse(readFileSync(new URL('../menu/recipes.json', import.meta.url), 'utf8'));
    await page.evaluate((ids) => {
      const perso = JSON.parse(localStorage.getItem('menu-semaine-recettes'));
      perso.masquees = ids;
      localStorage.setItem('menu-semaine-recettes', JSON.stringify(perso));
    }, banque.slice(3).map((r) => r.id));
    await page.reload();
    await page.waitForSelector('[data-jour]');
    const menu = await noms(page);
    const jour = menu.indexOf('Poulet <b>collant</b> au miel');
    assert.ok(jour >= 0, 'la recette ajoutée est proposée');
    assert.equal(menu.filter((n) => n === '—').length, 3, 'les recettes masquées ne sont plus proposées');
    await page.locator(`[data-jour="${jour}"] button.recette`).click();
    const details = page.locator(`[data-jour="${jour}"] .details`);
    assert.match(await details.innerText(), /Hauts de cuisse de poulet — 800 g/);
    assert.match(await details.innerText(), /Dorer le poulet 10 minutes\./);
    const lien = details.locator('a');
    assert.equal(await lien.getAttribute('href'), 'https://www.tiktok.com/@chef/video/123456');
    assert.equal(await lien.getAttribute('rel'), 'noopener noreferrer');
    assert.match(await page.locator('#liste').innerText(), /Hauts de cuisse de poulet/, 'ses ingrédients sont dans la liste d\'achats');

    // Masquer depuis l'éditeur, puis supprimer
    await ouvrirLivre();
    assert.equal(await lignesLivre.count(), 86, 'les recettes personnelles sont conservées après rechargement');
    await page.click(`[data-recette="${idAjoutee}"]`);
    await page.locator('#editeur [name=masquee]').check();
    await page.click('#editeur button[type=submit]');
    assert.match(await page.locator(`[data-recette="${idAjoutee}"]`).innerText(), /Non proposée/);
    await page.click('#fermer-livre');
    assert.ok(!(await noms(page)).includes('Poulet <b>collant</b> au miel'), 'masquée : retirée du menu');
    await ouvrirLivre();
    await page.click(`[data-recette="${idAjoutee}"]`);
    assert.ok(await page.locator('#supprimer-recette').isVisible());
    await page.click('#supprimer-recette');
    assert.equal(await lignesLivre.count(), 85, 'recette supprimée');
    await page.click('#fermer-livre');

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'pas de défilement horizontal');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 12. Recettes personnelles corrompues : ignorées sans erreur
  {
    const { page, contexte, erreurs } = await ouvrir({
      avant: (p) => p.addInitScript(() => localStorage.setItem('menu-semaine-recettes', '{"recettes":[{"id":"x"},42,{"id":"perso-ok","nom":"Valide","ingredients":[{"nom":"Riz","quantite":100,"unite":"g"}]}],"masquees":"tout"}')),
    });
    assert.equal(await page.locator('[data-jour]').count(), 7);
    await page.click('#ouvrir-livre');
    assert.equal(await page.locator('#liste-recettes li').count(), 86, 'seule la recette valide est gardée');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 13. Notes et commentaires
  {
    const { page, contexte, erreurs } = await ouvrir();
    const nomJeudi = (await noms(page))[0];
    await page.locator('[data-jour="0"] button.recette').click();
    const avis = page.locator('[data-jour="0"] .avis');
    assert.match(await avis.innerText(), /Pas encore notée/);
    assert.equal(await page.locator('[data-jour="0"] .note').count(), 0);

    // Noter 4 sur 5 depuis le menu
    await avis.locator('.etoile').nth(3).click();
    assert.deepEqual(await page.locator('[data-jour="0"] .avis .etoile').evaluateAll((b) => b.map((e) => e.getAttribute('aria-pressed'))), ['true', 'true', 'true', 'true', 'false']);
    assert.match(await page.locator('[data-jour="0"] .avis').innerText(), /4 sur 5/);
    assert.equal((await page.locator('[data-jour="0"] .repas-meta .note').innerText()).trim(), '★ 4');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'note-menu-4', 'le focus reste sur l\'étoile');
    assert.ok(await page.locator('[data-jour="0"] .details').isVisible(), 'la recette reste ouverte');

    // Commenter : le texte n'est jamais interprété comme du HTML
    await page.locator('[data-jour="0"] .avis button.ajouter-commentaire').click();
    assert.equal(await page.locator('[data-jour="0"] .commentaires li').count(), 0, 'commentaire vide ignoré');
    await page.locator('[data-jour="0"] .avis textarea').fill('Très bon <b>doubler</b> la sauce <img src=x onerror=alert(1)>');
    await page.locator('[data-jour="0"] .avis button.ajouter-commentaire').click();
    await page.locator('[data-jour="0"] .avis textarea').fill('Les enfants en redemandent');
    await page.locator('[data-jour="0"] .avis button.ajouter-commentaire').click();
    const commentaires = page.locator('[data-jour="0"] .commentaires li');
    assert.equal(await commentaires.count(), 2);
    assert.match(await commentaires.first().innerText(), /Très bon <b>doubler<\/b> la sauce <img src=x onerror=alert\(1\)>[\s\S]*\d{4}/);
    assert.equal(await page.locator('.avis img, .avis b').count(), 0);
    assert.equal(await page.locator('[data-jour="0"] .avis textarea').inputValue(), '', 'champ vidé après l\'ajout');

    // Conservé après rechargement, et visible dans le livre
    await page.reload();
    await page.waitForSelector('[data-jour]');
    assert.equal((await noms(page))[0], nomJeudi);
    assert.equal((await page.locator('[data-jour="0"] .repas-meta .note').innerText()).trim(), '★ 4');
    await page.click('#ouvrir-livre');
    const ligne = page.locator('#liste-recettes li', { hasText: nomJeudi }).first();
    assert.match(await ligne.innerText(), /★ 4/);
    assert.equal(await page.locator('#liste-recettes .note').count(), 1, 'une seule recette notée');

    // Dans l'éditeur : mêmes avis; on change la note, on retire un commentaire, on enlève la note
    await ligne.locator('button').click();
    const avisLivre = page.locator('#editeur-avis');
    assert.equal(await avisLivre.locator('.commentaires li').count(), 2);
    await avisLivre.locator('.etoile').nth(1).click();
    assert.match(await avisLivre.innerText(), /2 sur 5/);
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'note-livre-2');
    await avisLivre.locator('.commentaires li').first().getByRole('button').click();
    assert.equal(await avisLivre.locator('.commentaires li').count(), 1);
    assert.match(await avisLivre.innerText(), /Les enfants en redemandent/);
    await avisLivre.locator('.etoile').nth(1).click();
    assert.match(await avisLivre.innerText(), /Pas encore notée/, 'recliquer sur la note la retire');
    // Enregistrer la recette sans la changer garde les avis et ne la marque pas « modifiée »
    await page.click('#editeur button[type=submit]');
    assert.equal(await page.locator('.etiquette').count(), 0);
    assert.equal(await page.locator('#liste-recettes .note').count(), 0);

    // Nouvelle recette : pas de bloc d'avis tant qu'elle n'existe pas
    await page.click('#nouvelle-recette');
    assert.equal(await page.locator('#editeur-avis .avis').count(), 0);
    await page.click('#annuler-recette');
    await page.click('#fermer-livre');

    await page.locator('[data-jour="0"] button.recette').click();
    assert.equal(await page.locator('[data-jour="0"] .commentaires li').count(), 1, 'le menu reflète les changements faits dans le livre');
    assert.equal(await page.locator('[data-jour="0"] .repas-meta .note').count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'pas de défilement horizontal');
    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 14. Une note de moins de 3 étoiles écarte la recette des prochaines propositions
  {
    const { page, contexte, erreurs } = await ouvrir();
    const depart = await noms(page);
    const noterJour = async (jour, etoiles) => {
      if (!(await page.locator(`[data-jour="${jour}"] .details`).count())) await page.locator(`[data-jour="${jour}"] button.recette`).click();
      await page.locator(`[data-jour="${jour}"] .avis .etoile`).nth(etoiles - 1).click();
    };

    // Jeudi : 2 étoiles. Vendredi : 3 étoiles. Samedi : 1 étoile, mais gardé.
    await noterJour(0, 2);
    assert.match(await page.locator('[data-jour="0"] .avis').innerText(), /Moins de 3 étoiles : cette recette ne sera plus proposée/);
    await noterJour(1, 3);
    assert.doesNotMatch(await page.locator('[data-jour="1"] .avis').innerText(), /ne sera plus proposée/);
    await noterJour(2, 1);
    await page.locator('[data-jour="2"] button.verrou').click();
    assert.deepEqual(await noms(page), depart, 'noter ne change pas le menu de la semaine en cours');

    // Reproposer : le 2 étoiles disparaît, le repas gardé reste même à 1 étoile
    await page.click('#reproposer');
    let menu = await noms(page);
    assert.ok(!menu.includes(depart[0]), 'la recette à 2 étoiles n\'est plus proposée');
    assert.equal(menu[2], depart[2], 'un repas gardé reste, même mal noté');
    assert.equal(new Set(menu).size, 7);

    // Elle ne revient jamais, ni avec « Changer » ni en reproposant; celle à 3 étoiles peut revenir
    const vus = new Set();
    for (let i = 0; i < 90; i += 1) {
      await page.locator('[data-jour="4"] button.changer').click();
      vus.add((await noms(page))[4]);
    }
    assert.ok(vus.size > 60, `« Changer » parcourt la banque (${vus.size} recettes vues)`);
    assert.ok(!vus.has(depart[0]), 'jamais reproposée par « Changer »');
    for (let i = 0; i < 6; i += 1) {
      await page.click('#reproposer');
      menu = await noms(page);
      assert.ok(!menu.includes(depart[0]), 'jamais reproposée');
    }
    assert.ok(vus.has(depart[1]) || menu.includes(depart[1]), 'la recette à 3 étoiles reste proposable');

    // Le livre l'indique
    await page.click('#ouvrir-livre');
    const ligne = page.locator('#liste-recettes li', { hasText: depart[0] }).first();
    assert.match(await ligne.innerText(), /★ 2[\s\S]*Non proposée/);
    await ligne.locator('button').click();
    assert.match(await page.locator('#editeur-avis').innerText(), /ne sera plus proposée/);
    // Remonter la note à 3 la rend de nouveau proposable
    await page.locator('#editeur-avis .etoile').nth(2).click();
    assert.doesNotMatch(await page.locator('#editeur-avis').innerText(), /ne sera plus proposée/);
    await page.click('#annuler-recette');
    assert.doesNotMatch(await page.locator('#liste-recettes li', { hasText: depart[0] }).first().innerText(), /Non proposée/);
    await page.click('#fermer-livre');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  // 15. Jour sans repas
  {
    const { page, contexte, erreurs } = await ouvrir();
    const VIDE = 'Pas de souper prévu';
    const total = async () => Number((await page.locator('#total').innerText()).match(/environ (\d+) \$/)?.[1] ?? 0);
    const lignesAchat = () => page.locator('.ligne').count();
    const depart = await noms(page);
    const totalDepart = await total();
    const achatsDepart = await lignesAchat();

    // Garder le samedi, puis le marquer sans repas
    await page.locator('[data-jour="2"] button.verrou').click();
    await page.locator('[data-jour="2"] button.sauter').click();
    let menu = await noms(page);
    assert.equal(menu[2], VIDE);
    menu.forEach((nom, i) => { if (i !== 2) assert.equal(nom, depart[i], 'les autres jours ne bougent pas'); });
    assert.equal(await page.locator('[data-jour="2"] button.recette, [data-jour="2"] button.changer, [data-jour="2"] button.verrou').count(), 0, 'pas d\'actions de repas sur un jour vide');
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.focus), 'sauter-2', 'le focus reste sur le bouton du jour');
    assert.match(await page.locator('#annonce').innerText(), /^Sam : pas de souper prévu$/);
    assert.ok(await total() < totalDepart, 'le coût de la semaine baisse');
    assert.ok(await lignesAchat() <= achatsDepart, 'la liste d\'achats ne grossit pas');

    // Ni « Reproposer », ni « Changer » ailleurs, ni un rechargement ne le remplissent
    await page.click('#reproposer');
    assert.equal((await noms(page))[2], VIDE);
    assert.equal(new Set((await noms(page)).filter((n) => n !== VIDE)).size, 6);
    for (let i = 0; i < 5; i += 1) await page.locator('[data-jour="5"] button.changer').click();
    assert.equal((await noms(page))[2], VIDE);
    await page.reload();
    await page.waitForSelector('[data-jour]');
    menu = await noms(page);
    assert.equal(menu[2], VIDE, 'conservé après rechargement');

    // Éviter un aliment repropose des repas, mais pas pour le jour vide
    await page.click('#ouvrir-reglages');
    await page.locator('#liste-evites input[data-aliment="riz"]').check();
    await page.click('#fermer-reglages');
    assert.equal((await noms(page))[2], VIDE);
    menu = await noms(page);

    // Remettre un repas : seul ce jour change, et il n'est plus « gardé »
    await page.locator('[data-jour="2"] button.sauter').click();
    const apres = await noms(page);
    assert.notEqual(apres[2], VIDE);
    assert.notEqual(apres[2], '—');
    apres.forEach((nom, i) => { if (i !== 2) assert.equal(nom, menu[i]); });
    assert.equal(new Set(apres).size, 7);
    assert.equal(await page.locator('[data-jour="2"] button.verrou').getAttribute('aria-pressed'), 'false');

    // Toute la semaine sans repas
    for (let i = 0; i < 7; i += 1) await page.locator(`[data-jour="${i}"] button.sauter`).click();
    assert.deepEqual(await noms(page), Array(7).fill(VIDE));
    assert.match(await page.locator('#liste').innerText(), /Aucun repas au menu/);
    assert.equal(await page.locator('#total').innerText(), '');
    await page.click('#reproposer');
    assert.deepEqual(await noms(page), Array(7).fill(VIDE));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'pas de défilement horizontal');

    assert.deepEqual(erreurs, []);
    await contexte.close();
  }

  console.log('Interface : toutes les vérifications passent.');
} finally {
  await navigateur.close();
  serveur.kill();
}
