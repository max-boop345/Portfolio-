#!/usr/bin/env python3
"""agent_docs.py — auditer, vérifier et ébaucher les fichiers qui briefent un agent.

Trois sous-commandes, zéro dépendance, stdlib uniquement.

  verify  vérifie un dépôt ; sortie 1 s'il y a des erreurs
  audit   inventaire + tableau de bord (lecture seule, ne juge pas le style)
  draft   imprime un AGENTS.md bâti uniquement sur des faits vérifiés

Le principe : une affirmation non vérifiable est une erreur, pas un détail.
Un fichier de contexte périmé est suivi *contre* le code par les agents
(arXiv:2610.30571), donc tout ce que ce script ne peut pas vérifier est
explicitement marqué comme non vérifié dans `draft`.

Usage :
    python3 agent_docs.py verify [--root .] [--json] [--strict]
    python3 agent_docs.py audit  [--root .] [--json]
    python3 agent_docs.py draft  [--root .]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys

CONTEXTE = "AGENTS.md"
INDEX = os.path.join("docs", "INDEX.md")
MAX_LIGNES = 200
MAX_OCTETS = 32 * 1024

EXTENSIONS_CHEMIN = (".md", ".py", ".js", ".ts", ".tsx", ".rs", ".go", ".rb",
                     ".java", ".sh", ".toml", ".yml", ".yaml", ".json", ".css",
                     ".html", ".csv", ".svg", ".sql", ".c", ".h", ".cpp")

RE_TEST = re.compile(r"\b(pytest|unittest|vitest|jest|mocha|go test|cargo test|"
                     r"npm (run )?test|yarn test|pnpm test|make test|ctest|"
                     r"rspec|phpunit|dotnet test)\b")
RE_TOTAL = re.compile(r"\b\d+\s+(tests?|test cases|cas de test)\b", re.IGNORECASE)
# Un décompte en prose pourrit aussi vite qu'un total de tests, et rien ne le
# vérifie : on le signale, sans bloquer.
RE_DECOMPTE = re.compile(r"\b\d+\s+(fichiers?|files?|scripts?|modules?|dossiers?|"
                         r"composants?|pages?|paquets?)\b", re.IGNORECASE)
RE_TOKEN = re.compile(r"`([\w./@+-]+)`")
RE_PRECEDENCE = re.compile(
    r"(fait foi|pr[ée]vaut sur|takes precedence|source of truth|source de v[ée]rit[ée]|"
    r"si .{0,40}contredit|if .{0,40}contradict)", re.IGNORECASE)

STACKS = (
    ("python", ("pyproject.toml", "setup.py", "setup.cfg", "requirements.txt")),
    ("node", ("package.json",)),
    ("rust", ("Cargo.toml",)),
    ("go", ("go.mod",)),
    ("ruby", ("Gemfile",)),
    ("java", ("pom.xml", "build.gradle", "build.gradle.kts")),
)


class Constat:
    """Un résultat de vérification. `erreur` fait échouer, `avertissement` non."""

    __slots__ = ("niveau", "code", "message", "correction")

    def __init__(self, niveau: str, code: str, message: str, correction: str = ""):
        self.niveau = niveau
        self.code = code
        self.message = message
        self.correction = correction

    def as_dict(self) -> dict:
        return {"level": self.niveau, "code": self.code, "message": self.message,
                "fix": self.correction}


def lire(chemin: str) -> str | None:
    try:
        with open(chemin, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return None


# --------------------------------------------------------------------------
# Détection du dépôt
# --------------------------------------------------------------------------

def detecter_stack(racine: str) -> str:
    for nom, marqueurs in STACKS:
        if any(os.path.exists(os.path.join(racine, m)) for m in marqueurs):
            return nom
    if os.path.isdir(os.path.join(racine, "src")):
        return "source"
    return "inconnu"


def commande_de_test(racine: str) -> tuple[str | None, str]:
    """Commande de test trouvée dans la CI, sinon déduite de la stack.

    Retourne (commande, provenance) — provenance vaut 'ci', 'stack' ou 'aucune'.
    """
    workflows = os.path.join(racine, ".github", "workflows")
    if os.path.isdir(workflows):
        for nom in sorted(os.listdir(workflows)):
            if not nom.endswith((".yml", ".yaml")):
                continue
            texte = lire(os.path.join(workflows, nom)) or ""
            for ligne in texte.splitlines():
                if "run:" not in ligne:
                    continue
                commande = ligne.split("run:", 1)[1].strip().strip("'\"")
                if RE_TEST.search(commande) and "name:" not in commande:
                    return commande, "ci"
    fallback = {
        "python": ("python3 -m pytest -q", "stack"),
        "node": ("npm test", "stack"),
        "rust": ("cargo test", "stack"),
        "go": ("go test ./...", "stack"),
        "ruby": ("bundle exec rspec", "stack"),
        "java": ("./mvnw test", "stack"),
    }
    return fallback.get(detecter_stack(racine), (None, "aucune"))


def tokens_de_chemin(texte: str) -> list[str]:
    trouves = set()
    for token in RE_TOKEN.findall(texte):
        if token.startswith(("~", "$", "/", "http")):
            continue
        if token.startswith(".") and "/" not in token:
            continue  # extension seule (`.md`)
        if ".." in token or "*" in token:
            continue  # glob ou remontée : non vérifiable mécaniquement
        if "/" in token or token.lower().endswith(EXTENSIONS_CHEMIN):
            trouves.add(token)
    return sorted(trouves)


def resoudre(racine: str, token: str) -> bool:
    candidats = (os.path.join(racine, token),
                 os.path.join(racine, "docs", token))
    return any(os.path.exists(c) for c in candidats)


# --------------------------------------------------------------------------
# Vérifications
# --------------------------------------------------------------------------

def verifier(racine: str, strict: bool = False) -> list[Constat]:
    constats: list[Constat] = []
    chemin_contexte = os.path.join(racine, CONTEXTE)
    texte = lire(chemin_contexte)

    if texte is None:
        return [Constat("erreur", "contexte_absent",
                        f"aucun {CONTEXTE} à la racine : un agent doit deviner",
                        "en créer un avec `agent_docs.py draft`")]
    if not texte.strip():
        return [Constat("erreur", "contexte_vide", f"{CONTEXTE} est vide")]

    lignes = texte.count("\n") + 1
    octets = len(texte.encode("utf-8"))
    if lignes > MAX_LIGNES:
        constats.append(Constat(
            "avertissement", "taille_lignes",
            f"{CONTEXTE} fait {lignes} lignes (cible < {MAX_LIGNES})",
            "déplacer la référence vers un fichier pointé, pas recopié"))
    if octets > MAX_OCTETS:
        constats.append(Constat(
            "erreur", "taille_octets",
            f"{CONTEXTE} fait {octets} octets : au-delà de 32 KiB, certains "
            "outils tronquent silencieusement (plafond Codex)",
            "réduire ou découper en fichiers de sous-dossiers"))

    for token in tokens_de_chemin(texte):
        if not resoudre(racine, token):
            constats.append(Constat(
                "erreur", "chemin_absent",
                f"{CONTEXTE} cite `{token}`, qui n'existe pas",
                "corriger le chemin ou le retirer"))

    for correspondance in RE_TOTAL.finditer(texte):
        constats.append(Constat(
            "erreur", "total_fige",
            f"{CONTEXTE} fige un total (`{correspondance.group(0)}`) : il pourrira",
            "renvoyer à la commande, pas à son résultat"))

    if not RE_PRECEDENCE.search(texte):
        constats.append(Constat(
            "avertissement", "precedence_absente",
            "aucune phrase de précédence : en cas de désaccord, l'agent suivra "
            "le fichier contre le code (mesuré à 90,1 %)",
            "ajouter « si ce fichier contredit le code, le code fait foi »"))

    # Un fichier vide ou réduit à des promesses passe toutes les autres
    # vérifications : c'est le faux positif le plus coûteux, il faut le nommer.
    if re.search(r"\bTODO\b", texte):
        constats.append(Constat(
            "erreur", "todo_restant",
            f"{CONTEXTE} contient encore des TODO de bootstrap",
            "les remplir (ou les supprimer) : un emplacement vide est une "
            "promesse que le code n'a pas tenue"))

    if not commandes_citees(texte):
        constats.append(Constat(
            "erreur", "aucune_commande",
            f"{CONTEXTE} ne contient aucune commande dans un bloc ```bash",
            "citer la commande de vérification : sans elle, l'agent ne peut pas "
            "savoir s'il a fini"))

    if lignes < 12:
        constats.append(Constat(
            "avertissement", "trop_court",
            f"{CONTEXTE} fait {lignes} lignes : probablement pas assez pour "
            "couvrir commandes, invariants et pièges",
            "compléter, ou assumer explicitement que le reste est dans les docs"))

    for commande, ligne_complete in commandes_citees(texte):
        binaire = commande.split()[0]
        if binaire in ("cd", "echo", "export", "set", "source", "."):
            continue
        if re.search(r"si .{0,30}install|if .{0,30}install|optional|optionnel|"
                     r"si disponible|if available", ligne_complete, re.IGNORECASE):
            continue
        if shutil.which(binaire) is None:
            constats.append(Constat(
                "avertissement", "commande_absente",
                f"commande citée absente de cet environnement : `{binaire}`",
                "la documenter comme optionnelle, ou l'installer"))

    for correspondance in RE_DECOMPTE.finditer(texte):
        constats.append(Constat(
            "avertissement", "decompte_prose",
            f"{CONTEXTE} donne un décompte en prose (`{correspondance.group(0)}`) : "
            "personne ne le vérifie, il pourrira",
            "décrire la règle plutôt que le compte, ou le faire vérifier par un test"))

    constats.extend(verifier_court_circuit(racine))
    constats.extend(verifier_contradiction(texte))
    constats.extend(verifier_garde_fou_branche(racine))
    constats.extend(verifier_coherence_ci(racine, texte, strict))
    constats.extend(verifier_index(racine))
    return constats


def verifier_court_circuit(racine: str) -> list[Constat]:
    """Un enchaînement qui s'arrête à la première erreur masque les suivants.

    C'est le défaut le plus coûteux trouvé en conditions réelles : dans un
    `Makefile`, `make` abandonne à la première recette en échec, donc le
    garde-fou placé après ne tourne jamais — et personne ne le voit.
    """
    constats: list[Constat] = []
    makefile = lire(os.path.join(racine, "Makefile"))
    if makefile:
        cible, recettes = None, []
        for ligne in makefile.splitlines() + ["__fin__:"]:
            if ligne and not ligne.startswith(("\t", " ")) and ligne.rstrip().endswith(":"):
                utiles = [r for r in recettes
                          if not re.match(r"^[@-]?(echo|printf|cd|#|@)", r)]
                if cible and len(utiles) >= 2 and not any(
                        "||" in r or ";" in r or r.startswith("-") for r in utiles):
                    constats.append(Constat(
                        "avertissement", "court_circuit_make",
                        f"cible `{cible}` : {len(utiles)} contrôles, aucune agrégation "
                        "de codes — make s'arrête à la première erreur et les "
                        "contrôles suivants ne tournent jamais",
                        "agréger : `@s=0; cmd1 || s=1; cmd2 || s=1; exit $$s`"))
                cible = ligne.rstrip().rstrip(":") if ligne != "__fin__:" else None
                recettes = []
            elif cible and (ligne.startswith("\t") or ligne.startswith("    ")):
                recettes.append(ligne.strip())

    workflows = os.path.join(racine, ".github", "workflows")
    if os.path.isdir(workflows):
        for nom in sorted(os.listdir(workflows)):
            if not nom.endswith((".yml", ".yaml")):
                continue
            for ligne in (lire(os.path.join(workflows, nom)) or "").splitlines():
                if "run:" not in ligne:
                    continue
                commande = ligne.split("run:", 1)[1]
                if " && " in commande and "||" not in commande:
                    constats.append(Constat(
                        "avertissement", "court_circuit_ci",
                        f"{nom} : `run:` enchaîne par `&&` — la seconde commande "
                        "est sautée si la première échoue",
                        "utiliser `;` avec agrégation, ou deux étapes distinctes"))
    return constats


def verifier_contradiction(texte: str) -> list[Constat]:
    """Une section qui décrit `docs/` et une autre qui nie son existence.

    Le garde-fou ne peut pas juger le sens ; il peut signaler cette paire
    précise, qui est un mode d'échec réel (l'agent choisit l'une au hasard).
    """
    nie = re.search(r"(pas|aucune?|sans)\s+(de\s+)?documentation", texte, re.IGNORECASE)
    if nie and re.search(r"`docs/", texte):
        return [Constat(
            "avertissement", "contradiction_docs",
            "le fichier affirme l'absence de documentation tout en citant `docs/`",
            "retirer l'une des deux affirmations : l'agent en choisira une au hasard")]
    return []


def verifier_garde_fou_branche(racine: str) -> list[Constat]:
    """Un garde-fou présent mais que rien n'appelle ne protège de rien."""
    local = os.path.join(racine, "scripts", "agent_docs.py")
    if not os.path.isfile(local):
        return []
    a_trouver = False
    for nom in ("Makefile", "package.json", "pyproject.toml", "tox.ini",
                "justfile", "Taskfile.yml"):
        if "agent_docs" in (lire(os.path.join(racine, nom)) or ""):
            a_trouver = True
    workflows = os.path.join(racine, ".github", "workflows")
    if os.path.isdir(workflows):
        for nom in os.listdir(workflows):
            if "agent_docs" in (lire(os.path.join(workflows, nom)) or ""):
                a_trouver = True
    if a_trouver:
        return []
    return [Constat(
        "avertissement", "garde_fou_non_branche",
        "scripts/agent_docs.py existe mais ni la CI ni le Makefile ne l'appellent",
        "l'ajouter à la commande de vérification : sinon il ne tourne jamais")]


