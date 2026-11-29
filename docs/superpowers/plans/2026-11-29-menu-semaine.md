# Menu de la semaine — plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une page statique `sm2013.ca/menu/` qui propose 7 soupers rapides selon les spéciaux des circulaires et sort la liste d'achats par détaillant.

**Architecture:** Logique pure dans `menu/planner.js` (module ES, testée avec `node --test`), interface dans `menu/app.js` avec état en `localStorage`. Une tâche GitHub Actions hebdomadaire écrit `menu/data/specials.json` à partir de Flipp.

**Tech Stack:** HTML/CSS/JavaScript natif (modules ES), Node 22 pour les tests et le script, GitHub Actions. Aucune dépendance.

**Spec:** `docs/superpowers/specs/2026-11-29-menu-semaine-design.md`

## Global Constraints

- Ne modifier aucun fichier à la racine existant (`index.html`, `styles.css`, `CNAME`).
- Tout le code de l'app dans `menu/`; chemins relatifs seulement (la page vit sous `/menu/`).
- Interface entièrement en français.
- Aucune dépendance npm, aucun outil de construction.
- Aucune donnée personnelle dans le dépôt : le code postal vient de la variable du dépôt `MENU_POSTAL_CODE`.
- Soupers seulement, 7 par semaine, recettes de 30 minutes ou moins, 4 portions par défaut.
- Semaine = jeudi → mercredi, identifiée par la date du jeudi (`AAAA-MM-JJ`).
- Détaillants, dans cet ordre de préférence par défaut : `Maxi`, `Super C`, `Walmart`, `IGA` (choisis par la personne; ordre modifiable dans les réglages, liste dans une seule constante).
- Jamais de données de circulaire inventées : `specials.json` initial est vide.

## Review Focus

1. `data/specials.json` introuvable ou JSON invalide → bandeau « Spéciaux non disponibles cette semaine », menu proposé quand même (tâche 6).
2. `localStorage` indisponible ou contenu corrompu → la page s'affiche avec l'état par défaut (tâche 6).
3. Menu sauvegardé contenant un identifiant de recette disparu de `recipes.json` → ce jour est reproposé, pas de plantage (tâche 2).
4. Article de circulaire sans prix numérique ou d'unité inconnue → conservé comme rabais, traité comme non comparable (tâche 3).
5. Tous les détaillants désactivés → toute la liste sous « Pas en spécial — n'importe où », pointage 0 partout (tâche 3).

---

## Fichiers

| Fichier | Rôle |
|---|---|
| `package.json` | `{"private": true, "type": "module", "scripts": {"test": "node --test tests/"}}` |
| `menu/planner.js` | logique pure, aucune référence au DOM |
| `menu/recipes.json` | banque de recettes |
| `menu/data/specials.json` | spéciaux de la semaine |
| `menu/index.html`, `menu/styles.css`, `menu/app.js` | interface |
| `scripts/fetch-specials.mjs` | récupération Flipp |
| `.github/workflows/menu-specials.yml` | tâche hebdomadaire |
| `tests/*.test.mjs` | tests |

Types partagés (JSDoc dans `planner.js`) :

```
Ingredient { nom, quantite:number, unite:string, cles?:string[], principal?:boolean, base?:boolean }
Recette    { id, nom, minutes:number, portions:number, proteine:string, ingredients:Ingredient[], etapes:string[] }
Article    { detaillant, nom, prix:number|null, unite:'lb'|'kg'|'100g'|'ch'|string, texte?:string, valideJusqua:string }
Speciaux   { semaine:string|null, genere:string|null, articles:Article[] }
```

`unite` d'ingrédient : `g`, `ml`, ou `""` (compte). `proteine` : `poulet`, `boeuf`, `porc`, `poisson`, `vegetarien`, `oeufs`, `dinde`.

---

### Task 1: Normalisation, appariement, pointage

**Files:**
- Create: `package.json`, `menu/planner.js`
- Test: `tests/appariement.test.mjs`

