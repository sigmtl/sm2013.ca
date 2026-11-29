// Récupère les spéciaux de la semaine (circulaires Flipp) et écrit
// menu/data/specials.json. Lancé chaque jeudi par GitHub Actions.
//
// La source n'est pas une API officielle : si sa forme change, seul
// versArticles() est à ajuster.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normaliser, jeudiDe } from '../menu/planner.js';

/** Détaillants suivis, dans l'ordre de préférence par défaut. */
export const DETAILLANTS = ['Maxi', 'Super C', 'Walmart', 'IGA'];

const SOURCE = 'https://backflipp.wishabi.com/flipp/items/search';
const PAUSE_MS = 300;

/** Mots à chercher : les clés de chaque ingrédient principal, sans doublon. */
export function motsCles(recettes) {
  const vus = new Map();
  for (const recette of recettes) {
    for (const ing of recette.ingredients) {
      if (!ing.principal || !ing.cles?.length) continue;
      for (const brut of ing.cles) {
        const cle = normaliser(brut);
        if (cle && !vus.has(cle)) vus.set(cle, brut.toLowerCase());
      }
    }
  }
  return [...vus.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

function detaillantDe(marchand, detaillants) {
  const nom = ` ${normaliser(marchand)} `;
  return detaillants.find((d) => nom.includes(` ${normaliser(d)} `)) ?? null;
}

function uniteDe(texte) {
  const t = ` ${normaliser(texte)} `;
  if (t.includes(' 100 g ')) return '100g';
  if (t.includes(' lb ')) return 'lb';
  if (t.includes(' kg ')) return 'kg';
  return 'ch';
}

/** Convertit les items de Flipp en articles, pour les détaillants suivis seulement. */
export function versArticles(items, detaillants) {
  const articles = new Map();
  for (const item of items ?? []) {
    if (!item) continue;
    const detaillant = detaillantDe(item.merchant_name, detaillants);
    const nom = String(item.name ?? '').trim();
    if (!detaillant || !nom) continue;
    const brut = item.current_price;
    const nombre = brut === null || brut === undefined || brut === '' ? NaN : Number(brut);
    const prix = Number.isFinite(nombre) ? nombre : null;
    const texte = String(item.post_price_text ?? '').trim();
    const cle = `${detaillant}|${normaliser(nom)}|${prix}`;
    if (articles.has(cle)) continue;
    articles.set(cle, {
      detaillant, nom, prix, unite: uniteDe(texte), texte,
      valideJusqua: String(item.valid_to ?? '').slice(0, 10),
    });
  }
  return [...articles.values()];
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function principal() {
  const codePostal = (process.env.MENU_POSTAL_CODE ?? '').replace(/\s+/g, '').toUpperCase();
  if (!codePostal) {
    console.error('Variable MENU_POSTAL_CODE absente : ajoutez-la dans Settings → Secrets and variables → Actions → Variables.');
    process.exit(1);
  }

  const racine = new URL('../menu/', import.meta.url);
  const recettes = JSON.parse(readFileSync(new URL('recipes.json', racine), 'utf8'));
  const mots = motsCles(recettes);
  const items = [];
  let echecs = 0;

  for (const mot of mots) {
    const url = `${SOURCE}?locale=fr-ca&postal_code=${encodeURIComponent(codePostal)}&q=${encodeURIComponent(mot)}`;
    try {
      const reponse = await fetch(url, { headers: { accept: 'application/json' } });
      if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
      const corps = await reponse.json();
      items.push(...(Array.isArray(corps.items) ? corps.items : []));
    } catch (erreur) {
      echecs += 1;
      console.error(`« ${mot} » : ${erreur.message}`);
    }
    await pause(PAUSE_MS);
  }

  const ordre = (d) => DETAILLANTS.indexOf(d);
  const articles = versArticles(items, DETAILLANTS).sort(
    (a, b) => ordre(a.detaillant) - ordre(b.detaillant) || a.nom.localeCompare(b.nom, 'fr'),
  );
  console.log(`${mots.length} recherches, ${echecs} en échec, ${items.length} items reçus, ${articles.length} articles retenus.`);

  if (articles.length === 0) {
    console.error('Aucun spécial retenu : le fichier précédent est conservé.');
    process.exit(1);
  }

  const maintenant = new Date();
  const speciaux = { semaine: jeudiDe(maintenant), genere: maintenant.toISOString(), articles };
  writeFileSync(new URL('data/specials.json', racine), `${JSON.stringify(speciaux, null, 1)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await principal();
}
