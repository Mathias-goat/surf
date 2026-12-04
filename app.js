"use strict";
/* LE CŒUR DE L'APPLICATION : la carte, les spots, les fiches et le passage
   d'un menu à l'autre. La météo est dans meteo.js, les sessions et leur
   enregistrement dans session.js, le réseau de démonstration dans reseau.js. */
const $ = s => document.querySelector(s);
const esc = t => String(t).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* petits réglages gardés dans le navigateur (par exemple nœuds ou km/h) */
const memoire = {
  lire(cle, defaut){ try{ return localStorage.getItem(cle) ?? defaut; }catch{ return defaut; } },
  ecrire(cle, valeur){ try{ localStorage.setItem(cle, valeur); }catch{ /* navigation privée : on s'en passe */ } }
};
/* l'enregistrement d'une session est réservé au téléphone */
const telephone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/* tout ce que l'application doit retenir tant que la page est ouverte */
const etat = {fichier: null, spots: [], recherche: "", position: null, messagePosition: "", unite: memoire.lire("unite", "kn"), meteo: {}, ouverts: new Set(), apropos: false};
let carte = null, points = new Map(), repereMoi = null;

/* ---------- Mise en forme ---------- */
const decimal = (x, n = 1) => x.toLocaleString("fr-FR", {minimumFractionDigits: n, maximumFractionDigits: n});
const venant = d => d === null ? "direction indisponible" : "venant " + ["du nord", "du nord-est", "de l’est", "du sud-est", "du sud", "du sud-ouest", "de l’ouest", "du nord-ouest"][Math.round(d / 45) % 8];
const vitesseVent = noeuds => etat.unite === "kmh" ? `${decimal(noeuds * 1.852, 0)} km/h` : `${decimal(noeuds, 0)} nœuds`;
function heureDuSpot(instant, decalage){
  const d = new Date((instant + decalage) * 1000);
  return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
}
function distanceKm(a, b){
  const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
const sansAccents = t => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const spotParId = id => etat.spots.find(s => s.id === id) || null;
function volet(cle, titre, contenu, aparte = ""){
  return `<details data-cle="${cle}"${etat.ouverts.has(cle) ? " open" : ""}><summary>${titre}${aparte ? ` <span class="aparte">${aparte}</span>` : ""}</summary><div>${contenu}</div></details>`;
}

/* ---------- Adresse affichée ---------- */
/* lit la fin de l'adresse (après le #) pour savoir quel écran montrer */
function adresse(){
  const [cle, ...reste] = location.hash.slice(1).split("="), valeur = reste.length ? decodeURIComponent(reste.join("=")) : null;
  if(cle === "spot" && spotParId(valeur)) return {ecran: "fiche", spot: spotParId(valeur)};
  if(cle === "seance" && valeur) return {ecran: "seance", id: valeur};
  if(["session", "reseau", "analyses", "profil"].includes(cle)) return {ecran: cle};
  return {ecran: "spots"};
}

/* ---------- Carte ---------- */
const TUILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
/* La carte vient de la bibliothèque Leaflet et ses images d'OpenStreetMap.
   Sans internet, la carte manque mais la liste des spots peut rester lisible. */
function preparerCarte(){
  if(!window.L){ $("#carte").hidden = true; $("#carte-absente").hidden = false; return; }
  carte = L.map("carte", {renderer: L.canvas({tolerance: 14}), zoomControl: true, worldCopyJump: true}).setView([46, -3], 4);
  L.tileLayer(TUILES, {maxZoom: 18, attribution: ATTRIBUTION}).addTo(carte);
}
/* pose un point orange par spot ; le toucher ouvre sa fiche */
function placerSpots(){
  if(!carte) return;
  for(const s of etat.spots){
    const p = L.circleMarker([s.lat, s.lon], {radius: 7, stroke: false, fillColor: "#FF8A1F", fillOpacity: 1}).addTo(carte);
    p.bindTooltip(esc(s.nom));
    p.on("click", () => { location.hash = "spot=" + encodeURIComponent(s.id); });
    points.set(s.id, p);
  }
}
function marquer(s){
  for(const [id, p] of points){ const choisi = s && s.id === id; p.setRadius(choisi ? 11 : 7); p.setStyle({fillColor: choisi ? "#FFF3D6" : "#FF8A1F"}); if(choisi) p.bringToFront(); }
}

/* ---------- Liste des spots ---------- */
/* la liste montrée : filtrée par la recherche, puis triée par distance si on connaît la position */
function spotsAffiches(){
  const q = sansAccents(etat.recherche.trim());
  const l = etat.spots.filter(s => !q || sansAccents(s.nom + " " + s.pays).includes(q));
  if(etat.position) return [...l].sort((a, b) => distanceKm(etat.position, a) - distanceKm(etat.position, b));
  return l;
}
function lignes(){
  const l = spotsAffiches();
  if(!l.length) return `<p class="note">Aucun spot enregistré ne correspond. La liste est incomplète : un lieu absent peut tout de même être surfé.</p>`;
  return `<p class="petit">${l.length} spot${l.length > 1 ? "s" : ""}${etat.position ? ", du plus proche au plus éloigné" : ", classés par pays"}.</p>
    <ul class="liste">${l.map(s => `<li><a href="#spot=${encodeURIComponent(s.id)}"><b>${esc(s.nom)}</b><span>${esc(s.pays)}${etat.position ? `, à ${Math.round(distanceKm(etat.position, s)).toLocaleString("fr-FR")} km` : ""}</span></a></li>`).join("")}</ul>`;
}
function vueListe(){
  if(!etat.fichier) return `<p class="alerte">La liste des spots est indisponible. Vérifiez votre connexion puis rechargez la page.</p>`;
  return `<label for="recherche">Chercher un spot ou un pays</label>
    <input id="recherche" type="search" autocomplete="off" value="${esc(etat.recherche)}">
    <button type="button" id="autour" class="principal">Autour de moi</button>
    <p class="petit">Votre position sert seulement à trier les spots, sur votre appareil.</p>
    ${etat.messagePosition ? `<p class="alerte" role="status">${esc(etat.messagePosition)}</p>` : ""}
    <div id="resultats">${lignes()}</div>
    <p class="petit">Spots : contributeurs d’<a href="${esc(etat.fichier.licence_url)}" target="_blank" rel="noopener">OpenStreetMap</a> (licence ODbL), données du ${new Date(etat.fichier.donnees_du).toLocaleDateString("fr-FR")}. La liste est incomplète.</p>`;
}

/* ---------- Fiche d'un spot ---------- */
const NIVEAUX = {
  favorable: ["Conditions favorables", "Cela ne garantit jamais la sécurité."],
  prudence: ["Prudence", "Les conditions demandent de l’expérience et de l’attention."],
  danger: ["Danger", "Conditions très difficiles, réservées aux experts."],
  aucun: ["Aucun niveau", "Données manquantes ou trop anciennes : aucune conclusion."]
};
function blocNiveau(n){
  return `<div class="niveau ${n.code}"><b>${NIVEAUX[n.code][0]}</b><span>${NIVEAUX[n.code][1]}${n.manque && n.code !== "aucun" ? " Une donnée manque." : ""}</span><strong>Suivez les consignes locales et celles des sauveteurs.</strong></div>`;
}
function valeur(titre, v, unite, detail){
  return `<div class="valeur"><span>${titre}</span>${v === null ? `<b class="absent">Indisponible</b>` : `<b>${v}</b><em>${unite}</em>`}<small>${detail}</small></div>`;
}
/* Affiche la météo d'un spot. Une prévision trop ancienne n'est pas utilisée :
   mieux vaut écrire « Indisponible » que montrer un chiffre dépassé. */
function conditions(s){
  const e = etat.meteo[s.id];
  if(!e || e.enCours) return `<p class="note" role="status">Chargement des prévisions…</p>`;
  const m = e.donnees, maintenant = Math.floor(Date.now() / 1000), n = niveau(m, maintenant);
  const merOk = recente(m.mer, m.collecte, maintenant), airOk = recente(m.air, m.collecte, maintenant);
  const h = merOk ? m.mer.hauteur : null, p = merOk ? m.mer.periode : null, v = airOk ? m.air.vent : null, raf = airOk ? m.air.rafales : null;
  const kmh = etat.unite === "kmh", vitesse = x => decimal(kmh ? x * 1.852 : x, 0), u = kmh ? "km/h" : "nœuds";
  const heures = [h !== null || p !== null ? `houle pour ${heureDuSpot(m.mer.heure, m.decalage)}` : "", v !== null ? `vent pour ${heureDuSpot(m.air.heure, m.decalage)}` : ""].filter(Boolean).join(", ");
  const muet = !m.mer.repondu && !m.air.repondu;
  return `${blocNiveau(n)}
    <div class="valeurs">
      ${valeur("Houle", h === null ? null : decimal(h), "m", h === null ? "" : venant(m.mer.direction))}
      ${valeur("Période", p === null ? null : decimal(p, 0), "s", p === null ? "" : "entre deux vagues")}
      ${valeur("Vent", v === null ? null : vitesse(v), u, v === null ? "" : venant(m.air.direction) + (raf === null ? "" : `, rafales ${vitesse(raf)}`))}
    </div>
    <div class="unites" role="group" aria-label="Unité du vent"><button type="button" data-unite="kn" aria-pressed="${!kmh}">Nœuds</button><button type="button" data-unite="kmh" aria-pressed="${kmh}">km/h</button></div>
    ${muet ? `<p class="alerte">La source météo ne répond pas. Vérifiez votre connexion.</p>` : `<p class="source">Prévision (pas une mesure)${heures ? " : " + heures : ""}, collectée à ${heureDuSpot(m.collecte, m.decalage ?? 0)}, heure ${m.decalage === null ? "universelle" : "du spot"}.<br><a href="https://open-meteo.com/" target="_blank" rel="noopener">Données météo par Open-Meteo.com</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>). Précision limitée près des côtes.</p>`}
    <button type="button" class="second" data-actualiser>Actualiser les prévisions</button>`;
}
function vueFiche({spot: s}){
  return `<a class="retour" href="#">← Tous les spots</a>
    <h2>${esc(s.nom)}</h2><p class="petit">${esc(s.pays)}. Lieu de surf signalé (${esc(s.type)}).</p>
    ${conditions(s)}
    ${telephone ? `<button type="button" class="principal" data-preparer="${esc(s.id)}">Préparer ma session ici</button>` : ""}
    ${volet("sens", "Ce que ces chiffres veulent dire", `<p><b>Houle :</b> hauteur des vagues prévue en mer. Au bord, le fond peut la changer. Plus elle est haute, plus la force et les risques augmentent.</p><p><b>Période :</b> une période longue donne des vagues plus puissantes, par séries qui peuvent surprendre.</p><p><b>Vent :</b> il change la forme des vagues. S’il souffle vers le large, il peut vous éloigner du bord. L’application ne connaît pas l’orientation de la plage : regardez sur place.</p><p>Le niveau ne tient compte ni de la marée, ni du fond, ni des courants, ni des baïnes.</p>`)}
    ${volet("autres", "Marée, fond, courants, surveillance, eau", `<dl>${["Marée", "Type de fond", "Courants", "Baïnes", "Surveillance", "Qualité de l’eau"].map(x => `<dt>${x}</dt><dd>Indisponible</dd>`).join("")}</dl><p>Aucune source fiable n’est branchée pour ces informations.</p>`)}
    ${volet("spot", "D’où vient ce spot", `<p>Des contributeurs d’OpenStreetMap ont décrit ce lieu comme lié au surf. Cela ne dit rien de la surveillance ni de l’autorisation de se baigner.</p><p>${decimal(s.lat, 5)} ; ${decimal(s.lon, 5)}</p><p><a href="https://www.openstreetmap.org/${esc(s.id)}" target="_blank" rel="noopener">Voir ce lieu dans OpenStreetMap</a></p>`)}`;
}
function vueAbsente(titre, texte){
  return `<h2>${titre}</h2><p class="note"><b>Pas encore disponible.</b><br>${texte}</p>`;
}
function vueApropos(){
  return `<button type="button" class="retour" data-fermer>← Revenir</button><h2>À propos</h2>
    <h3>Sources</h3>
    <p><b>Carte et spots :</b> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> et ses contributeurs, licence ODbL. La liste des spots de cette application est partagée sous la même licence : <a href="donnees/spots.json">télécharger la liste</a>. Pays déduits des contours Natural Earth.</p>
    <p><b>Houle et vent :</b> <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>, <a href="https://open-meteo.com/en/licence" target="_blank" rel="noopener">CC BY 4.0</a>, usage non commercial.</p>
    <h3>Vos données</h3>
    <p>Il n’y a ni compte ni serveur propre à l’application. Vos sessions, trajets, observations et photos restent sur cet appareil. Ils sont perdus si vous effacez les données du navigateur ou changez d’appareil.</p>
    <p>Pour afficher la page, la carte et la météo, votre navigateur contacte l’hébergeur du site, jsDelivr, OpenStreetMap et Open-Meteo. Ces services voient votre adresse IP ; OpenStreetMap voit la zone de carte affichée (y compris autour d’un trajet) et Open-Meteo les coordonnées du spot consulté.</p>
    <h3>Réseau social</h3>
    <p>Ce menu ne contient que des exemples inventés, pour montrer à quoi il ressemblerait.</p>
    <h3>Sécurité</h3>
    <p>Les prévisions peuvent se tromper. Elles ne remplacent ni l’observation sur place, ni les consignes locales, ni les sauveteurs.</p>`;
}