**Interfaces:**
- Produces:
  - `normaliser(texte: string): string` — minuscules, sans accents, tout caractère non alphanumérique → espace, `s`/`x` final retiré des mots de plus de 3 lettres, espaces compactés.
  - `trouverOffres(ingredient: Ingredient, articles: Article[], detaillantsActifs: string[]): Article[]` — un article correspond si, pour au moins une clé, **tous les mots** de la clé normalisée sont des mots entiers du nom normalisé; seulement les détaillants actifs; ingrédient sans `cles` → `[]`.
  - `pointage(recette: Recette, articles: Article[], detaillantsActifs: string[]): number` — nombre d'ingrédients `principal` ayant au moins une offre.

- [ ] **Step 1: Écrire les tests**

```js
test('normaliser', () => {
  assert.equal(normaliser('Poitrines de Poulet désossées'), 'poitrine de poulet desossee');
  assert.equal(normaliser('Bœuf haché, mi-maigre'), 'boeuf hache mi maigre');
  assert.equal(normaliser('Riz'), 'riz'); assert.equal(normaliser('  '), '');
});
test('trouverOffres: mots entiers, détaillants actifs', () => {
  const ing = { nom: 'Porc haché', cles: ['porc haché'] };
  const arts = [
    { detaillant: 'Maxi', nom: 'Porc haché maigre', prix: 3.99, unite: 'lb' },
    { detaillant: 'IGA', nom: 'Côtelettes de porc', prix: 2.99, unite: 'lb' },
    { detaillant: 'Metro', nom: 'Sporck haché', prix: 1, unite: 'ch' },
    { detaillant: 'Provigo', nom: 'PORC HACHÉ', prix: 4.49, unite: 'lb' },
  ];
  assert.deepEqual(trouverOffres(ing, arts, ['Maxi', 'IGA', 'Metro']).map(a => a.detaillant), ['Maxi']);
  assert.deepEqual(trouverOffres({ nom: 'Sel' }, arts, ['Maxi']), []);
});
test('pointage compte les ingrédients principaux en rabais', () => { /* recette à 2 principaux + 1 non principal en rabais → 2; détaillants [] → 0 */ });
```

- [ ] **Step 2:** `npm test` → échec (module absent).
- [ ] **Step 3:** Implémenter les trois fonctions dans `menu/planner.js`. `œ` → `oe` avant `normalize('NFD')`.
- [ ] **Step 4:** `npm test` → succès.
- [ ] **Step 5:** Commit `feat(menu): matching between recipes and flyer items`.

### Task 2: Proposition du menu

**Files:**
- Modify: `menu/planner.js`
- Test: `tests/menu.test.mjs`

**Interfaces:**
- Consumes: `pointage`.
- Produces:
  - `proposerMenu({ recettes, articles, detaillantsActifs, semaine, verrouilles = [], precedents = [], exclus = [] }): string[]` — 7 identifiants. `verrouilles` : tableau de 7 (`id` ou `null`); un identifiant verrouillé inconnu est traité comme `null`.
  - `remplacer({ menu, index, recettes, articles, detaillantsActifs, semaine, precedents = [], exclus = [] }): string[]` — nouveau menu où seul `menu[index]` change; `exclus` = recettes déjà refusées pour ce jour; si plus aucun candidat, on ignore `exclus`.
  - `tirage(semaine: string, id: string): number` — hachage déterministe (FNV-1a 32 bits de `semaine + '|' + id`).

Algorithme (ordre de tri des candidats) : pointage décroissant, puis `tirage` croissant. Sélection gloutonne en respectant, dans l'ordre : pas de doublon; au plus 2 recettes par `proteine` (verrouillées comprises); pas dans `precedents`. Si on ne peut pas remplir 7 cases, relâcher d'abord `precedents`, puis la limite de protéine. Moins de 7 recettes au total → répéter n'est pas permis : retourner ce qu'on a, complété par `null`.