def commandes_citees(texte: str) -> list[tuple[str, str]]:
    """(commande, ligne complète) pour chaque ligne de commande des blocs de code."""
    commandes, dedans = [], False
    for ligne in texte.splitlines():
        if ligne.strip().startswith("```"):
            if dedans:
                dedans = False
            else:
                dedans = ligne.strip()[3:].strip().lower() in ("bash", "sh", "shell",
                                                               "console", "zsh")
            continue
        if not dedans:
            continue
        brute = ligne
        ligne = ligne.strip()
        if not ligne or ligne.startswith(("#", "//", "$")):
            continue
        if "=" in ligne.split()[0]:  # VAR=val cmd
            continue
        if ligne.startswith(("pip ", "npm ", "uv ", "cargo ", "go ", "make ")):
            commandes.append((ligne, brute))
        elif re.match(r"^[a-z][\w.-]*(\s|$)", ligne):
            commandes.append((ligne, brute))
    return commandes


def verifier_coherence_ci(racine: str, texte: str, strict: bool) -> list[Constat]:
    commande, provenance = commande_de_test(racine)
    if provenance != "ci" or not commande:
        return []
    normaliser = lambda s: (re.sub(r"\s+", " ", s)
                            .replace("python3 ", "python ")
                            .replace(" -v", "").strip())
    if normaliser(commande) in normaliser(texte):
        return []
    # la commande peut être citée sans son drapeau de verbosité
    return [Constat("erreur" if strict else "avertissement", "ci_divergente",
                    f"la CI lance `{commande}`, absent du fichier de contexte",
                    "citer la commande de la CI, c'est elle qui fait foi")]


