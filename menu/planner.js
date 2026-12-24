// Logique du menu de la semaine. Aucune référence au DOM : ce module est
// partagé entre la page, les tests et le script de récupération.

/**
 * @typedef {{nom:string, quantite?:number, unite?:string, cles?:string[], principal?:boolean, base?:boolean}} Ingredient
 * @typedef {{id:string, nom:string, minutes:number, portions:number, proteine:string, ingredients:Ingredient[], etapes:string[]}} Recette
 * @typedef {{detaillant:string, nom:string, prix:number|null, unite:string, texte?:string, valideJusqua?:string}} Article
 * @typedef {{semaine:string|null, genere:string|null, articles:Article[]}} Speciaux
 * @typedef {{cle:string, nom:string, quantite:number, unite:string, offre:Article|null, autres:Article[]}} Ligne
 */

export const JOURS = ['Jeu', 'Ven', 'Sam', 'Dim', 'Lun', 'Mar', 'Mer'];

/** Détaillants suivis, dans l'ordre de préférence par défaut. */
export const DETAILLANTS = ['Maxi', 'Super C', 'Walmart', 'IGA'];
const NB_JOURS = 7;
const MAX_PAR_PROTEINE = 2;
const KG_PAR_LB = 2.20462;

/** Minuscules, sans accents, sans ponctuation, pluriel simple retiré. */
export function normaliser(texte) {
  return String(texte ?? '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((mot) => (mot.length > 3 ? mot.replace(/[sx]$/, '') : mot))
    .join(' ');
}

/** Les circulaires donnent parfois « NOM FRANÇAIS | ENGLISH NAME » : on garde le français. */
export function nomFrancais(nom) {
  const complet = String(nom ?? '').trim();
  return complet.split(' | ')[0].trim() || complet;
}

const mots = (texte) => normaliser(texte).split(' ').filter(Boolean);

// Mots qui signalent un produit transformé ou sans rapport (croustilles au
// cheddar, nourriture pour chats au saumon…). Un article qui en contient un
// n'est retenu que si la clé cherchée contient ce même mot.
const MOTS_TROMPEURS = new Set([
  'croustilles', 'chips', 'craquelins', 'biscuits', 'saveur', 'arôme', 'assaisonnement',
  'chats', 'chat', 'chiens', 'chien', 'nourriture', 'gâteries',
  'chocolat', 'pâques', 'bonbons', 'collation',
  'soupe', 'bouillon', 'sauce', 'nouilles', 'pizza', 'sandwich',
  'frites', 'galettes', 'bouchées', 'rondelles',
  'houmous', 'hummus', 'trempette', 'vinaigrette', 'tartinade',
].map(normaliser));

/** Articles en spécial qui correspondent à un ingrédient, chez les détaillants actifs. */
export function trouverOffres(ingredient, articles, detaillantsActifs) {
  const cles = (ingredient.cles ?? []).map(mots).filter((m) => m.length > 0);
  if (cles.length === 0) return [];
  const actifs = new Set(detaillantsActifs);
  return (articles ?? []).filter((article) => {
    if (!actifs.has(article.detaillant)) return false;
    const nom = mots(article.nom);
    const presents = new Set(nom);
    return cles.some((cle) => cle.every((mot) => presents.has(mot))
      && nom.every((mot) => !MOTS_TROMPEURS.has(mot) || cle.includes(mot)));
  });
}

/** Nombre d'ingrédients principaux de la recette qui sont en spécial. */
export function pointage(recette, articles, detaillantsActifs) {
  return recette.ingredients.filter(
    (ing) => ing.principal && trouverOffres(ing, articles, detaillantsActifs).length > 0,
  ).length;
}

/** Hachage déterministe (FNV-1a 32 bits) : départage stable pour une semaine donnée. */
export function tirage(semaine, id) {
  let h = 0x811c9dc5;
  for (const c of `${semaine}|${id}`) {
    h ^= c.codePointAt(0);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Propose 7 soupers. Les cases verrouillées gardent leur recette; les autres
 * reçoivent les recettes les mieux pointées, avec variété.
 * @returns {(string|null)[]}
 */
export function proposerMenu({
  recettes, articles, detaillantsActifs, semaine,
  verrouilles = [], precedents = [], exclus = [], sautes = [],
}) {
  const parId = new Map(recettes.map((r) => [r.id, r]));
  // `sautes[i]` vrai : aucun souper ce jour-là, la case reste vide quoi qu'il arrive.
  const menu = Array.from({ length: NB_JOURS }, (_, i) => {
    const id = verrouilles[i];
    return !sautes[i] && id && parId.has(id) ? id : null;
  });
  const caseLibre = () => menu.findIndex((id, i) => id === null && !sautes[i]);

  const pris = new Set(menu.filter(Boolean));
  const parProteine = new Map();
  for (const id of pris) {
    const p = parId.get(id).proteine;
    parProteine.set(p, (parProteine.get(p) ?? 0) + 1);
  }

  const interdits = new Set(exclus);
  const anciens = new Set(precedents);
  const candidats = recettes
    .filter((r) => !pris.has(r.id) && !interdits.has(r.id))
    .map((r) => ({ r, points: pointage(r, articles, detaillantsActifs), rang: tirage(semaine, r.id) }))
    .sort((a, b) => b.points - a.points || a.rang - b.rang)
    .map((c) => c.r);

  // Trois passes : toutes les règles, puis sans « semaine précédente », puis sans limite de protéine.
  const passes = [
    { eviterAnciens: true, limiterProteine: true },
    { eviterAnciens: false, limiterProteine: true },
    { eviterAnciens: false, limiterProteine: false },
  ];
  for (const passe of passes) {
    for (const r of candidats) {
      const libre = caseLibre();
      if (libre === -1) return menu;
      if (pris.has(r.id)) continue;
      if (passe.eviterAnciens && anciens.has(r.id)) continue;
      const n = parProteine.get(r.proteine) ?? 0;
      if (passe.limiterProteine && n >= MAX_PAR_PROTEINE) continue;
      menu[libre] = r.id;
      pris.add(r.id);
      parProteine.set(r.proteine, n + 1);
    }
  }
  // Banque trop petite : sans verrou ni jour sauté, les cases vides sont regroupées à la fin.
  const remplis = menu.filter(Boolean);
  return verrouilles.some(Boolean) || sautes.some(Boolean)
    ? menu
    : [...remplis, ...Array(NB_JOURS - remplis.length).fill(null)];
}

/** Remplace le repas d'un seul jour par la meilleure recette suivante. */
export function remplacer({
  menu, index, recettes, articles, detaillantsActifs, semaine,
  precedents = [], exclus = [], sautes = [],
}) {
  const courant = menu[index];
  const verrouilles = menu.map((id, i) => (i === index ? null : id));
  const essayer = (liste) => {
    const propose = proposerMenu({
      recettes, articles, detaillantsActifs, semaine, verrouilles, precedents, sautes,
      exclus: liste.filter(Boolean),
    });
    return propose[index];
  };
  const choix = essayer([...exclus, courant]) ?? essayer([courant]) ?? courant;
  return menu.map((id, i) => (i === index ? choix : id));
}

/** Prix ramené à une base comparable, ou null si on ne peut pas comparer. */
export function prixComparable(article) {
  const prix = article?.prix;
  if (typeof prix !== 'number' || !Number.isFinite(prix) || prix <= 0) return null;
  switch (article.unite) {
    case 'lb': return { type: 'poids', valeur: prix * KG_PAR_LB };
    case 'kg': return { type: 'poids', valeur: prix };
    case '100g': return { type: 'poids', valeur: prix * 10 };
    case 'ch': return { type: 'unite', valeur: prix };
    default: return null;
  }
}

/** La moins chère si toutes les offres sont comparables entre elles, sinon la première. */
function meilleure(offres) {
  const prix = offres.map(prixComparable);
  const comparables = prix.every((p) => p && p.type === prix[0].type);
  if (!comparables) return offres[0];
  let iMin = 0;
  prix.forEach((p, i) => { if (p.valeur < prix[iMin].valeur) iMin = i; });
  return offres[iMin];
}

/**
 * Choisit l'offre retenue pour un ingrédient et liste les autres détaillants
 * qui l'ont aussi en spécial (une offre par détaillant).
 */
export function choisirOffre(offres, ordre) {
  if (!offres || offres.length === 0) return null;
  const position = (d) => {
    const i = ordre.indexOf(d);
    return i === -1 ? ordre.length : i;
  };
  const parDetaillant = new Map();
  for (const o of offres) {
    if (!parDetaillant.has(o.detaillant)) parDetaillant.set(o.detaillant, []);
    parDetaillant.get(o.detaillant).push(o);
  }
  const finalistes = [...parDetaillant.values()]
    .map(meilleure)
    .sort((a, b) => position(a.detaillant) - position(b.detaillant));
  const choisie = meilleure(finalistes);
  return { choisie, autres: finalistes.filter((o) => o !== choisie) };
}

const parNom = (a, b) => a.nom.localeCompare(b.nom, 'fr');

/**
 * Liste d'achats des repas du menu, regroupée par détaillant.
 * @returns {{parDetaillant:{detaillant:string, lignes:Ligne[]}[], ailleurs:Ligne[], gardeManger:Ligne[]}}
 */
export function listeAchats({ menu, recettes, articles, detaillantsActifs, portions }) {
  const parId = new Map(recettes.map((r) => [r.id, r]));
  const cumul = new Map();
  for (const id of menu) {
    const recette = parId.get(id);
    if (!recette) continue;
    const echelle = portions / (recette.portions || portions);
    for (const ing of recette.ingredients) {
      const unite = ing.unite ?? '';
      const cle = `${normaliser(ing.nom)}|${unite}`;
      if (!cumul.has(cle)) {
        cumul.set(cle, { cle, nom: ing.nom, quantite: 0, unite, cles: new Set(), base: true });
      }
      const entree = cumul.get(cle);
      entree.quantite += (ing.quantite ?? 0) * echelle;
      for (const c of ing.cles ?? []) entree.cles.add(c);
      if (!ing.base) entree.base = false;
    }
  }

  const groupes = new Map(detaillantsActifs.map((d) => [d, []]));
  const ailleurs = [];
  const gardeManger = [];
  for (const { cle, nom, quantite, unite, cles, base } of cumul.values()) {
    const ligne = { cle, nom, quantite, unite, offre: null, autres: [] };
    if (base) { gardeManger.push(ligne); continue; }
    const choix = choisirOffre(trouverOffres({ cles: [...cles] }, articles, detaillantsActifs), detaillantsActifs);
    if (!choix) { ailleurs.push(ligne); continue; }
    ligne.offre = choix.choisie;
    ligne.autres = choix.autres;
    groupes.get(choix.choisie.detaillant).push(ligne);
  }

  return {
    parDetaillant: [...groupes]
      .filter(([, lignes]) => lignes.length > 0)
      .map(([detaillant, lignes]) => ({ detaillant, lignes: lignes.sort(parNom) })),
    ailleurs: ailleurs.sort(parNom),
    gardeManger: gardeManger.sort(parNom),
  };
}

/** Articles dont le rabais est encore en vigueur à la date donnée (AAAA-MM-JJ). */
export function articlesValides(speciaux, aujourdhui) {
  const articles = speciaux?.articles;
  if (!Array.isArray(articles)) return [];
  return articles.filter((a) => a && (!a.valideJusqua || a.valideJusqua >= aujourdhui));
}

/** Vrai s'il n'y a aucun spécial utilisable à la date donnée (AAAA-MM-JJ). */
export function estPerime(speciaux, aujourdhui) {
  return articlesValides(speciaux, aujourdhui).length === 0;
}

const decimal = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

/** Quantité lisible pour la liste d'achats. */
export function formaterQuantite(quantite, unite) {
  if (unite === 'g' || unite === 'ml') {
    if (quantite >= 1000) return `${decimal(quantite / 1000)} ${unite === 'g' ? 'kg' : 'L'}`;
    const pas = quantite >= 100 ? 10 : 5;
    return `${Math.max(pas, Math.round(quantite / pas) * pas)} ${unite}`;
  }
  return String(Math.max(1, Math.ceil(quantite - 1e-9)));
}

const iso = (d) => d.toISOString().slice(0, 10);

/** Date du jour (AAAA-MM-JJ) dans le fuseau de l'est. */
export function dateLocale(date = new Date()) {
  const parties = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const p = Object.fromEntries(parties.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** Ajoute des jours à une date AAAA-MM-JJ. */
export function ajouterJours(dateIso, jours) {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + jours);
  return iso(d);
}

/** Jeudi courant ou précédent : début de la semaine des circulaires. */
export function jeudiDe(date = new Date()) {
  const jour = dateLocale(date);
  const numero = new Date(`${jour}T00:00:00Z`).getUTCDay(); // 0 = dimanche, 4 = jeudi
  return ajouterJours(jour, -((numero - 4 + 7) % 7));
}

// ---------- Aliments à éviter ----------

/** Ingrédients hors garde-manger de la banque : ce qu'on peut choisir d'éviter. */
export function alimentsDe(recettes) {
  const vus = new Map();
  for (const recette of recettes) {
    for (const ing of recette.ingredients) {
      const cle = normaliser(ing.nom);
      if (!ing.base && cle && !vus.has(cle)) vus.set(cle, ing.nom);
    }
  }
  return [...vus]
    .map(([cle, nom]) => ({ cle, nom }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

/** Recettes qui ne contiennent aucun des aliments à éviter (noms normalisés). */
export function filtrerRecettes(recettes, evites) {
  const interdits = new Set(evites);
  if (interdits.size === 0) return recettes;
  return recettes.filter((r) => !r.ingredients.some((ing) => interdits.has(normaliser(ing.nom))));
}

// ---------- Coût estimé ----------

/** Coût forfaitaire d'un article de garde-manger (huile, épices…) par recette. */
const COUT_BASE = 0.2;

const tables = new WeakMap();
function tableNormalisee(prixCourants) {
  if (!tables.has(prixCourants)) {
    tables.set(prixCourants, new Map(Object.entries(prixCourants).map(([nom, p]) => [normaliser(nom), p])));
  }
  return tables.get(prixCourants);
}

/**
 * Coût estimé d'une portion. Les prix courants sont en $/kg (ingrédients en g),
 * $/L (ml) ou $ l'unité; un rabais n'est pris en compte que s'il est exprimé
 * dans la même base que l'ingrédient et qu'il est moins cher.
 * @returns {number|null} null si un prix manque.
 */
export function coutParPortion(recette, prixCourants, articles, detaillantsActifs) {
  if (!prixCourants || typeof prixCourants !== 'object' || !(recette.portions > 0)) return null;
  const table = tableNormalisee(prixCourants);
  let total = 0;
  for (const ing of recette.ingredients) {
    if (ing.base) { total += COUT_BASE; continue; }
    let prix = table.get(normaliser(ing.nom));
    if (typeof prix !== 'number' || !Number.isFinite(prix) || prix <= 0) return null;
    const base = ing.unite === 'g' ? 'poids' : ing.unite === '' ? 'unite' : null;
    for (const offre of trouverOffres(ing, articles, detaillantsActifs)) {
      const comparable = prixComparable(offre);
      if (comparable && comparable.type === base && comparable.valeur < prix) prix = comparable.valeur;
    }
    total += (ing.unite === '' ? ing.quantite : ing.quantite / 1000) * prix;
  }
  return total / recette.portions;
}

// ---------- Recherche sur le site d'un magasin ----------

const REQUETE_MAX = 45;

/**
 * Texte à chercher sur le site d'un magasin pour un article de la liste : le nom du
 * circulaire s'il désigne un seul produit, sinon le nom de l'ingrédient (une offre comme
 * « bocconcini, ricotta ou feta » ne donnerait aucun résultat).
 */
export function requeteMagasin(nomArticle, nomIngredient) {
  const article = String(nomArticle ?? '').trim();
  const composee = /,| ou | or /i.test(article);
  return article && !composee && article.length <= REQUETE_MAX ? article : nomIngredient;
}
