# Menu de la semaine — conception

Date : 2026-11-29

## Intention

La personne ne sait jamais quoi manger et veut mieux planifier ses repas.
Elle cherche des idées de repas **simples et rapides**. Les spéciaux des
circulaires servent à trancher : on propose cette semaine les repas dont les
ingrédients sont en rabais, puis on sort la liste d'achats **par détaillant**.

Succès : ouvrir la page, voir un menu de la semaine déjà proposé, changer ce
qui ne tente pas, partir à l'épicerie avec une liste séparée par magasin.

## Buts

- Proposer 7 soupers pour la semaine, choisis dans une banque de recettes
  simples (30 minutes ou moins), en favorisant ceux dont les ingrédients
  principaux sont en spécial.
- Permettre de remplacer un repas par la suggestion suivante, ou de le
  verrouiller pendant qu'on régénère les autres.
- Produire la liste d'achats regroupée par détaillant, quantités ajustées au
  nombre de portions (4 par défaut — dit par la personne).
- Récupérer les spéciaux automatiquement chaque semaine, sans corvée.

## Hors périmètre

- Comptes, connexion, synchronisation entre appareils.
- Déjeuners, dîners, collations (soupers seulement — mon choix, pour rester
  simple; facile à étendre plus tard).
- Valeurs nutritives, budget total, comparaison du panier complet.
- Recettes générées par IA (demande un serveur et une clé payante).

## À éviter absolument

- Toucher au site existant de Signalisation de Montréal (`index.html`,
  `styles.css`, `CNAME` à la racine).
- Créer une corvée hebdomadaire : l'app doit être utile sans rien saisir.
- Une page vide si la source des circulaires tombe : le menu doit quand même
  se proposer (à partir de la banque de recettes, sans rabais).

## Contraintes

- Hébergement GitHub Pages : fichiers statiques seulement, pas de serveur.
- Tout vit dans `menu/` → accessible à `sm2013.ca/menu/`.
- Interface en français.
- Le dépôt est publié : rien de personnel dedans. Le code postal est fourni à
  la tâche planifiée par une variable du dépôt (`MENU_POSTAL_CODE`), pas
  écrit dans un fichier.

## Approches considérées

1. **Circulaires automatiques (retenue).** Une tâche GitHub Actions
   hebdomadaire interroge les données de circulaires de Flipp pour le code
   postal, garde les articles d'épicerie des détaillants choisis et écrit
   `menu/data/specials.json` dans le dépôt. La page lit ce fichier.
   Compromis : source non officielle, peut casser; non testée depuis
   l'environnement de développement (hôte bloqué).
2. **Spéciaux saisis à la main.** Rien ne casse, mais corvée chaque semaine,
   contraire au but. Gardée seulement comme filet de sécurité.
3. **Recettes générées par IA.** Écartée : serveur et clé payante.

Choix : **1, avec la saisie manuelle de 2 comme filet de sécurité.** La
personne a choisi l'option A (circulaires automatiques) avec le filet de
sécurité manuel.

## Conception

### Fichiers

```
menu/
  index.html          page unique
  styles.css          styles propres à l'app (ne réutilise pas ceux du site)
  app.js              interface et état (localStorage)
  planner.js          logique pure : appariement, choix du menu, liste d'achats
  recipes.json        banque d'environ 40 recettes
  data/specials.json  spéciaux de la semaine (écrit par la tâche planifiée)
scripts/fetch-specials.mjs      récupère et normalise les spéciaux
.github/workflows/menu-specials.yml   tâche hebdomadaire + lancement manuel
tests/planner.test.mjs          tests de la logique (node:test)
```

Aucune dépendance, aucun outil de construction : JavaScript natif en modules.

### Données

Recette :

```json
{ "id": "saute-poulet-brocoli", "nom": "Sauté de poulet et brocoli",
  "minutes": 20, "portions": 4, "proteine": "poulet",
  "ingredients": [
    { "nom": "Poitrines de poulet", "quantite": 600, "unite": "g",
      "cles": ["poitrine de poulet", "poulet"], "principal": true },
    { "nom": "Sauce soya", "quantite": 45, "unite": "ml", "base": true }
  ],
  "etapes": ["…"] }
```

- `principal` : ingrédient qui compte pour le pointage des rabais.
- `base` : article de garde-manger (huile, sel, épices) — listé à part,
  décoché par défaut.
- `cles` : mots à chercher dans le nom des articles en spécial.

Spécial :

```json
{ "semaine": "2026-11-26", "genere": "…", "articles": [
  { "detaillant": "Maxi", "nom": "Poitrines de poulet désossées",
    "prix": 4.99, "unite": "lb", "valideJusqua": "2026-12-02" } ] }
```

### Appariement et choix du menu

- Comparaison insensible aux accents, à la casse et au pluriel simple.
- Pointage d'une recette = nombre d'ingrédients principaux trouvés en spécial
  chez les détaillants activés.
- Menu : les 7 meilleures recettes, avec variété — pas plus de 2 soupers avec
  la même protéine, et pas de recette servie la semaine précédente si
  possible. Égalités départagées par un tirage stable pour la semaine.