def verifier_index(racine: str) -> list[Constat]:
    dossier = os.path.join(racine, "docs")
    if not os.path.isdir(dossier):
        return []
    documents = {n for n in os.listdir(dossier) if n.endswith(".md")}
    if not documents:
        return []
    index = lire(os.path.join(racine, INDEX))
    # `now.md` et `decisions.md` sont l'état de session, pas de la documentation :
    # les exiger dans l'index créerait du bruit à chaque session.
    documents = {n for n in documents if n not in ("now.md", "decisions.md")}
    if index is None:
        if len(documents) < 3:
            return []
        return [Constat("avertissement", "index_absent",
                        f"{len(documents)} documents dans docs/ sans index",
                        "créer docs/INDEX.md : carte, pas duplication")]
    absents = sorted(n for n in documents
                     if n != "INDEX.md" and f"`{n}`" not in index)
    if not absents:
        return []
    return [Constat("avertissement", "index_incomplet",
                    f"documents absents de {INDEX} : {', '.join(absents)}",
                    "les lister, ou les supprimer s'ils sont morts")]


# --------------------------------------------------------------------------
# Audit
# --------------------------------------------------------------------------

def inventaire(racine: str) -> dict:
    stack = detecter_stack(racine)
    commande, provenance = commande_de_test(racine)
    docs = []
    dossier = os.path.join(racine, "docs")
    if os.path.isdir(dossier):
        docs = sorted(n for n in os.listdir(dossier) if n.endswith(".md"))
    ignores = []
    contenu_ignore = lire(os.path.join(racine, ".gitignore")) or ""
    for ligne in contenu_ignore.splitlines():
        ligne = ligne.strip().rstrip("/")
        if not ligne or ligne.startswith("#") or "*" in ligne:
            continue
        if os.path.exists(os.path.join(racine, ligne)):
            ignores.append(ligne)
    contexte = lire(os.path.join(racine, CONTEXTE)) or ""
    return {
        "root": os.path.abspath(racine),
        "stack": stack,
        "context_file": CONTEXTE if contexte else None,
        "context_lines": (contexte.count("\n") + 1) if contexte else 0,
        "context_bytes": len(contexte.encode("utf-8")) if contexte else 0,
        "test_command": commande,
        "test_command_source": provenance,
        "docs": docs,
        "index": os.path.exists(os.path.join(racine, INDEX)),
        "gitignored_present": ignores,
        "generated_mentioned": bool(re.search(r"g[ée]n[ée]r|generated|build output",
                                              contexte, re.IGNORECASE)),
    }


