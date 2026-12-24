// Interface du menu de la semaine : état, affichage et réglages.
import {
  JOURS, DETAILLANTS, normaliser, nomFrancais, pointage, proposerMenu, remplacer, listeAchats, articlesValides,
  formaterQuantite, dateLocale, ajouterJours, jeudiDe, coutParPortion, filtrerRecettes, alimentsDe, requeteMagasin,
} from './planner.js?v=9f153f42';
import {
  PROTEINES, validerRecette, assainirPerso, fusionner, creerId, cataloguer, analyserIngredient, ligneIngredient,
  analyserTexte, marquerVedettes, lienSur, noter, commenter, retirerCommentaire, reunirAvis, estEcartee, NOTE_MIN_PROPOSEE,
} from './recettes.js?v=8a901289';
import { genererCode, nettoyerCode, formaterCode, adresseBase, creerSync } from './sync.js?v=44368ff9';

const CLE_STOCKAGE = 'menu-semaine-v1';
const CLE_FOYER = 'menu-semaine-foyer';
const CLE_RECETTES = 'menu-semaine-recettes';
const PORTIONS_DEFAUT = 4;
const PORTIONS_MIN = 1;
const PORTIONS_MAX = 12;
const NB_JOURS = JOURS.length;
const UNITES_MANUELLES = ['lb', 'kg', 'ch'];
const SUFFIXE_PRIX = { lb: '/lb', kg: '/kg', '100g': '/100 g', ch: ' ch.' };

const $ = (id) => document.getElementById(id);

/** Crée un élément. Le contenu passe toujours par du texte, jamais par du HTML. */
function h(balise, attributs = {}, ...enfants) {
  const el = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(attributs)) {
    if (valeur === false || valeur === null || valeur === undefined) continue;
    if (nom === 'class') el.className = valeur;
    else if (nom.startsWith('on')) el.addEventListener(nom.slice(2), valeur);
    else el.setAttribute(nom, valeur === true ? '' : valeur);
  }
  el.append(...enfants.flat().filter((e) => e !== null && e !== undefined && e !== false));
  return el;
}

// ---------- État ----------

function etatParDefaut() {
  return {
    portions: PORTIONS_DEFAUT,
    detaillants: DETAILLANTS.map((nom) => ({ nom, actif: true })),
    semaine: null,
    source: null,
    tour: 0,
    menu: Array(NB_JOURS).fill(null),
    verrous: Array(NB_JOURS).fill(false),
    sautes: Array(NB_JOURS).fill(false), // jours sans souper prévu, pour la semaine en cours
    exclus: Array.from({ length: NB_JOURS }, () => []),
    precedents: [],
    coches: [],
    manuels: [],
    evites: [],
  };
}

const texte = (v) => (typeof v === 'string' ? v : null);
const textes = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/** Reconstruit un état sûr à partir de n'importe quelle valeur sauvegardée. */
function assainir(brut) {
  const etat = etatParDefaut();
  if (!brut || typeof brut !== 'object') return etat;

  if (Number.isInteger(brut.portions) && brut.portions >= PORTIONS_MIN && brut.portions <= PORTIONS_MAX) {
    etat.portions = brut.portions;
  }
  if (Array.isArray(brut.detaillants)) {
    const connus = brut.detaillants.filter((d) => d && DETAILLANTS.includes(d.nom));
    const noms = [...new Set(connus.map((d) => d.nom))];
    etat.detaillants = [
      ...noms.map((nom) => ({ nom, actif: connus.find((d) => d.nom === nom).actif !== false })),
      ...DETAILLANTS.filter((nom) => !noms.includes(nom)).map((nom) => ({ nom, actif: true })),
    ];
  }
  etat.semaine = texte(brut.semaine);
  etat.source = texte(brut.source);
  if (Number.isInteger(brut.tour) && brut.tour >= 0) etat.tour = brut.tour;
  if (Array.isArray(brut.menu)) etat.menu = etat.menu.map((_, i) => texte(brut.menu[i]));
  if (Array.isArray(brut.verrous)) etat.verrous = etat.verrous.map((_, i) => brut.verrous[i] === true);
  if (Array.isArray(brut.sautes)) etat.sautes = etat.sautes.map((_, i) => brut.sautes[i] === true);
  if (Array.isArray(brut.exclus)) etat.exclus = etat.exclus.map((_, i) => textes(brut.exclus[i]));
  etat.precedents = textes(brut.precedents);
  etat.coches = textes(brut.coches);
  etat.evites = [...new Set(textes(brut.evites))];
  if (Array.isArray(brut.manuels)) {
    etat.manuels = brut.manuels.filter((a) => a && DETAILLANTS.includes(a.detaillant)
      && typeof a.nom === 'string' && a.nom.trim()
      && typeof a.prix === 'number' && Number.isFinite(a.prix) && a.prix > 0
      && UNITES_MANUELLES.includes(a.unite))
      .map((a) => ({ detaillant: a.detaillant, nom: a.nom, prix: a.prix, unite: a.unite, manuel: true }));
  }
  return etat;
}

function lireEtat() {
  try {
    return assainir(JSON.parse(localStorage.getItem(CLE_STOCKAGE)));
  } catch {
    return etatParDefaut();
  }
}

function sauver() {
  const texteEtat = JSON.stringify(etat);
  const change = texteEtat !== dernierTexte;
  dernierTexte = texteEtat;
  try {
    localStorage.setItem(CLE_STOCKAGE, texteEtat);
  } catch {
    // Stockage indisponible (navigation privée, quota) : l'app reste utilisable sans mémoire.
  }
  if (!change) return;
  // Un vrai changement : on l'horodate et on l'envoie aux autres appareils du foyer.
  foyer.maj = Date.now();
  sauverFoyer();
  sync?.envoyer(texteEtat, foyer.maj);
}

let etat = etatParDefaut();
let fournies = []; // recettes livrées avec l'app (recipes.json)
let perso = { recettes: [], masquees: [], avis: {} }; // recettes ajoutées ou modifiées, et recettes à ne plus proposer
let recettes = []; // fournies + personnelles, voir fusionner()
let speciaux = { semaine: null, genere: null, articles: [] };
let prixCourants = null; // prix courants estimés; null si le fichier n'a pas pu être chargé
let ouvert = null; // index du repas dont le détail est déplié
let dernierTexte = null; // dernier état enregistré, pour repérer les vrais changements

