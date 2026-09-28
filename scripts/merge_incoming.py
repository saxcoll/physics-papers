#!/usr/bin/env python3
"""Merge content/_incoming/<id>.json patches into content/papers.json.

Each patch file is a JSON object with an ``id`` plus top-level fields to
overwrite on the matching index entry. Nested objects (license, source,
attribution, etc.) are replaced wholesale. Applied patch files are deleted.

Usage:
  python3 scripts/merge_incoming.py [--dry-run] [--index PATH] [--incoming DIR]

Exit 0 on success. Exit 1 (and apply nothing) if any patch has unknown id or
invalid JSON.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_INDEX = ROOT / "content" / "papers.json"
DEFAULT_INCOMING = ROOT / "content" / "_incoming"


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        raise SystemExit(f"error: file not found: {path}")
    except json.JSONDecodeError as exc:
        raise SystemExit(f"error: invalid JSON in {path}: {exc}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Show what would change; do not write index or delete patches",
    )
    parser.add_argument(
        "--index",
        type=Path,
        default=DEFAULT_INDEX,
        help=f"Path to papers.json (default: {DEFAULT_INDEX})",
    )
    parser.add_argument(
        "--incoming",
        type=Path,
        default=DEFAULT_INCOMING,
        help=f"Directory of patch files (default: {DEFAULT_INCOMING})",
    )
    args = parser.parse_args(argv)

    index_path: Path = args.index
    incoming_dir: Path = args.incoming

    if not incoming_dir.is_dir():
        print(f"no incoming directory at {incoming_dir}; nothing to do")
        return 0

    patches = sorted(incoming_dir.glob("*.json"))
    if not patches:
        print(f"no patch files in {incoming_dir}; nothing to do")
        return 0

    data = load_json(index_path)
    if not isinstance(data, dict) or not isinstance(data.get("papers"), list):
        print(f"error: {index_path} must contain a papers array", file=sys.stderr)
        return 1

    by_id: dict[str, dict] = {}
    for i, paper in enumerate(data["papers"]):
        if not isinstance(paper, dict) or "id" not in paper:
            print(f"error: papers[{i}] missing id", file=sys.stderr)
            return 1
        pid = paper["id"]
        if pid in by_id:
            print(f"error: duplicate id in index: {pid}", file=sys.stderr)
            return 1
        by_id[pid] = paper

    # Validate all patches before applying any.
    loaded: list[tuple[Path, dict]] = []
    errors: list[str] = []
    for path in patches:
        try:
            patch = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            errors.append(f"{path.name}: invalid JSON: {exc}")
            continue
        if not isinstance(patch, dict):
            errors.append(f"{path.name}: top level must be an object")
            continue
        pid = patch.get("id")
        if not isinstance(pid, str) or not pid:
            errors.append(f"{path.name}: missing string 'id'")
            continue
        # Prefer filename stem matching id, but id field is authoritative.
        if path.stem != pid:
            errors.append(f"{path.name}: filename stem '{path.stem}' != id '{pid}'")
            continue
        if pid not in by_id:
            errors.append(f"{path.name}: unknown paper id '{pid}'")
            continue
        loaded.append((path, patch))

    if errors:
        print(f"FAIL: {len(errors)} error(s); nothing applied", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    any_changes = False
    for path, patch in loaded:
        pid = patch["id"]
        target = by_id[pid]
        changed: list[str] = []
        for key, value in patch.items():
            if key == "id":
                continue
            old = target.get(key, _MISSING)
            if old is _MISSING or old != value:
                changed.append(key)
                if not args.dry_run:
                    target[key] = value
        if changed:
            any_changes = True
            verb = "would change" if args.dry_run else "changed"
            print(f"{pid}: {verb} {', '.join(changed)}")
        else:
            print(f"{pid}: no field changes")
        if not args.dry_run:
            path.unlink()
            print(f"  deleted {path.name}")
        else:
            print(f"  would delete {path.name}")

    if args.dry_run:
        print(f"dry-run complete; {len(loaded)} patch(es) inspected; index not written")
        return 0

    if any_changes:
        index_path.write_text(
            json.dumps(data, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
        print(f"wrote {index_path}")
    else:
        print("no field changes; index not rewritten")
    return 0


class _Missing:
    pass


_MISSING = _Missing()


if __name__ == "__main__":
    raise SystemExit(main())
