"use strict";
/* RÉSEAU SOCIAL DE DÉMONSTRATION, demandé le 4 décembre 2026.
   TOUT est inventé (personnes, lieux, publications) et c'est écrit à l'écran.
   Rien n'est envoyé ni mélangé aux vrais spots, aux sessions ou aux observations.
   Un vrai réseau social est indisponible : il faudrait un serveur et une base. */

const EXEMPLES = [
  {id: "e1", pseudo: "Mouette Fictive", lieu: "Anse des Exemples", quand: "il y a 3 heures", duree: "1 h 12", trajet: 1, photo: 1, bravos: 4,
   commentaires: [{pseudo: "Dauphin Inventé", texte: "Belle sortie !"}]},
  {id: "e2", pseudo: "Dauphin Inventé", lieu: "Pointe Imaginaire", quand: "hier", duree: "48 min", trajet: 2, photo: 0, bravos: 2, commentaires: []},
  {id: "e3", pseudo: "Écume Test", lieu: "Grève Inventée", quand: "il y a 2 jours", duree: "2 h 05", trajet: 0, photo: 2, bravos: 7,
   commentaires: [{pseudo: "Mouette Fictive", texte: "Jolies couleurs."}, {pseudo: "Dauphin Inventé", texte: "À la prochaine !"}]},
  {id: "e4", pseudo: "Mouette Fictive", lieu: "Pointe Imaginaire", quand: "il y a 5 jours", duree: "55 min", trajet: 1, photo: 0, bravos: 1, commentaires: []}
];
const R = {bravos: new Set(), ajouts: {}};   // gardé seulement tant que la page est ouverte

const TRAJETS = [null,
  `<path d="M40 112C58 70 96 52 128 66s22 48 58 44" fill="none" stroke="#FBF5E4" stroke-width="3.5" stroke-linecap="round"/><path d="M186 110L226 78" stroke="#FFAE24" stroke-width="4" stroke-dasharray="7 7"/><path d="M226 78c22-16 40 4 30 22" fill="none" stroke="#FBF5E4" stroke-width="3.5" stroke-linecap="round"/><circle cx="40" cy="112" r="6" fill="#6EF2A8"/><circle cx="256" cy="100" r="6" fill="#FFF3D6"/>`,
  `<path d="M60 100c10-44 60-60 84-30s-20 40 8 52 78-8 70-48" fill="none" stroke="#FBF5E4" stroke-width="3.5" stroke-linecap="round"/><circle cx="60" cy="100" r="6" fill="#6EF2A8"/><circle cx="222" cy="74" r="6" fill="#FFF3D6"/>`];
const dessinTrajet = n => `<svg class="illustration" viewBox="0 0 300 140" role="img" aria-label="Trajet inventé, dessiné"><rect width="300" height="140" fill="#26292D"/><path d="M0 0H300V30C240 46 200 14 130 28S40 46 0 34Z" fill="#33383E"/>${TRAJETS[n]}<text x="10" y="132" font-size="11" font-weight="700" fill="#FBF5E4">Trajet inventé</text></svg>`;
const dessinPhoto = n => `<svg class="illustration" viewBox="0 0 300 140" role="img" aria-label="Photo d’exemple dessinée"><rect width="300" height="140" fill="${n === 1 ? "#BFD8D0" : "#E6C48A"}"/><circle cx="244" cy="36" r="17" fill="${n === 1 ? "#D3A85F" : "#FF8A1F"}"/><path d="M0 92c40-4 62-46 112-46 36 0 40 26 22 30-14 3-18-10-8-14-26-2-30 40 24 40 52 0 70-30 150-22v60H0Z" fill="#1F4E5F"/><text x="10" y="130" font-size="11" font-weight="700" fill="#FBF5E4">Photo d’exemple (dessin)</text></svg>`;

function publication(x){
  const aime = R.bravos.has(x.id), com = [...x.commentaires, ...(R.ajouts[x.id] || [])];
  return `<article class="publication">
    <p class="fictif">Publication fictive</p>
    <div class="auteur"><span class="mini" aria-hidden="true">${x.pseudo.charAt(0)}</span><div><b>${x.pseudo}</b><span class="petit">${x.quand}</span></div></div>
    <h3>${x.lieu}</h3><p class="petit">Session, durée <b>${x.duree}</b></p>
    ${x.photo ? dessinPhoto(x.photo) : ""}${x.trajet ? dessinTrajet(x.trajet) : ""}
    <button type="button" class="bravo" data-r="bravo" data-v="${x.id}" aria-pressed="${aime}">Bravo <b>${x.bravos + (aime ? 1 : 0)}</b></button>
    ${volet("com-" + x.id, `Commentaires (${com.length})`, `${com.length ? `<ul>${com.map(c => `<li><b>${c.pseudo}</b> ${esc(c.texte)}</li>`).join("")}</ul>` : "<p>Aucun commentaire.</p>"}
      <form data-f="commentaire" data-v="${x.id}" novalidate><input name="texte" maxlength="300" autocomplete="off" aria-label="Votre commentaire" placeholder="Votre commentaire"><button class="plein">Ajouter</button></form>`)}
  </article>`;
}
function vueReseau(){
  return `<h2>Réseau social</h2>
    <p class="alerte"><b>Démonstration.</b> Les personnes, les lieux et les publications de ce fil sont inventés. Rien n’est envoyé : un vrai réseau social demande un serveur.</p>
    ${EXEMPLES.map(publication).join("")}`;
}
function actionReseau(action, v){
  if(action !== "bravo") return;
  R.bravos.has(v) ? R.bravos.delete(v) : R.bravos.add(v);
  afficher();
}
document.addEventListener("submit", e => {
  const f = e.target; if(f.dataset.f !== "commentaire") return;
  e.preventDefault();
  const texte = new FormData(f).get("texte").trim(); if(!texte) return;
  (R.ajouts[f.dataset.v] ||= []).push({pseudo: "Vous (non envoyé)", texte});
  afficher();
});
