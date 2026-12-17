#!/usr/bin/env python3
"""Validate content/papers.json and every content/papers/<id>.json against content/schema.md.

Usage: python3 scripts/validate.py [--quiet]
Exit code 0 on success, 1 on any error. Warnings never fail the build.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
INDEX = CONTENT / "papers.json"
PAPERS_DIR = CONTENT / "papers"

ANNOTATION_TYPES = {"notation", "derivation", "why", "context", "forward", "check"}
TEXT_MODES = {"hosted", "working-translation", "paraphrase"}
STATUSES = {"complete", "partial", "stub"}
LANGUAGES = {"en", "de", "fr"}
ORIGINAL_STATUS = {"public-domain", "in-copyright", "unknown"}
HOSTED_TEXT = {"public-domain-original", "public-domain-translation", "working-translation", "paraphrase"}
SCOPES = {"full", "selected", "paraphrase"}
HOSTED_FOR_MODE = {
    "hosted": {"public-domain-original", "public-domain-translation"},
    "working-translation": {"working-translation"},
    "paraphrase": {"paraphrase"},
}
KEBAB = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
MIN_BLOCKS = {"complete": 6, "partial": 3}
MAX_STUB_BLOCKS = 2


class Report:
    def __init__(self) -> None:
        self.errors: list[str] = []
        self.warnings: list[str] = []

    def err(self, where: str, msg: str) -> None:
        self.errors.append(f"{where}: {msg}")

    def warn(self, where: str, msg: str) -> None:
        self.warnings.append(f"{where}: {msg}")


def is_str(value, nonempty: bool = True) -> bool:
    return isinstance(value, str) and (value.strip() != "" if nonempty else True)


def check_math(text: str, where: str, report: Report) -> None:
    """Balanced $$ and $ delimiters. Escaped \\$ is ignored."""
    stripped = text.replace("\\$", "")
    double = stripped.count("$$")
    if double % 2:
        report.err(where, "unbalanced $$ delimiters")
    single = stripped.count("$") - 2 * double
    if single % 2:
        report.err(where, "unbalanced $ delimiters")
    if "<" in text and re.search(r"<[a-zA-Z/][^>]*>", text):
        report.warn(where, "looks like it contains HTML tags; content is escaped, so they will show literally")
    # Common JSON slip: single backslash before a LaTeX command that JSON turned into a control char.
    for bad in ("\t", "\b", "\f"):
        if bad in text:
            report.err(where, "contains a control character (probably a LaTeX command like \\times or \\beta written with a single backslash in JSON)")
            break
    # Drafting notes that slipped into published text ("— actually …", "… wait:", TODO).
    m = DRAFT_NOTE.search(text)
    if m:
        report.err(where, f"looks like a leftover drafting note: {text[max(0, m.start() - 30):m.end() + 30]!r}")


DRAFT_NOTE = re.compile(r"(—|--|…|\.\.\.)\s*(actually|wait)\b|\bwait:|\bhmm\b|\b(TODO|FIXME|TBD|XXX)\b", re.I)


def load_json(path: Path, report: Report):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        report.err(str(path.relative_to(ROOT)), "file not found")
    except json.JSONDecodeError as exc:
        report.err(str(path.relative_to(ROOT)), f"invalid JSON: {exc}")
    return None


def validate_license(lic, mode: str, year: int, cutoff: int, where: str, report: Report) -> None:
    if not isinstance(lic, dict):
        report.err(where, "license must be an object")
        return
    for key in ("originalStatus", "hostedText", "source", "attribution", "notes", "scope"):
        if key not in lic:
            report.err(where, f"license.{key} is required")
    if lic.get("originalStatus") not in ORIGINAL_STATUS:
        report.err(where, f"license.originalStatus must be one of {sorted(ORIGINAL_STATUS)}")
    hosted = lic.get("hostedText")
    if hosted not in HOSTED_TEXT:
        report.err(where, f"license.hostedText must be one of {sorted(HOSTED_TEXT)}")
    elif hosted not in HOSTED_FOR_MODE.get(mode, set()):
        report.err(where, f"license.hostedText '{hosted}' does not match textMode '{mode}'")
    if hosted in ("public-domain-translation", "working-translation") and not is_str(lic.get("translator")):
        report.err(where, "license.translator is required for translations")
    if lic.get("scope") not in SCOPES:
        report.err(where, f"license.scope must be one of {sorted(SCOPES)}")
    if mode == "paraphrase" and lic.get("scope") != "paraphrase":
        report.err(where, "paraphrase papers must have license.scope 'paraphrase'")
    if mode != "paraphrase" and lic.get("scope") == "paraphrase":
        report.err(where, "license.scope 'paraphrase' only for textMode paraphrase")
    src = lic.get("source")
    if not isinstance(src, dict):
        report.err(where, "license.source must be an object")
    else:
        if not is_str(src.get("name")):
            report.err(where, "license.source.name is required")
        url = src.get("url")
        if not is_str(url) or not re.match(r"^https?://", url):
            report.err(where, "license.source.url must be an http(s) URL")
    for key in ("attribution", "notes"):
        if not is_str(lic.get(key)):
            report.err(where, f"license.{key} must be a non-empty string")
    # Copyright sanity (hard rules). Documented exceptions are handled in check_textmode_year.
    if year > cutoff:
        if lic.get("originalStatus") == "public-domain":
            report.warn(where, f"year {year} > cutoff {cutoff} but originalStatus is public-domain; double-check")
        if mode != "paraphrase":
            report.err(where, f"year {year} > PD cutoff {cutoff}: textMode must be 'paraphrase'")
    else:
        if lic.get("originalStatus") == "in-copyright":
            report.warn(where, "pre-cutoff paper marked in-copyright; is that right?")


def check_textmode_year(meta: dict, cutoff: int, where: str, report: Report) -> None:
    """textMode-vs-year copyright rule. A non-empty copyrightException demotes the
    post-cutoff non-paraphrase error to a warning (documented exception).
    """
    year = meta.get("year")
    mode = meta.get("textMode")
    if not isinstance(year, int) or mode not in TEXT_MODES:
        return
    exception = meta.get("copyrightException")
    has_exception = is_str(exception)

    if year > cutoff and mode != "paraphrase":
        msg = f"year {year} > PD cutoff {cutoff}: textMode must be 'paraphrase'"
        if has_exception:
            report.errors[:] = [e for e in report.errors if e != f"{where}: {msg}"]
            report.warn(where, f"{msg} (documented copyrightException: {exception})")
    elif year <= cutoff:
        language = meta.get("language")
        if mode == "paraphrase":
            if has_exception:
                report.warn(where, f"pre-cutoff paraphrase (copyrightException: {exception})")
            else:
                report.warn(
                    where,
                    f"year {year} ≤ PD cutoff {cutoff} but textMode is 'paraphrase'; "
                    "prefer hosted or working-translation, or set copyrightException",
                )
        if language == "en" and mode == "working-translation" and not has_exception:
            report.warn(
                where,
                "English original with working-translation; usually textMode should be 'hosted'",
            )


def validate_paper_file(meta: dict, path: Path, report: Report) -> int:
    where = str(path.relative_to(ROOT))
    doc = load_json(path, report)
    if doc is None:
        return 0
    if not isinstance(doc, dict):
        report.err(where, "top level must be an object")
        return 0
    pid = meta.get("id")
    if doc.get("id") != pid:
        report.err(where, f"id '{doc.get('id')}' does not match index id '{pid}'")
    if doc.get("title") != meta.get("title"):
        report.warn(where, "title differs from index title")
    for key in ("textMode", "status"):
        if doc.get(key) != meta.get(key):
            report.err(where, f"{key} '{doc.get(key)}' does not match index value '{meta.get(key)}'")
    status = meta.get("status")
    if status == "stub" and not is_str(doc.get("stubNote")):
        report.err(where, "stub papers need a stubNote")
    if status == "partial" and not is_str(doc.get("missing")):
        report.err(where, "partial papers need a 'missing' field describing what is not covered")
    for key in ("readerNote", "stubNote", "missing"):
        if key in doc and not isinstance(doc[key], str):
            report.err(where, f"{key} must be a string")
        elif isinstance(doc.get(key), str):
            check_math(doc[key], f"{where} {key}", report)

    sections = doc.get("sections")
    if not isinstance(sections, list):
        report.err(where, "sections must be an array")
        return 0

    section_ids: set[str] = set()
    block_ids: set[str] = set()
    block_count = 0
    annotated = 0
    for si, section in enumerate(sections):
        swhere = f"{where} sections[{si}]"
        if not isinstance(section, dict):
            report.err(swhere, "section must be an object")
            continue
        sid = section.get("id")
        if not is_str(sid) or not KEBAB.match(sid):
            report.err(swhere, f"section id '{sid}' must be kebab-case")
        elif sid in section_ids:
            report.err(swhere, f"duplicate section id '{sid}'")
        else:
            section_ids.add(sid)
        if not is_str(section.get("heading")):
            report.err(swhere, "heading is required")
        if "intro" in section:
            if not isinstance(section["intro"], str):
                report.err(swhere, "intro must be a string")
            else:
                check_math(section["intro"], f"{swhere} intro", report)
        blocks = section.get("blocks")
        if not isinstance(blocks, list) or not blocks:
            report.err(swhere, "blocks must be a non-empty array")
            continue
        for bi, block in enumerate(blocks):
            bwhere = f"{swhere}.blocks[{bi}]"
            if not isinstance(block, dict):
                report.err(bwhere, "block must be an object")
                continue
            block_count += 1
            bid = block.get("id")
            if not is_str(bid) or not KEBAB.match(bid):
                report.err(bwhere, f"block id '{bid}' must be kebab-case")
            elif bid in block_ids:
                report.err(bwhere, f"duplicate block id '{bid}'")
            else:
                block_ids.add(bid)
            if "label" in block and not isinstance(block["label"], str):
                report.err(bwhere, "label must be a string")
            left = block.get("left")
            if not isinstance(left, list) or not left:
                report.err(bwhere, "left must be a non-empty array of strings")
            else:
                if len(left) > 4:
                    report.warn(bwhere, f"left has {len(left)} paragraphs; consider splitting the block")
                for pi, para in enumerate(left):
                    if not is_str(para):
                        report.err(bwhere, f"left[{pi}] must be a non-empty string")
                    else:
                        check_math(para, f"{bwhere}.left[{pi}]", report)
            right = block.get("right")
            if not isinstance(right, list):
                report.err(bwhere, "right must be an array (may be empty)")
            else:
                if right:
                    annotated += 1
                for ai, ann in enumerate(right):
                    awhere = f"{bwhere}.right[{ai}]"
                    if not isinstance(ann, dict):
                        report.err(awhere, "annotation must be an object")
                        continue
                    if ann.get("type") not in ANNOTATION_TYPES:
                        report.err(awhere, f"type '{ann.get('type')}' must be one of {sorted(ANNOTATION_TYPES)}")
                    if not is_str(ann.get("body")):
                        report.err(awhere, "body must be a non-empty string")
                    else:
                        check_math(ann["body"], f"{awhere}.body", report)
                    if "title" in ann and not isinstance(ann["title"], str):
                        report.err(awhere, "title must be a string")
                    if "answer" in ann:
                        if ann.get("type") != "check":
                            report.err(awhere, "answer is only allowed on 'check' annotations")
                        elif not is_str(ann.get("answer")):
                            report.err(awhere, "answer must be a non-empty string")
                        else:
                            check_math(ann["answer"], f"{awhere}.answer", report)
                    extra = set(ann) - {"type", "title", "body", "answer"}
                    if extra:
                        report.warn(awhere, f"unexpected keys {sorted(extra)}")
            fig = block.get("figure")
            if fig is not None:
                if not isinstance(fig, dict):
                    report.err(bwhere, "figure must be an object")
                else:
                    src = fig.get("src")
                    if not is_str(src):
                        report.err(bwhere, "figure.src is required")
                    elif not (CONTENT / src).exists():
                        report.err(bwhere, f"figure file content/{src} does not exist")
                    if not is_str(fig.get("alt")):
                        report.err(bwhere, "figure.alt is required")
            extra = set(block) - {"id", "label", "left", "right", "figure"}
            if extra:
                report.warn(bwhere, f"unexpected keys {sorted(extra)}")

    # Cross-references [[block-id]] must resolve.
    text_blob = json.dumps(doc)
    for ref in set(re.findall(r"\[\[([a-z0-9-]+)\]\]", text_blob)):
        if ref not in block_ids:
            report.err(where, f"cross-reference [[{ref}]] does not match any block id")

    # Status consistency.
    if status in MIN_BLOCKS and block_count < MIN_BLOCKS[status]:
        report.err(where, f"status '{status}' requires at least {MIN_BLOCKS[status]} blocks, found {block_count}")
    if status == "stub" and block_count > MAX_STUB_BLOCKS:
        report.err(where, f"status 'stub' but {block_count} blocks; promote to partial/complete")
    if status == "complete" and block_count and annotated / block_count < 0.6:
        report.warn(where, f"only {annotated}/{block_count} blocks have annotations for a 'complete' paper")
    return block_count


NOTATION = CONTENT / "notation.json"


def validate_notation(report: Report) -> None:
    """content/notation.json: the units & notation guide (#/notation)."""
    if not NOTATION.exists():
        return
    doc = load_json(NOTATION, report)
    where = "notation.json"
    if not isinstance(doc, dict):
        report.err(where, "top level must be an object")
        return
    for key in ("title", "intro"):
        if not is_str(doc.get(key)):
            report.err(where, f"{key} must be a non-empty string")
        else:
            check_math(doc[key], f"{where} {key}", report)
    topics = doc.get("topics")
    if not isinstance(topics, list) or not topics:
        report.err(where, "topics must be a non-empty array")
        return
    seen = set()
    for i, t in enumerate(topics):
        twhere = f"{where} topics[{i}]"
        if not isinstance(t, dict):
            report.err(twhere, "topic must be an object")
            continue
        tid = t.get("id")
        if not is_str(tid) or not KEBAB.match(tid):
            report.err(twhere, "id must be kebab-case")
        elif tid in seen:
            report.err(twhere, f"duplicate id {tid}")
        seen.add(tid)
        for key in ("heading", "body"):
            if not is_str(t.get(key)):
                report.err(twhere, f"{key} must be a non-empty string")
            else:
                check_math(t[key], f"{twhere}.{key}", report)


def main(argv: list[str]) -> int:
    quiet = "--quiet" in argv
    report = Report()
    data = load_json(INDEX, report)
    if data is None:
        return finish(report, quiet)
    if not isinstance(data, dict):
        report.err("papers.json", "top level must be an object")
        return finish(report, quiet)

    coll = data.get("collection")
    cutoff = 1930
    if not isinstance(coll, dict):
        report.err("papers.json", "collection must be an object")
    else:
        for key in ("id", "title", "subtitle", "description"):
            if not is_str(coll.get(key)):
                report.err("papers.json collection", f"{key} is required")
        if isinstance(coll.get("pdCutoffYear"), int):
            cutoff = coll["pdCutoffYear"]
        else:
            report.err("papers.json collection", "pdCutoffYear must be an integer")

    papers = data.get("papers")
    if not isinstance(papers, list) or not papers:
        report.err("papers.json", "papers must be a non-empty array")
        return finish(report, quiet)

    ids: set[str] = set()
    metas: dict[str, dict] = {}
    for i, meta in enumerate(papers):
        where = f"papers.json papers[{i}]"
        if not isinstance(meta, dict):
            report.err(where, "paper must be an object")
            continue
        pid = meta.get("id")
        if not is_str(pid) or not KEBAB.match(pid):
            report.err(where, f"id '{pid}' must be kebab-case")
            continue
        where = f"papers.json [{pid}]"
        if pid in ids:
            report.err(where, "duplicate id")
            continue
        ids.add(pid)
        metas[pid] = meta
        for key in ("title", "originalTitle", "citation", "overview"):
            if not is_str(meta.get(key)):
                report.err(where, f"{key} is required")
        authors = meta.get("authors")
        if not isinstance(authors, list) or not authors or not all(is_str(a) for a in authors):
            report.err(where, "authors must be a non-empty array of strings")
        year = meta.get("year")
        if not isinstance(year, int) or not (1600 <= year <= 2100):
            report.err(where, "year must be an integer")
            year = 0
        if meta.get("language") not in LANGUAGES:
            report.err(where, f"language must be one of {sorted(LANGUAGES)}")
        if meta.get("tier") not in (1, 2, 3):
            report.err(where, "tier must be 1, 2, or 3")
        if meta.get("status") not in STATUSES:
            report.err(where, f"status must be one of {sorted(STATUSES)}")
        mode = meta.get("textMode")
        if mode not in TEXT_MODES:
            report.err(where, f"textMode must be one of {sorted(TEXT_MODES)}")
        if mode == "hosted" and meta.get("language") != "en" and (meta.get("license") or {}).get("hostedText") != "public-domain-translation":
            report.err(where, "hosted non-English paper must use a public-domain translation")
        prereqs = meta.get("prerequisites")
        if not isinstance(prereqs, list) or not all(is_str(p) for p in prereqs):
            report.err(where, "prerequisites must be an array of ids")
        if not isinstance(meta.get("estimatedMinutes"), int) or meta["estimatedMinutes"] <= 0:
            report.err(where, "estimatedMinutes must be a positive integer")
        if meta.get("difficulty") not in (1, 2, 3):
            report.err(where, "difficulty must be 1, 2, or 3")
        tags = meta.get("tags")
        if not isinstance(tags, list) or not all(is_str(t) for t in tags):
            report.err(where, "tags must be an array of strings")
        file = meta.get("file")
        if file != f"papers/{pid}.json":
            report.err(where, f"file must be 'papers/{pid}.json'")
        if is_str(meta.get("overview")):
            check_math(meta["overview"], f"{where} overview", report)
        if "blockCount" in meta and not isinstance(meta["blockCount"], int):
            report.err(where, "blockCount must be an integer when present")
        validate_license(meta.get("license"), mode, year if isinstance(year, int) else 0, cutoff, where, report)
        if "copyrightException" in meta and not is_str(meta.get("copyrightException"), nonempty=False):
            report.err(where, "copyrightException must be a string when present")
        check_textmode_year(meta, cutoff, where, report)

    # Prerequisites and paths must resolve.
    for pid, meta in metas.items():
        for p in meta.get("prerequisites") or []:
            if isinstance(p, str) and p not in ids:
                report.err(f"papers.json [{pid}]", f"prerequisite '{p}' is not a paper id")
            if p == pid:
                report.err(f"papers.json [{pid}]", "paper lists itself as a prerequisite")

    paths = data.get("paths")
    path_ids: set[str] = set()
    if not isinstance(paths, list):
        report.err("papers.json", "paths must be an array")
    else:
        for i, path in enumerate(paths):
            where = f"papers.json paths[{i}]"
            if not isinstance(path, dict):
                report.err(where, "path must be an object")
                continue
            path_id = path.get("id")
            if not is_str(path_id) or not KEBAB.match(path_id):
                report.err(where, f"id '{path_id}' must be kebab-case")
            elif path_id in path_ids:
                report.err(where, f"duplicate path id '{path_id}'")
            else:
                path_ids.add(path_id)
            for key in ("title", "subtitle", "intro"):
                if not is_str(path.get(key)):
                    report.err(where, f"{key} is required")
            if is_str(path.get("intro")):
                check_math(path["intro"], f"{where} intro", report)
            paper_ids = path.get("paperIds")
            if not isinstance(paper_ids, list) or not paper_ids:
                report.err(where, "paperIds must be a non-empty array")
                continue
            seen: set[str] = set()
            for ref in paper_ids:
                if not is_str(ref):
                    report.err(where, f"paperIds entry {ref!r} must be a string id")
                    continue
                if ref not in ids:
                    report.err(where, f"paperIds references unknown paper '{ref}'")
                if ref in seen:
                    report.err(where, f"paperIds repeats '{ref}'")
                seen.add(ref)

    # Paper files: every index entry must have a file; every file must be indexed.
    total_blocks = 0
    counts_by_status = {s: 0 for s in STATUSES}
    for pid, meta in metas.items():
        path = PAPERS_DIR / f"{pid}.json"
        if not path.exists():
            report.err(f"papers.json [{pid}]", f"paper file content/papers/{pid}.json does not exist")
            continue
        n = validate_paper_file(meta, path, report)
        total_blocks += n
        if isinstance(meta.get("blockCount"), int) and meta["blockCount"] != n:
            report.err(f"papers.json [{pid}]", f"blockCount {meta['blockCount']} != actual {n}")
        if meta.get("status") in counts_by_status:
            counts_by_status[meta["status"]] += 1
    if PAPERS_DIR.exists():
        for path in sorted(PAPERS_DIR.glob("*.json")):
            if path.stem not in ids:
                report.err(str(path.relative_to(ROOT)), "paper file is not listed in papers.json")

    validate_notation(report)

    if not report.errors:
        print(f"OK {INDEX.relative_to(ROOT)}")
        print(f"  papers: {len(metas)}  (complete {counts_by_status['complete']}, partial {counts_by_status['partial']}, stub {counts_by_status['stub']})")
        print(f"  paths: {len(path_ids)}")
        print(f"  blocks: {total_blocks}")
    return finish(report, quiet)


def finish(report: Report, quiet: bool) -> int:
    if report.warnings and not quiet:
        print(f"{len(report.warnings)} warning(s):")
        for w in report.warnings:
            print("  ~", w)
    if report.errors:
        print(f"FAIL: {len(report.errors)} error(s)", file=sys.stderr)
        for e in report.errors:
            print("  -", e, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
