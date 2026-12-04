"use strict";
/* LES SESSIONS : la position n'est suivie qu'entre « Démarrer » et « Terminer »,
   et tout reste sur l'appareil. */

const MAX_ESTIME_S = 120, MAX_ESTIME_M = 300;        // coupures : règle validée le 3 décembre 2026
const SANS_POINT_S = 30;                             // sans position fiable au-delà : signal perdu
const PRECISION_MAX_M = 50;                          // position moins précise : non retenue
const ECART_POINTS_S = 3;                            // au plus un point gardé toutes les 3 secondes
const VITESSE_ABERRANTE_KMH = 80, MESURE_MIN_S = 60; // vitesses : règle approuvée
const APPUI_FIN_MS = 1500;
const ASPECTS = ["Eau claire", "Eau trouble", "Couleur inhabituelle", "Odeur inhabituelle", "Autre"];
const LIEUX = ["Sur l’eau", "Sur la plage"];
const CREMES = ["Avec filtres minéraux", "Avec filtres organiques (dits chimiques)", "Avec une crème dont je ne connais pas le type", "Je n’en ai pas mis cette fois"];

const S = {seances: [], course: null, interrompue: null, spot: "", demande: null, message: "", alerte: "",
  confirme: null, saisie: null, brouillon: null, editCreme: null, attente: new Set(),
  suivi: null, horloge: null, verrou: null, precision: null, refus: false};

/* ---------- Calculs ---------- */
const metres = (a, b) => distanceKm(a, b) * 1000;
const kmhEntre = (a, b) => metres(a, b) / (b.t - a.t) * 3.6;
const estimable = (secondes, distance) => secondes <= MAX_ESTIME_S && distance <= MAX_ESTIME_M;
/* Cherche les moments sans GPS. Coupure courte : trait en pointillés (estimation).
   Coupure longue ou points éloignés : on laisse un trou, on n'invente pas le trajet. */
