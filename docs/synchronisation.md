# Synchronisation entre appareils

Les réglages et le menu de la semaine peuvent être partagés entre plusieurs
appareils grâce à un « code de foyer ». Les données sont déposées dans une
base Firebase Realtime Database (offre gratuite de Google).

Si `menu/sync.json` ne contient pas d'adresse, la synchronisation est
désactivée et la section n'apparaît pas dans les réglages.

## Mise en place (une seule fois)

1. Ouvrir <https://console.firebase.google.com> avec un compte Google et
   créer un projet (Google Analytics n'est pas nécessaire).
2. Dans le menu, ouvrir **Realtime Database** et créer une base :
   emplacement **États-Unis (us-central1)**, mode **verrouillé**.
3. Dans l'onglet **Règles**, remplacer tout le contenu par les règles
   ci-dessous, puis **Publier**.
4. Dans l'onglet **Données**, copier l'adresse affichée en haut
   (de la forme `https://nom-du-projet-default-rtdb.firebaseio.com`) et
   l'inscrire dans `menu/sync.json` :

   ```json
   { "url": "https://nom-du-projet-default-rtdb.firebaseio.com" }
   ```

Cette adresse n'est pas un secret : elle est publique par nature, comme
l'adresse d'un site.

## Règles de sécurité

```json
{
  "rules": {
    "foyers": {
      "$code": {
        ".read": "$code.length >= 24",
        ".write": "$code.length >= 24",
        ".validate": "newData.hasChildren(['etat', 'maj', 'par']) && newData.child('etat').isString() && newData.child('etat').val().length < 20000 && newData.child('maj').isNumber() && newData.child('par').isString() && newData.child('par').val().length < 40"
      }
    }
  }
}
```

- La liste des foyers ne peut pas être lue : il faut connaître un code pour
  accéder à ses données.
- Un code compte 24 caractères tirés au hasard. Quiconque le connaît peut
  lire et modifier les réglages de ce foyer : ne le partager qu'à la maison.
- Chaque foyer est limité à un petit bloc de texte (moins de 20 000
  caractères).

## Ce qui est synchronisé

Magasins et leur ordre, aliments à éviter, portions, menu de la semaine,
repas gardés, cases cochées de la liste d'achats, spéciaux ajoutés à la main,
ainsi que les recettes ajoutées, modifiées ou masquées.

Les réglages et les recettes sont envoyés séparément (requêtes `PATCH`) :
cocher un achat ne renvoie pas toutes les recettes. Quand un appareil rejoint
un foyer, ses recettes personnelles sont réunies avec celles du foyer.

## Règles plus strictes (facultatif)

Les règles ci-dessus suffisent. Pour limiter aussi la taille des recettes
enregistrées, on peut les remplacer par celles-ci :

```json
{
  "rules": {
    "foyers": {
      "$code": {
        ".read": "$code.length >= 24",
        ".write": "$code.length >= 24",
        ".validate": "newData.hasChildren(['etat', 'maj', 'par'])",
        "etat": { ".validate": "newData.isString() && newData.val().length < 20000" },
        "maj": { ".validate": "newData.isNumber()" },
        "par": { ".validate": "newData.isString() && newData.val().length < 40" },
        "recettes": { ".validate": "newData.isString() && newData.val().length < 500000" },
        "majRecettes": { ".validate": "newData.isNumber()" },
        "$autre": { ".validate": false }
      }
    }
  }
}
```

En cas de modifications simultanées sur deux appareils, la plus récente
l'emporte. Hors ligne, les changements sont envoyés au retour de la
connexion.
