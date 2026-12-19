#!/usr/bin/env python3
"""session_context.py — l'état du dépôt, calculé à l'ouverture d'une session.

Remplit une fonction que `git log` et `AGENTS.md` ne remplissent pas : « où en
est-on maintenant ». Tout ce qui est calculable l'est ; rien n'est rédigé à la
fermeture, donc rien ne pourrit en silence.

    status [--hook] [--json]   bloc d'état injectable (≤ 15 lignes)
    check  [--run]             garde-fou documentaire, et tests si demandé
    note   "texte"             ajoute une décision datée à docs/decisions.md
    resume [N]                 les N dernières décisions

Règle : quand une mesure est impossible, la sortie le dit (« indisponible »,
« jamais lancée ») au lieu d'afficher un état favorable. Un statut qui rassure
à tort est pire que pas de statut.

Sortie 0 toujours, sauf `check` : 1 si le fichier de contexte ment.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone

CONTEXTE = "AGENTS.md"
INDEX = os.path.join("docs", "INDEX.md")
NOW = os.path.join("docs", "now.md")
DECISIONS = os.path.join("docs", "decisions.md")
CACHE = os.path.join(".agent", "last-check.json")
VERIFIER = "agent_docs.py"
MAX_LIGNES_INJECTEES = 15
FRAICHEUR_CACHE_HEURES = 24

# Budgets internes strictement inférieurs au `timeout` du hook : si le script
# dépasse, Vibe le tue et aucune ligne n'est injectée.
DELAI_GIT = 3.0
DELAI_VERIFIER = 5.0

RE_TEST = re.compile(
    r"\b(pytest|unittest|vitest|jest|mocha|go\s+test|cargo\s+test|"
    r"npm\s+(run\s+)?test|yarn\s+test|pnpm\s+test|make\s+test|ctest|rspec|"
    r"phpunit|tox|nox|dotnet\s+test)\b")
RE_DATE = re.compile(r"^date\s*[:\-]\s*(.+)$", re.IGNORECASE)
RE_PREFIXE = re.compile(r"^(objectif|but|focus|en cours)\s*:\s*(.+)$", re.IGNORECASE)


# --------------------------------------------------------------------------
# Dépôt, git, fichiers
# --------------------------------------------------------------------------

def racine_depot(chemin: str) -> str:
    courant = os.path.abspath(chemin)
    while True:
        if os.path.exists(os.path.join(courant, ".git")) or os.path.isfile(
                os.path.join(courant, CONTEXTE)):
            return courant
        parent = os.path.dirname(courant)
        if parent == courant:
            return os.path.abspath(chemin)
        courant = parent


def lancer(commande: list[str], cwd: str, timeout: float,
           env: dict | None = None) -> tuple[int, str]:
    try:
        r = subprocess.run(commande, cwd=cwd, capture_output=True, text=True,
                           timeout=timeout, env=env)
        return r.returncode, (r.stdout or "") + (r.stderr or "")
    except (OSError, subprocess.SubprocessError):
        return 127, ""


def git(racine: str, *args: str, brut: bool = False) -> str:
    code, sortie = lancer(["git", *args], racine, DELAI_GIT)
    if code != 0:
        return ""
    return sortie.rstrip("\n") if brut else sortie.strip()


def lire(chemin: str) -> str | None:
    try:
        with open(chemin, encoding="utf-8") as f:
            return f.read()
    except (OSError, UnicodeDecodeError):
        return None


# --------------------------------------------------------------------------
# Vérificateur, commande de test
# --------------------------------------------------------------------------

def trouver_verifier(racine: str) -> str | None:
    local = os.path.join(racine, "scripts", VERIFIER)
    if os.path.isfile(local):
        return local
    ici = os.path.dirname(os.path.abspath(__file__))
    voisin = os.path.normpath(os.path.join(ici, "..", "..", "agent-ready-repo",
                                           "scripts", VERIFIER))
    return voisin if os.path.isfile(voisin) else None


def commande_de_test(racine: str) -> tuple[str | None, str]:
    """(commande, provenance). Gère `run: |` et ne confond pas « latest » avec un test."""
    workflows = os.path.join(racine, ".github", "workflows")
    if os.path.isdir(workflows):
        for nom in sorted(os.listdir(workflows)):
            if not nom.endswith((".yml", ".yaml")):
                continue
            lignes = (lire(os.path.join(workflows, nom)) or "").splitlines()
            for i, ligne in enumerate(lignes):
                position = ligne.find("run:")
                if position < 0:
                    continue
                valeur = ligne[position + 4:].strip()
                if valeur in ("", "|", ">", "|-", ">-", "|+", ">+"):
                    indentation = len(ligne) - len(ligne.lstrip())
                    bloc = []
                    for suivante in lignes[i + 1:]:
                        if not suivante.strip():
                            continue
                        if len(suivante) - len(suivante.lstrip()) <= indentation:
                            break
                        bloc.append(suivante.strip())
                    valeur = " && ".join(bloc)
                valeur = valeur.strip().strip("'\"")
                if RE_TEST.search(valeur) and "name:" not in valeur:
                    return valeur, "ci"
    return None, "aucune"


# --------------------------------------------------------------------------
# Constats : None signifie « non vérifié », jamais « rien à signaler »
# --------------------------------------------------------------------------

def constats(racine: str) -> list[dict] | None:
    verifier = trouver_verifier(racine)
    if verifier is None:
        return None
    code, sortie = lancer([sys.executable, verifier, "verify", "--root", racine,
                           "--json"], racine, DELAI_VERIFIER)
    if code not in (0, 1):
        return None
    try:
        charge = json.loads(sortie)
    except json.JSONDecodeError:
        return None
    if not isinstance(charge, dict) or not isinstance(charge.get("findings"), list):
        return None
    return charge["findings"]


def empreinte_arbre(racine: str) -> str:
    statut = git(racine, "status", "--porcelain", "-uall", brut=True)
    return hashlib.sha256(statut.encode("utf-8")).hexdigest()[:12]


def dernier_check(racine: str) -> dict | None:
    texte = lire(os.path.join(racine, CACHE))
    if not texte:
        return None
    try:
        donnees = json.loads(texte)
    except json.JSONDecodeError:
        return None
    if not isinstance(donnees, dict):
        return None
    if donnees.get("head") != git(racine, "rev-parse", "--short", "HEAD"):
        donnees["perime"] = "autre commit"
    elif donnees.get("arbre") and donnees["arbre"] != empreinte_arbre(racine):
        donnees["perime"] = "arbre modifié depuis"
    else:
        try:
            quand = datetime.fromisoformat(donnees["date"])
            age = (datetime.now(quand.tzinfo) - quand).total_seconds() / 3600
            if age > FRAICHEUR_CACHE_HEURES:
                donnees["perime"] = f"{age:.0f} h"
        except (KeyError, ValueError, TypeError):
            donnees["perime"] = "date illisible"
    return donnees


def ecrire_check(racine: str, commande: str, code: int, sortie: str) -> None:
    dossier = os.path.join(racine, os.path.dirname(CACHE))
    os.makedirs(dossier, exist_ok=True)
    queue = " ".join(sortie.strip().splitlines()[-1:])[:200]
    with open(os.path.join(racine, CACHE), "w", encoding="utf-8") as f:
        json.dump({"date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "head": git(racine, "rev-parse", "--short", "HEAD"),
                   "arbre": empreinte_arbre(racine),
                   "commande": commande, "code": code, "queue": queue}, f,
                  ensure_ascii=False, indent=2)


# --------------------------------------------------------------------------
# status
# --------------------------------------------------------------------------

def focus(racine: str) -> tuple[str | None, str]:
    """(texte, état) — « absent », « illisible » ou « ok »."""
    texte = lire(os.path.join(racine, NOW))
    if texte is None:
        return None, "absent"
    date = ""
    for ligne in texte.splitlines():
        m = RE_DATE.match(ligne.strip())
        if m:
            date = m.group(1).strip()
            break
    for ligne in texte.splitlines():
        propre = ligne.strip()
        if not propre or propre.startswith(("#", ">", "-", "*", "|", "```")):
            continue
        if RE_DATE.match(propre):
            continue
        m = RE_PREFIXE.match(propre)
        if m:
            propre = m.group(2).strip()
        return propre[:120] + (f" ({date})" if date else ""), "ok"
    return None, "illisible"


def depuis_combien(horodatage: str) -> str:
    try:
        secondes = max(0, datetime.now().timestamp() - int(horodatage))
    except (ValueError, TypeError):
        return ""
    if secondes < 3600:
        return f"il y a {secondes // 60} min"
    if secondes < 86400:
        return f"il y a {secondes // 3600} h"
    return f"il y a {secondes // 86400} j"


def bloc_etat(racine: str) -> list[str]:
    branche = git(racine, "branch", "--show-current")
    tete = git(racine, "rev-parse", "--short", "HEAD")
    statut = git(racine, "status", "--porcelain", "-uall", brut=True)
    lignes = [l for l in statut.splitlines() if l.strip()]
    modifs = sum(1 for l in lignes if not l.startswith("??"))
    neufs = sum(1 for l in lignes if l.startswith("??"))

    sortie = ["État du dépôt (calculé, non rédigé) :"]

    if not tete:
        sortie.append(f"- dépôt `{branche or '?'}` sans aucun commit")
    else:
        morceaux = []
        if modifs:
            morceaux.append(f"{modifs} modifié(s)")
        if neufs:
            morceaux.append(f"{neufs} non suivi(s)")
        avance = git(racine, "rev-list", "--count", "@{u}..HEAD")
        retard = git(racine, "rev-list", "--count", "HEAD..@{u}")
        if avance and avance != "0":
            morceaux.append(f"{avance} commit(s) d'avance")
        if retard and retard != "0":
            morceaux.append(f"{retard} de retard")
        stashes = len([l for l in git(racine, "stash", "list", brut=True).splitlines()
                       if l.strip()])
        if stashes:
            morceaux.append(f"{stashes} stash(es)")
        sortie.append(f"- branche `{branche or 'détachée'}` @ `{tete}` — "
                      + (", ".join(morceaux) if morceaux else "arbre propre"))

    commande, provenance = commande_de_test(racine)
    if commande:
        check = dernier_check(racine)
        if check is None:
            etat = "jamais lancée dans ce dépôt"
        elif check.get("perime"):
            etat = f"périmé ({check['perime']})"
        else:
            etat = "verte" if check.get("code") == 0 else f"ROUGE (code {check['code']})"
        source = "CI" if provenance == "ci" else "déduite, non vérifiée"
        sortie.append(f"- vérification ({source}) : `{commande}` → {etat}")
    else:
        sortie.append("- vérification : aucune commande détectée — l'agent ne "
                      "peut pas savoir s'il a fini")

    if tete:
        quand = depuis_combien(git(racine, "log", "-1", "--format=%ct"))
        sujet = git(racine, "log", "-1", "--format=%s")[:80]
        if sujet:
            sortie.append(f"- dernier commit : {quand} — {sujet}")

    texte_contexte = lire(os.path.join(racine, CONTEXTE))
    trouves = constats(racine)
    if texte_contexte is None:
        sortie.append(f"- contexte : aucun `{CONTEXTE}` — un agent doit deviner")
    elif trouves is None:
        sortie.append(f"- `{CONTEXTE}` : garde-fou indisponible — aucun contrôle "
                      "n'a eu lieu")
    else:
        erreurs = [c for c in trouves if c.get("level") == "erreur"]
        if erreurs:
            sortie.append(f"- `{CONTEXTE}` : {len(erreurs)} mensonge(s) vérifiable(s) "
                          "— lancer `check`")
        else:
            sortie.append(f"- `{CONTEXTE}` : cohérent (vérifié)")

    objectif, etat_focus = focus(racine)
    if objectif:
        sortie.append(f"- en cours : {objectif}")
    elif etat_focus == "absent":
        sortie.append(f"- en cours : non documenté (`{NOW}` absent)")
    else:
        sortie.append(f"- en cours : `{NOW}` présent mais sans ligne exploitable")

    a_lire = [f"`{CONTEXTE}`"] if texte_contexte else []
    if os.path.isfile(os.path.join(racine, INDEX)):
        a_lire.append(f"`{INDEX}`")
    if a_lire:
        sortie.append("- à lire d'abord : " + " et ".join(a_lire))
    return sortie[:MAX_LIGNES_INJECTEES]


def status(racine: str, en_json: bool = False) -> str:
    lignes = bloc_etat(racine)
    if en_json:
        return json.dumps({"hook_specific_output":
                           {"additional_context": "\n".join(lignes)}},
                          ensure_ascii=False)
    return "\n".join(lignes)


# --------------------------------------------------------------------------
# check
# --------------------------------------------------------------------------

def check(racine: str, lancer_tests: bool = False) -> int:
    trouves = constats(racine)
    if trouves is None:
        print("garde-fou indisponible : `agent_docs.py` introuvable ou en échec.")
        return 1
    for c in trouves:
        marque = "erreur" if c.get("level") == "erreur" else "avert."
        print(f"{marque}: {c['message']}")
    erreurs = [c for c in trouves if c.get("level") == "erreur"]
    if erreurs:
        print(f"\n{len(erreurs)} erreur(s) : le fichier de contexte n'est pas fiable.")
    else:
        print("ok : aucun mensonge vérifiable détecté.")

    if lancer_tests:
        commande, _ = commande_de_test(racine)
        if not commande:
            print("tests : aucune commande détectée (ni CI, ni stack reconnue).")
            return 1 if erreurs else 0
        print(f"\ntests : `{commande}`…")
        code, sortie = lancer(["sh", "-c", commande], racine, timeout=900.0,
                              env=dict(os.environ))
        ecrire_check(racine, commande, code, sortie)
        for ligne in sortie.strip().splitlines()[-3:]:
            print(f"  {ligne}")
        print(f"  → code {code} (mémorisé pour la prochaine session)")
        if code != 0:
            return 1
    return 1 if erreurs else 0


# --------------------------------------------------------------------------
# notes et reprise
# --------------------------------------------------------------------------

def note(racine: str, texte: str) -> str:
    chemin = os.path.join(racine, DECISIONS)
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    nouveau = not os.path.isfile(chemin)
    horodatage = datetime.now().astimezone().strftime("%Y-%m-%d")
    with open(chemin, "a", encoding="utf-8") as f:
        if nouveau:
            f.write("# Décisions\n\nAppend-only. Une entrée = une décision et sa "
                    "raison, pas un résumé de session. À lire en cas de doute sur "
                    "un choix, pas à chaque tour.\n")
        f.write(f"\n### {horodatage} — {texte.strip()}\n")
    return chemin


def resume(racine: str, combien: int) -> str:
    texte = lire(os.path.join(racine, DECISIONS))
    if not texte:
        return "aucune décision consignée."
    debut = texte.find("\n### ")
    corps = texte[debut:] if debut >= 0 else texte
    entrees = [e.strip() for e in corps.split("\n### ") if e.strip()]
    gardees = entrees[-combien:] if combien else entrees
    return "\n\n".join("### " + e for e in gardees)


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def depuis_hook() -> str:
    if sys.stdin.isatty():  # appelé à la main sans redirection : ne pas bloquer
        return os.getcwd()
    try:
        charge = json.load(sys.stdin)
    except (json.JSONDecodeError, ValueError, OSError):
        return os.getcwd()
    if not isinstance(charge, dict):
        return os.getcwd()
    return charge.get("cwd") or os.getcwd()


def main(argv: list[str] | None = None) -> int:
    parseur = argparse.ArgumentParser(prog="session_context",
                                     description="État du dépôt pour une nouvelle session.")
    parseur.add_argument("commande", choices=("status", "check", "note", "resume"))
    parseur.add_argument("texte", nargs="?", default=None)
    parseur.add_argument("--root", default=None)
    parseur.add_argument("--hook", action="store_true",
                         help="lit le payload Vibe sur stdin et parle son protocole")
    parseur.add_argument("--json", action="store_true")
    parseur.add_argument("--run", action="store_true", help="exécuter les tests")
    parseur.add_argument("--quiet", action="store_true")
    args = parseur.parse_args(argv)

    if args.hook:
        racine = racine_depot(depuis_hook())
    else:
        racine = racine_depot(os.path.abspath(args.root or os.getcwd()))

    try:
        if args.commande == "status":
            print(status(racine, en_json=args.hook or args.json))
            return 0

        if args.commande == "check":
            return check(racine, lancer_tests=args.run)

        if args.commande == "note":
            if not args.texte:
                print("note : texte manquant.")
                return 2
            chemin = note(racine, args.texte)
            if not args.quiet:
                print(f"décision ajoutée : {os.path.relpath(chemin, racine)}")
            return 0

        try:
            combien = int(args.texte) if args.texte else 5
        except ValueError:
            print("resume : attendu un nombre, par exemple `resume 3`.")
            return 2
        print(resume(racine, combien))
        return 0
    except Exception:  # noqa: BLE001 — un hook ne doit jamais casser une session
        if args.hook:
            print(json.dumps({"hook_specific_output": {"additional_context":
                "État du dépôt indisponible (erreur interne de session_context.py)."}},
                ensure_ascii=False))
            return 0
        raise


if __name__ == "__main__":
    sys.exit(main())
