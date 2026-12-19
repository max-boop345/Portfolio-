#!/usr/bin/env python3
"""Contrôle du portfolio statique : liens, ancres, handlers inline, ids et syntaxe JS.

Le site n'a ni build ni suite de tests : rien d'autre ne rattrape une balise
renommée ou un script qui ne parse pas. Ce script est la commande de vérification
du dépôt.

    python3 scripts/check_site.py

Sortie 0 si tout passe, 1 sinon. La syntaxe JavaScript est vérifiée via `node`
(parse en script classique, comme le fait le navigateur) ; sans `node`, cette
vérification est annoncée comme ignorée et ne fait pas échouer le reste.
"""

from __future__ import annotations

import html.parser
import json
import os
import re
import shutil
import subprocess
import sys

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTERNE = ("http://", "https://", "//", "mailto:", "tel:", "data:", "javascript:")
RE_APPEL = re.compile(r"^\s*([A-Za-z_$][\w$]*)\s*\(")
RE_FONCTION = re.compile(r"function\s+([A-Za-z_$][\w$]*)\s*\(")
RE_ASSIGNATION = re.compile(r"(?:^|\.|\b(?:const|let|var)\s+|window\.)"
                            r"([A-Za-z_$][\w$]*)\s*=", re.MULTILINE)
RE_ID_JS = re.compile(r"""getElementById\(\s*['"]([^'"]+)['"]\s*\)"""
                      r"""|querySelector\(\s*['"]#([^'"\s]+)['"]\s*\)""")

NODE_PARSE = r"""
const vm = require('vm'), fs = require('fs');
const fichiers = JSON.parse(fs.readFileSync(0, 'utf8'));
for (const f of fichiers) {
  try {
    new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f });
  } catch (e) {
    console.log(f + '\t' + e.name + ': ' + e.message);
    process.exitCode = 1;
  }
}
"""


class Collecte(html.parser.HTMLParser):
    """Liens, ids, scripts locaux et handlers inline d'une page."""

    def __init__(self, page: str) -> None:
        super().__init__(convert_charrefs=True)
        self.page = page
        self.ids: set[str] = set()
        self.liens: list[tuple[str, str, str]] = []
        self.scripts: list[str] = []
        self.handlers: list[tuple[str, str]] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        attributs = dict(attrs)
        if attributs.get("id"):
            self.ids.add(attributs["id"])
        for nom in ("href", "src"):
            valeur = (attributs.get(nom) or "").strip()
            if not valeur:
                continue
            self.liens.append((tag, nom, valeur))
            if tag == "script" and nom == "src" and not valeur.lower().startswith(EXTERNE):
                self.scripts.append(valeur)
        for nom, valeur in attrs:
            if nom and nom.startswith("on") and valeur:
                self.handlers.append((nom, valeur.strip()))


def lire(chemin: str) -> str:
    with open(chemin, encoding="utf-8") as flux:
        return flux.read()


def pages_html() -> list[str]:
    return sorted(n for n in os.listdir(RACINE) if n.endswith(".html"))


def analyser_pages() -> dict[str, Collecte]:
    collectes = {}
    for page in pages_html():
        collecte = Collecte(page)
        collecte.feed(lire(os.path.join(RACINE, page)))
        collecte.close()
        collectes[page] = collecte
    return collectes


def verifier_liens(collectes: dict[str, Collecte], echecs: list[tuple[str, str]]) -> int:
    controles = 0
    for page, collecte in collectes.items():
        for _, attribut, valeur in collecte.liens:
            if valeur.lower().startswith(EXTERNE) or valeur == "#":
                continue
            controles += 1
            if valeur.startswith("#"):
                if valeur[1:] not in collecte.ids:
                    echecs.append(("ancre", f"{page}: "
                                   f"`{attribut}=\"{valeur}\"` ne vise aucun id de la page"))
                continue
            fichier, _, ancre = valeur.partition("#")
            chemin = os.path.join(RACINE, fichier)
            if not os.path.exists(chemin):
                echecs.append(("lien", f"{page}: `{attribut}=\"{valeur}\"` "
                               f"→ fichier absent (`{fichier}`)"))
                continue
            if ancre and fichier in collectes and ancre not in collectes[fichier].ids:
                echecs.append(("ancre", f"{page}: `{attribut}=\"{valeur}\"` "
                               f"→ `{fichier}` n'a pas d'id `{ancre}`"))
    return controles


