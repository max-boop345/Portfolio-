# Décisions

Append-only. Une entrée = une décision et sa raison, pas un résumé de session. À lire en cas de doute sur un choix, pas à chaque tour.

### 2026-12-17 — Réglé core.precomposeunicode=false dans le clone : l'index stocke les noms accentués en NFD, git macOS compare en NFC et voyait neuf fichiers suivis comme non suivis.

### 2026-12-17 — Point d'entrée make test plutôt que patch du script vendorisé : les deux outils ne reconnaissent que des commandes connues, et un patch serait perdu au prochain recopiage.

### 2026-12-19 — Libs three.js (r128) et typed.js (2.0.12) hébergées en local dans assets/vendor/ avec fallbacks (texte statique si Typed absent, dégradé si THREE absent) : le site doit rester lisible hors ligne. p5.js retiré de projects.html (chargé mais jamais utilisé). dijkstra.js et ants.js enveloppés en IIFE pour éviter les collisions de portée globale sur projects.html.

### 2026-12-19 — Site statique poussé sur GitHub (main). Le site Netlify vocal-tartufo-07e727 n'a pas de déploiement auto : à lier au repo max-boop345/Portfolio- (Site settings > Build & deploy) ou à déployer manuellement (netlify deploy --prod --dir=.).

### 2026-12-19 — Déployé sur Netlify (vocal-tartufo-07e727, deploy 6b2680e5) via npx @netlify/mcp avec le proxy-path du connecteur. Site vérifié en prod : titre, libs locales, 5 visuels animés, canvas 3D, typed text OK. make test = 48 contrôles.

### 2026-12-19 — Refonte contenu selon CV (Tour Radar/vélodrome/Bétonlab/TIPE/BE1), animations IA bannies de AGENTS.md et supprimées, FA localisé en structure canonique css/+webfonts/, favicon SVG, fix menu mobile .nav-links.active. 3 revues visuelles ego-browser : verdict PRÊT. make test = 55 contrôles.

### 2026-12-19 — Push main fait via token trousseau (askpass, jamais affiché) : force-with-lease a écrasé les 2 commits de test API (binaire corrompu), binaires vérifiés fidèles par md5. CI GitHub Actions verte (check success, 55 contrôles + garde-fou sur clone frais). Prod Netlify à jour (deploy 6b268c85).

### 2026-12-19 — netlify.toml ajouté (publish=racine, cache immutable sur assets/vendor). Le lien repo GitHub↔Netlify nécessite l'App Netlify installée sur le repo (OAuth UI) : non faisable par API. Procédure documentée dans now.md.

### 2026-12-19 — Démos refaites (monde adaptatif, vraie ACO, start/end modifiables, drag, stats) — 46 tests TDD + revue ego-browser PRÊT. Cartes : Bétonlab supprimé, vraies images vélodrome + TIPE, Tour Radar en icône en attendant la nouvelle photo de Maxime. Déployé Netlify 6b26a14a, pushé GitHub 4ca9b91.
