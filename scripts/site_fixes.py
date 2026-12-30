"""Turn Dark Reader's inversion-fixes.config into the compact list that src/site-fixes.js uses."""
from __future__ import annotations

import re
from pathlib import Path

VENDOR = Path(__file__).resolve().parent.parent / "vendor" / "darkreader"
COMMANDS = {"INVERT", "NO INVERT", "REMOVE BG", "CSS"}
PSEUDO_ELEMENT = re.compile(r"::|:(?:before|after)\b")
PAGE = re.compile(r"(?:html|body|:root)(?:[.#:\[][^\s>+~]*)?$")


def parse(text: str) -> list[dict[str, list[str]]]:
    """Split the config into sites: {'': url patterns, 'INVERT': lines, ...}."""
    sites = []
    for block in re.split(r"^={3,}$", text, flags=re.MULTILINE):
        site: dict[str, list[str]] = {}
        section = ""
        for line in block.strip().splitlines():
            if line.strip() in COMMANDS:
                section = line.strip()
            elif line.strip():
                site.setdefault(section, []).append(line.strip())
        if site:
            sites.append(site)
    return sites


def selectors(lines: list[str]) -> list[str]:
    return [line.rstrip(",").strip() for line in lines]


def clean_css(css: str) -> str:
    """Adapt custom rules to a plain page filter.

    `${color}` is a colour before the filter, so the colour itself is right here. Variables of Dark Reader's
    other engine don't exist. Backgrounds of the page itself go, or the script would judge its own colours
    when it checks whether the page is dark.
    """
    css = re.sub(r"\$\{([^}]*)\}", r"\1", re.sub(r"/\*.*?\*/", "", css, flags=re.DOTALL))
    rules = []
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        declarations = [d.strip() for d in body.split(";") if d.strip() and "--darkreader-" not in d]
        others = [s.strip() for s in selector.split(",") if not PAGE.match(s.strip())]
        if len(others) < len(selector.split(",")):
            page = [s.strip() for s in selector.split(",") if PAGE.match(s.strip())]
            kept = [d for d in declarations if not d.startswith("background")]
            if kept:
                rules.append(f"{', '.join(page)} {{{'; '.join(kept)}}}")
        if others and declarations:
            rules.append(f"{', '.join(others)} {{{'; '.join(declarations)}}}")
    return re.sub(r"\s+", " ", " ".join(rules))


def site_fixes() -> list[list[str]]:
    """[url patterns, keep, keep in pseudo-elements, leave inverted, white background, css] per site."""
    fixes = []
    for site in parse((VENDOR / "inversion-fixes.config").read_text(encoding="utf-8")):
        if site[""] == ["*"]:  # general rules: the scanner and the default selectors cover these
            continue
        keep = selectors(site.get("INVERT", []))
        fixes.append([
            " ".join(site[""]),
            ", ".join(s for s in keep if not PSEUDO_ELEMENT.search(s)),
            ", ".join(s for s in keep if PSEUDO_ELEMENT.search(s)),
            ", ".join(s for s in selectors(site.get("NO INVERT", [])) if not PSEUDO_ELEMENT.search(s)),
            ", ".join(selectors(site.get("REMOVE BG", []))),
            clean_css("\n".join(site.get("CSS", []))),
        ])
    return fixes


def license_text() -> str:
    return (VENDOR / "LICENSE").read_text(encoding="utf-8").strip()
