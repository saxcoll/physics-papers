#!/usr/bin/env python3
"""Run scripts/check_katex.js with a local Node binary (offline).

Looks for `node` on PATH, then common Cursor/Homebrew helper locations.
Exit codes match the Node script (0 ok, 1 KaTeX failures, 2 no node).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "scripts" / "check_katex.js"


def find_node() -> str | None:
    env = os.environ.get("NODE_BIN")
    if env and Path(env).is_file():
        return env
    which = shutil.which("node")
    if which:
        return which
    candidates = [
        Path("/opt/homebrew/bin/node"),
        Path("/usr/local/bin/node"),
        Path.home()
        / "Library/Caches/com.todesktop.230313mzl4w4u92.ShipIt/update.f7HIv2S/Cursor.app/Contents/Resources/app/resources/helpers/node",
        Path("/Applications/Cursor.app/Contents/Resources/app/resources/helpers/node"),
    ]
    # Newest Cursor agent-cli node, if present
    agent = Path.home() / "Library/Application Support/Cursor/User/globalStorage/anysphere.cursor-agent-worker/agent-cli/.local/share/cursor-agent/versions"
    if agent.is_dir():
        vers = sorted(agent.iterdir(), reverse=True)
        for v in vers:
            n = v / "node"
            if n.is_file():
                candidates.append(n)
                break
    for c in candidates:
        if c.is_file() and os.access(c, os.X_OK):
            return str(c)
    return None


def main() -> int:
    node = find_node()
    if not node:
        print("check_katex.py: no node binary found (install Node.js or set NODE_BIN)", file=sys.stderr)
        return 2
    if not JS.is_file():
        print(f"missing {JS}", file=sys.stderr)
        return 2
    proc = subprocess.run([node, str(JS)], cwd=str(ROOT))
    return proc.returncode


if __name__ == "__main__":
    raise SystemExit(main())
