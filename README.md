# Physics Papers

A static, side-by-side annotated reader for landmark physics papers (roughly 1865–1945). The left column is the paper itself — public-domain English, a public-domain translation, or a working translation / paraphrase where that is what copyright allows. The right column stays level with each paragraph: modern notation, filled-in derivations, and commentary on what was assumed, what surprised contemporaries, and what the move later became.

No login. No server. No build step. Progress, notes, and highlights stay in this browser.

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
content/schema.md          data model
scripts/validate.py        content validator
```

localStorage keys: `physicspapers.progress.v1`, `physicspapers.annotations.v1`.

## Copyright policy

- **Only US public-domain text is hosted verbatim.** Works published in 1930 or earlier are public domain in the US. Translations have their own copyright.
- **Public-domain translations** are preferred when they exist — chiefly Perrett & Jeffery, *The Principle of Relativity* (Methuen, 1923).
- **Working translations.** For pre-1930 German/French papers with no PD English translation, the left column is a fresh translation written for this project from the PD original, labelled as such. Modern copyrighted translations are never copied.
- **Paraphrase mode.** For papers published after 1930 (possibly still in US copyright), the left column is a close paraphrase in our own words with a link to the published source. Open the original alongside.
- Every paper page shows a **Source & license** block.

See `content/schema.md` and the in-app About page for field-level rules.

## Adding a paper

1. Add metadata to `content/papers.json` (id, license, textMode, status, …).
2. Create `content/papers/<id>.json` with `sections` → `blocks` (`left` / `right`). Follow `content/schema.md`.
3. Run `python3 scripts/validate.py`.
4. Open the paper in the local server and check KaTeX rendering.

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
