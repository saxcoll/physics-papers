# Physics Papers

A static, side-by-side annotated reader for landmark physics papers (roughly 1865–1945). The left column is the paper itself — public-domain English, a public-domain translation, or a working translation / paraphrase where that is what copyright allows. The right column stays level with each paragraph: modern notation, filled-in derivations, and commentary on what was assumed, what surprised contemporaries, and what the move later became.

No login. No server. No build step. Progress, notes, and highlights stay in this browser.

The catalog currently holds **92** papers across twelve curated paths (relativity, quantum, nucleus, thermodynamics, radiation/radioactivity, atomic structure, cosmology, QFT origins, low-temperature condensed matter, the expanding universe, stars and collapse, and what quantum mechanics means). Twelve papers carry figures drawn for the site from their own data or formulas (`content/figures/`).

## Run locally

From the repository root:

```bash
python3 -m http.server 8080
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). Serve over HTTP (not `file://`) so JSON and the service worker can load.

## GitHub Pages

Enable Pages from `main` / root. Relative URLs (`./assets/…`, `./content/…`) work under `/physics-papers/`. `.nojekyll` is present so GitHub does not run Jekyll.

## Layout

```
index.html                 app shell
sw.js                      service worker (offline)
assets/app.js              routing, reader, progress
assets/styles.css
assets/favicon.svg
assets/vendor/katex/       KaTeX for offline math
content/papers.json        index: papers, paths, licenses
content/papers/<id>.json   side-by-side body per paper
content/figures/           SVG figures drawn for the site (data or formulas from the papers)
content/notation.json      units & notation guide (#/notation)
content/_incoming/         optional patch files for catalog merges
content/schema.md          data model
scripts/validate.py        content validator
scripts/merge_incoming.py  apply _incoming patches into papers.json
```

localStorage keys: `physicspapers.progress.v1`, `physicspapers.annotations.v1`.

## Copyright policy

US public domain as of 2026 covers works **published in 1930 or earlier** (`collection.pdCutoffYear: 1930`).

| Publication year | Original language | `textMode` |
| --- | --- | --- |
| ≤ 1930 | English | `hosted` (verbatim PD original) |
| ≤ 1930 | German / French | `working-translation` (project's own), or `hosted` if a PD English translation exists (chiefly Perrett & Jeffery 1923) |
| ≥ 1931 | any | `paraphrase` (own words + link to the published source) |

- **Never** copy a modern copyrighted translation.
- Optional `copyrightException` on a paper documents a rare departure; the validator then warns instead of failing.
- Every paper page shows a **Source & license** block.

See `content/schema.md` and the in-app About page for field-level rules.

## Adding a paper

1. Add metadata to `content/papers.json` (id, license, textMode, status, …). Use kebab-case `author-year-keyword` ids.
2. Create `content/papers/<id>.json` with `sections` → `blocks` (`left` / `right`), or a stub (`status: "stub"`, empty `sections`, `stubNote`). Follow `content/schema.md`.
3. Run `python3 scripts/validate.py`.
4. Open the paper in the local server and check KaTeX rendering.

### Patch / merge workflow

Collaborators can land catalog-field updates without editing `papers.json` directly:

1. Write `content/_incoming/<id>.json` — a JSON object with `id` plus the top-level fields to overwrite (nested objects like `license` are replaced wholesale).
2. Run `python3 scripts/merge_incoming.py` (coordinator). Use `--dry-run` to preview. Flags: `--index`, `--incoming` for alternate paths.
3. The script shallow-merges into the matching `papers.json` entry, prints changed fields, and deletes applied patches. Unknown ids or invalid JSON abort with nothing applied.

## Validate

```bash
python3 scripts/validate.py
```

CI runs the same script on push/PR (`.github/workflows/validate.yml`).

## Keyboard (paper view)

| Key | Action |
| --- | --- |
| `j` / `k` | Next / previous block |
| `n` | Hide / show annotations |
| `m` | Hide / show original |
| `b` | Bookmark block |
| `u` | Toggle understood |
| `h` | Toggle highlight |