def fonctions_declarees(scripts: dict[str, str], page: str) -> set[str]:
    noms: set[str] = set()
    for source in scripts.values():
        noms.update(RE_FONCTION.findall(source))
        noms.update(RE_ASSIGNATION.findall(source))
    return noms


def verifier_handlers(collectes: dict[str, Collecte], scripts: dict[str, str],
                      echecs: list[tuple[str, str]]) -> int:
    controles = 0
    for page, collecte in collectes.items():
        if not collecte.handlers:
            continue
        locaux = {s: scripts[s] for s in collecte.scripts if s in scripts}
        declarees = fonctions_declarees(locaux, page)
        for attribut, valeur in collecte.handlers:
            appel = RE_APPEL.match(valeur)
            if not appel:
                continue
            controles += 1
            if appel.group(1) not in declarees:
                echecs.append(("handler", f"{page}: `{attribut}=\"{valeur}\"` "
                               f"appelle `{appel.group(1)}`, absente des scripts de la page"))
    return controles


def verifier_ids_js(collectes: dict[str, Collecte], scripts: dict[str, str],
                    echecs: list[tuple[str, str]]) -> int:
    charge_par: dict[str, list[str]] = {}
    for page, collecte in collectes.items():
        for src in collecte.scripts:
            charge_par.setdefault(src, []).append(page)
    controles = 0
    for src, source in scripts.items():
        pages = charge_par.get(src)
        if not pages:
            continue
        connus = {ident for page in pages if page in collectes for ident in collectes[page].ids}
        for ident in {a or b for a, b in RE_ID_JS.findall(source)}:
            controles += 1
            if ident not in connus:
                echecs.append(("id_js", f"{src} cherche `#{ident}`, "
                               f"absent de {' et '.join(sorted(pages))}"))
    return controles


def verifier_syntaxe(scripts: dict[str, str], echecs: list[tuple[str, str]]) -> int:
    if not scripts:
        return 0
    if shutil.which("node") is None:
        print("[ignoré] syntaxe JS : `node` introuvable (contrôle non exécuté)")
        return 0
    resultat = subprocess.run(
        ["node", "-e", NODE_PARSE],
        input=json.dumps(sorted(scripts)),
        capture_output=True, text=True, timeout=120,
    )
    for ligne in resultat.stdout.splitlines():
        if "\t" in ligne:
            fichier, detail = ligne.split("\t", 1)
            echecs.append(("syntaxe_js", f"{fichier} ne parse pas en script classique : {detail}"))
    if resultat.returncode not in (0, 1):
        echecs.append(("syntaxe_js", f"node a échoué : {resultat.stderr.strip()}"))
    return len(scripts)


def main() -> int:
    collectes = analyser_pages()
    scripts = {}
    for collecte in collectes.values():
        for src in collecte.scripts:
            chemin = os.path.join(RACINE, src)
            if os.path.exists(chemin) and src not in scripts:
                scripts[src] = lire(chemin)

    echecs: list[tuple[str, str]] = []
    controles = 0
    controles += verifier_liens(collectes, echecs)
    controles += verifier_handlers(collectes, scripts, echecs)
    controles += verifier_ids_js(collectes, scripts, echecs)
    controles += verifier_syntaxe(scripts, echecs)

    if echecs:
        print(f"{len(echecs)} échec(s) sur {controles} contrôles :\n")
        for code, message in echecs:
            print(f"  [{code}] {message}")
        return 1
    print(f"OK — {controles} contrôles, {len(collectes)} page(s), {len(scripts)} script(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