def afficher_audit(racine: str, constats: list[Constat]) -> None:
    info = inventaire(racine)
    erreurs = sum(1 for c in constats if c.niveau == "erreur")
    avert = sum(1 for c in constats if c.niveau == "avertissement")
    print(f"# Audit — {info['root']}\n")
    print(f"- stack détectée : {info['stack']}")
    print(f"- fichier de contexte : {info['context_file'] or 'ABSENT'}"
          + (f" ({info['context_lines']} lignes, {info['context_bytes']} octets)"
             if info["context_file"] else ""))
    if info["test_command"]:
        print(f"- commande de test : `{info['test_command']}` (source : "
              f"{info['test_command_source']})")
    else:
        print("- commande de test : INTROUVABLE (ni CI, ni stack reconnue)")
    print(f"- docs/ : {len(info['docs'])} markdown, index : "
          f"{'oui' if info['index'] else 'non'}")
    if info["gitignored_present"]:
        mention = "oui" if info["generated_mentioned"] else "NON"
        print(f"- dossiers générés présents mais ignorés ({mention} dans le "
              f"contexte) : {', '.join(info['gitignored_present'])}")
    print(f"\n## Constats : {erreurs} erreur(s), {avert} avertissement(s)\n")
    if not constats:
        print("Aucun. Le fichier de contexte ne ment pas sur ce qui est vérifiable.")
        return
    for c in sorted(constats, key=lambda c: (c.niveau != "erreur", c.code)):
        marque = "ERREUR" if c.niveau == "erreur" else "avert."
        print(f"- [{marque}] {c.message}")
        if c.correction:
            print(f"  → {c.correction}")