/* ---------- Affichage ---------- */
const ECRANS = {
  spots: vueListe, fiche: vueFiche, session: () => vueSession(), seance: a => vueSeance(a.id), reseau: () => vueReseau(),
  analyses: () => vueAbsente("Analyses", "Les graphiques de vos sessions et la comparaison des spots ne sont pas encore construits."),
  profil: () => vueAbsente("Profil", "Le pseudo, la carte des spots découverts et les badges ne sont pas encore construits.")
};
function afficherMenu(ecran){
  const courant = {fiche: "spots", seance: "session"}[ecran] || ecran;
  const item = (cible, id, nom) => `<a href="#${cible}" data-o="${id}"${courant === id ? ' aria-current="page"' : ""}>${nom}</a>`;
  const html = item("", "spots", "Spots") + item("session", "session", S.course ? "En cours" : "Session") + item("reseau", "reseau", "Réseau social") + item("analyses", "analyses", "Analyses") + item("profil", "profil", "Profil");
  if($("#menu").dataset.html !== html){ $("#menu").innerHTML = html; $("#menu").dataset.html = html; }
}
function afficher(){
  if(!etat.pret) return;
  const a = adresse(), panneau = $("#panneau");
  const course = !etat.apropos && a.ecran === "session" && S.course;
  const vue = etat.apropos ? "apropos" : course ? "course" + S.course.id : a.ecran + (a.spot?.id ?? a.id ?? "");
  afficherMenu(a.ecran);
  if(course && panneau.dataset.vue === vue){ majCourse(); return; }   // on ne reconstruit pas l'écran pendant la session
  const defilement = panneau.dataset.vue === vue ? panneau.scrollTop : 0;
  retirerCartesTrajet();
  panneau.innerHTML = etat.apropos ? vueApropos() : ECRANS[a.ecran](a);
  panneau.dataset.vue = vue;
  const forme = !etat.apropos && (a.ecran === "spots" || a.ecran === "fiche") ? a.ecran : "autre";
  document.body.classList.toggle("en-course", Boolean(course));
  if(document.body.dataset.ecran !== forme){
    document.body.dataset.ecran = forme;
    if(carte && forme !== "autre") carte.invalidateSize({animate: false});   // la carte change de taille : elle doit se remesurer
  }
  panneau.scrollTop = defilement;
  marquer(a.spot);
  monterCartesTrajet();
  if(course) majCourse();
}
/* ne redessine que les écrans qui montrent la météo de ce spot */
function rafraichirMeteo(s){
  const a = adresse();
  if((a.ecran === "fiche" && a.spot.id === s.id) || (a.ecran === "session" && !S.course && S.spot === s.id)) afficher();
}
/* Demande la météo d'un spot, sauf si on l'a déjà depuis moins de 15 minutes
   (900 secondes), pour ne pas appeler l'API pour rien. */