/* points : positions fiables reçues ; fin : durée de la session en secondes */
function coupures(points, fin){
  if(!points.length) return fin > SANS_POINT_S ? [{a: null, b: null, de: 0, s: fin, estime: false}] : [];
  const l = [], premier = points[0], dernier = points[points.length - 1];
  if(premier.t > SANS_POINT_S) l.push({a: null, b: premier, de: 0, s: premier.t, estime: false});
  for(let i = 1; i < points.length; i++){
    const a = points[i - 1], b = points[i], s = b.t - a.t;
    if(s > SANS_POINT_S) l.push({a, b, de: a.t, s, estime: estimable(s, metres(a, b))});
  }
  if(fin - dernier.t > SANS_POINT_S) l.push({a: dernier, b: null, de: dernier.t, s: fin - dernier.t, estime: false});
  return l;
}
const mesurable = (a, b) => b.t > a.t && b.t - a.t <= SANS_POINT_S && kmhEntre(a, b) <= VITESSE_ABERRANTE_KMH;
/* morceaux réellement mesurés : coupés à chaque perte de signal et à chaque saut impossible */
function morceaux(points){
  const l = [];
  points.forEach((p, i) => { if(i && mesurable(points[i - 1], p)) l[l.length - 1].push(p); else l.push([p]); });
  return l;
}
/* vitesses calculées seulement sur le trajet réellement reçu */
function vitesses(points){
  let distance = 0, temps = 0, max = 0, ecartes = 0;
  for(let i = 1; i < points.length; i++){
    const a = points[i - 1], b = points[i], s = b.t - a.t;
    if(s <= 0 || s > SANS_POINT_S) continue;
    const kmh = kmhEntre(a, b);
    if(kmh > VITESSE_ABERRANTE_KMH){ ecartes++; continue; }
    distance += metres(a, b); temps += s; max = Math.max(max, kmh);
  }
  const dispo = temps >= MESURE_MIN_S;
  return {dispo, temps, ecartes, moy: dispo ? distance / temps * 3.6 : null, max: dispo ? max : null};
}
function chrono(s){
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, deux = x => String(x).padStart(2, "0");
  return (h ? h + ":" : "") + deux(m) + ":" + deux(s % 60);
}
function enMots(s){
  s = Math.round(s);
  if(s < 60) return `${s} s`;
  if(s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}`;
}
const dureeDe = r => Math.max(0, Math.round((r.fin - r.debut) / 1000));
const jour = ms => new Date(ms).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric"});
/* heure locale du spot si on la connaît, sinon celle de l'appareil */
function heureSeance(r, ms){
  const decalage = r.avant?.decalage ?? r.apres?.decalage ?? null;
  return decalage === null ? new Date(ms).toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"}) : heureDuSpot(ms / 1000, decalage);
}

/* ---------- LA BASE DE DONNÉES : enregistrement sur le téléphone ----------
   À SAVOIR : le fonctionnement prévu était de relier une base SQL à une API,
   puis de récupérer les données avec une commande, mais cette récupération n'a
   pas pu être mise en ligne avec la configuration actuelle. GitHub Pages publie
   le site mais ne fait pas tourner le serveur Node, et l'offre gratuite
   AwardSpace limite les connexions entre le serveur, la base et les services
   externes.

   CE QUI EST UTILISÉ À LA PLACE : IndexedDB, un petit rangement intégré au
   navigateur, sur le téléphone. Ce N'EST PAS une base SQL : pas de serveur,
   pas de compte, rien n'est partagé. Effacer les données du navigateur efface
   les sessions.

   En local : essayé sur ordinateur, avec une position GPS simulée.
   Sur le site en ligne et sur un vrai téléphone : pas encore vérifié.
   Indisponible : base SQL partagée, comptes, données communes entre appareils. */
let bd = null;
const ouvrirBase = () => new Promise((ok, ko) => {
  const d = indexedDB.open("rivage-vivant", 1);
  d.onupgradeneeded = () => { d.result.createObjectStore("seances", {keyPath: "id"}); d.result.createObjectStore("encours"); };
  d.onsuccess = () => ok(d.result); d.onerror = () => ko(d.error);
});
const operation = (magasin, mode, action) => new Promise((ok, ko) => {
  const t = bd.transaction(magasin, mode), d = action(t.objectStore(magasin));
  t.oncomplete = () => ok(d.result); t.onerror = t.onabort = () => ko(t.error);
});
const PANNE = "Impossible d’enregistrer sur cet appareil (navigation privée ou mémoire pleine). Ce qui n’est pas enregistré sera perdu en fermant la page.";
/* toute écriture passe par ici : si elle échoue, on le dit à l'écran au lieu de perdre sans prévenir */
async function ecrire(magasin, action){
  try{ if(!bd) throw new Error("base fermée"); await operation(magasin, "readwrite", action); return true; }
  catch{ S.alerte = PANNE; return false; }
}
const sauverSeance = r => ecrire("seances", m => m.put(r));
const sauverCourse = () => S.course ? ecrire("encours", m => m.put(S.course, "course")) : null;
const oublierCourse = () => ecrire("encours", m => m.delete("course"));
/* au lancement : relit les sessions gardées, et celle qui n'aurait pas été terminée */
async function chargerSessions(){
  try{
    bd = await ouvrirBase();
    S.seances = (await operation("seances", "readonly", m => m.getAll())).sort((a, b) => b.debut - a.debut);
    S.interrompue = (await operation("encours", "readonly", m => m.get("course"))) || null;
  }catch{ S.alerte = PANNE; }
}

/* ---------- Démarrage, suivi, fin ---------- */
/* avant la toute première session, on explique à quoi sert la position, puis on la demande */
function demanderDemarrage(){
  S.message = "";
  if(!navigator.geolocation){ S.message = "Ce navigateur ne donne pas accès à la position : impossible d’enregistrer."; afficher(); return; }
  if(!memoire.lire("gps-explique", "")){ S.demande = "info"; afficher(); return; }
  verifierAcces();
}
function verifierAcces(){
  memoire.ecrire("gps-explique", "oui"); S.demande = "recherche"; afficher();
  navigator.geolocation.getCurrentPosition(() => commencer(), erreur => {
    if(erreur.code !== 1){ commencer(); return; }   // autorisé mais pas encore de position : on attend le signal
    S.demande = null; S.message = "Vous n’avez pas autorisé la localisation. Autorisez-la dans les réglages du navigateur pour enregistrer une session."; afficher();
  }, {enableHighAccuracy: true, timeout: 10000, maximumAge: 0});
}
function commencer(){
  if(S.course || S.demande !== "recherche") return;
  const debut = Date.now(), spot = spotParId(S.spot);
  S.course = {id: String(debut), spot: spot ? spot.id : null, spotNom: spot ? spot.nom : "Hors des spots de la liste", debut, vu: debut, points: [], avant: null, apres: null};
  S.demande = null;
  if(spot) releverDebut(S.course, spot);
  if(navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  sauverCourse(); suivre();
  if(adresse().ecran === "session") afficher(); else location.hash = "session";
}
/* Météo au début puis à la fin : on appelle l'API (meteo.js) et on range les
   valeurs avec la session, dans la base du navigateur. */
async function releverDebut(r, spot){
  const m = await chargerMeteo(spot);
  if(!m.mer.repondu && !m.air.repondu) return;
  r.avant = m;
  if(S.course === r) sauverCourse(); else if(S.seances.includes(r)) sauverSeance(r);   // une session supprimée ne réapparaît pas
}
async function releverFin(r){
  const spot = spotParId(r.spot); if(!spot) return;
  S.attente.add(r.id);
  const m = await chargerMeteo(spot);
  S.attente.delete(r.id);
  if(m.mer.repondu || m.air.repondu){ r.apres = m; if(S.seances.includes(r)) await sauverSeance(r); }
  const zone = document.querySelector(`[data-comparaison="${r.id}"]`);
  if(zone) zone.innerHTML = comparaison(r);   // seul ce tableau change : une saisie en cours n'est pas effacée
}
/* demande au téléphone d'envoyer sa position à chaque changement */
function suivre(){
  S.refus = false; S.precision = null;
  S.suivi = navigator.geolocation.watchPosition(recevoir, erreur => { if(erreur.code === 1){ S.refus = true; majCourse(); } }, {enableHighAccuracy: true, maximumAge: 0, timeout: 30000});
  clearInterval(S.horloge); S.horloge = setInterval(battement, 1000);
  garderEcran();
}
/* chaque position reçue : gardée seulement si elle est assez précise, puis enregistrée tout de suite */
function recevoir(p){
  const c = S.course; if(!c) return;
  S.refus = false;
  const {latitude: lat, longitude: lon, accuracy} = p.coords;
  if(!(accuracy <= PRECISION_MAX_M)){ S.precision = Math.round(accuracy); majCourse(); return; }
  S.precision = null;
  const t = Math.round((Date.now() - c.debut) / 1000), dernier = c.points[c.points.length - 1];
  if(dernier && t - dernier.t < ECART_POINTS_S) return;
  c.points.push({t, lat, lon, precision: Math.round(accuracy)}); c.vu = Date.now();
  sauverCourse(); majTrajetDirect(); majCourse();
}
function battement(){
  const c = S.course; if(!c) return;
  if(Date.now() - c.vu > 10000){ c.vu = Date.now(); sauverCourse(); }
  majCourse();
}
/* essaie d'empêcher l'écran de s'éteindre : écran éteint, le navigateur ne reçoit plus la position */
async function garderEcran(){
  if(S.verrou || document.hidden || !navigator.wakeLock) { majCourse(); return; }
  try{
    const v = await navigator.wakeLock.request("screen");
    if(!S.course){ v.release(); return; }
    S.verrou = v; v.addEventListener("release", () => { if(S.verrou === v) S.verrou = null; majCourse(); });
  }catch{ S.verrou = null; }
  majCourse();
}
function arreterSuivi(){
  if(S.suivi !== null) navigator.geolocation.clearWatch(S.suivi);
  S.suivi = null; clearInterval(S.horloge);
  if(S.verrou){ const v = S.verrou; S.verrou = null; v.release().catch(() => {}); }
}
/* fin de session : on arrête le GPS, on enregistre, puis on va chercher la météo de fin */
async function terminer(fin = Date.now(), avecReleve = true){
  const r = S.course; if(!r) return;
  arreterSuivi(); S.course = null;
  r.fin = fin; delete r.vu;
  S.seances.unshift(r);
  if(await sauverSeance(r)) await oublierCourse();   // la session en cours n'est effacée qu'une fois la session gardée
  S.neuve = r.id; location.hash = "seance=" + r.id;
  if(avecReleve) releverFin(r);
}
document.addEventListener("visibilitychange", () => {
  if(!S.course) return;
  if(document.hidden){ sauverCourse(); return; }
  arreterSuivi(); suivre();   // certains téléphones ne relancent pas seuls la position
});
window.addEventListener("pagehide", () => { sauverCourse(); });

/* appui long pour terminer : évite les arrêts accidentels */
let appui = null;
function debutAppui(b){
  if(appui) return;
  b.classList.add("appui");
  appui = setTimeout(() => { appui = null; terminer(); }, APPUI_FIN_MS);
}
function finAppui(){
  if(!appui) return;
  clearTimeout(appui); appui = null;
  const b = $("#fin"); if(!b) return;
  b.classList.remove("appui"); $("#aide").textContent = "Gardez le doigt appuyé jusqu’au bout.";
}
document.addEventListener("pointerdown", e => { const b = e.target.closest("#fin"); if(b){ e.preventDefault(); debutAppui(b); } });
["pointerup", "pointercancel"].forEach(n => document.addEventListener(n, finAppui));
document.addEventListener("pointerout", e => { const b = e.target.closest("#fin"); if(b && !b.contains(e.relatedTarget)) finAppui(); });
document.addEventListener("keydown", e => { if(e.target.id === "fin" && (e.key === " " || e.key === "Enter")){ e.preventDefault(); if(!e.repeat) debutAppui(e.target); } });
document.addEventListener("keyup", e => { if(e.target.id === "fin") finAppui(); });
document.addEventListener("contextmenu", e => { if(e.target.closest("#fin")) e.preventDefault(); });

/* ---------- Cartes des trajets ---------- */
let cartes = [], directe = null;
function retirerCartesTrajet(){ cartes.forEach(c => c.remove()); cartes = []; directe = null; }
function monterCartesTrajet(){
  if(!window.L) return;
  document.querySelectorAll("[data-trajet]").forEach(el => {
    const enDirect = el.dataset.trajet === "direct";
    const r = enDirect ? S.course : S.seances.find(x => x.id === el.dataset.trajet);
    if(!r) return;
    const fige = enDirect ? {dragging: false, touchZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, zoomControl: false} : {};
    const c = L.map(el, {scrollWheelZoom: false, ...fige});
    L.tileLayer(TUILES, {maxZoom: 18, attribution: ATTRIBUTION}).addTo(c);
    const couche = L.layerGroup().addTo(c);
    cartes.push(c);
    if(enDirect) directe = {c, couche};
    tracer(c, couche, r, enDirect ? null : dureeDe(r));
  });
}
function tracer(c, couche, r, fin){
  couche.clearLayers();
  const p = r.points, ll = x => [x.lat, x.lon];
  const rond = (x, couleur, nom) => L.circleMarker(ll(x), {radius: 7, color: "#10233A", weight: 2, fillColor: couleur, fillOpacity: 1}).bindTooltip(nom).addTo(couche);
  if(!p.length){ const s = spotParId(r.spot); c.setView(s ? [s.lat, s.lon] : [46, -3], s ? 14 : 4); return; }
  morceaux(p).filter(m => m.length > 1).forEach(m => L.polyline(m.map(ll), {color: "#FBF5E4", weight: 4}).addTo(couche));
  coupures(p, fin ?? p[p.length - 1].t).forEach(t => {
    if(t.estime) L.polyline([ll(t.a), ll(t.b)], {color: "#FFAE24", weight: 4, dashArray: "8 9"}).bindTooltip("trajet estimé — signal GPS perdu").addTo(couche);
    else { if(t.a) rond(t.a, "#FF9A85", "Signal perdu ici"); if(t.a && t.b) rond(t.b, "#FF9A85", "Signal revenu ici"); }
  });
  rond(p[0], "#6EF2A8", "Premier point reçu");
  if(p.length > 1) rond(p[p.length - 1], "#FFF3D6", fin === null ? "Dernier point reçu" : "Dernier point");
  if(fin === null) c.setView(ll(p[p.length - 1]), 16);
  else c.fitBounds(p.map(ll), {padding: [24, 24], maxZoom: 17});
}
function majTrajetDirect(){ if(directe && S.course) tracer(directe.c, directe.couche, S.course, null); }

/* ---------- Écran « Session » ---------- */
const alerteStockage = () => S.alerte ? `<p class="alerte" role="alert">${S.alerte}</p>` : "";
function vueSession(){
  if(S.course) return vueCourse();
  if(S.demande === "info") return vueAvantGps();
  return `<h2>Session</h2>${alerteStockage()}${S.message ? `<p class="alerte" role="alert">${esc(S.message)}</p>` : ""}
    ${!telephone ? `<p class="alerte">L’enregistrement d’une session se fait depuis un téléphone (Android ou iPhone).</p>` : S.interrompue ? vueInterrompue() : vuePreparation()}
    ${historique()}`;
}
function vuePreparation(){
  const spot = spotParId(S.spot);
  const liste = [...etat.spots].sort((a, b) => etat.position ? distanceKm(etat.position, a) - distanceKm(etat.position, b) : a.nom.localeCompare(b.nom, "fr"));
  const e = spot && etat.meteo[spot.id];
  const bref = !spot ? `<p class="note">Sans spot choisi, aucune condition n’est relevée.</p>`
    : !e || e.enCours ? `<p class="note" role="status">Chargement des prévisions…</p>`
    : `${blocNiveau(niveau(e.donnees, Math.floor(Date.now() / 1000)))}<p class="petit">Prévision Open-Meteo collectée à ${heureDuSpot(e.donnees.collecte, e.donnees.decalage ?? 0)}. <a href="#spot=${encodeURIComponent(spot.id)}">Voir la fiche du spot</a></p>`;
  const cherche = S.demande === "recherche";
  return `<label for="lieu">Spot</label>
    <select id="lieu"><option value="">Aucun spot de la liste</option>${liste.map(s => `<option value="${esc(s.id)}"${s.id === S.spot ? " selected" : ""}>${esc(s.nom)} (${esc(s.pays)})</option>`).join("")}</select>
    ${bref}
    <button type="button" class="geant" data-s="demarrer"${cherche ? " disabled" : ""}>${cherche ? "Recherche du GPS…" : "Démarrer ma session"}</button>
    <p class="petit">Votre position n’est suivie qu’entre « Démarrer ma session » et « Terminer ma session ».</p>
    ${volet("reglages", "Écran, batterie, signal GPS", `<p><b>Gardez l’application ouverte et l’écran allumé.</b> Écran éteint ou autre application : le suivi s’interrompt.</p><p>Le GPS et l’écran consomment de la batterie. Partez avec un téléphone bien chargé, dans une pochette étanche.</p><p>Une coupure d’au plus ${enMots(MAX_ESTIME_S)} et ${MAX_ESTIME_M} m est reliée en pointillés, comme estimation. Au-delà, une interruption reste visible.</p>`)}`;
}
function vueAvantGps(){
  return `<h2>Votre position</h2>
    <ul class="liste points-cles">
      <li>Elle dessine votre trajet, <b>pendant la session seulement</b>.</li>
      <li><b>Gardez l’application ouverte et l’écran allumé</b>, sinon le suivi s’interrompt.</li>
      <li>Le suivi <b>s’arrête quand vous terminez</b>.</li>
      <li>Vos sessions restent <b>sur cet appareil</b>.</li>
    </ul>
    <button type="button" class="principal" data-s="continuer">Continuer</button>
    <button type="button" class="second" data-s="renoncer">Pas maintenant</button>`;
}
function vueInterrompue(){
  const r = S.interrompue;
  return `<div class="alerte"><p><b>Une session n’a pas été terminée.</b></p><p>${esc(r.spotNom)}, commencée le ${jour(r.debut)} à ${heureSeance(r, r.debut)}. Dernière activité à ${heureSeance(r, r.vu)}. Le suivi est arrêté.</p></div>
    <button type="button" class="principal" data-s="reprendre">Reprendre le suivi</button>
    <button type="button" class="second" data-s="cloturer">Terminer à la dernière activité</button>`;
}
function historique(){
  if(!S.seances.length) return `<h3>Mes sessions</h3><p class="note">Aucune session enregistrée sur cet appareil.</p>`;
  return `<h3>Mes sessions (${S.seances.length})</h3><ul class="liste">${S.seances.map(r => `<li><a href="#seance=${r.id}"><b>${esc(r.spotNom)}</b><span>${jour(r.debut)} à ${heureSeance(r, r.debut)}, durée ${enMots(dureeDe(r))}</span></a></li>`).join("")}</ul>`;
}
function vueCourse(){
  return `<div class="course">
    <div class="compteur"><div class="actif"><span class="point"></span>Suivi GPS actif</div><p class="petit">${esc(S.course.spotNom)}</p><div class="chrono" id="chrono" role="timer"></div></div>
    <p class="signal" id="signal" role="status"></p>
    <div class="carte-trajet direct" data-trajet="direct"></div>
    <p class="petit" id="veille"></p>
    <button type="button" class="geant fin" id="fin">Terminer ma session</button>
    <p class="aide" id="aide">Appui long pour terminer. Rien d’autre à toucher.</p></div>`;
}
function majCourse(){
  const c = S.course; if(!c || !$("#chrono")) return;
  const s = Math.floor((Date.now() - c.debut) / 1000), dernier = c.points[c.points.length - 1], muet = s - (dernier ? dernier.t : 0);
  $("#chrono").textContent = chrono(s);
  const imprecis = S.precision ? ` Position reçue trop imprécise (à ${S.precision} m près).` : "";
  let texte = "Signal GPS reçu", perdu = false;
  if(S.refus){ texte = "Localisation refusée : le trajet n’est plus enregistré. Le chronomètre continue."; perdu = true; }
  else if(!dernier){ texte = "En attente d’une position fiable…" + imprecis; perdu = true; }
  else if(muet > SANS_POINT_S){ texte = `Signal GPS perdu depuis ${enMots(muet)}. Dernier point fiable à ${heureSeance(c, c.debut + dernier.t * 1000)}.${muet > MAX_ESTIME_S ? " Cette coupure restera une interruption." : ""}${imprecis}`; perdu = true; }
  $("#signal").textContent = texte; $("#signal").classList.toggle("perdu", perdu);
  $("#veille").textContent = (S.verrou ? "L’écran reste allumé tant que l’application est affichée." : "Écran non maintenu allumé : réglez la mise en veille de votre téléphone.") + " La batterie se vide plus vite.";
}

/* ---------- Résumé d'une session ---------- */
function blocVitesse(titre, kmh){
  const v = kmh === null ? `<strong class="absent">Non disponible</strong>` : `<strong>${decimal(etat.unite === "kn" ? kmh / 1.852 : kmh)}<small> ${etat.unite === "kn" ? "nœuds" : "km/h"}</small></strong>`;
  return `<div class="mesure"><span>${titre}</span>${v}</div>`;
}
function portions(r){
  const trous = coupures(r.points, dureeDe(r));
  if(!trous.length) return `<p>Aucune coupure du signal.</p>`;
  return `<ul>${trous.map(t => {
    const quand = `de ${heureSeance(r, r.debut + t.de * 1000)}, pendant ${enMots(t.s)}`;
    return `<li><b>${t.estime ? "Trajet estimé — signal GPS perdu" : "Interruption, aucun trajet tracé"}</b> : à partir ${quand}.</li>`;
  }).join("")}</ul><p>Les pointillés relient deux points fiables : ce trajet n’a pas été mesuré.</p>`;
}
function comparaison(r){
  if(!r.spot) return `<p>Session hors des spots de la liste : aucun relevé.</p>`;
  const a = r.avant, b = r.apres;
  const frais = (m, cle) => m && recente(m[cle], m.collecte, m.collecte);
  const lire = (m, cle, champ) => frais(m, cle) ? m[cle][champ] : null;
  const lignes = [["Houle", "mer", "hauteur", x => `${decimal(x)} m`, true], ["Période", "mer", "periode", x => `${decimal(x, 0)} s`, true],
    ["Vent", "air", "vent", vitesseVent, true], ["Direction du vent", "air", "direction", x => venant(x).replace("venant ", ""), false]]
    .map(([titre, cle, champ, dire, moyenne]) => {
      const x = lire(a, cle, champ), y = lire(b, cle, champ), distincts = x !== null && y !== null && a[cle].heure !== b[cle].heure;
      return `<tr><th scope="row">${titre}</th><td>${x === null ? "Indisponible" : dire(x)}</td><td>${y === null ? "Indisponible" : dire(y)}</td><td>${!moyenne ? "sans objet" : distincts ? dire((x + y) / 2) : "non calculée"}</td></tr>`;
    }).join("");
  const detail = (nom, m) => !m ? `${nom} : aucun relevé.` : `${nom} : collecté à ${heureDuSpot(m.collecte, m.decalage ?? 0)}${m.mer.heure ? `, houle prévue pour ${heureDuSpot(m.mer.heure, m.decalage ?? 0)}` : ""}${m.air.heure ? `, vent prévu pour ${heureDuSpot(m.air.heure, m.decalage ?? 0)}` : ""}.`;
  return `${S.attente.has(r.id) ? `<p role="status">Relevé de fin en cours…</p>` : ""}
    <table><thead><tr><th scope="col">Donnée</th><th scope="col">Début</th><th scope="col">Fin</th><th scope="col">Moyenne</th></tr></thead><tbody>${lignes}<tr><th scope="row">Marée</th><td>Indisponible</td><td>Indisponible</td><td>sans objet</td></tr></tbody></table>
    <p class="petit">La moyenne compare seulement deux relevés différents, au début et à la fin. Elle n’est pas calculée si la prévision est la même ou si une valeur manque.</p>
    <p class="petit">${detail("Début", a)}<br>${detail("Fin", b)}<br><a href="https://open-meteo.com/" target="_blank" rel="noopener">Données météo par Open-Meteo.com</a> (CC BY 4.0), heure du spot. Prévisions, pas des mesures.</p>`;
}
function vueSeance(id){
  const r = S.seances.find(x => x.id === id);
  if(!r) return `<a class="retour" href="#session">← Mes sessions</a><p class="note">Cette session n’existe pas sur cet appareil.</p>`;
  const s = dureeDe(r), v = vitesses(r.points), trous = coupures(r.points, s), sans = trous.reduce((n, t) => n + t.s, 0);
  return `<a class="retour" href="#session">← Mes sessions</a>
    <h2>${S.neuve === r.id ? "Session terminée" : "Session"}</h2><p class="petit">${esc(r.spotNom)}, le ${jour(r.debut)}. Gardée sur cet appareil, visible par vous seul.</p>${alerteStockage()}
    <div class="mesures"><div class="mesure large"><span>Durée, de ${heureSeance(r, r.debut)} à ${heureSeance(r, r.fin)}</span><strong>${enMots(s)}</strong></div>${blocVitesse("Vitesse moyenne", v.moy)}${blocVitesse("Vitesse maximale", v.max)}</div>
    ${v.dispo ? "" : `<p class="petit">Moins d’une minute de trajet mesuré : les vitesses ne sont pas calculées.</p>`}
    ${r.points.length ? `<div class="carte-trajet" data-trajet="${r.id}"></div>
      <p class="legende"><span class="l-depart">Départ</span><span class="l-mesure">Mesuré</span><span class="l-estime">trajet estimé — signal GPS perdu</span><span>Aucun trait : interruption</span></p>`
      : `<p class="alerte">Aucune position fiable reçue : aucun trajet n’est tracé.</p>`}
    ${volet("gps", "Vitesses et signal GPS", `<p>${v.dispo ? `Vitesses calculées sur ${enMots(v.temps)} de trajet mesuré, attentes comprises, sans les portions coupées.` : "Pas assez de trajet mesuré."}${v.ecartes ? ` Valeurs impossibles écartées : ${v.ecartes}.` : ""} Le GPS d’un téléphone peut se tromper, surtout pour la vitesse maximale.</p>${portions(r)}`, trous.length ? `sans signal : ${enMots(sans)}` : "aucune coupure")}
    ${observationDe(r)}
    ${cremeDe(r)}
    ${volet("releves", "Conditions au début et à la fin", `<div data-comparaison="${r.id}">${comparaison(r)}</div>`)}
    ${S.confirme === r.id ? `<p class="alerte">Supprimer cette session, son trajet, son observation et sa photo ? C’est définitif.</p><button type="button" class="second danger" data-s="supprimer" data-v="${r.id}">Supprimer définitivement</button><button type="button" class="second" data-s="garder">Annuler</button>`
      : `<button type="button" class="second danger" data-s="confirmer" data-v="${r.id}">Supprimer cette session</button>`}`;
}

/* ---------- Observation et crème solaire ---------- */
function observationDe(r){
  if(S.saisie === r.id) return formulaire(r);
  const o = r.observation;
  if(!o) return `<h3>Votre observation</h3><button type="button" class="principal" data-s="observer" data-v="${r.id}">Ajouter une observation</button><p class="petit">Facultatif et rapide.</p>`;
  return `<h3>Votre observation</h3><div class="note"><p class="petit">Observation personnelle, pas une analyse.</p>
    ${o.aspects.length ? `<p><b>${o.aspects.map(a => a === "Autre" && o.autre ? "Autre : " + esc(o.autre) : a).join(", ")}</b></p>` : ""}
    ${o.pollution ? `<p><b>Pollution visible${o.lieux.length ? " : " + o.lieux.join(" et ").toLowerCase() : ""}</b></p>${o.texte ? `<p>${esc(o.texte)}</p>` : ""}` : ""}
    ${o.photo ? `<img class="photo" src="${esc(o.photo)}" alt="Votre photo">` : ""}
    ${o.commentaire ? `<p>${esc(o.commentaire)}</p>` : ""}</div>
    <button type="button" class="second" data-s="observer" data-v="${r.id}">Modifier l’observation</button>
    <button type="button" class="second danger" data-s="effacer-obs" data-v="${r.id}">${S.confirme === "obs" + r.id ? "Confirmer : supprimer l’observation et sa photo" : "Supprimer l’observation"}</button>`;
}
const zonePhoto = () => S.brouillon.photo ? `<img class="photo" src="${esc(S.brouillon.photo)}" alt="Photo choisie"><button type="button" class="second" data-s="retirer-photo">Retirer la photo</button>`
  : `<label for="photo">Une photo (facultatif)</label><input id="photo" type="file" accept="image/*">`;
function formulaire(r){
  const b = S.brouillon;
  const coche = (nom, v, oui) => `<label class="coche"><input type="checkbox" name="${nom}" value="${v}"${oui ? " checked" : ""}><span>${v}</span></label>`;
  return `<h3>Votre observation</h3><form data-f="observation" data-v="${r.id}" novalidate>
    <p class="petit">Tout est facultatif. Décrivez ce que vous voyez ou sentez, sans chercher à identifier une bactérie ou un produit.</p>
    <fieldset><legend>Eau et milieu</legend>${ASPECTS.map(a => coche("aspect", a, b.aspects.includes(a))).join("")}
      <div id="zone-autre"${b.aspects.includes("Autre") ? "" : " hidden"}><label for="autre">Autre : précisez</label><textarea id="autre" name="autre" rows="2" maxlength="200">${esc(b.autre)}</textarea></div></fieldset>
    <label class="coche"><input type="checkbox" id="pollution" name="pollution"${b.pollution ? " checked" : ""}><span><b>J’ai vu une pollution</b></span></label>
    <div id="zone-pollution"${b.pollution ? "" : " hidden"}>
      <fieldset><legend>Où ?</legend>${LIEUX.map(l => coche("lieu", l, b.lieux.includes(l))).join("")}</fieldset>
      <label for="texte">Ce que vous avez vu</label><textarea id="texte" name="texte" rows="3" maxlength="500">${esc(b.texte)}</textarea>
      <div id="zone-photo">${zonePhoto()}</div></div>
    <label for="commentaire">Commentaire</label><textarea id="commentaire" name="commentaire" rows="3" maxlength="500">${esc(b.commentaire)}</textarea>
    <p class="note">Gardée sur cet appareil, visible par vous seul.</p>
    <p class="alerte" id="erreur" role="alert" hidden></p>
    <button class="plein">Enregistrer mon observation</button>
    <button type="button" class="second" data-s="annuler-obs">Annuler</button></form>`;
}
function lireBrouillon(f){
  const d = new FormData(f);
  Object.assign(S.brouillon, {aspects: d.getAll("aspect"), autre: d.get("autre") || "", pollution: d.has("pollution"), lieux: d.getAll("lieu"), texte: d.get("texte") || "", commentaire: d.get("commentaire") || ""});
  f.querySelector("#zone-autre").hidden = !S.brouillon.aspects.includes("Autre");
  f.querySelector("#zone-pollution").hidden = !S.brouillon.pollution;
}
function erreurSaisie(texte){ const e = $("#erreur"); if(e){ e.textContent = texte; e.hidden = !texte; } }
/* la photo est réduite sur l'appareil ; la copie ne garde ni le lieu ni les autres informations du fichier */
function reduirePhoto(fichier){
  return new Promise((ok, ko) => {
    const lecteur = new FileReader();
    lecteur.onerror = ko;
    lecteur.onload = () => {
      const image = new Image();
      image.onerror = ko;
      image.onload = () => {
        const k = Math.min(1, 1280 / Math.max(image.width, image.height)), toile = document.createElement("canvas");
        toile.width = Math.round(image.width * k); toile.height = Math.round(image.height * k);
        toile.getContext("2d").drawImage(image, 0, 0, toile.width, toile.height);
        ok(toile.toDataURL("image/jpeg", .8));
      };
      image.src = lecteur.result;
    };
    lecteur.readAsDataURL(fichier);
  });
}
function cremeDe(r){
  const c = r.creme, cadre = `<p class="petit">Facultatif et visible par vous seul. Réponse déclarative, à titre exploratoire : elle ne mesure aucune pollution et ne prouve aucun lien. Continuez à protéger votre peau du soleil.</p>`;
  const corps = c && S.editCreme !== r.id
    ? `<p><b>${esc(c.type)}</b>${c.produit ? ` (${esc(c.produit)})` : ""}</p>${cadre}<button type="button" class="second" data-s="modifier-creme" data-v="${r.id}">Modifier ma réponse</button><button type="button" class="second danger" data-s="effacer-creme" data-v="${r.id}">Effacer ma réponse</button>`
    : `${cadre}<form data-f="creme" data-v="${r.id}" novalidate><fieldset><legend>Avez-vous mis de la crème solaire ?</legend>${CREMES.map(x => `<label class="coche"><input type="radio" name="creme" value="${x}"${c && c.type === x ? " checked" : ""}><span>${x}</span></label>`).join("")}</fieldset>
      <label for="produit">Nom du produit (facultatif)</label><input id="produit" name="produit" type="text" maxlength="60" autocomplete="off" value="${c ? esc(c.produit) : ""}"><button class="plein">Enregistrer ma réponse</button></form>`;
  return volet("creme", "Crème solaire", corps, c ? "répondu" : "facultatif");
}

/* ---------- Actions ---------- */
async function actionSession(action, v){
  const r = S.seances.find(x => x.id === v);
  if(action === "demarrer") demanderDemarrage();
  else if(action === "continuer") verifierAcces();
  else if(action === "renoncer"){ S.demande = null; afficher(); }
  else if(action === "reprendre"){ S.course = S.interrompue; S.interrompue = null; suivre(); afficher(); }
  else if(action === "cloturer"){ S.course = S.interrompue; S.interrompue = null; terminer(S.course.vu, false); }
  else if(action === "confirmer"){ S.confirme = v; afficher(); }
  else if(action === "garder"){ S.confirme = null; afficher(); }
  else if(action === "supprimer"){
    if(!await ecrire("seances", m => m.delete(v))){ afficher(); return; }
    S.seances = S.seances.filter(x => x.id !== v); S.confirme = null; location.hash = "session";
  }
  else if(action === "observer" && r){ S.saisie = v; S.brouillon = structuredClone(r.observation || {aspects: [], autre: "", pollution: false, lieux: [], texte: "", photo: null, commentaire: ""}); afficher(); }
  else if(action === "annuler-obs"){ S.saisie = null; afficher(); }
  else if(action === "retirer-photo"){ S.brouillon.photo = null; $("#zone-photo").innerHTML = zonePhoto(); }
  else if(action === "effacer-obs" && r){
    if(S.confirme !== "obs" + v){ S.confirme = "obs" + v; afficher(); return; }
    delete r.observation; S.confirme = null; await sauverSeance(r); afficher();
  }
  else if(action === "modifier-creme"){ S.editCreme = v; afficher(); }
  else if(action === "effacer-creme" && r){ delete r.creme; await sauverSeance(r); afficher(); }
}
document.addEventListener("change", async e => {
  if(e.target.id === "lieu"){ S.spot = e.target.value; afficher(); const s = spotParId(S.spot); if(s) demanderMeteo(s); }
  else if(e.target.id === "photo" && e.target.files[0]){
    erreurSaisie("");
    try{ S.brouillon.photo = await reduirePhoto(e.target.files[0]); $("#zone-photo").innerHTML = zonePhoto(); }
    catch{ erreurSaisie("Cette image ne peut pas être lue. Essayez une photo au format JPEG ou PNG."); }
  }
});
["input", "change"].forEach(n => document.addEventListener(n, e => { const f = e.target.closest('form[data-f="observation"]'); if(f && e.target.type !== "file") lireBrouillon(f); }));
document.addEventListener("submit", async e => {
  const f = e.target, r = S.seances.find(x => x.id === f.dataset.v);
  if(f.dataset.f === "observation" && r){
    e.preventDefault(); lireBrouillon(f);
    const b = S.brouillon;
    if(!b.aspects.length && !b.pollution && !b.commentaire.trim()){ erreurSaisie("Cochez au moins une réponse ou écrivez un commentaire."); return; }
    if(!b.pollution) Object.assign(b, {lieux: [], texte: "", photo: null});
    if(!b.aspects.includes("Autre")) b.autre = "";
    const avant = r.observation;
    r.observation = {...b, date: Date.now()};
    if(!await sauverSeance(r)){ r.observation = avant; erreurSaisie(PANNE); return; }
    S.saisie = null; afficher();
  } else if(f.dataset.f === "creme" && r){
    e.preventDefault();
    const d = new FormData(f); if(!d.get("creme")) return;
    const type = d.get("creme");
    r.creme = {type, produit: type === CREMES[3] ? "" : (d.get("produit") || "").trim()};
    await sauverSeance(r); S.editCreme = null; afficher();
  }
});