# --------------------------------------------------------------------------
# Ébauche
# --------------------------------------------------------------------------

def ebauche(racine: str) -> str:
    """AGENTS.md minimal : uniquement des faits mesurés ici, et des trous marqués."""
    stack = detecter_stack(racine)
    commande, provenance = commande_de_test(racine)
    info = inventaire(racine)
    lignes = ["# AGENTS.md", "",
              f"<!-- généré par agent_docs.py draft ({stack}) — à relire : ce script",
              "     ne vérifie que des chemins et des commandes, pas des consignes. -->",
              ""]
    if commande:
        source = "la CI" if provenance == "ci" else "déduite de la stack, NON vérifiée"
        lignes += ["## Vérifier avant de conclure", "", "```bash", commande, "```", ""]
        if provenance != "ci":
            lignes += [f"> Commande {source} : la faire tourner et corriger la ligne "
                       "avant de livrer ce fichier.", ""]
    else:
        lignes += ["## Vérifier avant de conclure", "",
                   "<!-- TODO : aucune commande de test détectée. En écrire une, "
                   "puis la citer ici. -->", ""]

    lignes += ["**Précédence** : si ce fichier contredit le code ou les tests, le "
               "code actuel fait foi. Signale le conflit, ne réécris pas le code "
               "pour coller à ce fichier.", ""]

    if os.path.isdir(os.path.join(racine, "src")):
        lignes += ["## Où c'est", "", "<!-- TODO : un point d'entrée par besoin, "
                   "pas l'arborescence complète. -->", "", "| Besoin | Fichier |",
                   "|---|---|", "| — | — |", ""]
    lignes += ["## Ce que le code ne dira pas", "",
               "<!-- TODO : invariants, conventions non évidentes, pièges. Rien "
               "qui soit déductible en lisant le code. -->", ""]
    if info["gitignored_present"]:
        dossiers = ", ".join(f"`{d}/`" for d in info["gitignored_present"])
        lignes += ["## Pièges", "",
                   f"- **{dossiers} est/sont généré(s).** Ne pas y éditer : c'est "
                   "silencieusement perdu.", ""]
    lignes += ["## Doute ou blocage", "",
               "<!-- TODO : où chercher (index des docs, erreurs connues). -->", ""]
    return "\n".join(lignes)


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    parseur = argparse.ArgumentParser(prog="agent_docs",
                                     description="Vérifie les fichiers de contexte d'un dépôt.")
    parseur.add_argument("commande", choices=("verify", "audit", "draft"))
    parseur.add_argument("--root", default=".", help="racine du dépôt")
    parseur.add_argument("--json", action="store_true", help="sortie machine")
    parseur.add_argument("--strict", action="store_true",
                         help="traiter les avertissements CI comme des erreurs")
    args = parseur.parse_args(argv)
    racine = os.path.abspath(args.root)

    if args.commande == "draft":
        print(ebauche(racine))
        return 0

    constats = verifier(racine, strict=args.strict)
    erreurs = [c for c in constats if c.niveau == "erreur"]

    if args.json:
        print(json.dumps({"root": racine,
                          "ok": not erreurs,
                          "findings": [c.as_dict() for c in constats]},
                         ensure_ascii=False, indent=2))
    elif args.commande == "audit":
        afficher_audit(racine, constats)
    else:
        for c in constats:
            prefixe = "erreur" if c.niveau == "erreur" else "avert."
            print(f"{prefixe}: {c.message}")
            if c.correction:
                print(f"  → {c.correction}")
        if erreurs:
            print(f"\n{len(erreurs)} erreur(s) : le fichier de contexte n'est pas "
                  "fiable en l'état.")
        else:
            print("ok : aucun mensonge vérifiable détecté.")
    return 1 if erreurs else 0


if __name__ == "__main__":
    sys.exit(main())
