// Synchronisation entre appareils par un « code de foyer ».
//
// Les réglages sont déposés dans une base Firebase Realtime Database, à
// l'adresse /foyers/<code>. Le code est long et aléatoire : le connaître,
// c'est avoir accès. On passe par l'interface REST de Firebase (fetch et
// EventSource), sans bibliothèque.
//
// Valeur stockée :
//   { etat: <texte JSON>, maj: <horodatage ms>, par: <appareil>,
//     recettes: <texte JSON>, majRecettes: <horodatage ms> }
// L'état (réglages, menu) et les recettes personnelles ont chacun leur horodatage
// et sont envoyés séparément (PATCH) : cocher un achat ne renvoie pas les recettes.
// Tout reste en texte : Firebase supprime les tableaux vides et les null.

/** Caractères du code : sans i, l, o, 0 et 1, faciles à confondre. */
export const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const LONGUEUR_CODE = 24;
const TAILLE_MAX = 20000;
const TAILLE_MAX_RECETTES = 500000;

export function genererCode(octets = crypto.getRandomValues(new Uint8Array(LONGUEUR_CODE))) {
  return Array.from(octets, (o) => ALPHABET[o % ALPHABET.length]).join('');
}

/** Code saisi ou collé → code canonique, ou null s'il n'est pas valide. */
export function nettoyerCode(saisie) {
  if (typeof saisie !== 'string') return null;
  const code = saisie.toLowerCase().replace(/[\s-]/g, '');
  if (code.length !== LONGUEUR_CODE) return null;
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export function formaterCode(code) {
  return code.match(/.{1,4}/g).join('-');
}

/** Adresse de la base (https seulement), sans barre finale, ou null. */
export function adresseBase(url) {
  if (typeof url !== 'string') return null;
  try {
    const adresse = new URL(url.trim());
    if (adresse.protocol !== 'https:' || !adresse.hostname) return null;
    return adresse.origin;
  } catch {
    return null;
  }
}

const horodatage = (v) => typeof v === 'number' && Number.isFinite(v);
const objet = (v) => Boolean(v) && typeof v === 'object';
const aUnEtat = (v) => objet(v) && typeof v.etat === 'string' && v.etat.length < TAILLE_MAX && horodatage(v.maj);
const aDesRecettes = (v) => objet(v) && typeof v.recettes === 'string' && v.recettes.length < TAILLE_MAX_RECETTES && horodatage(v.majRecettes);
const valide = (v) => aUnEtat(v) && typeof v.par === 'string';

/**
 * Client de synchronisation pour un foyer.
 * @param {{base:string, code:string, appareil:string, surReception:Function, surRecettes?:Function,
 *   surRecettesAbsentes?:Function, surStatut?:Function, delai?:number, fetch?:Function, EventSource?:Function}} options
 * surReception reçoit { etat, maj } et surRecettes { recettes, majRecettes } quand un autre appareil
 * les a changés. surRecettesAbsentes signale que le foyer n'a (plus) aucune recette enregistrée.
 * surStatut reçoit 'synchronise', 'envoi', 'hors-ligne' ou 'erreur'.
 */
export function creerSync({
  base, code, appareil, surReception, surRecettes = () => {}, surRecettesAbsentes = () => {},
  surStatut = () => {}, delai = 800,
  fetch: requete = globalThis.fetch.bind(globalThis),
  EventSource: Flux = globalThis.EventSource,
}) {
  const adresse = `${base}/foyers/${code}.json`;
  let enAttente = null; // champs à envoyer : état, recettes, ou les deux
  let minuterie = null;
  let flux = null;
  let arrete = false;

  /** Valeur du foyer; null s'il est vide, undefined si la base est injoignable. */
  async function lire() {
    try {
      const reponse = await requete(adresse, { cache: 'no-store' });
      if (!reponse.ok) throw new Error(String(reponse.status));
      const valeur = await reponse.json();
      return valide(valeur) ? valeur : null;
    } catch {
      return undefined;
    }
  }

  async function pousser() {
    minuterie = null;
    if (arrete || !enAttente) return;
    const envoi = enAttente;
    surStatut('envoi');
    try {
      const reponse = await requete(adresse, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(envoi),
      });
      if (!reponse.ok) throw new Error(String(reponse.status));
      if (enAttente === envoi) enAttente = null;
      if (!arrete) surStatut(enAttente ? 'envoi' : 'synchronise');
    } catch (erreur) {
      // Refus de la base (règles, adresse) : inutile de réessayer tel quel. Sinon : hors ligne.
      if (!arrete) surStatut(/^4\d\d$/.test(erreur.message) ? 'erreur' : 'hors-ligne');
    }
  }

  /** (Re)lance le délai avant envoi : chaque nouveau changement repousse l'envoi. */
  function planifier() {
    if (arrete || !enAttente) return;
    if (minuterie !== null) clearTimeout(minuterie);
    minuterie = setTimeout(pousser, delai);
  }

  /** Reprend un envoi resté en attente, sans retarder celui qui est déjà prévu. */
  function reprendre() {
    if (minuterie === null) planifier();
  }

  /** `complet` : la valeur est tout le foyer (et non seulement les champs qui viennent de changer). */
  function recevoir(valeur, complet) {
    if (arrete || !objet(valeur) || valeur.par === appareil) return;
    if (aUnEtat(valeur)) surReception({ etat: valeur.etat, maj: valeur.maj });
    if (aDesRecettes(valeur)) surRecettes({ recettes: valeur.recettes, majRecettes: valeur.majRecettes });
    else if (complet && aUnEtat(valeur)) surRecettesAbsentes();
  }

  function mettreEnAttente(champs) {
    enAttente = { ...enAttente, ...champs, par: appareil };
    planifier();
  }

  return {
    lire,

    /** Envoie l'état (texte JSON) après un court délai; les envois rapprochés sont regroupés. */
    envoyer(etat, maj) {
      mettreEnAttente({ etat, maj });
    },

    /** Envoie les recettes personnelles (texte JSON), de la même façon. */
    envoyerRecettes(recettes, majRecettes) {
      mettreEnAttente({ recettes, majRecettes });
    },

    /** Reprend un envoi resté en attente (retour du réseau). */
    reessayer: reprendre,

    /** Écoute en continu les changements faits sur les autres appareils. */
    ecouter() {
      if (arrete || flux || !Flux) return;
      flux = new Flux(adresse);
      flux.addEventListener('open', reprendre);
      // « put » à la racine : tout le foyer. « patch » à la racine : seulement les champs changés.
      const ecouterType = (type) => flux.addEventListener(type, async (evenement) => {
        let message;
        try {
          message = JSON.parse(evenement.data);
        } catch {
          return;
        }
        if (!message) return;
        if (message.path !== '/') recevoir(await lire(), true);
        else recevoir(message.data, type === 'put');
      });
      ecouterType('put');
      ecouterType('patch');
      for (const refus of ['cancel', 'auth_revoked']) {
        flux.addEventListener(refus, () => { if (!arrete) surStatut('erreur'); });
      }
    },

    arreter() {
      arrete = true;
      if (minuterie !== null) clearTimeout(minuterie);
      flux?.close();
      flux = null;
    },
  };
}
