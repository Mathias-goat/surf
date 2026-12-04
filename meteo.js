"use strict";
/* ============================================================
   LA MÉTÉO (houle et vent) : À LIRE EN PREMIER
   ============================================================

   CE QUI ÉTAIT PRÉVU
   Le fonctionnement prévu était de relier une base SQL à une API, puis de
   récupérer les données avec une commande, mais cette récupération n'a pas pu
   être mise en ligne avec la configuration actuelle.

   Le parcours prévu :
     1. récupérer les données depuis une API (une adresse internet qui répond
        avec des données) ;
     2. enregistrer les valeurs utiles dans la base SQL ;
     3. l'application lit la base et affiche les valeurs.

   POURQUOI ÇA N'A PAS ÉTÉ MIS EN LIGNE
     - GitHub Pages publie le site, mais ne fait pas tourner le serveur Node ;
     - l'offre gratuite AwardSpace limite les connexions nécessaires entre le
       serveur, la base et les services externes.

   CE QUE FAIT VRAIMENT L'APPLICATION
     1. on ouvre un spot ;
     2. le navigateur demande directement les prévisions à Open-Meteo ;
     3. les valeurs s'affichent. Pas de base SQL. Seules les valeurs du début et
        de la fin d'une session sont gardées sur le téléphone.
   Ce dossier ne contient ni code SQL, ni serveur Node.

   LA COMMANDE
   L'application n'en utilise pas pour la météo : elle passe par la fonction
   chargerMeteo, plus bas. Pour voir à la main ce que répond l'API, voici les
   deux commandes essayées depuis un Mac le 4 décembre 2026 (exemple près de
   Brest). Elles affichent la réponse, sans rien enregistrer :

   curl 'https://marine-api.open-meteo.com/v1/marine?latitude=48.34&longitude=-4.61&current=wave_height,wave_period,wave_direction&timezone=auto'

   curl 'https://api.open-meteo.com/v1/forecast?latitude=48.34&longitude=-4.61&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=auto'

   OÙ ÇA MARCHE
     En local (sur l'ordinateur) : la météo marche avec internet, essayée.
     Sur le site en ligne : pas encore vérifié, aucune mise en ligne faite
       depuis ce projet au 4 décembre 2026.
     Indisponible : la récupération vers une base SQL, la marée, le fond, les
       courants, les baïnes, la surveillance et la qualité de l'eau.

   Rien n'est inventé : une valeur absente reste « null » (vide) et s'affiche
   « Indisponible ». Aucun mot de passe ni clé n'est nécessaire.
   ============================================================ */

const AGE_MAX_COLLECTE = 6 * 3600;   // secondes
const ECART_MAX_PREVISION = 3600;

/* Va chercher des données à une adresse. Abandonne après 12 secondes pour que
   l'écran ne reste pas bloqué si le réseau est mauvais. */
async function lireJson(url){
  const arret = new AbortController(), minuteur = setTimeout(() => arret.abort(), 12000);
  try{
    const r = await fetch(url, {signal: arret.signal});
    if(!r.ok) throw new Error("réponse " + r.status);
    return await r.json();
  } finally { clearTimeout(minuteur); }
}

const nombre = x => typeof x === "number" && Number.isFinite(x) ? x : null;

/* APPEL À L'API : deux demandes en même temps pour la position du spot,
   une pour la mer (houle, période) et une pour l'air (vent, en nœuds).
   Si l'une échoue, on garde quand même la réponse de l'autre.
   Aucune clé ni mot de passe n'est nécessaire. */
async function chargerMeteo(spot){
  const lieu = `latitude=${spot.lat}&longitude=${spot.lon}&timezone=auto&timeformat=unixtime`;
  const [mer, air] = await Promise.allSettled([
    lireJson(`https://marine-api.open-meteo.com/v1/marine?${lieu}&current=wave_height,wave_period,wave_direction`),
    lireJson(`https://api.open-meteo.com/v1/forecast?${lieu}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn`)
  ]);
  const bloc = r => r.status === "fulfilled" && r.value.current ? {c: r.value.current, decalage: r.value.utc_offset_seconds, repondu: true} : {c: {}, decalage: null, repondu: false};
  const m = bloc(mer), a = bloc(air);
  return {
    collecte: Math.floor(Date.now() / 1000),
    decalage: m.decalage ?? a.decalage,
    mer: {repondu: m.repondu, heure: nombre(m.c.time), hauteur: nombre(m.c.wave_height), periode: nombre(m.c.wave_period), direction: nombre(m.c.wave_direction)},
    air: {repondu: a.repondu, heure: nombre(a.c.time), vent: nombre(a.c.wind_speed_10m), rafales: nombre(a.c.wind_gusts_10m), direction: nombre(a.c.wind_direction_10m)}
  };
}

/* Une donnée ne sert que si sa collecte et son heure de prévision sont récentes. */
function recente(bloc, collecte, maintenant){
  return bloc.heure !== null && maintenant - collecte <= AGE_MAX_COLLECTE && Math.abs(maintenant - bloc.heure) <= ECART_MAX_PREVISION;
}

/* Choisit le message affiché : favorables, prudence, danger, ou aucun.
   Les chiffres ont été approuvés le 3 décembre 2026 (docs/plan.md).
   Ce ne sont pas des garanties de sécurité. */
function niveau(m, maintenant){
  const mer = recente(m.mer, m.collecte, maintenant) ? m.mer : {}, air = recente(m.air, m.collecte, maintenant) ? m.air : {};
  const h = mer.hauteur ?? null, p = mer.periode ?? null, v = air.vent ?? null;
  const manque = h === null || p === null || v === null;
  if((h !== null && h >= 2.5) || (v !== null && v >= 25) || (h !== null && p !== null && h >= 2 && p >= 12)) return {code: "danger", manque};
  if((h !== null && h >= 1) || (p !== null && p >= 12) || (v !== null && v >= 15)) return {code: "prudence", manque};
  if(!manque) return {code: "favorable", manque};
  return {code: "aucun", manque};
}
