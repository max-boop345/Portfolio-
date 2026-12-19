# En cours

Date : 2026-12-19

Portfolio refondu selon le CV, pushé sur GitHub (main = d9c5c46, CI verte :
check success) et déployé sur Netlify (deploy 6b268c85,
https://vocal-tartufo-07e727.netlify.app). 6 cartes projets (Tour Radar + vraie
image, vélodrome, BétonlabFree, TIPE bowling, BE1 statique, démos web),
animations « façon IA » bannies (règle AGENTS.md), libs locales sauf Google
Fonts (fallback), menu mobile réparé. Revue visuelle ego-browser x3 : PRÊT.
make test = 55 contrôles OK, y compris sur clone frais.

## Bloqué

Rien. Pour les deploys auto (lien repo GitHub ↔ Netlify), 2 clics UI requis
(l'App Netlify GitHub doit être installée sur max-boop345/Portfolio- — OAuth,
pas faisable par API) :
1. GitHub → Settings → Applications → Installed GitHub Apps → Netlify →
   Configure → ajouter le repo max-boop345/Portfolio-
2. Netlify → Project configuration → Build & deploy → Continuous deployment →
   Manage repository → Link to GitHub → max-boop345/Portfolio- (branche main,
   publish = racine, netlify.toml déjà en place)
Ensuite chaque push sur main déploie en prod, chaque PR a un deploy preview. À terme : vraies captures pour les 5 cartes en icônes.