- [ ] **Step 1: Écrire les tests** (fabrique `rec(id, proteine, cle)` et articles qui mettent certaines clés en rabais)

```js
test('favorise les recettes en rabais', …)               // les ids en rabais sont dans le menu
test('au plus 2 par protéine', …)                        // 10 poulet en rabais + 6 autres → 2 poulet
test('évite la semaine précédente si possible', …)       // aucun id de precedents quand ≥ 7 autres
test('relâche les règles quand la banque est petite', …) // 7 recettes poulet → 7 ids distincts
test('stable pour une même semaine, différent sinon', …) // même entrée → deepEqual; à pointage 0 partout, 2 semaines → ordre différent
test('conserve les verrous à leur position', …)          // verrouilles[2]='x' → menu[2]==='x', pas ailleurs
test('verrou inconnu → case reproposée', …)              // verrouilles[0]='disparu' → menu[0] valide
test('remplacer ne change que le jour visé et évite exclus', …)
test('remplacer recycle quand tout est exclu', …)        // retourne un id valide ≠ null
test('moins de 7 recettes → null en fin', …)
```

- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** `npm test` → succès.
- [ ] **Step 5:** Commit `feat(menu): weekly menu proposal with variety and locks`.

### Task 3: Liste d'achats et prix

**Files:**
- Modify: `menu/planner.js`
- Test: `tests/liste.test.mjs`

**Interfaces:**
- Consumes: `normaliser`, `trouverOffres`.
- Produces:
  - `prixComparable(article: Article): { type: 'poids'|'unite', valeur: number } | null` — `lb` → `prix × 2.20462` $/kg; `kg` → `prix`; `100g` → `prix × 10`; `ch` → type `unite`; prix non numérique, ≤ 0 ou unité inconnue → `null`.
  - `choisirOffre(offres: Article[], ordre: string[]): { choisie: Article, autres: Article[] } | null` — si toutes les offres sont comparables et du même type : la moins chère (égalité → ordre de préférence). Sinon : celle du premier détaillant selon `ordre`. `autres` = les autres offres, une par détaillant (la meilleure de chacun), dans l'ordre de préférence.
  - `listeAchats({ menu, recettes, articles, detaillantsActifs, portions }): { parDetaillant: { detaillant, lignes: Ligne[] }[], ailleurs: Ligne[], gardeManger: Ligne[] }` avec `Ligne { cle, nom, quantite, unite, offre: Article|null, autres: Article[] }`.
  - `estPerime(speciaux: Speciaux, aujourdhui: string): boolean` — vrai si `articles` vide, ou si `aujourdhui` > le plus grand `valideJusqua`.
  - `formaterQuantite(quantite: number, unite: string): string` — `600 g`, `1,2 kg` (≥ 1000 g), `250 ml`, `1,5 L` (≥ 1000 ml), compte : entier arrondi vers le haut, sans unité.

Règles : `cle` = `normaliser(nom) + '|' + unite`; les lignes de même `cle` s'additionnent (les `cles` de recherche sont réunies). Échelle = `portions / recette.portions`. Ingrédient `base` → `gardeManger` (jamais d'offre cherchée, quantité non affichée par l'interface). `parDetaillant` suit l'ordre de `detaillantsActifs` et omet les détaillants sans ligne. Lignes triées par `nom` (comparaison `fr`). Les `null` de `menu` sont ignorés.

- [ ] **Step 1: Écrire les tests**

