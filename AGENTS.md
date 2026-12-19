# AGENTS.md

Portfolio statique de Maxime Novo Frelicot. Aucun build, aucun package.json,
aucune dépendance installée : tout ce qui n'est pas local vient d'un CDN, et
aucune commande de préparation n'existe avant de servir `index.html`.

**Précédence** : si ce fichier contredit le code, le code fait foi. Signaler le
conflit plutôt que de plier le code à ce fichier.

## Vérifier avant de conclure

```bash
make test    # le contrat complet : liens et JS du site, puis cohérence de ce fichier
make serve   # http://localhost:8000
```

Les deux commandes que `make test` enchaîne, si l'on veut le détail :

```bash
python3 scripts/check_site.py          # liens, ancres, handlers inline, ids, syntaxe JS
python3 scripts/agent_docs.py verify   # cohérence de ce fichier
```

`scripts/check_site.py` sort 1 et nomme le fichier fautif. Il n'existe aucune
autre commande de test : pas de framework, pas de suite à lancer. La CI
(`.github/workflows/check.yml`) lance `make test` à chaque push, avec `node`.

Sans `node` en local, la vérification de syntaxe JS est annoncée « [ignoré] » et
`scripts/check_site.py` sort 0 quand même : un vert dans cet état ne dit rien des
scripts. Regarder cette ligne avant de conclure.

## Ce que le code ne dira pas

### `git status` est sale à cause des accents

Les fichiers Python de `projects/` dont le nom porte un accent apparaissent en
`??` juste après un clone. Ce ne sont pas de nouveaux fichiers : ce sont les
fichiers suivis dont le nom porte un accent. L'index de ce dépôt les stocke en
Unicode décomposé (NFD), git sur macOS compare en forme composée (NFC) et en
conclut qu'ils manquent. Un `git add -A` créerait des doublons et renommerait
les fichiers d'origine.

Le clone courant est déjà réglé ; un nouveau clone a besoin de :

```bash
git config core.precomposeunicode false
```

Signe que le réglage manque : `git status` liste des `.py` accentués en `??`
alors qu'aucun fichier n'a été touché.

### Pas de modules : la portée globale est partagée

Toutes les balises `<script>` sont classiques, sans `type="module"`. Sur
`projects.html`, `assets/js/dijkstra.js` et `assets/js/ants.js` partagent donc la
portée globale : deux déclarations `let` ou `const` du même nom font échouer le
second script en `has already been declared`, sans aucune erreur de build pour le
signaler. Même mécanisme pour les `onclick=` du HTML, qui n'appellent que des
globales : renommer une fonction casse le bouton silencieusement, ce que
`scripts/check_site.py` rattrape.

### Pas d'animations procédurales « façon IA »

Les mini-scenes animées en CSS pur sur les cartes projets (boule qui roule,
fusée en orbite, ascenseur lunaire, fourmis qui marchent…) donnent un rendu
généré/IA cheap — à bannir. Un visuel de carte projet doit être statique et
sobre : icône discrète, vraie capture d'écran, ou simple fond uni avec les
tags. Les seules animations acceptées : transitions hover/focus, reveal au
scroll, et les démos interactives (Dijkstra, fourmis) qui sont le contenu
lui-même, pas de la décoration.

### Réseau : seule Google Fonts reste externe

three.js, Typed.js et Font Awesome sont hébergés en local dans
`assets/vendor/` (Font Awesome en structure canonique
`assets/vendor/fontawesome/css/` + `assets/vendor/fontawesome/webfonts/`,
sinon les `url(../webfonts/…)` du CSS 404) ; hors ligne, des fallbacks existent
(texte statique si `Typed` absent, dégradé si `THREE` absent, police système
si Montserrat n'arrive pas). Seule la police Google Fonts (Montserrat) vient
encore du CDN, avec la pile de fallbacks système dans `--font-family`.

### `projects/` est publié tel quel

Le seul fichier d'ignore est `.gitignore` : il couvre le dossier .agent/ (cache
de vérification, jamais commité) et .netlify/ (artefact de la CLI). Rien d'autre
n'est exclu : les scripts Python et les notebooks de `projects/` sont servis en
statique, donc téléchargeables par un visiteur. Rien de personnel ne doit y
atterrir. Ne pas mettre .agent/ entre backticks : le garde-fou exige que tout
chemin cité existe, et ce dossier n'existe pas sur un clone frais.

## État et décisions

`docs/now.md` porte l'objectif en cours, `docs/decisions.md` le pourquoi des
choix passés. Le hook `.vibe/hooks.toml` les injecte au démarrage via
`scripts/session_context.py status --hook` : ne pas les recopier ici, un fait de
session qui vieillit dans ce fichier est suivi contre le code.

```bash
python3 scripts/session_context.py status --root .   # ce que verra la session suivante
python3 scripts/session_context.py note "ce qui a été choisi, et pourquoi"
```

## Déploiement

Prod : `https://vocal-tartufo-07e727.netlify.app` (siteId
`4f214934-84e7-45ea-ad9a-ccbe265328d2`). **Les deploys manuels restent possibles
à tout moment via le MCP Netlify** : `deploy-site` sur le siteId renvoie un
proxy-path frais à passer à `npx -y @netlify/mcp --site-id … --proxy-path …`
depuis la racine du dépôt (le deploy part du dossier local, binaires inclus).
Le lien repo GitHub ↔ Netlify (deploys auto sur push) exige l'App Netlify
installée sur le repo — flow OAuth UI uniquement, procédure dans `docs/now.md`.
`netlify.toml` fixe `publish = "."`.

## Revue visuelle obligatoire avant de conclure

Avant de déclarer un changement de site terminé, demander à un sous-agent
ayant la vision de relire le site avec `ego-browser` (charger le skill
`ego-browser`, ouvrir la page en local via `make serve`, prendre des
captures, scroller les sections) et de donner un feedback visuel structuré
(ce qui rend bien, ce qui fait cheap/IA, ce qui est cassé). Pas de livraison
sans ce retour.

## Doute ou blocage

Ce fichier et `docs/` sont les seuls documents du dépôt : pas de README, pas
d'autre spécification. Le contrat entre HTML et JS porte sur les ids que les
scripts cherchent ; `scripts/check_site.py` vérifie qu'ils existent dans la page
qui charge le script, et c'est lui qui fait foi — pas une liste recopiée ici. Le
style tient à une feuille unique, `assets/css/style.css`, dont les variables
vivent dans `:root`.
