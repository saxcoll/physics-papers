
#!/usr/bin/env python3
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "content/papers/einstein-1905-electrodynamics.json"

def A(t, body, title=None):
    a = {"type": t, "body": body}
    if title:
        a["title"] = title
    return a

def B(i, label, left, right):
    return {"id": i, "label": label, "left": left if isinstance(left, list) else [left], "right": right}

sections = []