```js
test('prixComparable', () => {
  assert.equal(prixComparable({ prix: 4.99, unite: 'lb' }).valeur.toFixed(2), '11.00');
  assert.deepEqual(prixComparable({ prix: 1.99, unite: 'ch' }), { type: 'unite', valeur: 1.99 });
  for (const a of [{ prix: null, unite: 'lb' }, { prix: 'abc', unite: 'kg' }, { prix: 3, unite: 'paquet' }, { prix: 0, unite: 'kg' }])
    assert.equal(prixComparable(a), null);
});
test('choisirOffre: moins cher quand comparable', …)      // Maxi 4,99/lb vs IGA 9,90/kg → IGA; autres = [Maxi]
test('choisirOffre: non comparable → préférence', …)      // Maxi 5 $/ch vs IGA 4,99/lb, ordre [IGA, Maxi] → IGA, autres [Maxi]
test('choisirOffre: prix nul ne plante pas', …)           // offre sans prix → traitée non comparable
test('additionne et met à l'échelle', …)                  // 2 recettes × 600 g poulet, portions 4→6 → 1800 g
test('répartit par détaillant, ailleurs, garde-manger', …)
test('détaillant désactivé → offre suivante ou ailleurs', …)
test('aucun détaillant actif → tout dans ailleurs', …)    // parDetaillant = []
test('estPerime', …)                                      // articles [] → true; valideJusqua 2026-12-02 : '2026-12-02' → false, '2026-12-03' → true
test('formaterQuantite', …)                               // (600,'g')→'600 g'; (1200,'g')→'1,2 kg'; (2.3,'')→'3'
```

- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** `npm test` → succès.
- [ ] **Step 5:** Commit `feat(menu): shopping list grouped by retailer`.

### Task 4: Banque de recettes

**Files:**
- Create: `menu/recipes.json`
- Test: `tests/recettes.test.mjs`

**Interfaces:**
- Produces: tableau JSON de `Recette`.

Contenu : au moins 40 recettes familiales québécoises simples, quantités pour 4 portions, 3 à 6 étapes courtes. Répartition minimale : 8 poulet, 6 bœuf, 5 porc, 5 poisson, 8 végétarien, le reste libre. Chaque recette a 1 à 3 ingrédients `principal` (viande, poisson, légume ou fromage vedette) avec des `cles` telles qu'on les lit dans un circulaire (ex. `["poitrine de poulet", "poulet"]`, `["boeuf haché"]`). Les mêmes ingrédients portent le même `nom` et la même `unite` d'une recette à l'autre pour que la liste s'additionne.

- [ ] **Step 1: Écrire le test de validation**

```js
// pour chaque recette : id unique en kebab-case; nom non vide; 0 < minutes <= 30; portions === 4;
// proteine dans la liste permise; etapes.length entre 3 et 6;
// 1 à 3 ingrédients principal, chacun avec cles non vides; aucun ingrédient à la fois base et principal;
// quantite > 0 sauf si base; unite dans ['g','ml',''].
// global : length >= 40; minimums par protéine ci-dessus;
// même normaliser(nom) ⇒ même unite dans toute la banque.
```

- [ ] **Step 2:** `npm test` → échec (fichier absent).
- [ ] **Step 3:** Écrire `menu/recipes.json`.
- [ ] **Step 4:** `npm test` → succès.
- [ ] **Step 5:** Commit `feat(menu): recipe bank of quick suppers`.

### Task 5: Récupération des spéciaux et tâche planifiée

**Files:**
- Create: `scripts/fetch-specials.mjs`, `.github/workflows/menu-specials.yml`, `menu/data/specials.json`
- Test: `tests/fetch.test.mjs`

**Interfaces:**
- Consumes: `normaliser` et `menu/recipes.json`.
- Produces:
  - `DETAILLANTS: string[]` (la liste des contraintes globales).
  - `motsCles(recettes: Recette[]): string[]` — première clé de chaque ingrédient `principal`, dédoublonnée après `normaliser`, triée.
  - `versArticles(items: object[], detaillants: string[]): Article[]` — garde les items dont `merchant_name` correspond à un détaillant (comparaison via `normaliser`, le nom canonique de `DETAILLANTS` est écrit dans `detaillant`); `nom` ← `name`; `prix` ← `current_price` converti en nombre ou `null`; `texte` ← `post_price_text` ou `""`; `unite` déduite de `texte` normalisé : contient `lb` → `lb`, `kg` → `kg`, `100 g` → `100g`, sinon `ch`; `valideJusqua` ← 10 premiers caractères de `valid_to`. Dédoublonne sur `detaillant + nom + prix`.
  - `jeudiDe(date: Date): string` — date `AAAA-MM-JJ` du jeudi courant ou précédent (fuseau `America/Toronto`).
  - `specials.json` initial : `{"semaine": null, "genere": null, "articles": []}`.