async function demanderMeteo(s, force){
  const e = etat.meteo[s.id];
  if(e && (e.enCours || (!force && Date.now() / 1000 - e.donnees.collecte < 900))) return;
  etat.meteo[s.id] = {enCours: true}; rafraichirMeteo(s);
  etat.meteo[s.id] = {donnees: await chargerMeteo(s)}; rafraichirMeteo(s);
}
function meteoUtile(){
  const a = adresse();
  return a.ecran === "fiche" ? a.spot : a.ecran === "session" && !S.course ? spotParId(S.spot) : null;
}
function ouvrirDepuisAdresse(){
  etat.apropos = false; S.confirme = null; S.saisie = null; S.editCreme = null;
  afficher(); $("#panneau").scrollTop = 0;
  const a = adresse();
  if(a.ecran === "fiche" && carte) carte.setView([a.spot.lat, a.spot.lon], Math.max(carte.getZoom(), 11));
  const s = meteoUtile(); if(s) demanderMeteo(s);
}
/* « Autour de moi » : le navigateur demande l'autorisation. La position sert
   seulement à trier les spots, elle n'est envoyée à aucune base. */
function chercherAutour(){
  if(!navigator.geolocation){ etat.messagePosition = "La localisation n’est pas disponible ici. Cherchez par nom ou par pays."; afficher(); return; }
  etat.messagePosition = "Recherche de votre position…"; afficher();
  navigator.geolocation.getCurrentPosition(p => {
    etat.position = {lat: p.coords.latitude, lon: p.coords.longitude}; etat.messagePosition = ""; etat.recherche = ""; afficher();
    if(carte && adresse().ecran === "spots"){
      const proches = spotsAffiches().slice(0, 3).map(s => [s.lat, s.lon]);
      if(repereMoi) repereMoi.remove();
      repereMoi = L.circleMarker([etat.position.lat, etat.position.lon], {radius: 7, stroke: false, fillColor: "#4DB8FF", fillOpacity: 1}).bindTooltip("Vous").addTo(carte);
      carte.fitBounds([[etat.position.lat, etat.position.lon], ...proches], {padding: [30, 30], maxZoom: 11});
    }
  }, erreur => {
    etat.messagePosition = erreur.code === 1 ? "Vous n’avez pas autorisé la localisation. Cherchez par nom ou par pays." : "Position introuvable pour le moment. Cherchez par nom ou par pays."; afficher();
  }, {enableHighAccuracy: false, timeout: 15000, maximumAge: 300000});
}

