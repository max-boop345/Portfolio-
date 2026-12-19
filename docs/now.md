# En cours

Date : 2026-12-19

Pimp du portfolio livré sur GitHub (main) : visuels animés CSS, démos enrichies
(Random Graph / Clear Path / vitesse pour Dijkstra, Pause / vitesse / compteur
pour les fourmis), three.js + typed.js en local avec fallbacks hors ligne,
accessibilité (prefers-reduced-motion, focus-visible), vrais liens GitHub /
LinkedIn / mailto, formulaire mailto: dynamique. Revue par sous-agent + 49 tests
comportementaux TDD hors dépôt ; make test = 48 contrôles OK.

## Bloqué

Déploiement Netlify : le site vocal-tartufo-07e727 n'est pas lié en continu au
repo GitHub (dernier deploy = 2026-08-05). À faire côté UI Netlify : lier le
repo max-boop345/Portfolio- (branche main) pour des deploys auto à chaque push,
ou déployer manuellement : `netlify deploy --prod --dir=.` depuis la racine.
