// Recettes personnelles : validation, fusion avec la banque fournie,
// lecture d'un ingrédient tapé en texte libre et analyse d'un texte collé
// (description d'une publication, par exemple). Aucune référence au DOM.

import { normaliser } from './planner.js?v=f7aba16c';

export const PROTEINES = [
  ['poulet', 'Poulet'], ['boeuf', 'Bœuf'], ['porc', 'Porc'], ['poisson', 'Poisson et fruits de mer'],
  ['vegetarien', 'Végétarien'], ['oeufs', 'Œufs'], ['dinde', 'Dinde'], ['autre', 'Autre'],
];
const CLES_PROTEINES = PROTEINES.map(([cle]) => cle);
const UNITES = ['g', 'ml', ''];
const MAX_RECETTES = 300;
const MAX_INGREDIENTS = 40;
const MAX_ETAPES = 30;

const entier = (v, min, max, defaut) => (Number.isInteger(v) && v >= min && v <= max ? v : defaut);
const court = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Adresse web sûre (http ou https), sinon chaîne vide. */
export function lienSur(v) {
  if (typeof v !== 'string' || v.length > 300) return '';
  try {
    const adresse = new URL(v.trim());
    return adresse.protocol === 'https:' || adresse.protocol === 'http:' ? adresse.href : '';
  } catch {
    return '';
  }
}

function validerIngredient(brut) {
  if (!brut || typeof brut !== 'object') return null;
  const nom = court(brut.nom, 60);
  if (!nom) return null;
  const unite = UNITES.includes(brut.unite) ? brut.unite : '';
  if (brut.base === true) return { nom, unite: '', base: true };
  const quantite = typeof brut.quantite === 'number' && Number.isFinite(brut.quantite) && brut.quantite > 0
    ? Math.min(brut.quantite, 100000) : null;
  if (quantite === null) return null;
  const cles = (Array.isArray(brut.cles) ? brut.cles : []).map((c) => court(c, 60)).filter((c) => normaliser(c)).slice(0, 5);
  const ing = { nom, quantite, unite, cles: cles.length > 0 ? cles : [nom.toLowerCase()] };
  if (brut.principal === true) ing.principal = true;
  return ing;
}

/** Recette sûre à partir de n'importe quelle valeur, ou null si elle n'est pas utilisable. */
export function validerRecette(brut) {
  if (!brut || typeof brut !== 'object') return null;
  const id = typeof brut.id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(brut.id) && brut.id.length <= 80 ? brut.id : null;
  const nom = court(brut.nom, 80);
  if (!id || !nom) return null;
  const vus = new Set();
  const ingredients = (Array.isArray(brut.ingredients) ? brut.ingredients : [])
    .map(validerIngredient)
    .filter((ing) => {
      if (!ing || vus.has(normaliser(ing.nom))) return false;
      vus.add(normaliser(ing.nom));
      return true;
    })
    .slice(0, MAX_INGREDIENTS);
  if (ingredients.length === 0) return null;
  const recette = {
    id, nom,
    minutes: entier(brut.minutes, 1, 600, 30),
    portions: entier(brut.portions, 1, 24, 4),
    proteine: CLES_PROTEINES.includes(brut.proteine) ? brut.proteine : 'autre',
    ingredients,
    etapes: (Array.isArray(brut.etapes) ? brut.etapes : []).map((e) => court(e, 500)).filter(Boolean).slice(0, MAX_ETAPES),
  };
  const source = lienSur(brut.source);
  if (source) recette.source = source;
  return recette;
}

/** Données personnelles sûres : recettes ajoutées ou modifiées, et recettes à ne plus proposer. */
export function assainirPerso(brut) {
  const vus = new Set();
  const recettes = (Array.isArray(brut?.recettes) ? brut.recettes : [])
    .map(validerRecette)
    .filter((r) => {
      if (!r || vus.has(r.id)) return false;
      vus.add(r.id);
      return true;
    })
    .slice(0, MAX_RECETTES);
  const masquees = [...new Set((Array.isArray(brut?.masquees) ? brut.masquees : [])
    .filter((id) => typeof id === 'string' && id.length <= 80))].slice(0, 1000);
  return { recettes, masquees, avis: assainirAvis(brut?.avis) };
}

// ---------- Notes et commentaires ----------