// Synchronisation entre appareils (voir sync.js)
let baseSync = null; // adresse de la base Firebase; null si non configurée
// maj et majRecettes : horodatages du dernier changement de l'état et des recettes personnelles
let foyer = { code: null, appareil: '', maj: 0, majRecettes: 0 };
let sync = null;
let statutSync = '';

// ---------- Données dérivées ----------

const actifs = () => etat.detaillants.filter((d) => d.actif).map((d) => d.nom);
const recetteDe = (id) => recettes.find((r) => r.id === id) ?? null;
/** Recettes qu'on peut proposer : celles sans aliment à éviter. */
const permises = () => filtrerRecettes(recettes.filter((r) => !r.masquee), etat.evites);
/**
 * Recettes parmi lesquelles choisir un nouveau repas : les recettes permises, sans celles
 * notées trop bas. Les repas déjà au menu (`dejaAuMenu`) restent utilisables même mal notés :
 * une note basse écarte la recette des prochaines propositions, elle ne vide pas la semaine en cours.
 */
function aProposer(dejaAuMenu) {
  const gardes = new Set(dejaAuMenu.filter(Boolean));
  return permises().filter((r) => gardes.has(r.id) || !estEcartee(perso, r.id));
}

const graine = () => (etat.tour ? `${etat.semaine}#${etat.tour}` : etat.semaine);

function articles() {
  const fin = ajouterJours(etat.semaine, 6);
  const duFichier = articlesValides(speciaux, dateLocale());
  return [...duFichier, ...etat.manuels.map((a) => ({ ...a, texte: '', valideJusqua: fin }))];
}

/** Remplit les cases vides ou invalides; `garder` dit quelles cases conserver. */
function proposer(garder) {
  const disponibles = permises();
  const verrouilles = etat.menu.map((id, i) => (garder(i) && disponibles.some((r) => r.id === id) ? id : null));
  etat.menu = proposerMenu({
    recettes: aProposer(verrouilles), articles: articles(), detaillantsActifs: actifs(), semaine: graine(),
    verrouilles, precedents: etat.precedents, sautes: etat.sautes,
  });
}

/** Aligne l'état sur la semaine courante et sur les spéciaux chargés. */
function synchroniser() {
  const valides = articlesValides(speciaux, dateLocale()).length > 0;
  const semaine = jeudiDe();
  const source = valides ? String(speciaux.genere ?? speciaux.semaine ?? 'fichier') : null;

  if (etat.semaine !== semaine) {
    const anciens = etat.menu.filter(Boolean);
    etat = {
      ...etatParDefaut(), portions: etat.portions, detaillants: etat.detaillants, evites: etat.evites,
      precedents: anciens, semaine, source,
    };
    proposer(() => false);
  } else if (source && (!etat.source || source > etat.source)) {
    // Des spéciaux plus récents sont arrivés : on repropose tout sauf les repas verrouillés.
    // (Jamais vers l'arrière : un appareil dont le fichier est en retard ne défait pas le menu des autres.)
    etat.source = source;
    etat.exclus = Array.from({ length: NB_JOURS }, () => []);
    proposer((i) => etat.verrous[i]);
  } else if (etat.menu.some((id, i) => (etat.sautes[i] ? id !== null : !permises().some((r) => r.id === id)))) {
    proposer(() => true);
  }
  etat.verrous = etat.verrous.map((v, i) => v && Boolean(etat.menu[i]));
}

// ---------- Affichage ----------