- « Changer » sur un repas : passe à la meilleure recette suivante non
  utilisée. « Verrouiller » : le repas survit à « Reproposer la semaine ».

### Liste d'achats

- Ingrédients des 7 repas additionnés (mêmes nom et unité), mis à l'échelle
  selon les portions.
- Chaque ingrédient en spécial va sous le détaillant au meilleur prix, avec
  l'article et le prix du circulaire.
- Section « Pas en spécial — n'importe où » pour le reste.
- Section « Garde-manger — à vérifier » pour les articles de base.
- Cases à cocher mémorisées, boutons « Copier » et « Imprimer ».
- Réglage des détaillants : désactiver un magasin redistribue ses articles au
  meilleur prix suivant, sinon dans « Pas en spécial ».

### Écran (une page, pensée pour le téléphone)

```
Menu de la semaine            Spéciaux du 26 nov. au 2 déc.   [Réglages]
[ Reproposer la semaine ]     Portions : [-] 4 [+]

Lun  Sauté de poulet et brocoli   20 min   2 rabais   [Changer] [🔒]
Mar  Tacos de bœuf haché          25 min   1 rabais   [Changer] [🔒]
…
(toucher un repas : ingrédients et étapes)

Liste d'achats                                [Copier] [Imprimer]
Maxi
  ☐ Poitrines de poulet — 600 g      4,99 $/lb
Super C
  ☐ Brocoli — 2                      1,99 $ ch.
Pas en spécial — n'importe où
  ☐ Tortillas — 8
Garde-manger — à vérifier
  ☐ Sauce soya
```

Réglages : détaillants activés, portions, ajout manuel d'un spécial
(détaillant, article, prix) conservé pour la semaine.

### Tâche planifiée

- Chaque jeudi matin (début des circulaires au Québec) et sur demande.
- Lit `MENU_POSTAL_CODE` et la liste des détaillants dans
  `scripts/fetch-specials.mjs`; interroge Flipp avec les mots-clés tirés de
  `recipes.json` (un appel par ingrédient principal distinct).
- Écrit `menu/data/specials.json` et pousse le changement seulement s'il y a
  une différence.
- En cas d'échec ou de résultat vide : la tâche échoue visiblement et
  **n'écrase pas** le fichier précédent.

### Cas dégradés

- `specials.json` absent, vide ou périmé (validité dépassée) : bandeau
  « Spéciaux non disponibles cette semaine », menu proposé quand même, toute
  la liste dans « n'importe où ». L'ajout manuel reste possible.

### Tests

`planner.js` est pur et testé avec `node --test` : normalisation du texte,
pointage, règle de variété, remplacement et verrouillage, addition et mise à
l'échelle des quantités, répartition par détaillant, détaillant désactivé,
spéciaux absents.

### La semaine (ma décision)

La semaine de l'app est celle des circulaires : **du jeudi au mercredi**.
L'écran affiche donc Jeu → Mer, pour que les rabais restent valides pendant
tout le menu. Le tirage stable, la « semaine précédente », les verrous, les
cases cochées et les spéciaux manuels sont tous rattachés à la date du jeudi
(`semaine` dans `specials.json`) et repartent à neuf quand elle change. Le
bandeau « périmé » apparaît quand la date du jour dépasse `valideJusqua`.

### Meilleur prix (ma décision)

Les prix ne sont comparés qu'entre offres comparables : `$/lb` et `$/kg` sont
ramenés au kilo; les prix « chacun » ne se comparent qu'entre eux. Si deux
offres ne sont pas comparables, l'article va sous le premier détaillant dans
l'ordre de préférence des réglages, avec la mention « aussi en spécial chez
X (prix) » pour laisser la personne choisir. Pas de conversion
poids ↔ unité, pas d'analyse des formats multiples (« 2 pour 5 $ » est
affiché tel quel, non comparé).

### Publication (ma décision)

Pages sert le site directement depuis la branche par défaut; la tâche y
pousse `menu/data/specials.json` avec le jeton intégré (`contents: write`),
ce qui relance la publication de Pages. On ne change pas la façon dont le
site est publié. Si la branche s'avère protégée, la tâche échoue visiblement
et on réévalue (mode dégradé d'ici là).

## Laissé au constructeur

- Le contenu des ~40 recettes (variées : poulet, bœuf, porc, poisson,
  végétarien, pâtes; toutes ≤ 30 min).
- L'apparence précise (sobre, lisible au téléphone, mode sombre).
- La forme exacte des appels à Flipp, à valider au premier lancement réel.

## Points ouverts

- La source Flipp n'a pas pu être testée ici. Si elle refuse les serveurs de
  GitHub, l'app fonctionne en mode dégradé + ajout manuel, et on réévalue.
- Détaillants confirmés par la personne : Maxi, Super C, Walmart, IGA.
- Code postal : fourni par la personne, à saisir dans la variable du dépôt
  `MENU_POSTAL_CODE` (jamais dans un fichier).