document.addEventListener("click", e => {
  const lien = e.target.closest("#menu a");
  if(lien){ etat.apropos = false; if(lien.getAttribute("href").slice(1) === location.hash.slice(1)){ e.preventDefault(); afficher(); } return; }
  const b = e.target.closest("button"); if(!b) return;
  if(b.id === "autour") chercherAutour();
  else if(b.id === "bouton-apropos"){ etat.apropos = true; afficher(); $("#panneau").scrollTop = 0; }
  else if(b.hasAttribute("data-fermer")){ etat.apropos = false; afficher(); }
  else if(b.hasAttribute("data-actualiser")){ const s = meteoUtile(); if(s) demanderMeteo(s, true); }
  else if(b.dataset.unite){ etat.unite = b.dataset.unite; memoire.ecrire("unite", etat.unite); afficher(); }
  else if(b.dataset.preparer){ S.spot = b.dataset.preparer; location.hash = "session"; }
  else if(b.dataset.s) actionSession(b.dataset.s, b.dataset.v);
  else if(b.dataset.r) actionReseau(b.dataset.r, b.dataset.v);
});
document.addEventListener("input", e => { if(e.target.id === "recherche"){ etat.recherche = e.target.value; $("#resultats").innerHTML = lignes(); } });
document.addEventListener("toggle", e => { const k = e.target.dataset && e.target.dataset.cle; if(k) e.target.open ? etat.ouverts.add(k) : etat.ouverts.delete(k); }, true);
window.addEventListener("hashchange", ouvrirDepuisAdresse);
document.addEventListener("visibilitychange", () => { const s = !document.hidden && etat.pret && meteoUtile(); if(s) demanderMeteo(s); });
setInterval(() => { const s = etat.pret && !document.hidden && meteoUtile(); if(s){ demanderMeteo(s); rafraichirMeteo(s); } }, 300000);

/* LES SPOTS, AU LANCEMENT.
   Ils sont lus dans un simple fichier (donnees/spots.json), pas dans une base
   SQL. Le fichier a été préparé une seule fois, sur le Mac, avec cette commande
   réellement utilisée (à taper dans le dossier outils) :

   curl -A 'verification-projet-etudiant' -o reponse.json --data-urlencode 'data=[out:json][timeout:60];nwr["sport"="surfing"](34,-32,72,35);out center tags;' https://overpass-api.de/api/interpreter

   puis le tri avec outils/construire_spots.py. Le site ne lance jamais cette
   commande tout seul. En local : la liste marche, essayée. En ligne : pas
   encore vérifié. Indisponible : ajout de spots et mise à jour automatique. */
(async function demarrer(){
  preparerCarte();
  try{
    etat.fichier = await lireJson("donnees/spots.json"); etat.spots = etat.fichier.spots;
  }catch{ /* la liste dira qu'elle est indisponible ; les sessions restent utilisables */ }
  await chargerSessions();
  etat.pret = true;
  placerSpots(); ouvrirDepuisAdresse();
})();