const dateCourte = new Intl.DateTimeFormat('fr-CA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const jourLisible = (iso) => dateCourte.format(new Date(`${iso}T00:00:00Z`));
const argent = new Intl.NumberFormat('fr-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function prixLisible(article) {
  if (typeof article.prix !== 'number' || !Number.isFinite(article.prix)) return article.texte || 'en spécial';
  const suffixe = SUFFIXE_PRIX[article.unite] ?? (article.texte ? ` (${article.texte})` : '');
  return `${argent.format(article.prix)} $${suffixe}`;
}

function afficherEntete() {
  $('periode').textContent = `Du jeudi ${jourLisible(etat.semaine)} au mercredi ${jourLisible(ajouterJours(etat.semaine, 6))}`;
  $('bandeau').hidden = articles().length > 0;
  $('portions-valeur').textContent = String(etat.portions);
  $('portions-moins').disabled = etat.portions <= PORTIONS_MIN;
  $('portions-plus').disabled = etat.portions >= PORTIONS_MAX;
}

function detailsRepas(recette) {
  const echelle = etat.portions / recette.portions;
  return h('div', { class: 'details' },
    h('h4', {}, `Ingrédients pour ${etat.portions} portions`),
    h('ul', {}, recette.ingredients.map((ing) => h('li', {},
      ing.base ? ing.nom : `${ing.nom} — ${formaterQuantite(ing.quantite * echelle, ing.unite)}`))),
    recette.etapes.length > 0 && h('h4', {}, 'Préparation'),
    recette.etapes.length > 0 && h('ol', {}, recette.etapes.map((etape) => h('li', {}, etape))),
    recette.source && h('p', {}, h('a', { href: lienSur(recette.source), target: '_blank', rel: 'noopener noreferrer' }, 'Voir la publication d\'origine')),
    blocAvis(recette.id, 'menu'));
}

// ---------- Notes et commentaires ----------

const dateLongue = new Intl.DateTimeFormat('fr-CA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const noteDe = (id) => perso.avis[id]?.note ?? 0;

function changerAvis(nouveau) {
  if (nouveau === perso) return;
  perso = nouveau;
  enregistrerPerso();
}

/** Étoiles, commentaires et champ d'ajout pour une recette. `contexte` distingue le menu du livre. */
function blocAvis(id, contexte) {
  const { note = 0, commentaires = [] } = perso.avis[id] ?? {};
  const champ = h('textarea', { rows: 2, maxlength: 500, 'aria-label': 'Nouveau commentaire', placeholder: 'Un commentaire? (ex. doubler la sauce)', 'data-focus': `commentaire-${contexte}` });
  return h('div', { class: 'avis' },
    h('h4', {}, 'Note et commentaires'),
    h('div', { class: 'etoiles', role: 'group', 'aria-label': 'Note' },
      [1, 2, 3, 4, 5].map((n) => h('button', {
        type: 'button', class: 'etoile', 'aria-pressed': String(n <= note), 'aria-label': `Noter ${n} sur 5`,
        'data-focus': `note-${contexte}-${n}`, onclick: () => changerAvis(noter(perso, id, n)),
      }, n <= note ? '★' : '☆')),
      h('span', { class: 'note-texte' }, note > 0 ? `${note} sur 5` : 'Pas encore notée')),
    estEcartee(perso, id) && h('p', { class: 'aide ecartee' }, `Moins de ${NOTE_MIN_PROPOSEE} étoiles : cette recette ne sera plus proposée dans le menu.`),
    commentaires.length > 0 && h('ul', { class: 'commentaires' }, commentaires.map((c, i) => h('li', {},
      h('p', {}, c.texte),
      h('div', { class: 'commentaire-pied' },
        h('span', {}, c.date ? dateLongue.format(new Date(`${c.date}T00:00:00Z`)) : ''),
        h('button', { type: 'button', class: 'discret', 'aria-label': `Retirer le commentaire « ${c.texte.slice(0, 40)} »`, onclick: () => changerAvis(retirerCommentaire(perso, id, i)) }, 'Retirer'))))),
    champ,
    h('button', {
      type: 'button', class: 'ajouter-commentaire', 'data-focus': `ajouter-commentaire-${contexte}`,
      onclick: () => changerAvis(commenter(perso, id, champ.value, dateLocale())),
    }, 'Ajouter le commentaire'));
}

function afficherMenu() {
  const liste = articles();
  const magasins = actifs();
  let total = 0;
  $('menu').replaceChildren(...etat.menu.map((id, i) => {
    const recette = recetteDe(id);
    if (etat.sautes[i]) {
      return h('li', { class: 'repas saute', 'data-jour': i },
        h('div', { class: 'repas-ligne' },
          h('span', { class: 'jour' }, JOURS[i]),
          h('span', { class: 'repas-nom vide' }, 'Pas de souper prévu'),
          h('div', { class: 'repas-actions sans-impression' },
            h('button', {
              type: 'button', class: 'sauter', 'aria-pressed': 'true', 'data-focus': `sauter-${i}`,
              'aria-label': `Remettre un repas ${JOURS[i]}`, onclick: () => sauterJour(i, false),
            }, 'Remettre un repas'))));
    }
    if (!recette) {
      return h('li', { class: 'repas', 'data-jour': i },
        h('div', { class: 'repas-ligne' }, h('span', { class: 'jour' }, JOURS[i]), h('span', { class: 'repas-nom vide' }, '—')));
    }
    const rabais = pointage(recette, liste, magasins);
    const cout = coutParPortion(recette, prixCourants, liste, magasins);
    if (cout !== null) total += cout * etat.portions;
    const deplie = ouvert === i;
    return h('li', { class: 'repas', 'data-jour': i },
      h('div', { class: 'repas-ligne' },
        h('span', { class: 'jour' }, JOURS[i]),
        h('div', {},
          h('button', {
            type: 'button', class: 'repas-nom', 'aria-expanded': String(deplie), 'data-focus': `nom-${i}`,
            onclick: () => { ouvert = deplie ? null : i; garderFocus(afficherMenu); },
          }, recette.nom),
          h('p', { class: 'repas-meta' },
            h('span', {}, `${recette.minutes} min`),
            noteDe(recette.id) > 0 && h('span', { class: 'note', 'aria-label': `Note : ${noteDe(recette.id)} sur 5` }, `★ ${noteDe(recette.id)}`),
            cout !== null && h('span', { class: 'cout' }, `environ ${argent.format(cout)} $/portion`),
            rabais > 0 && h('span', { class: 'rabais' }, `${rabais} rabais`))),
        h('div', { class: 'repas-actions sans-impression' },
          h('button', {
            type: 'button', class: 'recette', 'aria-expanded': String(deplie), 'data-focus': `recette-${i}`,
            'aria-label': `${deplie ? 'Masquer' : 'Voir'} la recette de ${JOURS[i]}`,
            onclick: () => { ouvert = deplie ? null : i; garderFocus(afficherMenu); },
          }, deplie ? 'Masquer la recette' : 'Voir la recette'),
          h('button', { type: 'button', class: 'changer', 'data-focus': `changer-${i}`, 'aria-label': `Changer le repas de ${JOURS[i]}`, onclick: () => changer(i) }, 'Changer'),
          h('button', {
            type: 'button', class: 'verrou', 'aria-pressed': String(etat.verrous[i]), 'data-focus': `verrou-${i}`,
            'aria-label': `Garder le repas de ${JOURS[i]}`, onclick: () => basculerVerrou(i),
          }, etat.verrous[i] ? 'Gardé' : 'Garder'),
          h('button', {
            type: 'button', class: 'sauter', 'aria-pressed': 'false', 'data-focus': `sauter-${i}`,
            'aria-label': `Pas de repas ${JOURS[i]}`, onclick: () => sauterJour(i, true),
          }, 'Pas de repas')),
        deplie && detailsRepas(recette)));
  }));
  $('total').textContent = total > 0
    ? `Coût estimé de la semaine : environ ${Math.round(total)} $ pour ${etat.portions} portions par souper. Estimation à partir de prix courants approximatifs et des rabais au poids.`
    : '';
}

/** Détaillants dont le site permet de retrouver un article du circulaire pour le commander. */
const COMMANDE_EN_LIGNE = {
  Maxi: { site: 'maxi.ca', recherche: (q) => `https://www.maxi.ca/fr/search?search-bar=${encodeURIComponent(q)}` },
  'Super C': { site: 'superc.ca', recherche: (q) => `https://www.superc.ca/recherche?filter=${encodeURIComponent(q)}` },
  Walmart: { site: 'walmart.ca', recherche: (q) => `https://www.walmart.ca/fr/search?q=${encodeURIComponent(q)}` },
  // L'épicerie en ligne d'IGA est sur voila.ca; iga.ca n'a plus de recherche de produits.
  IGA: { site: 'voila.ca (IGA)', recherche: (q) => `https://voila.ca/search?q=${encodeURIComponent(q)}` },
};

function ligneAchat(ligne, avecQuantite) {
  const coche = etat.coches.includes(ligne.cle);
  const offre = ligne.offre && h('span', { class: 'offre' },
    `${ligne.offre.nom} — `, h('span', { class: 'prix' }, prixLisible(ligne.offre)),
    ligne.autres.map((a) => ` · aussi en spécial chez ${a.detaillant} (${prixLisible(a)})`));
  // Aucun magasin n'ouvre son panier de l'extérieur : le lien ouvre la recherche de l'article sur leur site.
  // Article en spécial : le lien suit son magasin. Article hors spécial ou garde-manger : le premier de mes magasins.
  const magasin = ligne.offre ? ligne.offre.detaillant : actifs().find((d) => COMMANDE_EN_LIGNE[d]);
  const commande = actifs().includes(magasin) ? COMMANDE_EN_LIGNE[magasin] : undefined;
  const element = h('li', { class: coche ? 'ligne cochee' : 'ligne', 'data-cle': ligne.cle, 'data-quantite': avecQuantite ? ligne.quantite : null },
    h('label', {},
      h('input', {
        type: 'checkbox', checked: coche,
        onchange: (e) => { element.classList.toggle('cochee', e.target.checked); cocher(ligne.cle, e.target.checked); },
      }),
      h('span', { class: 'quoi' }, ligne.nom),
      h('span', { class: 'quantite' }, avecQuantite ? formaterQuantite(ligne.quantite, ligne.unite) : ''),
      offre),
    commande && h('a', {
      class: 'commander sans-impression', href: commande.recherche(requeteMagasin(ligne.offre?.nom, ligne.nom)), target: '_blank', rel: 'noopener noreferrer',
    }, `Commander sur ${commande.site}`));
  return element;
}

function groupe(titre, lignes, { classe = 'groupe', detaillant = null, avecQuantite = true } = {}) {
  return h('section', { class: classe, 'data-detaillant': detaillant },
    h('h3', {}, titre),
    h('ul', { class: 'lignes' }, lignes.map((l) => ligneAchat(l, avecQuantite))));
}

function calculerListe() {
  return listeAchats({
    menu: etat.menu, recettes, articles: articles(), detaillantsActifs: actifs(), portions: etat.portions,
  });
}

function afficherListe() {
  const liste = calculerListe();
  const blocs = [
    ...liste.parDetaillant.map((d) => groupe(d.detaillant, d.lignes, { classe: 'magasin', detaillant: d.detaillant })),
    liste.ailleurs.length > 0 && groupe('Pas en spécial — n\'importe où', liste.ailleurs),
    liste.gardeManger.length > 0 && groupe('Garde-manger — à vérifier', liste.gardeManger, { avecQuantite: false }),
  ].filter(Boolean);
  $('liste').replaceChildren(...(blocs.length > 0 ? blocs : [h('p', { class: 'vide' }, 'Aucun repas au menu.')]));
}

function afficherReglages() {
  $('liste-detaillants').replaceChildren(...etat.detaillants.map((d, i) => h('li', {},
    h('label', {},
      h('input', { type: 'checkbox', checked: d.actif, 'data-detaillant': d.nom, 'data-focus': `magasin-${d.nom}`, onchange: (e) => activerDetaillant(i, e.target.checked) }),
      d.nom),
    h('button', { type: 'button', disabled: i === 0, 'data-focus': `monter-${d.nom}`, 'aria-label': `Monter ${d.nom}`, onclick: () => deplacerDetaillant(i, -1) }, '↑'),
    h('button', { type: 'button', disabled: i === etat.detaillants.length - 1, 'data-focus': `descendre-${d.nom}`, 'aria-label': `Descendre ${d.nom}`, onclick: () => deplacerDetaillant(i, 1) }, '↓'))));

  const choix = $('form-manuel').elements.detaillant;
  const choisi = choix.value;
  choix.replaceChildren(...etat.detaillants.map((d) => h('option', { value: d.nom }, d.nom)));
  if (choisi) choix.value = choisi;

  $('liste-evites').replaceChildren(...alimentsDe(recettes).map((a) => h('li', {},
    h('label', {},
      h('input', {
        type: 'checkbox', checked: etat.evites.includes(a.cle), 'data-aliment': a.cle, 'data-focus': `evite-${a.cle}`,
        onchange: (e) => eviter(a.cle, e.target.checked),
      }),
      a.nom))));
  const restantes = permises().length;
  $('evites-etat').textContent = etat.evites.length === 0
    ? ''
    : `${restantes} recette${restantes > 1 ? 's' : ''} sur ${recettes.length} encore proposée${restantes > 1 ? 's' : ''}.`;

  afficherSync($('sync-message').textContent);

  $('liste-manuels').replaceChildren(...etat.manuels.map((a, i) => h('li', {},
    h('span', {}, `${a.detaillant} : ${a.nom} — ${prixLisible(a)}`),
    h('button', { type: 'button', 'aria-label': `Retirer ${a.nom}`, onclick: () => retirerManuel(i) }, 'Retirer'))));
}

/** Les listes sont reconstruites à chaque affichage : on remet le focus où il était. */
function garderFocus(redessiner) {
  const cle = document.activeElement?.dataset?.focus;
  redessiner();
  if (!cle) return;
  const cible = document.querySelector(`[data-focus="${CSS.escape(cle)}"]`);
  if (!cible) return;
  const repli = cible.disabled ? cible.closest('li')?.querySelector('button:not(:disabled), input') : cible;
  repli?.focus();
}

function annoncer(message) {
  $('annonce').textContent = message;
}

function afficher() {
  garderFocus(() => {
    afficherEntete();
    afficherMenu();
    afficherListe();
    afficherReglages();
  });
}

function valider() {
  sauver();
  afficher();
}

// ---------- Actions ----------

function changer(index) {
  const courant = etat.menu[index];
  if (courant) etat.exclus[index] = [...new Set([...etat.exclus[index], courant])];
  const neuf = remplacer({
    menu: etat.menu, index, recettes: aProposer(etat.menu), articles: articles(), detaillantsActifs: actifs(),
    semaine: graine(), precedents: etat.precedents, exclus: etat.exclus[index], sautes: etat.sautes,
  });
  // Toutes les recettes ont été refusées pour ce jour : on recommence le tour.
  if (etat.exclus[index].includes(neuf[index])) etat.exclus[index] = [];
  etat.menu = neuf;
  etat.verrous[index] = false;
  if (ouvert === index) ouvert = null;
  valider();
  annoncer(`${JOURS[index]} : ${recetteDe(neuf[index])?.nom ?? 'aucun repas'}`);
}

function basculerVerrou(index) {
  etat.verrous[index] = !etat.verrous[index];
  valider();
}

/** Marque un jour sans souper (restaurant, invitation…), ou y remet un repas. Vaut pour la semaine en cours. */
function sauterJour(index, saute) {
  etat.sautes[index] = saute;
  if (saute) {
    etat.menu[index] = null;
    etat.verrous[index] = false;
    etat.exclus[index] = [];
    if (ouvert === index) ouvert = null;
  } else {
    proposer(() => true); // seul ce jour est vide : les autres repas ne bougent pas
  }
  valider();
  annoncer(saute ? `${JOURS[index]} : pas de souper prévu` : `${JOURS[index]} : ${recetteDe(etat.menu[index])?.nom ?? 'aucun repas'}`);
}

function reproposer() {
  etat.tour += 1;
  etat.exclus = Array.from({ length: NB_JOURS }, () => []);
  ouvert = null;
  proposer((i) => etat.verrous[i]);
  valider();
  annoncer('Nouveau menu proposé.');
}

function changerPortions(delta) {
  etat.portions = Math.min(PORTIONS_MAX, Math.max(PORTIONS_MIN, etat.portions + delta));
  valider();
}

function cocher(cle, coche) {
  etat.coches = coche ? [...new Set([...etat.coches, cle])] : etat.coches.filter((c) => c !== cle);
  sauver();
}

function activerDetaillant(index, actif) {
  etat.detaillants[index].actif = actif;
  valider();
}

function deplacerDetaillant(index, sens) {
  const cible = index + sens;
  if (cible < 0 || cible >= etat.detaillants.length) return;
  const liste = [...etat.detaillants];
  [liste[index], liste[cible]] = [liste[cible], liste[index]];
  etat.detaillants = liste;
  valider();
}

function eviter(cle, evite) {
  etat.evites = evite ? [...new Set([...etat.evites, cle])] : etat.evites.filter((c) => c !== cle);
  // Les repas encore permis restent en place; seuls ceux qui contiennent l'aliment sont remplacés.
  const disponibles = permises();
  etat.verrous = etat.verrous.map((v, i) => v && disponibles.some((r) => r.id === etat.menu[i]));
  ouvert = null;
  proposer(() => true);
  valider();
}

function ajouterManuel(evenement) {
  evenement.preventDefault();
  const form = evenement.currentTarget;
  const erreur = $('manuel-erreur');
  const nom = form.elements.nom.value.trim();
  const prix = Number(form.elements.prix.value.trim().replace(/\s|\$/g, '').replace(',', '.'));
  const detaillant = form.elements.detaillant.value;
  const unite = form.elements.unite.value;
  if (!nom || !DETAILLANTS.includes(detaillant) || !UNITES_MANUELLES.includes(unite)) return;
  if (!Number.isFinite(prix) || prix <= 0) {
    erreur.textContent = 'Entrez un prix comme 4,99.';
    erreur.hidden = false;
    form.elements.prix.focus();
    return;
  }
  erreur.hidden = true;
  etat.manuels = [...etat.manuels, { detaillant, nom, prix, unite, manuel: true }];
  form.elements.nom.value = '';
  form.elements.prix.value = '';
  proposer((i) => etat.verrous[i]);
  valider();
}

function retirerManuel(index) {
  etat.manuels = etat.manuels.filter((_, i) => i !== index);
  valider();
}

function texteListe() {
  const liste = calculerListe();
  const bloc = (titre, lignes, avecQuantite = true) => [
    titre,
    ...lignes.map((l) => {
      const quantite = avecQuantite ? ` — ${formaterQuantite(l.quantite, l.unite)}` : '';
      const prix = l.offre ? ` (${prixLisible(l.offre)})` : '';
      return `☐ ${l.nom}${quantite}${prix}`;
    }),
    '',
  ];
  return [
    ...liste.parDetaillant.flatMap((d) => bloc(d.detaillant.toUpperCase(), d.lignes)),
    ...(liste.ailleurs.length ? bloc('PAS EN SPÉCIAL', liste.ailleurs) : []),
    ...(liste.gardeManger.length ? bloc('GARDE-MANGER — À VÉRIFIER', liste.gardeManger, false) : []),
  ].join('\n').trim();
}

async function copier() {
  const bouton = $('copier');
  try {
    await navigator.clipboard.writeText(texteListe());
    bouton.textContent = 'Copié';
  } catch {
    bouton.textContent = 'Copie impossible';
  }
  setTimeout(() => { bouton.textContent = 'Copier'; }, 2000);
}

// ---------- Livre de recettes ----------

function lirePerso() {
  try {
    return assainirPerso(JSON.parse(localStorage.getItem(CLE_RECETTES)));
  } catch {
    return assainirPerso(null);
  }
}

function ecrirePerso() {
  try {
    localStorage.setItem(CLE_RECETTES, JSON.stringify(perso));
  } catch {
    // Voir sauver().
  }
}

/** Les recettes ont changé (ici ou sur un autre appareil) : on refait la banque et le menu suit. */
function appliquerPerso() {
  recettes = fusionner(fournies, perso);
  if (ouvert !== null && !recetteDe(etat.menu[ouvert])) ouvert = null;
  synchroniser(); // remplace les repas dont la recette a été supprimée ou masquée
  valider();
  garderFocus(afficherLivre);
}

/** Enregistre un changement fait sur cet appareil et l'envoie au foyer. */
function enregistrerPerso() {
  ecrirePerso();
  foyer.majRecettes = Date.now();
  sauverFoyer();
  sync?.envoyerRecettes(JSON.stringify(perso), foyer.majRecettes);
  appliquerPerso();
}

/** Prend les recettes du foyer si elles sont plus récentes. Retourne true si elles ont été prises. */
function adopterRecettes(valeur) {
  if (typeof valeur?.recettes !== 'string' || !(valeur.majRecettes > foyer.majRecettes)) return false;
  let brut;
  try {
    brut = JSON.parse(valeur.recettes);
  } catch {
    return false;
  }
  perso = assainirPerso(brut);
  foyer.majRecettes = valeur.majRecettes;
  ecrirePerso();
  sauverFoyer();
  return true;
}

function recevoirRecettes(valeur) {
  if (adopterRecettes(valeur)) appliquerPerso();
}

/** Le foyer n'a aucune recette enregistrée alors que cet appareil en a : on les y remet. */
function renvoyerRecettes() {
  if (foyer.majRecettes > 0 && (perso.recettes.length > 0 || perso.masquees.length > 0)) {
    sync?.envoyerRecettes(JSON.stringify(perso), foyer.majRecettes);
  }
}

const NOMS_PROTEINES = Object.fromEntries(PROTEINES);
const ETIQUETTES = { ajoutee: 'Ajoutée', modifiee: 'Modifiée' };
let enEdition = null; // recette ouverte dans l'éditeur; null pour une nouvelle recette

function afficherLivre() {
  const cherche = normaliser($('recherche-recettes').value);
  const trouvees = recettes.filter((r) => !cherche
    || normaliser(r.nom).includes(cherche)
    || r.ingredients.some((ing) => normaliser(ing.nom).includes(cherche)));
  $('compte-recettes').textContent = cherche
    ? `${trouvees.length} recette${trouvees.length > 1 ? 's' : ''} sur ${recettes.length}`
    : `${recettes.length} recettes`;
  $('liste-recettes').replaceChildren(...[...trouvees]
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
    .map((r) => h('li', {},
      h('button', { type: 'button', 'data-recette': r.id, onclick: () => ouvrirEditeur(r) },
        h('span', { class: 'recette-nom' }, r.nom),
        h('span', { class: 'recette-meta' },
          `${r.minutes} min · ${NOMS_PROTEINES[r.proteine] ?? 'Autre'}`,
          noteDe(r.id) > 0 && h('span', { class: 'note', 'aria-label': `Note : ${noteDe(r.id)} sur 5` }, `★ ${noteDe(r.id)}`),
          ETIQUETTES[r.origine] && h('span', { class: 'etiquette' }, ETIQUETTES[r.origine]),
          (r.masquee || estEcartee(perso, r.id)) && h('span', { class: 'etiquette masquee' }, 'Non proposée'))))));
  // Note et commentaires de la recette ouverte dans l'éditeur (rien pour une nouvelle recette)
  $('editeur-avis').replaceChildren(...(enEdition ? [blocAvis(enEdition.id, 'livre')] : []));
}

function montrerVue(editeur) {
  $('livre-liste-vue').hidden = editeur;
  $('editeur').hidden = !editeur;
}

function ouvrirEditeur(recette) {
  enEdition = recette;
  const champs = $('editeur').elements;
  $('titre-editeur').textContent = recette ? 'Modifier la recette' : 'Nouvelle recette';
  champs.nom.value = recette?.nom ?? '';
  champs.minutes.value = recette?.minutes ?? 30;
  champs.portions.value = recette?.portions ?? PORTIONS_DEFAUT;
  champs.proteine.value = recette?.proteine ?? 'autre';
  champs.ingredients.value = (recette?.ingredients ?? []).map(ligneIngredient).join('\n');
  champs.etapes.value = (recette?.etapes ?? []).join('\n');
  champs.source.value = recette?.source ?? '';
  champs.masquee.checked = Boolean(recette?.masquee);
  $('supprimer-recette').hidden = recette?.origine !== 'ajoutee';
  $('retablir-recette').hidden = recette?.origine !== 'modifiee';
  $('import').hidden = Boolean(recette);
  $('import').open = false;
  $('import-texte').value = '';
  $('import-message').textContent = '';
  $('editeur-erreur').textContent = '';
  afficherLivre();
  montrerVue(true);
  $('livre').scrollTop = 0;
}

function importerTexte() {
  const analyse = analyserTexte($('import-texte').value);
  const champs = $('editeur').elements;
  if (analyse.ingredients.length === 0 && analyse.etapes.length === 0) {
    $('import-message').textContent = 'Aucune recette reconnue dans ce texte. Si la recette n\'est que dans la vidéo, il faut la saisir à la main.';
    if (analyse.source) champs.source.value = analyse.source;
    return;
  }
  if (analyse.nom) champs.nom.value = analyse.nom;
  champs.ingredients.value = marquerVedettes(analyse.ingredients, cataloguer(recettes)).join('\n');
  champs.etapes.value = analyse.etapes.join('\n');
  if (analyse.source) champs.source.value = analyse.source;
  $('import-message').textContent = `${analyse.ingredients.length} ingrédient${analyse.ingredients.length > 1 ? 's' : ''} et ${analyse.etapes.length} étape${analyse.etapes.length > 1 ? 's' : ''} reconnus. Vérifiez et corrigez avant d'enregistrer.`;
  $('import').open = false;
}

const lignesDe = (texteBrut) => texteBrut.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

function enregistrerRecette(evenement) {
  evenement.preventDefault();
  const champs = evenement.currentTarget.elements;
  const erreur = $('editeur-erreur');
  const catalogue = cataloguer(recettes);
  const recette = validerRecette({
    id: enEdition?.id ?? creerId(champs.nom.value, recettes.map((r) => r.id)),
    nom: champs.nom.value,
    minutes: Number(champs.minutes.value),
    portions: Number(champs.portions.value),
    proteine: champs.proteine.value,
    ingredients: lignesDe(champs.ingredients.value).map((l) => analyserIngredient(l, catalogue)).filter(Boolean),
    etapes: lignesDe(champs.etapes.value),
    source: champs.source.value,
  });
  if (!recette) {
    erreur.textContent = 'Il faut un nom et au moins un ingrédient.';
    return;
  }
  if (champs.source.value.trim() && !recette.source) {
    erreur.textContent = 'Le lien doit commencer par https://';
    champs.source.focus();
    return;
  }
  erreur.textContent = '';

  // Une recette fournie enregistrée sans changement ne devient pas une recette « modifiée ».
  const originale = fournies.find((r) => r.id === recette.id);
  const identique = originale && JSON.stringify(validerRecette(originale)) === JSON.stringify(recette);
  const autres = perso.recettes.filter((r) => r.id !== recette.id);
  const masquees = perso.masquees.filter((id) => id !== recette.id);
  perso = assainirPerso({
    recettes: identique ? autres : [...autres, recette],
    masquees: champs.masquee.checked ? [...masquees, recette.id] : masquees,
    avis: perso.avis,
  });
  enEdition = null;
  enregistrerPerso();
  montrerVue(false);
  annoncer(`Recette enregistrée : ${recette.nom}`);
}

/** Retire une recette ajoutée, ou annule les modifications d'une recette fournie. */
function retirerRecette(question) {
  if (!enEdition || !window.confirm(question)) return;
  perso = assainirPerso({
    recettes: perso.recettes.filter((r) => r.id !== enEdition.id),
    masquees: perso.masquees.filter((id) => id !== enEdition.id || enEdition.origine === 'modifiee'),
    // Les avis suivent la recette : ils disparaissent seulement si elle est supprimée.
    avis: Object.fromEntries(Object.entries(perso.avis).filter(([id]) => id !== enEdition.id || enEdition.origine === 'modifiee')),
  });
  enEdition = null;
  enregistrerPerso();
  montrerVue(false);
}

function brancherLivre() {
  $('editeur').elements.proteine.replaceChildren(...PROTEINES.map(([cle, nom]) => h('option', { value: cle }, nom)));
  $('ouvrir-livre').addEventListener('click', () => {
    $('recherche-recettes').value = '';
    montrerVue(false);
    afficherLivre();
    $('livre').showModal();
  });
  $('fermer-livre').addEventListener('click', () => $('livre').close());
  $('recherche-recettes').addEventListener('input', afficherLivre);
  $('nouvelle-recette').addEventListener('click', () => ouvrirEditeur(null));
  $('annuler-recette').addEventListener('click', () => { enEdition = null; montrerVue(false); });
  $('import-analyser').addEventListener('click', importerTexte);
  $('editeur').addEventListener('submit', enregistrerRecette);
  $('supprimer-recette').addEventListener('click', () => retirerRecette(`Supprimer « ${enEdition.nom} »?`));
  $('retablir-recette').addEventListener('click', () => retirerRecette(`Rétablir la version d'origine de « ${enEdition.nom} »?`));
}

// ---------- Synchronisation ----------

const TEXTES_SYNC = {
  synchronise: 'Synchronisé.',
  envoi: 'Envoi en cours…',
  'hors-ligne': 'Hors ligne : les changements seront envoyés au retour de la connexion.',
  erreur: 'La base de données refuse l\'accès. Vérifiez la configuration Firebase.',
};

function lireFoyer() {
  let brut = null;
  try {
    brut = JSON.parse(localStorage.getItem(CLE_FOYER));
  } catch {
    // Stockage indisponible ou contenu illisible : on repart d'un appareil neuf.
  }
  return {
    code: nettoyerCode(brut?.code),
    appareil: typeof brut?.appareil === 'string' && /^[a-z0-9]{12}$/.test(brut.appareil) ? brut.appareil : genererCode().slice(0, 12),
    maj: Number.isFinite(brut?.maj) && brut.maj > 0 ? brut.maj : 0,
    majRecettes: Number.isFinite(brut?.majRecettes) && brut.majRecettes > 0 ? brut.majRecettes : 0,
  };
}

function sauverFoyer() {
  try {
    localStorage.setItem(CLE_FOYER, JSON.stringify(foyer));
  } catch {
    // Voir sauver().
  }
}

/** Remplace l'état local par celui reçu du foyer. Retourne false s'il est illisible. */
function adopter(valeur) {
  let brut;
  try {
    brut = JSON.parse(valeur.etat);
  } catch {
    return false;
  }
  etat = assainir(brut);
  dernierTexte = JSON.stringify(etat);
  foyer.maj = valeur.maj;
  sauverFoyer();
  return true;
}

/** Un autre appareil a changé quelque chose. */
function recevoir(valeur) {
  if (valeur.maj <= foyer.maj || !adopter(valeur)) return;
  if (ouvert !== null && !etat.menu[ouvert]) ouvert = null;
  synchroniser();
  valider(); // n'envoie rien, sauf si synchroniser() a dû ajuster l'état (nouvelle semaine)
}

function brancher() {
  sync = creerSync({
    base: baseSync, code: foyer.code, appareil: foyer.appareil, surReception: recevoir,
    surRecettes: recevoirRecettes, surRecettesAbsentes: renvoyerRecettes,
    surStatut: (statut) => { statutSync = statut; afficherSync(); },
  });
}

/** Rejoint un foyer (ou le crée s'il est vide). Retourne false si la base est injoignable. */
async function rejoindre(code) {
  sync?.arreter();
  foyer.code = code;
  brancher();
  const distant = await sync.lire();
  if (distant === undefined) {
    sync.arreter();
    sync = null;
    foyer.code = null;
    return false;
  }
  if (distant && adopter(distant)) ouvert = null;
  else dernierTexte = null; // foyer vide : on y dépose l'état de cet appareil

  // Les recettes ne sont jamais perdues en rejoignant : on réunit celles du foyer et celles de l'appareil.
  let duFoyer = null;
  try {
    if (typeof distant?.recettes === 'string') duFoyer = assainirPerso(JSON.parse(distant.recettes));
  } catch {
    // Recettes du foyer illisibles : on garde celles de l'appareil.
  }
  const ids = new Set((duFoyer?.recettes ?? []).map((r) => r.id));
  const reunies = assainirPerso({
    recettes: [...(duFoyer?.recettes ?? []), ...perso.recettes.filter((r) => !ids.has(r.id))],
    masquees: [...(duFoyer?.masquees ?? []), ...perso.masquees],
    avis: reunirAvis(duFoyer?.avis ?? {}, perso.avis),
  });
  const aChange = JSON.stringify(reunies) !== JSON.stringify(duFoyer ?? assainirPerso(null));
  perso = reunies;
  ecrirePerso();
  foyer.majRecettes = aChange ? Date.now() : (distant?.majRecettes ?? 0);
  if (aChange) sync.envoyerRecettes(JSON.stringify(perso), foyer.majRecettes);

  recettes = fusionner(fournies, perso);
  synchroniser();
  sauverFoyer();
  valider();
  afficherLivre();
  sync.ecouter();
  return true;
}

function quitter() {
  sync?.arreter();
  sync = null;
  foyer.code = null;
  statutSync = '';
  sauverFoyer();
  afficherSync();
}

function afficherSync(message = '') {
  $('section-sync').hidden = !baseSync;
  if (!baseSync) return;
  const membre = Boolean(foyer.code);
  $('sync-hors-foyer').hidden = membre;
  $('sync-en-foyer').hidden = !membre;
  $('sync-code').textContent = membre ? formaterCode(foyer.code) : '';
  $('sync-etat').textContent = membre ? (TEXTES_SYNC[statutSync] ?? '') : '';
  $('sync-message').textContent = message;
}

async function tenterDeRejoindre(code) {
  afficherSync('Connexion…');
  const reussi = await rejoindre(code);
  afficherSync(reussi ? '' : 'Connexion impossible. Vérifiez votre accès Internet, puis réessayez.');
}

function soumettreCode(evenement) {
  evenement.preventDefault();
  const champ = evenement.currentTarget.elements.code;
  const code = nettoyerCode(champ.value);
  if (!code) {
    afficherSync('Ce code n\'est pas valide : il compte 24 lettres et chiffres.');
    champ.focus();
    return;
  }
  champ.value = '';
  tenterDeRejoindre(code);
}

async function copierLien() {
  const bouton = $('sync-copier');
  const lien = `${location.origin}${location.pathname}#foyer=${foyer.code}`;
  try {
    await navigator.clipboard.writeText(lien);
    bouton.textContent = 'Lien copié';
  } catch {
    bouton.textContent = 'Copie impossible';
  }
  setTimeout(() => { bouton.textContent = 'Copier le lien'; }, 2000);
}

/** Code de foyer reçu par un lien (…/menu/#foyer=code); le lien est nettoyé de la barre d'adresse. */
function codeDuLien() {
  const code = nettoyerCode(new URLSearchParams(location.hash.slice(1)).get('foyer') ?? '');
  if (location.hash.includes('foyer=')) history.replaceState(null, '', location.pathname + location.search);
  return code;
}

// ---------- Démarrage ----------

async function chargerJson(chemin) {
  const reponse = await fetch(chemin, { cache: 'no-cache' });
  if (!reponse.ok) throw new Error(`${chemin} : ${reponse.status}`);
  return reponse.json();
}

function assainirSpeciaux(brut) {
  const vide = { semaine: null, genere: null, articles: [] };
  if (!brut || typeof brut !== 'object' || !Array.isArray(brut.articles)) return vide;
  return {
    semaine: /^\d{4}-\d{2}-\d{2}$/.test(brut.semaine ?? '') ? brut.semaine : null,
    genere: texte(brut.genere),
    articles: brut.articles.filter((a) => a && typeof a.nom === 'string' && DETAILLANTS.includes(a.detaillant))
      .map((a) => ({
        detaillant: a.detaillant,
        nom: nomFrancais(a.nom),
        prix: typeof a.prix === 'number' && Number.isFinite(a.prix) ? a.prix : null,
        unite: texte(a.unite) ?? '',
        texte: texte(a.texte) ?? '',
        valideJusqua: texte(a.valideJusqua) ?? '',
      })),
  };
}

async function demarrer() {
  try {
    const brutes = await chargerJson('recipes.json');
    if (!Array.isArray(brutes) || brutes.length === 0) throw new Error('recipes.json vide');
    fournies = brutes;
  } catch {
    $('erreur').textContent = 'Impossible de charger les recettes. Vérifiez votre connexion, puis rechargez la page.';
    $('erreur').hidden = false;
    return;
  }
  try {
    const table = await chargerJson('prix.json');
    if (table && typeof table === 'object' && !Array.isArray(table)) prixCourants = table;
  } catch {
    // Sans prix courants, les coûts estimés ne sont simplement pas affichés.
  }
  try {
    speciaux = assainirSpeciaux(await chargerJson('data/specials.json'));
  } catch {
    // Fichier absent ou illisible : on continue sans rabais.
  }

  try {
    baseSync = adresseBase((await chargerJson('sync.json')).url);
  } catch {
    // Synchronisation non configurée ou fichier absent : l'app fonctionne sur cet appareil seulement.
  }

  etat = lireEtat();
  dernierTexte = JSON.stringify(etat);
  foyer = lireFoyer();
  const invitation = codeDuLien();

  // Membre d'un foyer : on prend l'état le plus récent avant de proposer quoi que ce soit.
  let aEnvoyer = false;
  let aEnvoyerRecettes = false;
  perso = lirePerso();
  if (baseSync && foyer.code) {
    brancher();
    const distant = await sync.lire();
    if (distant && distant.maj > foyer.maj) adopter(distant);
    else aEnvoyer = distant === null || (distant && distant.maj < foyer.maj);
    if (distant !== undefined && !adopterRecettes(distant) && foyer.majRecettes > (distant?.majRecettes ?? 0)) {
      aEnvoyerRecettes = true;
    }
  }
  recettes = fusionner(fournies, perso);

  synchroniser();
  if (aEnvoyer) dernierTexte = null; // force l'envoi de l'état local, plus récent que celui du foyer
  valider();
  if (aEnvoyerRecettes) sync.envoyerRecettes(JSON.stringify(perso), foyer.majRecettes);
  sync?.ecouter();
  window.addEventListener('online', () => sync?.reessayer());
  brancherLivre();

  $('sync-creer').addEventListener('click', () => tenterDeRejoindre(genererCode()));
  $('sync-form').addEventListener('submit', soumettreCode);
  $('sync-copier').addEventListener('click', copierLien);
  $('sync-quitter').addEventListener('click', quitter);
  if (baseSync && invitation && invitation !== foyer.code
    && window.confirm('Rejoindre le foyer partagé? Les réglages et le menu de cet appareil seront remplacés par ceux du foyer.')) {
    tenterDeRejoindre(invitation);
  }

  $('reproposer').addEventListener('click', reproposer);
  $('portions-moins').addEventListener('click', () => changerPortions(-1));
  $('portions-plus').addEventListener('click', () => changerPortions(1));
  $('copier').addEventListener('click', copier);
  $('imprimer').addEventListener('click', () => window.print());
  $('ouvrir-reglages').addEventListener('click', () => $('reglages').showModal());
  $('fermer-reglages').addEventListener('click', () => $('reglages').close());
  $('form-manuel').addEventListener('submit', ajouterManuel);
}

demarrer();