Exécution directe (`node scripts/fetch-specials.mjs`) : lit `MENU_POSTAL_CODE` (absent → message d'erreur en français, code de sortie 1); pour chaque mot-clé, `GET https://backflipp.wishabi.com/flipp/items/search?locale=fr-ca&postal_code=<code sans espace>&q=<mot>` (réponse attendue `{ items: [...] }`), une requête à la fois, pause de 300 ms; une requête en échec est journalisée et ignorée. À la fin : 0 article → code de sortie 1 **sans écrire**; sinon écrit `menu/data/specials.json` (indenté, articles triés par détaillant puis nom). Les noms de champs Flipp viennent de la documentation communautaire et n'ont pas pu être vérifiés : le premier lancement réel sert de validation, et `versArticles` est le seul endroit à ajuster.

Workflow : `on: schedule: cron '0 10 * * 4'` et `workflow_dispatch`; `permissions: contents: write`; `actions/checkout@v4`, `actions/setup-node@v4` (node 22); `env: MENU_POSTAL_CODE: ${{ vars.MENU_POSTAL_CODE }}`; lance le script; commit `chore(menu): spéciaux de la semaine` et pousse seulement si `git diff --quiet menu/data/specials.json` signale un changement.

- [ ] **Step 1: Écrire les tests**

```js
test('motsCles', …)     // 2 recettes partageant « Poulet »/« poulet » → une seule entrée, triée
test('versArticles', () => {
  const items = [
    { merchant_name: 'MAXI', name: 'Poitrines de poulet', current_price: 4.99, post_price_text: '/lb', valid_to: '2026-12-02T23:59:59-05:00' },
    { merchant_name: 'Super C', name: 'Brocoli', current_price: '1.99', post_price_text: 'ch.', valid_to: '2026-12-02T23:59:59-05:00' },
    { merchant_name: 'Canadian Tire', name: 'Pneus', current_price: 99, valid_to: '2026-12-02' },
    { merchant_name: 'IGA', name: 'Saumon', current_price: null, post_price_text: '', valid_to: '2026-12-02' },
    { merchant_name: 'Walmart', name: 'Jambon', current_price: 1.49, post_price_text: '/100 g', valid_to: '2026-12-02' },
  ];
  // → 4 articles; Maxi unite 'lb', prix 4.99, valideJusqua '2026-12-02', detaillant 'Maxi';
  //   Super C prix 1.99 (nombre), unite 'ch'; IGA prix null; Walmart unite '100g'; doublon exact retiré.
});
test('jeudiDe', …)      // 2026-11-29 (dimanche) → '2026-11-26'; 2026-11-26 → '2026-11-26'; 2026-11-25 → '2026-11-19'
```

- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Implémenter le script (les exports ne doivent rien exécuter à l'import) et le workflow; créer `specials.json` vide.
- [ ] **Step 4:** `npm test` → succès; `MENU_POSTAL_CODE= node scripts/fetch-specials.mjs` → message d'erreur, code 1, `specials.json` inchangé.
- [ ] **Step 5:** Commit `feat(menu): weekly flyer fetch job`.

### Task 6: Interface

**Files:**
- Create: `menu/index.html`, `menu/styles.css`, `menu/app.js`, `tests/ui.smoke.mjs` (script Playwright, hors `npm test`)

**Interfaces:**
- Consumes: tout `planner.js`; `recipes.json`; `data/specials.json`.
- Produces: clé `localStorage` `menu-semaine-v1` :

```
{ portions: 4, detaillants: [{ nom, actif }] (ordre = préférence),
  semaine, menu: (id|null)[7], verrous: boolean[7], exclus: string[][7],
  precedents: string[], coches: string[] (cle de Ligne), manuels: Article[] }
```

Comportement :
- Chargement : `fetch` des deux JSON (`cache: 'no-cache'`). Échec ou JSON invalide de `specials.json` → spéciaux vides. Échec de `recipes.json` → message d'erreur plein écran.
- Semaine courante = `specials.semaine` si non périmé, sinon le jeudi courant calculé localement. Si elle diffère de `etat.semaine` : `precedents ← menu`, puis remise à zéro de `menu`, `verrous`, `exclus`, `coches`, `manuels`.
- Articles utilisés = `specials.articles` + `manuels`. Bandeau « Spéciaux non disponibles cette semaine » si `estPerime` et aucun manuel.
- Lecture de l'état : `try/catch` autour de `localStorage` et de `JSON.parse`; état invalide → état par défaut; écriture en échec ignorée. Identifiants de recette inconnus dans `menu` → remplacés par `null` puis reproposés.
- En-tête : titre, « Spéciaux du {jeudi} au {mercredi} » (dates en français), bouton Réglages, « Reproposer la semaine » (garde les verrous, vide `exclus`), portions `−`/`+` bornées de 1 à 12.
- 7 lignes Jeu → Mer : nom, minutes, « N rabais » (masqué si 0), « Changer » (ajoute l'id courant à `exclus[i]`, appelle `remplacer`), verrou (bouton à bascule avec `aria-pressed`). Toucher le nom déplie ingrédients (à l'échelle) et étapes.
- Liste d'achats : sections de `listeAchats`; chaque ligne = case à cocher + nom + quantité + prix (`4,99 $/lb`, sinon `texte`) + « aussi en spécial chez X (prix) » pour `autres`. Boutons « Copier » (texte brut par section, `navigator.clipboard`, repli silencieux) et « Imprimer » (`window.print()`, feuille d'impression qui masque boutons et réglages).
- Réglages (`<dialog>`) : activer/désactiver chaque détaillant, monter/descendre pour l'ordre de préférence, formulaire d'ajout manuel (détaillant, article, prix, unité `lb`/`kg`/`ch`), liste des manuels avec suppression.
- Présentation : une colonne, lisible à 360 px de large, mode sombre via `prefers-color-scheme`, styles indépendants du site principal.

- [ ] **Step 1:** Écrire `tests/ui.smoke.mjs` : sert le dépôt avec `python3 -m http.server`, ouvre `/menu/` (viewport 390×844) et vérifie : 7 lignes de repas; bandeau visible avec le `specials.json` vide; après ajout manuel d'un spécial « Poitrines de poulet » chez Maxi à 4,99 $/lb, une section « Maxi » apparaît dans la liste; « Changer » modifie le nom du jour 1 seulement; verrou + « Reproposer la semaine » conserve le jour verrouillé; portions 4 → 8 double une quantité affichée; rechargement → même menu; avec `localStorage['menu-semaine-v1'] = '{oops'` la page affiche 7 repas; avec la route `specials.json` interceptée en 404 la page affiche 7 repas et le bandeau; aucune erreur console dans tous les cas.
- [ ] **Step 2:** `node tests/ui.smoke.mjs` → échec (page absente).
- [ ] **Step 3:** Implémenter `index.html`, `styles.css`, `app.js`.
- [ ] **Step 4:** `node tests/ui.smoke.mjs` → succès; `npm test` → succès; capture d'écran claire et sombre à 390 px, vérifiées à l'œil.
- [ ] **Step 5:** Vérifier que `git status` ne montre aucun changement à `index.html`, `styles.css`, `CNAME` de la racine. Commit `feat(menu): weekly menu page`.

---

## Après la fusion (actions de la personne)

1. Dépôt GitHub → Settings → Secrets and variables → Actions → Variables → créer `MENU_POSTAL_CODE`.
2. Actions → « Spéciaux du menu » → Run workflow, pour valider la source Flipp. En cas d'échec, l'app reste utilisable en mode dégradé avec l'ajout manuel.