const NOTE_MAX = 5;
/** Note à partir de laquelle une recette notée reste proposée au menu. */
export const NOTE_MIN_PROPOSEE = 3;
const MAX_COMMENTAIRES = 30;
const ID_RECETTE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function assainirUnAvis(brut) {
  const note = Number.isInteger(brut?.note) && brut.note >= 1 && brut.note <= NOTE_MAX ? brut.note : 0;
  const commentaires = (Array.isArray(brut?.commentaires) ? brut.commentaires : [])
    .map((c) => ({ texte: court(c?.texte, 500), date: /^\d{4}-\d{2}-\d{2}$/.test(c?.date ?? '') ? c.date : '' }))
    .filter((c) => c.texte)
    .slice(0, MAX_COMMENTAIRES);
  return note === 0 && commentaires.length === 0 ? null : { note, commentaires };
}

/** Avis par identifiant de recette : { note: 0 à 5 (0 = pas de note), commentaires: [{ texte, date }] }. */
function assainirAvis(brut) {
  const avis = {};
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return avis;
  for (const [id, valeur] of Object.entries(brut).slice(0, 1000)) {
    const propre = ID_RECETTE.test(id) && id.length <= 80 ? assainirUnAvis(valeur) : null;
    if (propre) avis[id] = propre;
  }
  return avis;
}

/** Copie des données personnelles avec l'avis d'une recette remplacé (ou retiré s'il est vide). */
function avecAvis(perso, id, avis) {
  const { [id]: _ancien, ...autres } = perso.avis;
  const propre = assainirUnAvis(avis);
  return { ...perso, avis: propre && ID_RECETTE.test(id) ? { ...autres, [id]: propre } : autres };
}

const avisDe = (perso, id) => perso.avis[id] ?? { note: 0, commentaires: [] };

/** Vrai si la recette a reçu une note trop basse pour être encore proposée (une recette sans note ne l'est jamais). */
export function estEcartee(perso, id) {
  const note = perso.avis[id]?.note ?? 0;
  return note > 0 && note < NOTE_MIN_PROPOSEE;
}

/** Note une recette de 1 à 5. Redonner la même note la retire. */
export function noter(perso, id, note) {
  if (!Number.isInteger(note) || note < 1 || note > NOTE_MAX) return perso;
  const actuel = avisDe(perso, id);
  return avecAvis(perso, id, { ...actuel, note: actuel.note === note ? 0 : note });
}

/** Ajoute un commentaire daté (AAAA-MM-JJ) à une recette. */
export function commenter(perso, id, texte, date) {
  if (!court(texte, 500)) return perso;
  const actuel = avisDe(perso, id);
  return avecAvis(perso, id, { ...actuel, commentaires: [...actuel.commentaires, { texte, date }] });
}

export function retirerCommentaire(perso, id, index) {
  const actuel = avisDe(perso, id);
  return avecAvis(perso, id, { ...actuel, commentaires: actuel.commentaires.filter((_, i) => i !== index) });
}

/** Réunit deux ensembles d'avis : la note du premier l'emporte, les commentaires s'additionnent. */
export function reunirAvis(premiers, seconds) {
  const reunis = {};
  for (const id of new Set([...Object.keys(premiers), ...Object.keys(seconds)])) {
    const a = premiers[id] ?? { note: 0, commentaires: [] };
    const b = seconds[id] ?? { note: 0, commentaires: [] };
    const vus = new Set(a.commentaires.map((c) => `${c.date}|${c.texte}`));
    reunis[id] = {
      note: a.note || b.note,
      commentaires: [...a.commentaires, ...b.commentaires.filter((c) => !vus.has(`${c.date}|${c.texte}`))],
    };
  }
  return assainirAvis(reunis);
}

/**
 * Banque complète : recettes fournies (remplacées par leur version modifiée s'il y en a une)
 * suivies des recettes ajoutées. Chaque recette porte son origine et si elle est masquée.
 * @returns {Array<object & {origine:'fournie'|'modifiee'|'ajoutee', masquee:boolean}>}
 */
export function fusionner(fournies, perso) {
  const modifiees = new Map(perso.recettes.map((r) => [r.id, r]));
  const masquees = new Set(perso.masquees);
  const idsFournis = new Set(fournies.map((r) => r.id));
  const marquer = (r, origine) => ({ ...r, origine, masquee: masquees.has(r.id) });
  return [
    ...fournies.map((r) => (modifiees.has(r.id) ? marquer(modifiees.get(r.id), 'modifiee') : marquer(r, 'fournie'))),
    ...perso.recettes.filter((r) => !idsFournis.has(r.id)).map((r) => marquer(r, 'ajoutee')),
  ];
}

