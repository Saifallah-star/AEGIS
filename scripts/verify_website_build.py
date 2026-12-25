#!/usr/bin/env python3
"""
Verify the built AEGIS Showcase Site bundle under website/dist/.

Checks:
1. index.html and 404.html SPA fallback exist and are non-empty.
2. Emitted HTML/JS/CSS use the /AEGIS/ base path and contain no unmerged PR references.
3. All mascot images referenced by website/src/generated/catalog.json plus AEGIS.png
   exist under website/dist/mascots/.
4. Flags any mascot image larger than the configured byte warning threshold.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

FORBIDDEN_STRINGS = (
    "aegis-harness",
    "harness.json",
    "telegram-bridge",
)
EXPECTED_BASE_PATH = "/AEGIS/"
ASSET_SIZE_WARN_BYTES = int(1.5 * 1024 * 1024)  # 1.5 MiB warning threshold
TEXT_EXTENSIONS = {".html", ".js", ".css", ".json", ".txt", ".svg"}


def verify_build(
    dist_dir: Path,
    catalog_path: Path,
    *,
    expected_base: str = EXPECTED_BASE_PATH,
    size_warn_bytes: int = ASSET_SIZE_WARN_BYTES,
) -> dict[str, Any]:
    errors: list[str] = []
    warnings: list[str] = []

    if not dist_dir.is_dir():
        return {
            "errors": [f"dist directory does not exist: {dist_dir}"],
            "warnings": [],
            "checked_mascots": 0,
            "checked_text_files": 0,
        }

    # 1. Required SPA entry & fallback files
    index_html = dist_dir / "index.html"
    fallback_html = dist_dir / "404.html"
    for req in (index_html, fallback_html):
        if not req.is_file() or req.stat().st_size == 0:
            errors.append(f"Missing or empty required file: {req}")

    if index_html.is_file():
        index_text = index_html.read_text(encoding="utf-8", errors="ignore")
        if expected_base not in index_text:
            errors.append(
                f"{index_html} does not reference expected base path {expected_base!r}"
            )
        if fallback_html.is_file() and fallback_html.read_text(encoding="utf-8", errors="ignore") != index_text:
            errors.append(f"{fallback_html} does not match {index_html} SPA fallback")

    # 2. Scan emitted text assets for forbidden unmerged PR references
    checked_text_files = 0
    for path in sorted(dist_dir.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in TEXT_EXTENSIONS:
            continue
        checked_text_files += 1
        content = path.read_text(encoding="utf-8", errors="ignore")
        lower_content = content.lower()
        for token in FORBIDDEN_STRINGS:
            if token in lower_content:
                errors.append(
                    f"Forbidden unmerged PR reference {token!r} found in {path}"
                )

    # 3. Verify mascot assets referenced in catalog.json + main logo AEGIS.png
    required_mascots: set[str] = {"AEGIS.png"}
    if not catalog_path.is_file():
        errors.append(f"Catalog file missing: {catalog_path}")
    else:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
        for agent in data.get("subagents", []):
            asset = agent.get("mascotAsset", "")
            if asset:
                required_mascots.add(Path(asset).name)

    mascots_dir = dist_dir / "mascots"
    for filename in sorted(required_mascots):
        asset_path = mascots_dir / filename
        if not asset_path.is_file() or asset_path.stat().st_size == 0:
            errors.append(f"Missing or empty mascot asset in build: {asset_path}")
        else:
            size = asset_path.stat().st_size
            if size > size_warn_bytes:
                warnings.append(
                    f"Mascot asset {filename} is {size / (1024 * 1024):.2f} MiB "
                    f"(exceeds {size_warn_bytes / (1024 * 1024):.2f} MiB threshold)"
                )

    return {
        "errors": errors,
        "warnings": warnings,
        "checked_mascots": len(required_mascots),
        "checked_text_files": checked_text_files,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify built AEGIS website bundle.")
    parser.add_argument("--dist", type=Path, default=Path("website/dist"))
    parser.add_argument(
        "--catalog", type=Path, default=Path("website/src/generated/catalog.json")
    )
    args = parser.parse_args(argv)

    result = verify_build(args.dist, args.catalog)
    for w in result["warnings"]:
        print(f"WARNING: {w}", file=sys.stderr)
    if result["errors"]:
        for err in result["errors"]:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    print(
        f"Verified website build: {result['checked_text_files']} text files, "
        f"{result['checked_mascots']} required mascots, "
        f"{len(result['warnings'])} warnings."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
