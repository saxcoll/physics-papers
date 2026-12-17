# Content schema

The app reads **`content/papers.json`** (the index: papers, paths, collection metadata) and one **`content/papers/<id>.json`** file per paper (the side-by-side body). Everything is fetched with relative URLs (`./content/...`) so the site works under `/physics-papers/` on GitHub Pages.

`scripts/validate.py` enforces everything in this document. Run it before committing.

---

## `content/papers.json`

```text
{
  collection: { id, title, subtitle, description, pdCutoffYear },
  paths: [ Path, ... ],
  papers: [ PaperMeta, ... ]
}
```

### `collection`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | `physics-papers`. |
| `title`, `subtitle`, `description` | string | Shown on Home and About. |
| `pdCutoffYear` | number | Works published in this year or earlier are treated as US public domain (2026: `1930`). The validator uses it to sanity-check `textMode`. |

### `Path`

A curated reading order across papers (e.g. "Road to relativity").

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique kebab-case. |
| `title`, `subtitle` | string | |
| `intro` | string | Why the papers come in this order; 1–3 paragraphs. |
| `paperIds` | string[] | Existing paper ids, in reading order. No duplicates inside a path. Every id must resolve to a paper in `papers`; the validator fails on unknown refs. |

Current path ids include: `road-to-relativity`, `birth-of-the-quantum`, `the-nucleus`, `thermodynamics-and-statistical-mechanics`, `radiation-electrons-radioactivity`, `atomic-structure-and-spectra`, `general-relativity-and-cosmology`, `quantum-field-theory-origins`, `condensed-matter-low-temperature`.

### `PaperMeta`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique kebab-case: `author-year-shortslug`, e.g. `einstein-1905-electrodynamics`. Also the filename. |
| `title` | string | English title as displayed. |
| `originalTitle` | string | Title in the original language (same as `title` for English papers). |
| `authors` | string[] | Display names, in byline order. |
| `year` | number | Year of publication (for Planck 1900/1901 use the year of the version translated). |
| `citation` | string | Journal citation, e.g. `Annalen der Physik 17 (1905), 891–921`. |
| `language` | string | Original language: `en`, `de`, `fr`. |
| `tier` | number | 1, 2, or 3 (editorial priority; 1 = full treatment first). |
| `status` | string | `complete` \| `partial` \| `stub`. See **Status rules**. |
| `overview` | string | 1–3 paragraphs: what the paper argues and why it matters. Shown on the paper header and in cards. |
| `prerequisites` | string[] | Paper ids to read first. May be empty. |
| `estimatedMinutes` | number | Time to read left + right columns. |
| `difficulty` | number | 1 (accessible), 2 (intermediate), 3 (advanced). |
| `tags` | string[] | Short topical tags. |
| `textMode` | string | `hosted` \| `working-translation` \| `paraphrase`. See **Text modes**. |
| `copyrightException` | string \| omitted | Optional. Documents a deliberate departure from the year↔textMode rule. When set, the validator emits a **warning** instead of failing that check. |
| `file` | string | Always `papers/<id>.json`, relative to `content/`. |
| `license` | License | Required. What is hosted and where it came from. Displayed in the paper header. |

### `License`

| Field | Type | Notes |
| --- | --- | --- |
| `originalStatus` | string | `public-domain` \| `in-copyright` \| `unknown` — copyright status of the *original* paper in the US. |
| `hostedText` | string | What the left column actually is: `public-domain-original` (English original), `public-domain-translation` (a PD translation, e.g. Perrett–Jeffery 1923), `working-translation` (our own fresh translation of a PD original), `paraphrase` (our own summary of an in-copyright original). |
| `translator` | string \| omitted | For `public-domain-translation`: the translator(s) and year. For `working-translation`: `"Working translation (this project)"`. |
| `source` | object | `{ name, url, edition }` — where the hosted text (or, for paraphrase, the original) came from. `url` must be a legal page: Wikisource, Internet Archive, Gutenberg, publisher DOI. |
| `attribution` | string | One-line credit shown in the UI footer of the paper. |
| `notes` | string | Plain-English statement of exactly what is hosted and why it is legal, e.g. "Full text of the 1923 Methuen translation, US public domain (published before 1930)." Required. |
| `scope` | string | `full` \| `selected` \| `paraphrase` — how much of the paper the left column covers. |

---

## Text modes

| `textMode` | Left column contains | When to use |
| --- | --- | --- |
| `hosted` | Verbatim public-domain text (English original or a PD translation). | Original in English and published ≤ `pdCutoffYear`; or a PD translation exists (Perrett–Jeffery 1923). |
| `working-translation` | Our own English translation/paraphrase of the argument, paragraph by paragraph, from the PD original (German/French). Never copied from a modern copyrighted translation. | Original is PD but no PD English translation exists (Planck, Einstein photoelectric/Brownian, Heisenberg, Schrödinger, Born, de Broglie, Noether). |
| `paraphrase` | Our own close summary in our own words, clearly labelled; the reader is told to open the original alongside. | Original may still be in US copyright (published after `pdCutoffYear`; e.g. Chadwick 1932, EPR 1935, Meitner–Frisch 1939, Bohr–Wheeler 1939). |

