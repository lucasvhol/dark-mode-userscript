#!/usr/bin/env python3
"""Concatenate src/*.js into the userscript that people install.

Usage:
    python scripts/build.py          # write dist/dark-mode.user.js
    python scripts/build.py --check  # fail if dist/dark-mode.user.js is out of date (CI)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from site_fixes import license_text, site_fixes

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
OUT = ROOT / "dist" / "dark-mode.user.js"
# All modules share one function scope. Order matters: top-level code runs in this order.
MODULES: list[str] = json.loads((SRC / "modules.json").read_text(encoding="utf-8"))


def package_version() -> str:
    return json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]


def build() -> str:
    header = (SRC / "header.js").read_text(encoding="utf-8").replace("{{VERSION}}", package_version())
    body = "\n".join((SRC / name).read_text(encoding="utf-8") for name in MODULES)
    # A JSON string inside a JavaScript string; both are ASCII, so no character can end the literal early.
    body = body.replace("{{DARK_READER_LICENSE}}", license_text())
    body = body.replace("{{SITE_FIXES}}", json.dumps(json.dumps(site_fixes(), separators=(",", ":"))))
    return f"{header}\n(() => {{\n'use strict';\n\n{body}}})();\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="verify the built file is up to date")
    args = parser.parse_args()

    output = build()
    name = OUT.relative_to(ROOT)
    if args.check:
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current != output:
            print(f"{name} is out of date: run `python scripts/build.py`", file=sys.stderr)
            return 1
        print(f"{name} is up to date")
        return 0
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(output, encoding="utf-8", newline="\n")
    print(f"wrote {name} ({len(output):,} characters, v{package_version()})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