/** Identifiant unique pour une nouvelle recette. */
export function creerId(nom, idsExistants) {
  const base = `perso-${normaliser(nom).replace(/ /g, '-') || 'recette'}`.slice(0, 60).replace(/-+$/, '');
  const pris = new Set(idsExistants);
  let id = base;
  for (let n = 2; pris.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** Ingrédients connus (nom normalisé → définition), pour reconnaître ce que l'utilisateur tape. */
export function cataloguer(recettes) {
  const catalogue = new Map();
  for (const recette of recettes) {
    for (const ing of recette.ingredients) {
      const cle = normaliser(ing.nom);
      const connu = catalogue.get(cle);
      if (!connu || (ing.principal && !connu.principal)) {
        catalogue.set(cle, { nom: ing.nom, unite: ing.unite ?? '', cles: ing.cles ?? [], principal: Boolean(ing.principal), base: Boolean(ing.base) });
      }
    }
  }
  return catalogue;
}

// ---------- Texte libre ----------

const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
const NOMBRE = /^(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔])\s*/;
// [motif, unité, facteur] — ordre important : les plus longs d'abord.
const MESURES = [
  [/^(?:c(?:uill[eè]res?|\.)?\s*à\s*(?:soupe|table|s\.?)|c\.\s*à\s*s\.?|tbsp|cs)(?![a-zà-ÿ])\.?\s*/i, 'ml', 15],
  [/^(?:c(?:uill[eè]res?|\.)?\s*à\s*(?:thé|café|t\.?|c\.?)|tsp|cc)(?![a-zà-ÿ])\.?\s*/i, 'ml', 5],
  [/^(?:kilogrammes?|kilos?|kg)(?![a-zà-ÿ])\.?\s*/i, 'g', 1000],
  [/^(?:grammes?|gr|g)(?![a-zà-ÿ])\.?\s*/i, 'g', 1],
  [/^(?:millilitres?|ml)(?![a-zà-ÿ])\.?\s*/i, 'ml', 1],
  [/^(?:litres?|l)(?![a-zà-ÿ'’])\.?\s*/i, 'ml', 1000],
  [/^(?:tasses?|cups?)(?![a-zà-ÿ])\.?\s*/i, 'ml', 250],
  [/^(?:livres?|lbs?)(?![a-zà-ÿ])\.?\s*/i, 'g', 454],
  [/^(?:onces?|oz)(?![a-zà-ÿ])\.?\s*/i, 'g', 28],
];
const PUCE = /^[\s\-–—•·▪◦*+>✅✔☑▢□🔸🔹👉️]+/u;

function lireNombre(texte) {
  const t = texte.trim();
  const fraction = t.match(/[½¼¾⅓⅔]/);
  if (fraction) {
    const avant = parseFloat(t.replace(',', '.'));
    return (Number.isFinite(avant) ? avant : 0) + FRACTIONS[fraction[0]];
  }
  const mixte = t.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixte) return Number(mixte[1]) + Number(mixte[2]) / Number(mixte[3]);
  const simple = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (simple) return Number(simple[1]) / Number(simple[2]);
  return parseFloat(t.replace(',', '.'));
}

const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Lit un ingrédient tapé sur une ligne : « 600 g poitrines de poulet »,
 * « 2 poivrons », « 1 c. à soupe de miel », « Sel et poivre ».
 * Un astérisque en tête marque un ingrédient à surveiller dans les circulaires (rien n'est deviné).
 * Sans quantité, c'est un article de garde-manger.
 * @returns {object|null} ingrédient, ou null si la ligne est vide
 */
export function analyserIngredient(ligne, catalogue = new Map()) {
  let reste = String(ligne ?? '').trim();
  const vedette = /^[\s\-–—•·]*\*/.test(reste);
  reste = reste.replace(PUCE, '').trim();

  let quantite = null;
  let unite = '';
  const nombre = reste.match(NOMBRE);
  if (nombre) {
    quantite = lireNombre(nombre[1]);
    reste = reste.slice(nombre[0].length);
    for (const [motif, u, facteur] of MESURES) {
      const mesure = reste.match(motif);
      if (mesure) {
        unite = u;
        quantite *= facteur;
        reste = reste.slice(mesure[0].length);
        break;
      }
    }
  }
  const nom = majuscule(reste.replace(/^(?:de\s+|d['’]\s*|of\s+)/i, '').replace(/\s+/g, ' ').trim()).slice(0, 60);
  if (!nom) return null;

  const connu = catalogue.get(normaliser(nom));
  if (!(quantite > 0)) {
    if (!vedette) return { nom: connu?.base ? connu.nom : nom, unite: '', base: true };
    quantite = 1;
  }
  const ing = {
    nom,
    quantite: Math.round(quantite * 100) / 100,
    unite,
    cles: connu?.cles?.length ? connu.cles : [nom.toLowerCase()],
  };
  if (vedette) ing.principal = true;
  return ing;
}

/**
 * Pour un texte importé : met un astérisque devant les ingrédients que la banque
 * surveille déjà dans les circulaires (viandes, poissons, légumes vedettes), au plus trois.
 */
export function marquerVedettes(lignes, catalogue, maximum = 3) {
  let restant = maximum;
  return lignes.map((ligne) => {
    const ing = analyserIngredient(ligne, catalogue);
    if (!ing || ing.base || ing.principal || restant === 0) return ligne;
    if (!catalogue.get(normaliser(ing.nom))?.principal) return ligne;
    restant -= 1;
    return `* ${ligne}`;
  });
}

/** Écrit un ingrédient sur une ligne, dans la forme que lit analyserIngredient. */
export function ligneIngredient(ing) {
  if (ing.base) return ing.nom;
  const quantite = String(Math.round(ing.quantite * 100) / 100).replace('.', ',');
  return `${ing.principal ? '* ' : ''}${quantite}${ing.unite ? ` ${ing.unite}` : ''} ${ing.nom}`;
}

const TITRE_INGREDIENTS = /^(?:les\s+)?ingr[ée]dients?\b/i;
const TITRE_ETAPES = /^(?:la\s+|les\s+)?(?:pr[ée]paration|[ée]tapes?|instructions?|m[ée]thode|directions?|steps?|method|recette)\b/i;
const LIEN = /https?:\/\/[^\s<>"')]+/i;

/**
 * Découpe un texte collé (description d'une publication, recette copiée d'un site)
 * en nom, lignes d'ingrédients et étapes. Le résultat est une proposition à corriger.
 * @returns {{nom:string, ingredients:string[], etapes:string[], source:string}}
 */
export function analyserTexte(texte) {
  const brut = String(texte ?? '');
  const source = lienSur(brut.match(LIEN)?.[0] ?? '');
  const lignes = brut
    .replace(LIEN, ' ')
    .split(/\r?\n/)
    .map((l) => l.replace(/[#@][\p{L}\p{N}_.]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => /[\p{L}\p{N}]/u.test(l));

  const sansPuce = (l) => l.replace(PUCE, '').replace(/^\p{Extended_Pictographic}+\s*/u, '').trim();
  const estTitre = (l, motif) => motif.test(sansPuce(l)) && sansPuce(l).length <= 40 && !/^(?:[ée]tape|step)\s*\d/i.test(sansPuce(l));
  const sansNumero = (l) => sansPuce(l).replace(/^(?:étape\s*)?\d{1,2}\s*[.):\-–]\s*/i, '').trim();
  const ressembleIngredient = (l) => {
    const t = sansPuce(l);
    return t.length <= 70 && NOMBRE.test(t) && !/^\d{1,2}\s*[.)]\s/.test(t);
  };

  let nom = '';
  const ingredients = [];
  const etapes = [];
  const aDesTitres = lignes.some((l) => estTitre(l, TITRE_INGREDIENTS));
  let section = aDesTitres ? 'debut' : 'libre';

  for (const ligne of lignes) {
    if (estTitre(ligne, TITRE_INGREDIENTS)) { section = 'ingredients'; continue; }
    if (estTitre(ligne, TITRE_ETAPES)) { section = 'etapes'; continue; }
    if (section === 'ingredients') {
      ingredients.push(sansPuce(ligne));
    } else if (section === 'etapes') {
      etapes.push(sansNumero(ligne));
    } else if (section === 'libre' && ressembleIngredient(ligne)) {
      ingredients.push(sansPuce(ligne));
    } else if (!nom) {
      nom = sansPuce(ligne).replace(/[\p{Extended_Pictographic}️]/gu, '').trim().slice(0, 80);
    } else if (section === 'libre') {
      etapes.push(sansNumero(ligne));
    }
  }
  return {
    nom,
    ingredients: ingredients.filter(Boolean).slice(0, MAX_INGREDIENTS),
    etapes: etapes.filter(Boolean).slice(0, MAX_ETAPES),
    source,
  };
}