### Copyright cutoff (1930)

As of 2026, US public domain covers works **published in or before 1930** (`pdCutoffYear: 1930`).

| Year | Language | Required `textMode` |
| --- | --- | --- |
| ≤ 1930 | English | `hosted` |
| ≤ 1930 | non-English | `working-translation` (project's own), unless a PD English translation is hosted |
| ≥ 1931 | any | `paraphrase` |

The UI labels the left column with the mode. `paraphrase` papers show a prominent notice with the link to the published source.

Rule of thumb: the validator **rejects** `textMode: "hosted"` / `working-translation` when `year > pdCutoffYear`, and rejects `license.hostedText` values that don't match `textMode`. If `copyrightException` is set on the paper, that year↔mode mismatch is a **warning** instead of a failure. Pre-cutoff `paraphrase` and English `working-translation` also warn unless an exception is documented.

---

## Status rules

| `status` | Requirement |
| --- | --- |
| `complete` | The paper file covers the whole paper (or the announced selection for `license.scope: "selected"`), with right-column annotations on every non-trivial block. At least 6 blocks. |
| `partial` | Some sections authored with annotations; others missing. At least 3 blocks. The file's `missing` field should say what is not yet covered. |
| `stub` | Metadata + overview + source link only. The paper file exists but has zero or very few blocks (≤ 2) and a `stubNote`. The UI shows the overview, license block, and a "read the original" link. |

---

## Paper files (`content/papers/<id>.json`)

```json
{
  "id": "einstein-1905-electrodynamics",
  "title": "On the Electrodynamics of Moving Bodies",
  "textMode": "hosted",
  "status": "complete",
  "readerNote": "Optional. Shown above the text. Use it for paraphrase papers: 'Open the original at … alongside this page.'",
  "stubNote": "Optional. Required when status is stub.",
  "missing": "Optional. Required when status is partial: what is not yet covered.",
  "sections": [
    {
      "id": "intro",
      "heading": "Introduction",
      "blocks": [
        {
          "id": "intro-1",
          "label": "¶1",
          "left": ["First paragraph of the original …", "Second paragraph …"],
          "right": [
            { "type": "context", "title": "What was known in 1905", "body": "…" },
            { "type": "notation", "body": "In modern notation, $\\mathbf{E}' = \\mathbf{E} + \\mathbf{v}\\times\\mathbf{B}$ …" }
          ],
          "figure": { "src": "figures/einstein-1905-fig1.svg", "alt": "…", "caption": "…" }
        }
      ]
    }
  ]
}
```

### Top level

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Matches the filename and the index entry. |
| `title` | string | Same as index. |
| `textMode`, `status` | string | Must equal the index values. |
| `readerNote` | string \| omitted | Displayed above the text (e.g. how the working translation was made; for paraphrase: open the original alongside). |
| `stubNote` | string \| omitted | Required when `status` is `stub`. |
| `missing` | string \| omitted | Required when `status` is `partial`. |
| `sections` | Section[] | May be empty for stubs. |

### `Section`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique in the file, kebab-case. |
| `heading` | string | Displayed as a full-width heading spanning both columns (use the paper's own section title where it has one, e.g. `§ 2. On the Relativity of Lengths and Times`). |
| `intro` | string \| omitted | Optional short editorial note for the section, spanning both columns. |
| `blocks` | Block[] | At least one block. |

### `Block`

One block = one row of the two-column grid. The left column of a block is one paragraph or a small logical group of paragraphs (an equation and the sentence that introduces it, for example). Keep blocks short enough that the right column stays roughly level with the left — split long paragraphs across blocks if necessary, but never split mid-sentence.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Unique in the file, kebab-case (`s1-3`). Used for bookmarks, notes, and highlights, so **never rename an id** once published. |
| `label` | string \| omitted | Locator shown in the gutter: `¶3`, `eq. (5)`, `p. 893`. |
| `left` | string[] | 1–4 paragraphs of source text (verbatim / working translation / paraphrase depending on `textMode`). Inline math `$…$` and display math `$$…$$` allowed. Never HTML. |
| `right` | Annotation[] | Zero or more annotation items. Purely transitional paragraphs may have `[]`. |
| `figure` | Figure \| omitted | Optional figure shown under the left text. |

### `Annotation`

| Field | Type | Notes |
| --- | --- | --- |
| `type` | string | One of the six kinds below. |
| `title` | string \| omitted | Short heading; defaults to the kind's label. |
| `body` | string | Markdown-lite (see below). |
| `answer` | string \| omitted | Only on `check` items: a worked answer, shown collapsed behind "Show answer". Markdown-lite. |

| `type` | Label in UI | Use |
| --- | --- | --- |
| `notation` | Modern notation | The same statement in today's notation and units. |
| `derivation` | Derivation | Fill in skipped steps; restate the argument cleanly. |
| `why` | Why this move | The argumentative role of the passage: what it sets up, what it rules out. |
| `context` | Context | What was known / assumed at the time; what this overturned; who else was working on it. |
| `forward` | What it became | Forward links: "this is the Lorentz factor", "this is the first appearance of $h$". |
| `check` | Check yourself | A limit case, dimensional check, or small exercise. |

Not every block needs every type. Typical complete blocks have 1–3 items. Be accurate; do not invent history; where the historical record is uncertain, say so.

### `notation.json`

`content/notation.json` feeds the *Units & notation* page (`#/notation`): `{ "title", "intro", "topics": [ { "id" (kebab-case), "heading", "body" } ] }`. Bodies are Markdown-lite. The validator checks the shape and the math.

### `Figure`

| Field | Type | Notes |
| --- | --- | --- |
| `src` | string | Relative to `content/`, e.g. `figures/<paper-id>-fig1.svg`. Only PD or self-made figures. |
| `alt` | string | Required. |
| `caption` | string \| omitted | |

---

## Markdown-lite (used in `left[]` and `right[].body`)

The renderer is deliberately small. Everything is HTML-escaped first; nothing in the JSON is trusted as HTML.

- Paragraph breaks: a blank line (`\n\n`).
- Emphasis: `*italic*`, `**bold**`.
- Inline code: `` `h` ``.
- Bulleted list: consecutive lines beginning with `- `.
- Inline math: `$ … $`. Display math: `$$ … $$` (put it on its own line or inside a paragraph; auto-render handles both).
- Links: `[text](https://…)` — `https://` and `http://` only.
- Cross-reference to a block in this paper: `[[block-id]]` renders as a link that scrolls to that block.

Math is passed to KaTeX untouched. Escape a literal dollar sign as `\$`. Inside JSON strings remember to double backslashes: `"$\\gamma = 1/\\sqrt{1-v^2/c^2}$"`.

Delimiters must balance inside every string: the validator counts `$$` pairs and single `$` pairs separately and fails on odd counts.

---

## Progress and annotations (localStorage; not part of the content)

`physicspapers.progress.v1`:

```json
{
  "lastPaperId": "einstein-1905-electrodynamics",
  "position": { "<paperId>": { "blockId": "s1-3", "updatedAt": "ISO" } },
  "understood": { "<paperId>": { "<blockId>": "ISO" } },
  "opened": { "<paperId>": "ISO" },
  "prefs": { "hideRight": false, "hideLeft": false }
}
```

`physicspapers.annotations.v1`:

```json
{
  "highlights": [ { "paperId": "…", "blockId": "…", "createdAt": "ISO" } ],
  "notes": [ { "paperId": "…", "blockId": "…", "text": "…", "updatedAt": "ISO" } ]
}
```

Progress is per browser. **Export notes** in the header downloads Markdown (all notes and highlights, grouped by paper, with the block label and the first line of the block's left text).

---

## Copyright checklist for a new paper

1. Is the original published ≤ `pdCutoffYear` (1930 as of 2026)? If not: `textMode: "paraphrase"`, host nothing verbatim, link the publisher.
2. Is the original in English? Then `textMode: "hosted"`, `hostedText: "public-domain-original"`, fetch from Wikisource / Internet Archive / Gutenberg and cite the URL.
3. Is there a PD English translation (published ≤ cutoff)? Then `hostedText: "public-domain-translation"` and name the translator. The 1923 Methuen *The Principle of Relativity* (Perrett & Jeffery) is the main case.
4. Otherwise write a **working translation** from the PD original. Never copy a modern copyrighted translation. Wikisource translations are usually CC BY-SA; prefer writing your own to avoid mixing licenses.
5. Fill `license` completely and honestly. The UI shows it.

---

## Incoming patches (`content/_incoming/`)

Collaborators may update catalog metadata without hand-editing `papers.json`:

1. Drop `content/_incoming/<id>.json` — a JSON object whose `id` matches an existing paper, plus any top-level fields to overwrite.
2. Nested objects (`license`, and any other object-valued fields) are **replaced wholesale**, not deep-merged.
3. Run `python3 scripts/merge_incoming.py` (supports `--dry-run`, `--index`, `--incoming`).
4. On success the script prints per-id changed fields, writes `papers.json`, and deletes applied patch files. Unknown ids or invalid JSON abort with **nothing** applied.

Do not run merge against a live `_incoming/` directory while other agents are still writing patches unless you are the coordinator.
