// Physics Papers — side-by-side annotated reader.
// Static, no build step. All URLs relative so it works under /physics-papers/ on GitHub Pages.

const PROGRESS_KEY = "physicspapers.progress.v1";
const ANNOTATION_KEY = "physicspapers.annotations.v1";
const THEME_KEY = "physicspapers.theme";
const INDEX_URL = "./content/papers.json";
const CONTENT_BASE = "./content/";

const ANNOTATION_KINDS = {
  notation: "Modern notation",
  derivation: "Derivation",
  why: "Why this move",
  context: "Context",
  forward: "What it became",
  check: "Check yourself",
};

const TEXT_MODE_LABEL = {
  hosted: "Hosted text",
  "working-translation": "Working translation",
  paraphrase: "Paraphrase",
};

const appEl = document.getElementById("app");
const progressRail = document.getElementById("progress-rail");
const progressFill = document.getElementById("progress-rail-fill");
const themeToggleEl = document.getElementById("theme-toggle");
const themeColorMeta = document.getElementById("meta-theme-color");
const navEls = {
  home: document.getElementById("nav-home"),
  papers: document.getElementById("nav-papers"),
  timeline: document.getElementById("nav-timeline"),
  about: document.getElementById("nav-about"),
};

const PATH_PALETTE = [
  { bg: "var(--accent-soft)", fg: "var(--accent)", solid: "var(--accent)" },
  { bg: "var(--violet-soft)", fg: "var(--violet)", solid: "var(--violet)" },
  { bg: "var(--teal-soft)", fg: "var(--teal)", solid: "var(--teal)" },
  { bg: "var(--amber-soft)", fg: "var(--amber)", solid: "var(--amber)" },
  { bg: "var(--rose-soft)", fg: "var(--rose)", solid: "var(--rose)" },
  { bg: "var(--green-soft)", fg: "var(--green)", solid: "var(--green)" },
];

let index = null; // parsed papers.json
let paperById = new Map();
let progress = loadProgress();
let annotations = loadAnnotations();
const paperCache = new Map();
let renderGen = 0;
let currentPaper = null; // { meta, doc, blocks: [{sectionId, block}] }
let noteTimers = new Map();
let positionTimer = null;

/* ---------------- theme ---------------- */

function getStoredTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === "dark" || value === "light") return value;
  } catch {
    /* ignore */
  }
  return null;
}

function effectiveTheme() {
  return getStoredTheme() || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function applyThemeAttribute(theme) {
  if (theme === "dark" || theme === "light") document.documentElement.setAttribute("data-theme", theme);
  else document.documentElement.removeAttribute("data-theme");
}

function syncThemeChrome() {
  const theme = effectiveTheme();
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  if (themeToggleEl) {
    themeToggleEl.setAttribute("aria-label", label);
    themeToggleEl.setAttribute("title", label);
  }
  if (themeColorMeta) themeColorMeta.setAttribute("content", theme === "dark" ? "#14171c" : "#f4f1ea");
}

function setTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
  applyThemeAttribute(theme);
  syncThemeChrome();
}

function initTheme() {
  applyThemeAttribute(getStoredTheme());
  syncThemeChrome();
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => {
    if (!getStoredTheme()) syncThemeChrome();
  };
  if (typeof mq.addEventListener === "function") mq.addEventListener("change", onChange);
  themeToggleEl?.addEventListener("click", (event) => {
    event.preventDefault();
    setTheme(effectiveTheme() === "dark" ? "light" : "dark");
  });
}

/* ---------------- storage ---------------- */

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function emptyProgress() {
  return { lastPaperId: null, position: {}, understood: {}, opened: {}, prefs: { hideRight: false, hideLeft: false } };
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw);
    const out = emptyProgress();
    if (typeof parsed.lastPaperId === "string") out.lastPaperId = parsed.lastPaperId;
    if (isObject(parsed.position)) out.position = parsed.position;
    if (isObject(parsed.understood)) out.understood = parsed.understood;
    if (isObject(parsed.opened)) out.opened = parsed.opened;
    if (isObject(parsed.prefs)) {
      out.prefs.hideRight = Boolean(parsed.prefs.hideRight);
      out.prefs.hideLeft = Boolean(parsed.prefs.hideLeft);
    }
    return out;
  } catch {
    return emptyProgress();
  }
}

function loadAnnotations() {
  try {
    const raw = localStorage.getItem(ANNOTATION_KEY);
    if (!raw) return { highlights: [], notes: [] };
    const parsed = JSON.parse(raw);
    const clean = (list, needText) => {
      if (!Array.isArray(list)) return [];
      const seen = new Set();
      const out = [];
      for (const item of list) {
        if (!isObject(item)) continue;
        const paperId = str(item.paperId);
        const blockId = str(item.blockId);
        if (!paperId || !blockId) continue;
        const key = `${paperId}::${blockId}`;
        if (seen.has(key)) continue;
        const entry = { paperId, blockId };
        if (needText) {
          const body = str(item.text);
          if (!body) continue;
          entry.text = body;
          entry.updatedAt = str(item.updatedAt, new Date().toISOString());
        } else {
          entry.createdAt = str(item.createdAt, new Date().toISOString());
        }
        seen.add(key);
        out.push(entry);
      }
      return out;
    };
    return { highlights: clean(parsed.highlights, false), notes: clean(parsed.notes, true) };
  } catch {
    return { highlights: [], notes: [] };
  }
}

let storageWarningEl = null;

function isQuotaError(err) {
  if (!err) return false;
  if (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED") return true;
  if (err.code === 22) return true;
  return /quota/i.test(String(err.message || ""));
}

function showStorageWarning() {
  if (storageWarningEl) {
    storageWarningEl.hidden = false;
    return;
  }
  storageWarningEl = document.createElement("aside");
  storageWarningEl.className = "banner banner-warn";
  storageWarningEl.setAttribute("role", "alert");
  storageWarningEl.innerHTML = `<p>Browser storage is full. Notes and progress may not save until you free space or export them.</p>
    <div class="banner-actions">
      <button type="button" class="btn btn-small" data-export="md">Export Markdown</button>
      <button type="button" class="btn btn-small btn-ghost banner-dismiss">Dismiss</button>
    </div>`;
  document.querySelector(".site-header")?.insertAdjacentElement("afterend", storageWarningEl);
  storageWarningEl.querySelector(".banner-dismiss")?.addEventListener("click", () => {
    storageWarningEl.hidden = true;
  });
}

function safeSetItem(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (isQuotaError(err)) showStorageWarning();
    return false;
  }
}

function saveProgress() {
  safeSetItem(PROGRESS_KEY, JSON.stringify(progress));
  updateProgressChrome();
}

function saveAnnotations() {
  safeSetItem(ANNOTATION_KEY, JSON.stringify(annotations));
}

/* ---------------- offline ---------------- */

let offlineNoticeEl = null;

function syncOfflineNotice() {
  const offline = navigator.onLine === false;
  if (!offline) {
    if (offlineNoticeEl) offlineNoticeEl.hidden = true;
    return;
  }
  if (!offlineNoticeEl) {
    offlineNoticeEl = document.createElement("aside");
    offlineNoticeEl.className = "banner banner-info";
    offlineNoticeEl.setAttribute("role", "status");
    offlineNoticeEl.innerHTML = `<p>You’re offline. Papers you have opened before are still available; new ones will load when you reconnect.</p>`;
    document.querySelector(".site-header")?.insertAdjacentElement("afterend", offlineNoticeEl);
  }
  offlineNoticeEl.hidden = false;
}

function initOffline() {
  syncOfflineNotice();
  window.addEventListener("online", syncOfflineNotice);
  window.addEventListener("offline", syncOfflineNotice);
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  const register = () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      /* offline is optional */
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

/* ---------------- helpers ---------------- */

function str(value, fallback = "") {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return fallback;
}

function listOf(value) {
  return Array.isArray(value) ? value : [];
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(url) {
  const value = str(url).trim();
  if (!/^https?:\/\//i.test(value)) return "";
  try {
    return new URL(value).href;
  } catch {
    return "";
  }
}

function minutesLabel(minutes) {
  const n = Number(minutes);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 60) return `${Math.round(n)} min`;
  const h = Math.floor(n / 60);
  const m = Math.round(n % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

function difficultyLabel(level) {
  return { 1: "Accessible", 2: "Intermediate", 3: "Advanced" }[Number(level)] || "";
}

function statusLabel(status) {
  return { complete: "Complete", partial: "Partial", stub: "Stub" }[status] || str(status);
}

function downloadFile(filename, mime, content) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------------- markdown-lite ---------------- */

// Escape HTML first, then protect math spans, then apply a tiny markdown, then restore math.
// KaTeX auto-render reads textContent, so escaped entities inside math are fine.
function renderMarkdownLite(source, opts = {}) {
  const raw = str(source);
  if (!raw.trim()) return "";
  const mathSpans = [];
  const protectedText = raw.replace(/\$\$[\s\S]+?\$\$|(?<!\\)\$(?!\s)[^$\n]*?(?<!\s)\$/g, (m) => {
    mathSpans.push(m);
    return `\u0000${mathSpans.length - 1}\u0000`;
  });
  const paragraphs = protectedText.split(/\n\s*\n/);
  const html = paragraphs
    .map((para) => {
      const lines = para.split("\n");
      const isList = lines.length > 0 && lines.every((line) => /^\s*-\s+/.test(line) || !line.trim());
      if (isList) {
        const items = lines
          .filter((line) => line.trim())
          .map((line) => `<li>${inlineMarkdown(line.replace(/^\s*-\s+/, ""), opts)}</li>`)
          .join("");
        return `<ul>${items}</ul>`;
      }
      const trimmed = para.trim();
      if (/^\u0000\d+\u0000$/.test(trimmed) && mathSpans[Number(trimmed.slice(1, -1))].startsWith("$$")) {
        return `<div class="math-block">${escapeHtml(mathSpans[Number(trimmed.slice(1, -1))])}</div>`;
      }
      return `<p>${inlineMarkdown(para, opts)}</p>`;
    })
    .join("");
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => `<span class="math">${escapeHtml(mathSpans[Number(i)])}</span>`);
}

function inlineMarkdown(text, opts) {
  let out = escapeHtml(text);
  // links [text](https://…)
  out = out.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, label, url) => {
    const href = safeUrl(url.replace(/&amp;/g, "&"));
    return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${label}</a>` : label;
  });
  // block cross-references [[block-id]]
  out = out.replace(/\[\[([a-z0-9-]+)\]\]/gi, (_, id) => {
    if (opts.paperId) {
      return `<a class="xref" href="#/paper/${encodeURIComponent(opts.paperId)}/${encodeURIComponent(id)}" data-xref="${escapeHtml(id)}">${escapeHtml(id)}</a>`;
    }
    return escapeHtml(id);
  });
  out = out.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, "$1<em>$2</em>");
  out = out.replace(/\\\$/g, "$");
  return out.replace(/\n/g, "<br />");
}

function renderMath(root) {
  if (!root || typeof window.renderMathInElement !== "function") return;
  try {
    window.renderMathInElement(root, {
      delimiters: [
        { left: "$$", right: "$$", display: true },
        { left: "$", right: "$", display: false },
      ],
      throwOnError: false,
      errorColor: "#b3261e",
      ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option"],
      ignoredClasses: ["no-math"],
    });
  } catch {
    /* leave source visible */
  }
}

/* ---------------- data ---------------- */

async function loadIndex() {
  const response = await fetch(INDEX_URL, { cache: "no-cache" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  index = {
    collection: isObject(data.collection) ? data.collection : {},
    paths: listOf(data.paths).filter((p) => isObject(p) && str(p.id)),
    papers: listOf(data.papers).filter((p) => isObject(p) && str(p.id)),
  };
  paperById = new Map(index.papers.map((p) => [p.id, p]));
}

async function loadPaperDoc(meta) {
  if (paperCache.has(meta.id)) return paperCache.get(meta.id);
  const file = str(meta.file, `papers/${meta.id}.json`);
  const response = await fetch(CONTENT_BASE + file);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const doc = await response.json();
  paperCache.set(meta.id, doc);
  return doc;
}

function flattenBlocks(doc) {
  const out = [];
  for (const section of listOf(doc.sections)) {
    if (!isObject(section)) continue;
    for (const block of listOf(section.blocks)) {
      if (!isObject(block) || !str(block.id)) continue;
      out.push({ sectionId: str(section.id), block });
    }
  }
  return out;
}

/* ---------------- progress model ---------------- */

function blockCountFor(meta) {
  const doc = paperCache.get(meta.id);
  if (doc) return flattenBlocks(doc).length;
  return Number(meta.blockCount) || 0;
}

function understoodMap(paperId) {
  const map = progress.understood[paperId];
  return isObject(map) ? map : {};
}

function understoodCount(paperId) {
  return Object.keys(understoodMap(paperId)).length;
}

function isUnderstood(paperId, blockId) {
  return Boolean(understoodMap(paperId)[blockId]);
}

function setUnderstood(paperId, blockId, value) {
  if (!isObject(progress.understood[paperId])) progress.understood[paperId] = {};
  if (value) progress.understood[paperId][blockId] = new Date().toISOString();
  else delete progress.understood[paperId][blockId];
  saveProgress();
}

function positionFor(paperId) {
  const pos = progress.position[paperId];
  return isObject(pos) && str(pos.blockId) ? pos : null;
}

function setPosition(paperId, blockId) {
  progress.position[paperId] = { blockId, updatedAt: new Date().toISOString() };
  progress.lastPaperId = paperId;
  saveProgress();
}

function markOpened(paperId) {
  progress.opened[paperId] = new Date().toISOString();
  progress.lastPaperId = paperId;
  saveProgress();
}

function paperPercent(meta) {
  const total = blockCountFor(meta);
  if (!total) return 0;
  return Math.min(100, Math.round((understoodCount(meta.id) / total) * 100));
}

function overallPercent() {
  if (!index) return 0;
  let total = 0;
  let done = 0;
  for (const meta of index.papers) {
    const n = blockCountFor(meta);
    if (!n) continue;
    total += n;
    done += Math.min(n, understoodCount(meta.id));
  }
  if (total) return Math.round((done / total) * 100);
  const n = index.papers.length;
  if (!n) return 0;
  const started = index.papers.filter((m) => progress.opened[m.id] || understoodCount(m.id) > 0).length;
  return Math.round((started / n) * 100);
}

function highlightFor(paperId, blockId) {
  return annotations.highlights.find((h) => h.paperId === paperId && h.blockId === blockId) || null;
}

function noteFor(paperId, blockId) {
  return annotations.notes.find((n) => n.paperId === paperId && n.blockId === blockId) || null;
}

function toggleHighlight(paperId, blockId) {
  const existing = highlightFor(paperId, blockId);
  if (existing) annotations.highlights = annotations.highlights.filter((h) => h !== existing);
  else annotations.highlights.push({ paperId, blockId, createdAt: new Date().toISOString() });
  saveAnnotations();
  return !existing;
}

function upsertNote(paperId, blockId, textValue) {
  const body = str(textValue).trim();
  const existing = noteFor(paperId, blockId);
  if (!body) {
    if (existing) annotations.notes = annotations.notes.filter((n) => n !== existing);
  } else if (existing) {
    existing.text = body;
    existing.updatedAt = new Date().toISOString();
  } else {
    annotations.notes.push({ paperId, blockId, text: body, updatedAt: new Date().toISOString() });
  }
  saveAnnotations();
}

/* ---------------- export ---------------- */

function firstLine(block) {
  const first = str(listOf(block?.left)[0]);
  const flat = first.replace(/\s+/g, " ").trim();
  return flat.length > 140 ? `${flat.slice(0, 137)}…` : flat;
}

async function exportPayload() {
  const paperIds = new Set([
    ...annotations.notes.map((n) => n.paperId),
    ...annotations.highlights.map((h) => h.paperId),
    ...Object.keys(progress.understood).filter((id) => understoodCount(id) > 0),
  ]);
  const papers = [];
  for (const id of paperIds) {
    const meta = paperById.get(id);
    if (!meta) continue;
    let blocks = [];
    try {
      blocks = flattenBlocks(await loadPaperDoc(meta));
    } catch {
      /* offline; export without quotes */
    }
    const byId = new Map(blocks.map((b) => [b.block.id, b.block]));
    papers.push({
      id,
      title: str(meta.title),
      authors: listOf(meta.authors),
      year: meta.year,
      understood: Object.keys(understoodMap(id)).length,
      totalBlocks: blocks.length,
      highlights: annotations.highlights
        .filter((h) => h.paperId === id)
        .map((h) => ({ blockId: h.blockId, label: str(byId.get(h.blockId)?.label), quote: firstLine(byId.get(h.blockId)), createdAt: h.createdAt })),
      notes: annotations.notes
        .filter((n) => n.paperId === id)
        .map((n) => ({ blockId: n.blockId, label: str(byId.get(n.blockId)?.label), quote: firstLine(byId.get(n.blockId)), text: n.text, updatedAt: n.updatedAt })),
    });
  }
  return { exportedAt: new Date().toISOString(), app: "physics-papers", papers };
}

async function exportMarkdown() {
  const payload = await exportPayload();
  const lines = [`# Physics Papers — notes`, "", `Exported ${payload.exportedAt}.`, ""];
  for (const paper of payload.papers) {
    lines.push(`## ${paper.title} (${paper.authors.join(", ")}, ${paper.year})`, "");
    if (paper.totalBlocks) lines.push(`Understood ${paper.understood} of ${paper.totalBlocks} blocks.`, "");
    if (paper.highlights.length) {
      lines.push("### Highlights", "");
      for (const h of paper.highlights) lines.push(`- **${h.label || h.blockId}** — ${h.quote || "(text unavailable offline)"}`);
      lines.push("");
    }
    if (paper.notes.length) {
      lines.push("### Notes", "");
      for (const n of paper.notes) {
        lines.push(`**${n.label || n.blockId}** — ${n.quote || ""}`, "", n.text.split("\n").map((l) => `> ${l}`).join("\n"), "");
      }
    }
  }
  if (!payload.papers.length) lines.push("_No notes, highlights, or understood blocks yet._");
  downloadFile("physics-papers-notes.md", "text/markdown", lines.join("\n"));
}

async function runExport(kind) {
  if (kind === "json") {
    downloadFile("physics-papers-notes.json", "application/json", JSON.stringify(await exportPayload(), null, 2));
  } else {
    await exportMarkdown();
  }
  document.getElementById("export-menu")?.removeAttribute("open");
}

/* ---------------- routing ---------------- */

function decodePart(p) {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

function parseQuery(queryPart) {
  const params = new URLSearchParams(queryPart || "");
  const get = (key) => {
    const v = params.get(key);
    return v == null ? "" : v.trim();
  };
  return {
    q: get("q"),
    decade: get("decade"),
    path: get("path"),
    tag: get("tag"),
    status: get("status"),
    mode: get("mode"),
    difficulty: get("difficulty"),
    sort: get("sort") || "year",
  };
}

function catalogQueryString(filters) {
  const params = new URLSearchParams();
  const f = filters || {};
  if (f.q) params.set("q", f.q);
  if (f.decade) params.set("decade", f.decade);
  if (f.path) params.set("path", f.path);
  if (f.tag) params.set("tag", f.tag);
  if (f.status) params.set("status", f.status);
  if (f.mode) params.set("mode", f.mode);
  if (f.difficulty) params.set("difficulty", f.difficulty);
  if (f.sort && f.sort !== "year") params.set("sort", f.sort);
  const s = params.toString();
  return s ? `?${s}` : "";
}

function papersHref(filters) {
  return `#/papers${catalogQueryString(filters)}`;
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, "") || "/";
  const qIndex = raw.indexOf("?");
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : "";
  const parts = pathPart.split("/").filter(Boolean).map(decodePart);
  if (parts.length === 0) return { name: "home" };
  if (parts[0] === "papers") return { name: "papers", filters: parseQuery(queryPart) };
  if (parts[0] === "timeline") return { name: "timeline" };
  if (parts[0] === "about") return { name: "about" };
  if (parts[0] === "notation") return { name: "notation" };
  if (parts[0] === "path" && parts[1]) return { name: "path", id: parts[1] };
  if (parts[0] === "paper" && parts[1]) return { name: "paper", id: parts[1], blockId: parts[2] || null };
  return { name: "home" };
}

function setNav(name) {
  for (const [key, el] of Object.entries(navEls)) {
    if (!el) continue;
    const active = key === name || (key === "papers" && (name === "paper" || name === "path")) || (key === "about" && name === "notation");
    if (active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  }
}

function pathColor(pathId) {
  const paths = index?.paths || [];
  const i = Math.max(0, paths.findIndex((p) => p.id === pathId));
  return PATH_PALETTE[i % PATH_PALETTE.length];
}

function pathsForPaper(paperId) {
  if (!index) return [];
  return index.paths.filter((p) => listOf(p.paperIds).includes(paperId));
}

function decadeOf(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return null;
  return Math.floor(y / 10) * 10;
}

function paperSearchBlob(meta) {
  return [
    str(meta.title),
    str(meta.originalTitle),
    listOf(meta.authors).join(" "),
    listOf(meta.tags).join(" "),
    str(meta.overview),
  ]
    .join(" ")
    .toLowerCase();
}

function filterCatalog(filters) {
  const f = filters || {};
  const q = str(f.q).toLowerCase().trim();
  let list = index.papers.slice();
  if (q) list = list.filter((m) => paperSearchBlob(m).includes(q));
  if (f.decade) {
    const d = Number(f.decade);
    list = list.filter((m) => decadeOf(m.year) === d);
  }
  if (f.path) {
    const path = index.paths.find((p) => p.id === f.path);
    const ids = new Set(listOf(path?.paperIds));
    list = list.filter((m) => ids.has(m.id));
  }
  if (f.tag) list = list.filter((m) => listOf(m.tags).includes(f.tag));
  if (f.status) list = list.filter((m) => str(m.status) === f.status);
  if (f.mode) list = list.filter((m) => str(m.textMode) === f.mode);
  if (f.difficulty) list = list.filter((m) => String(m.difficulty) === String(f.difficulty));
  if (f.sort === "title") {
    list.sort((a, b) => str(a.title).localeCompare(str(b.title)) || Number(a.year) - Number(b.year));
  } else {
    list.sort((a, b) => Number(a.year) - Number(b.year) || str(a.title).localeCompare(str(b.title)));
  }
  return list;
}

function catalogOption(value, label, selected) {
  return `<option value="${escapeHtml(value)}"${selected ? " selected" : ""}>${escapeHtml(label)}</option>`;
}

function updateProgressChrome() {
  const pct = overallPercent();
  if (progressRail) progressRail.setAttribute("aria-valuenow", String(pct));
  if (progressFill) progressFill.style.width = `${pct}%`;
}

/* ---------------- shared partials ---------------- */

function paperHref(meta, blockId) {
  return `#/paper/${encodeURIComponent(meta.id)}${blockId ? `/${encodeURIComponent(blockId)}` : ""}`;
}

function statusBadge(meta) {
  const status = str(meta.status, "stub");
  return `<span class="badge badge-status badge-${escapeHtml(status)}">${escapeHtml(statusLabel(status))}</span>`;
}

function modeBadge(meta) {
  const mode = str(meta.textMode, "hosted");
  return `<span class="badge badge-mode badge-${escapeHtml(mode)}">${escapeHtml(TEXT_MODE_LABEL[mode] || mode)}</span>`;
}

function paperCardHtml(meta, opts = {}) {
  const pct = paperPercent(meta);
  const pos = positionFor(meta.id);
  const bits = [
    `${escapeHtml(listOf(meta.authors).join(", "))}, ${escapeHtml(str(meta.year))}`,
    minutesLabel(meta.estimatedMinutes),
    difficultyLabel(meta.difficulty),
  ].filter(Boolean);
  const stepLabel = opts.step ? `<span class="card-step">${opts.step}</span>` : "";
  return `<article class="card paper-card${meta.status === "stub" ? " card-stub" : ""}">
    <div class="card-head">
      ${stepLabel}
      <div class="card-badges">${statusBadge(meta)} ${modeBadge(meta)}</div>
    </div>
    <h3 class="card-title"><a href="${paperHref(meta, pos?.blockId)}" data-nav>${escapeHtml(str(meta.title))}</a></h3>
    <p class="card-meta">${bits.join(" · ")}</p>
    ${opts.overview === false ? "" : `<p class="card-overview">${escapeHtml(firstSentence(meta.overview))}</p>`}
    ${str(meta.status) !== "stub" && hasStartedPaper(meta.id) && pct > 0 ? `<div class="card-foot">
      <div class="mini-bar" role="progressbar" aria-label="Blocks understood" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      <span class="card-pct">${pct}%</span>
    </div>` : ""}
  </article>`;
}

function firstSentence(textValue) {
  const flat = str(textValue).replace(/\s+/g, " ").trim();
  const m = flat.match(/^.*?[.!?](\s|$)/);
  const s = m ? m[0].trim() : flat;
  if (s.length <= 220) return s;
  let cut = s.slice(0, 217);
  // Never leave a $…$ span open: renderMath would show the raw TeX.
  const dollars = cut.match(/(?<!\\)\$/g) || [];
  if (dollars.length % 2) cut = cut.slice(0, cut.lastIndexOf("$")).trimEnd();
  return `${cut}…`;
}

function paperNavLabel(meta) {
  if (!meta) return "";
  const surname = listOf(meta.authors).map((a) => str(a).split(" ").pop()).join("&");
  const tip = str(meta.title).replace(/^On (the )?/i, "").split(/[,:]/)[0].trim();
  const short = tip.length > 28 ? `${tip.slice(0, 26)}…` : tip;
  return `${surname} ${str(meta.year)} · ${short}`;
}

function shortName(meta) {
  if (!meta) return "";
  const surnames = listOf(meta.authors)
    .map((a) => str(a).split(" ").pop())
    .join(" & ");
  return `${surnames} ${str(meta.year)}`;
}

/* ---------------- views ---------------- */

function continueCardHtml() {
  const lastId = progress.lastPaperId;
  const meta = lastId ? paperById.get(lastId) : null;
  if (!meta) return "";
  const pos = positionFor(meta.id);
  const pct = paperPercent(meta);
  return `<section class="continue-box">
    <p class="eyebrow">Continue reading</p>
    <h2><a href="${paperHref(meta, pos?.blockId)}" data-nav>${escapeHtml(str(meta.title))}</a></h2>
    <p>${escapeHtml(listOf(meta.authors).join(", "))}, ${escapeHtml(str(meta.year))}${pos ? ` · at <code>${escapeHtml(pos.blockId)}</code>` : ""} · ${pct}%</p>
    <a class="btn" href="${paperHref(meta, pos?.blockId)}" data-nav>Resume</a>
  </section>`;
}

function startHereHtml() {
  if (progress.lastPaperId && paperById.has(progress.lastPaperId)) return "";
  // Prefer first complete paper on the first path; fall back to first path paper or first complete.
  let pick = null;
  for (const path of index.paths) {
    for (const id of listOf(path.paperIds)) {
      const m = paperById.get(id);
      if (m && m.status === "complete") {
        pick = m;
        break;
      }
    }
    if (pick) break;
  }
  if (!pick) {
    for (const path of index.paths) {
      for (const id of listOf(path.paperIds)) {
        if (paperById.has(id)) {
          pick = paperById.get(id);
          break;
        }
      }
      if (pick) break;
    }
  }
  if (!pick) pick = index.papers.find((p) => p.status === "complete") || index.papers[0];
  if (!pick) return "";
  return `<section class="continue-box start-here-box">
    <p class="eyebrow">Start here</p>
    <h2><a href="${paperHref(pick)}" data-nav>${escapeHtml(str(pick.title))}</a></h2>
    <p>${escapeHtml(listOf(pick.authors).join(", "))}, ${escapeHtml(str(pick.year))} · ${escapeHtml(minutesLabel(pick.estimatedMinutes) || difficultyLabel(pick.difficulty))}</p>
    <a class="btn" href="${paperHref(pick)}" data-nav>Begin reading</a>
  </section>`;
}

function compendiumCountsHtml() {
  const counts = { complete: 0, partial: 0, stub: 0 };
  for (const p of index.papers) {
    const s = str(p.status, "stub");
    if (s in counts) counts[s] += 1;
    else counts.stub += 1;
  }
  return `<div class="stat-row compendium-counts">
    <div class="stat"><span class="stat-num">${index.papers.length}</span><span class="stat-label">in catalog</span></div>
    <div class="stat"><span class="stat-num">${counts.complete}</span><span class="stat-label">complete</span></div>
    <div class="stat"><span class="stat-num">${counts.partial}</span><span class="stat-label">partial</span></div>
    <div class="stat"><span class="stat-num">${counts.stub}</span><span class="stat-label">stub</span></div>
  </div>`;
}

function pathProgressStats(path) {
  const ids = listOf(path.paperIds).filter((id) => paperById.has(id));
  let total = 0;
  let done = 0;
  let known = false;
  for (const id of ids) {
    const meta = paperById.get(id);
    const n = blockCountFor(meta);
    if (n) {
      known = true;
      total += n;
      done += Math.min(n, understoodCount(id));
    }
  }
  if (known && total) return { pct: Math.round((done / total) * 100), label: `${done}/${total} blocks`, papers: ids.length, started: ids.filter((id) => progress.opened[id] || understoodCount(id)).length };
  const started = ids.filter((id) => progress.opened[id] || understoodCount(id)).length;
  const pct = ids.length ? Math.round((started / ids.length) * 100) : 0;
  return { pct, label: `${started}/${ids.length} started`, papers: ids.length, started };
}

function pathCardHtml(path) {
  const ids = listOf(path.paperIds).filter((id) => paperById.has(id));
  const stats = pathProgressStats(path);
  const color = pathColor(path.id);
  const preview = ids
    .slice(0, 6)
    .map((id) => `<li>${escapeHtml(shortName(paperById.get(id)))}</li>`)
    .join("");
  return `<article class="card path-card" style="border-top: 3px solid ${color.solid}">
    <p class="eyebrow">Reading path · ${ids.length} papers</p>
    <h3 class="card-title"><a href="#/path/${encodeURIComponent(path.id)}" data-nav>${escapeHtml(str(path.title))}</a></h3>
    <p class="card-sub">${escapeHtml(str(path.subtitle))}</p>
    <ol class="path-preview">${preview}${ids.length > 6 ? `<li>…</li>` : ""}</ol>
    <div class="card-foot">
      <div class="mini-bar" role="progressbar" aria-label="Path progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.pct}"><span style="width:${stats.pct}%"></span></div>
      <span class="card-pct" title="${escapeHtml(stats.label)}">${stats.pct}%</span>
    </div>
  </article>`;
}

function renderHome() {
  const c = index.collection;
  appEl.innerHTML = `
    <section class="hero">
      <p class="eyebrow">${escapeHtml(str(c.subtitle, "1865–1945"))}</p>
      <h1>${escapeHtml(str(c.title, "Physics Papers"))}</h1>
      <p class="lede">${escapeHtml(str(c.description))}</p>
      ${compendiumCountsHtml()}
    </section>
    ${continueCardHtml()}
    ${startHereHtml()}
    <section class="section">
      <div class="section-head">
        <h2 class="section-title">Reading paths</h2>
        <a class="section-link" href="#/papers" data-nav>Browse all papers</a>
      </div>
      <div class="card-grid">${index.paths.map(pathCardHtml).join("")}</div>
    </section>
    <section class="section">
      <h2 class="section-title">How to read</h2>
      <div class="prose">
        <p>Left column: the paper (hosted public-domain text, a working translation, or a paraphrase). Right column: modern notation, filled-in steps, and commentary. Press <kbd>n</kbd> to hide annotations; <kbd>j</kbd>/<kbd>k</kbd> move between blocks; <kbd>b</kbd> bookmarks.</p>
      </div>
    </section>`;
}

function renderPapers() {
  const filters = parseRoute().filters || parseQuery("");
  const results = filterCatalog(filters);
  const decades = [...new Set(index.papers.map((m) => decadeOf(m.year)).filter((d) => d != null))].sort((a, b) => a - b);
  const tags = [...new Set(index.papers.flatMap((m) => listOf(m.tags).map(str).filter(Boolean)))].sort((a, b) => a.localeCompare(b));
  const activeCount = ["q", "decade", "path", "tag", "status", "mode", "difficulty"].filter((k) => filters[k]).length;

  const rows = results.map(catalogRowHtml).join("");

  appEl.innerHTML = `
    <section class="page-head">
      <h1>Papers</h1>
      <p class="lede">Search and filter the full catalog. Results use the index only — paper files load when you open one.</p>
    </section>
    <form class="catalog-filters" id="catalog-filters" role="search">
      <div class="catalog-search-row">
        <label class="sr-only" for="catalog-q">Search papers</label>
        <input type="search" id="catalog-q" name="q" value="${escapeHtml(filters.q)}" placeholder="Search title, authors, tags, overview…" autocomplete="off" />
        <button type="submit" class="btn btn-small">Search</button>
        ${activeCount || filters.q ? `<a class="btn btn-small btn-ghost" href="#/papers" data-nav>Clear</a>` : ""}
      </div>
      <div class="catalog-filter-row">
        <label>Decade
          <select name="decade" id="catalog-decade">
            ${catalogOption("", "Any", !filters.decade)}
            ${decades.map((d) => catalogOption(String(d), `${d}s`, String(filters.decade) === String(d))).join("")}
          </select>
        </label>
        <label>Path
          <select name="path" id="catalog-path">
            ${catalogOption("", "Any", !filters.path)}
            ${index.paths.map((p) => catalogOption(p.id, str(p.title), filters.path === p.id)).join("")}
          </select>
        </label>
        <label>Tag
          <select name="tag" id="catalog-tag">
            ${catalogOption("", "Any", !filters.tag)}
            ${tags.map((t) => catalogOption(t, t, filters.tag === t)).join("")}
          </select>
        </label>
        <label>Status
          <select name="status" id="catalog-status">
            ${catalogOption("", "Any", !filters.status)}
            ${["complete", "partial", "stub"].map((s) => catalogOption(s, statusLabel(s), filters.status === s)).join("")}
          </select>
        </label>
        <label>Text mode
          <select name="mode" id="catalog-mode">
            ${catalogOption("", "Any", !filters.mode)}
            ${["hosted", "working-translation", "paraphrase"].map((m) => catalogOption(m, TEXT_MODE_LABEL[m] || m, filters.mode === m)).join("")}
          </select>
        </label>
        <label>Difficulty
          <select name="difficulty" id="catalog-difficulty">
            ${catalogOption("", "Any", !filters.difficulty)}
            ${[1, 2, 3].map((d) => catalogOption(String(d), difficultyLabel(d), String(filters.difficulty) === String(d))).join("")}
          </select>
        </label>
        <label>Sort
          <select name="sort" id="catalog-sort">
            ${catalogOption("year", "Year", filters.sort !== "title")}
            ${catalogOption("title", "Title", filters.sort === "title")}
          </select>
        </label>
      </div>
      <p class="catalog-count" id="catalog-count" aria-live="polite">${results.length} of ${index.papers.length} paper${index.papers.length === 1 ? "" : "s"}</p>
    </form>
    <div class="catalog-list" id="catalog-list">
      ${rows || `<p class="empty-state">No papers match these filters.</p>`}
    </div>`;

  wireCatalogFilters();
}

function readCatalogFiltersFromForm(form) {
  const data = new FormData(form);
  return {
    q: str(data.get("q")).trim(),
    decade: str(data.get("decade")),
    path: str(data.get("path")),
    tag: str(data.get("tag")),
    status: str(data.get("status")),
    mode: str(data.get("mode")),
    difficulty: str(data.get("difficulty")),
    sort: str(data.get("sort"), "year") || "year",
  };
}

function setCatalogHash(filters, replace) {
  const href = papersHref(filters);
  const next = href.startsWith("#") ? href : `#${href}`;
  if (replace) {
    if (location.hash !== next) history.replaceState(null, "", next);
  } else if (location.hash !== next) {
    location.hash = next.slice(1);
  }
}


function hasStartedPaper(paperId) {
  return Boolean(progress.opened[paperId] || understoodCount(paperId) > 0 || positionFor(paperId));
}

function progressRingHtml(pct, opts = {}) {
  const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const label = str(opts.label, "Reading progress");
  return `<div class="progress-ring" style="--p:${p}" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><span class="progress-ring-value">${p}%</span></div>`;
}

function catalogRowHtml(meta) {
  const pos = positionFor(meta.id);
  const pct = paperPercent(meta);
  const status = str(meta.status, "stub");
  const bits = [
    `${escapeHtml(listOf(meta.authors).join(", "))}, ${escapeHtml(str(meta.year))}`,
    minutesLabel(meta.estimatedMinutes),
    difficultyLabel(meta.difficulty),
  ].filter(Boolean);
  const pathMarks = pathsForPaper(meta.id)
    .map((p) => {
      const c = pathColor(p.id);
      return `<span class="path-chip" style="--chip-bg:${c.bg};--chip-fg:${c.fg}" title="${escapeHtml(str(p.title))}">${escapeHtml(str(p.title))}</span>`;
    })
    .join("");
  return `<article class="catalog-row catalog-${escapeHtml(status)}">
    <div class="catalog-main">
      <div class="catalog-badges">${statusBadge(meta)} ${modeBadge(meta)}</div>
      <h3 class="catalog-title"><a href="${paperHref(meta, pos?.blockId)}" data-nav>${escapeHtml(str(meta.title))}</a></h3>
      ${str(meta.originalTitle) && meta.originalTitle !== meta.title ? `<p class="catalog-original" lang="${escapeHtml(str(meta.language, ""))}">${escapeHtml(str(meta.originalTitle))}</p>` : ""}
      <p class="catalog-meta">${bits.join(" · ")}</p>
      <p class="catalog-overview">${escapeHtml(firstSentence(meta.overview))}</p>
      <div class="catalog-paths">${pathMarks}</div>
    </div>
    ${status !== "stub" && hasStartedPaper(meta.id) && pct > 0 ? `<div class="catalog-side">${progressRingHtml(pct, { label: "Blocks understood" })}</div>` : ""}
  </article>`;
}

function refreshCatalogResults(filters) {
  const results = filterCatalog(filters);
  const list = document.getElementById("catalog-list");
  const count = document.getElementById("catalog-count");
  if (list) {
    list.innerHTML = results.map(catalogRowHtml).join("") || `<p class="empty-state">No papers match these filters.</p>`;
    renderMath(list);
  }
  if (count) count.textContent = `${results.length} of ${index.papers.length} paper${index.papers.length === 1 ? "" : "s"}`;
}

function wireCatalogFilters() {
  const form = document.getElementById("catalog-filters");
  if (!form) return;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const filters = readCatalogFiltersFromForm(form);
    setCatalogHash(filters, false);
  });
  let searchTimer = null;
  form.querySelector("#catalog-q")?.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const filters = readCatalogFiltersFromForm(form);
      setCatalogHash(filters, true);
      refreshCatalogResults(filters);
    }, 220);
  });
  for (const sel of form.querySelectorAll("select")) {
    sel.addEventListener("change", () => {
      const filters = readCatalogFiltersFromForm(form);
      setCatalogHash(filters, false);
    });
  }
}

function renderTimeline() {
  const YEAR_MIN = 1865;
  const YEAR_MAX = 1945;
  const papers = index.papers
    .slice()
    .filter((m) => Number.isFinite(Number(m.year)))
    .sort((a, b) => Number(a.year) - Number(b.year) || str(a.title).localeCompare(str(b.title)));

  const decades = [];
  let d0 = Math.floor(YEAR_MIN / 10) * 10;
  if (d0 < YEAR_MIN) d0 += 10;
  for (let d = d0; d <= YEAR_MAX; d += 10) decades.push(d);

  const legend = index.paths
    .map((p) => {
      const c = pathColor(p.id);
      return `<li><span class="tl-swatch" style="background:${c.solid}"></span>${escapeHtml(str(p.title))}</li>`;
    })
    .join("");

  const byDecade = new Map();
  for (const d of decades) byDecade.set(d, []);
  // Papers before the first full decade still need a bucket (e.g. 1865 when first marker is 1870).
  const earlyKey = decades[0] - 10;
  byDecade.set(earlyKey, []);
  for (const meta of papers) {
    const y = Number(meta.year);
    let bucket = Math.floor(y / 10) * 10;
    if (!byDecade.has(bucket)) {
      // clamp into nearest shown decade bucket
      if (bucket < earlyKey) bucket = earlyKey;
      else if (bucket > decades[decades.length - 1]) bucket = decades[decades.length - 1];
      if (!byDecade.has(bucket)) byDecade.set(bucket, []);
    }
    byDecade.get(bucket).push(meta);
  }

  const decadeKeys = [...byDecade.keys()].sort((a, b) => a - b).filter((k) => byDecade.get(k).length || (k >= d0 && k <= YEAR_MAX));

  const bands = decadeKeys
    .map((decade) => {
      const group = byDecade.get(decade) || [];
      const label = decade < YEAR_MIN ? `${YEAR_MIN}–${decade + 9}` : `${decade}s`;
      const items = group
        .map((meta) => {
          const paths = pathsForPaper(meta.id);
          const dots = (paths.length ? paths : [null])
            .map((p) => {
              const c = p ? pathColor(p.id) : PATH_PALETTE[0];
              return `<span class="tl-dot" style="background:${c.solid}" title="${escapeHtml(p ? str(p.title) : "Unassigned")}"></span>`;
            })
            .join("");
          return `<a class="tl-chip catalog-${escapeHtml(str(meta.status, "stub"))}" href="${paperHref(meta)}" data-nav>
            <span class="tl-chip-dots">${dots}</span>
            <span class="tl-chip-year">${escapeHtml(str(meta.year))}</span>
            <span class="tl-chip-title">${escapeHtml(str(meta.title))}</span>
            <span class="tl-chip-authors">${escapeHtml(listOf(meta.authors).map((a) => str(a).split(" ").pop()).join(" & "))}</span>
          </a>`;
        })
        .join("");
      return `<div class="tl-band">
        <h3 class="tl-band-label">${escapeHtml(label)}</h3>
        <div class="tl-band-items">${items || `<p class="tl-empty muted">No papers in this decade yet.</p>`}</div>
      </div>`;
    })
    .join("");

  // Compact year axis (dots only) for a quick scan on wide screens
  const span = YEAR_MAX - YEAR_MIN;
  const axisDots = papers
    .map((meta) => {
      const y = Number(meta.year);
      const leftPct = Math.max(0, Math.min(100, ((y - YEAR_MIN) / span) * 100));
      const paths = pathsForPaper(meta.id);
      const primary = paths[0];
      const c = primary ? pathColor(primary.id) : PATH_PALETTE[0];
      return `<a class="tl-axis-dot" href="${paperHref(meta)}" data-nav style="left:${leftPct}%;background:${c.solid}" title="${escapeHtml(str(meta.year) + " — " + str(meta.title))}"></a>`;
    })
    .join("");
  const axisDecades = [YEAR_MIN, ...decades.filter((d) => d > YEAR_MIN && d < YEAR_MAX), YEAR_MAX]
    .map((d) => {
      const leftPct = Math.max(0, Math.min(100, ((d - YEAR_MIN) / span) * 100));
      return `<span class="tl-axis-label" style="left:${leftPct}%">${d}</span>`;
    })
    .join("");

  appEl.innerHTML = `
    <section class="page-head">
      <h1>Timeline</h1>
      <p class="lede">Landmark papers from ${YEAR_MIN} to ${YEAR_MAX}. Color marks reading-path membership; a paper on several paths shows multiple dots.</p>
      <ul class="tl-legend">${legend}</ul>
    </section>
    <section class="timeline-axis-wrap" aria-hidden="true">
      <div class="tl-axis-rail">${axisDecades}<div class="tl-axis-track">${axisDots}</div></div>
    </section>
    <section class="timeline-bands" aria-label="Papers by decade">
      ${bands}
    </section>`;
}

function renderPath(id) {
  const path = index.paths.find((p) => p.id === id);
  if (!path) {
    renderNotFound("That reading path does not exist.");
    return;
  }
  const metas = listOf(path.paperIds).map((pid) => paperById.get(pid)).filter(Boolean);
  appEl.innerHTML = `
    <section class="page-head">
      <p class="eyebrow"><a href="#/" data-nav>Home</a> › Reading path</p>
      <h1>${escapeHtml(str(path.title))}</h1>
      <p class="lede">${escapeHtml(str(path.subtitle))}</p>
      <div class="prose">${renderMarkdownLite(path.intro)}</div>
    </section>
    <section class="section">
      <div class="card-grid card-grid-ordered">${metas.map((m, i) => paperCardHtml(m, { step: i + 1 })).join("")}</div>
    </section>`;
  renderMath(appEl);
}

let notationDoc = null;

async function renderNotation() {
  if (!notationDoc) {
    appEl.innerHTML = `<p class="loading-line">Loading the units and notation guide…</p>`;
    try {
      const res = await fetch(`${CONTENT_BASE}notation.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      notationDoc = await res.json();
    } catch (err) {
      renderNotFound(`Could not load the units and notation guide (${String(err?.message || err)}).`);
      return;
    }
  }
  const doc = notationDoc;
  const sections = listOf(doc.topics);
  appEl.innerHTML = `
    <section class="page-head">
      <p class="eyebrow"><a href="#/about" data-nav>About</a> › Reference</p>
      <h1>${escapeHtml(str(doc.title, "Units & notation"))}</h1>
      <div class="lede prose">${renderMarkdownLite(str(doc.intro))}</div>
      <nav class="notation-toc" aria-label="On this page">${sections.map((sec) => `<a href="#/notation" data-jump="${escapeHtml(str(sec.id))}">${escapeHtml(str(sec.heading))}</a>`).join("")}</nav>
    </section>
    ${sections
      .map(
        (sec) => `<section class="section prose notation-section" id="notation-${escapeHtml(str(sec.id))}">
      <h2>${escapeHtml(str(sec.heading))}</h2>
      ${renderMarkdownLite(str(sec.body))}
    </section>`,
      )
      .join("")}`;
  appEl.querySelectorAll("[data-jump]").forEach((a) =>
    a.addEventListener("click", (event) => {
      event.preventDefault();
      document.getElementById(`notation-${a.getAttribute("data-jump")}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }),
  );
}

function renderAbout() {
  const c = index.collection;
  const cutoff = Number(c.pdCutoffYear) || 1930;
  const rows = index.papers
    .slice()
    .sort((a, b) => Number(a.year) - Number(b.year))
    .map((m) => {
      const lic = isObject(m.license) ? m.license : {};
      const url = safeUrl(lic.source?.url);
      return `<tr>
        <td><a href="${paperHref(m)}" data-nav>${escapeHtml(str(m.title))}</a><br /><span class="muted">${escapeHtml(listOf(m.authors).join(", "))}, ${escapeHtml(str(m.year))}</span></td>
        <td>${modeBadge(m)}</td>
        <td>${escapeHtml(str(lic.hostedText))}${lic.translator ? `<br /><span class="muted">${escapeHtml(str(lic.translator))}</span>` : ""}</td>
        <td>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(str(lic.source?.name, "source"))}</a>` : escapeHtml(str(lic.source?.name))}</td>
      </tr>`;
    })
    .join("");
  appEl.innerHTML = `
    <section class="page-head">
      <h1>About &amp; copyright</h1>
      <p class="lede">${escapeHtml(str(c.description))}</p>
    </section>
    <section class="section prose">
      <h2>What this is</h2>
      <p>A side-by-side annotated reader for landmark physics papers, roughly 1865 to 1945. The point is to learn physics by seeing how the ideas were actually argued in the primary sources, with a modern commentary kept level with the original so you never lose your place.</p>
      <p>The papers use units and symbols that have since changed: electrostatic units, $V$ for the speed of light, $\\beta$ for the Lorentz factor. The <a href="#/notation" data-nav>units &amp; notation guide</a> translates them.</p>
      <h2>Copyright policy</h2>
      <ul>
        <li><strong>Only US public-domain text is hosted verbatim.</strong> Works published in ${cutoff} or earlier are public domain in the United States. Translations carry their own copyright; a public-domain original does not make a modern translation free.</li>
        <li><strong>Public-domain translations</strong> are used where they exist, chiefly the 1923 Methuen volume <em>The Principle of Relativity</em> (W. Perrett and G. B. Jeffery), which covers Lorentz 1904, Einstein 1905 and 1916, and Minkowski 1908.</li>
        <li><strong>Working translations.</strong> For pre-${cutoff + 1} German and French papers with no public-domain English translation, the left column is a fresh translation/paraphrase of the argument written for this project from the public-domain original. It is labelled as such. No modern copyrighted translation was copied.</li>
        <li><strong>Paraphrase mode.</strong> For papers published after ${cutoff} (which may still be in US copyright) nothing is quoted at length. The left column is a close paraphrase in our own words, clearly labelled, with a link to the published version. Open the original alongside.</li>
        <li>Every paper page shows a <em>Source &amp; license</em> block stating exactly what is hosted and where it came from.</li>
      </ul>
      <h2>Per-paper sources</h2>
      <div class="table-wrap">
      <table class="license-table">
        <thead><tr><th>Paper</th><th>Left column</th><th>Hosted text</th><th>Source</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      </div>
      <h2>Your data</h2>
      <p>Progress, “understood” ticks, bookmarks, highlights, and notes live in this browser’s local storage under the keys <code>physicspapers.progress.v1</code> and <code>physicspapers.annotations.v1</code>. Nothing is sent anywhere. Use <strong>Export notes</strong> in the header to download them.</p>
      <h2>Accuracy</h2>
      <p>The right-column commentary was written for this site. It aims to be accurate about both the physics and the history; where the record is uncertain it says so. If you spot an error, the content lives in plain JSON files under <code>content/papers/</code>.</p>
    </section>`;
}

function renderNotFound(message) {
  appEl.innerHTML = `<section class="page-head"><h1>Not found</h1><p class="lede">${escapeHtml(message)}</p><p><a href="#/" data-nav>Back to home</a></p></section>`;
}

/* ---------------- paper view ---------------- */

function licenseBlockHtml(meta) {
  const lic = isObject(meta.license) ? meta.license : {};
  const src = isObject(lic.source) ? lic.source : {};
  const url = safeUrl(src.url);
  const rows = [
    ["Original", str(lic.originalStatus).replace(/-/g, " ")],
    ["Hosted text", str(lic.hostedText).replace(/-/g, " ")],
    lic.translator ? ["Translator", str(lic.translator)] : null,
    ["Scope", str(lic.scope)],
    ["Source", url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(str(src.name, "link"))}</a>${src.edition ? ` — ${escapeHtml(str(src.edition))}` : ""}` : escapeHtml(str(src.name))],
  ]
    .filter(Boolean)
    .map(([k, v]) => `<div class="lic-row"><dt>${escapeHtml(k)}</dt><dd>${k === "Source" ? v : escapeHtml(v)}</dd></div>`)
    .join("");
  return `<details class="license-box">
    <summary>Source &amp; license</summary>
    <dl class="lic-list">${rows}</dl>
    <p class="lic-notes">${escapeHtml(str(lic.notes))}</p>
    <p class="lic-attr">${escapeHtml(str(lic.attribution))}</p>
  </details>`;
}

function paperNavHtml(meta) {
  const membership = pathsForPaper(meta.id);
  if (!membership.length) return "";
  const rows = membership
    .map((path) => {
      const ids = listOf(path.paperIds).filter((id) => paperById.has(id));
      const i = ids.indexOf(meta.id);
      if (i < 0) return "";
      const prev = i > 0 ? paperById.get(ids[i - 1]) : null;
      const next = i < ids.length - 1 ? paperById.get(ids[i + 1]) : null;
      const c = pathColor(path.id);
      return `<div class="paper-nav-row">
        <span class="paper-nav-path"><span class="tl-swatch" style="background:${c.solid}"></span>On <a href="#/path/${encodeURIComponent(path.id)}" data-nav>${escapeHtml(str(path.title))}</a> (${i + 1}/${ids.length})</span>
        <span class="paper-nav-links">
          ${prev ? `<a href="${paperHref(prev)}" data-nav>← ${escapeHtml(paperNavLabel(prev))}</a>` : `<span class="muted">← start</span>`}
          ${next ? `<a href="${paperHref(next)}" data-nav>${escapeHtml(paperNavLabel(next))} →</a>` : `<span class="muted">end →</span>`}
        </span>
      </div>`;
    })
    .filter(Boolean)
    .join("");
  if (!rows) return "";
  return `<nav class="paper-nav" aria-label="Reading paths">${rows}</nav>`;
}

function annotationHtml(item, paperId) {
  if (!isObject(item)) return "";
  const type = ANNOTATION_KINDS[item.type] ? item.type : "context";
  const title = str(item.title, ANNOTATION_KINDS[type]);
  return `<div class="ann ann-${escapeHtml(type)}">
    <div class="ann-head"><span class="ann-kind">${escapeHtml(ANNOTATION_KINDS[type])}</span>${title !== ANNOTATION_KINDS[type] ? `<span class="ann-title">${escapeHtml(title)}</span>` : ""}</div>
    <div class="ann-body">${renderMarkdownLite(item.body, { paperId })}</div>
    ${str(item.answer) ? `<details class="ann-answer"><summary>Show answer</summary><div class="ann-body">${renderMarkdownLite(item.answer, { paperId })}</div></details>` : ""}
  </div>`;
}

function blockHtml(meta, entry, indexInPaper) {
  const { block } = entry;
  const paperId = meta.id;
  const understood = isUnderstood(paperId, block.id);
  const highlighted = Boolean(highlightFor(paperId, block.id));
  const note = noteFor(paperId, block.id);
  const pos = positionFor(paperId);
  const isBookmark = Boolean(pos && !pos.soft && pos.blockId === block.id);
  const left = listOf(block.left)
    .map((p) => renderMarkdownLite(p, { paperId }))
    .join("");
  const right = listOf(block.right).map((a) => annotationHtml(a, paperId)).join("");
  const figure = isObject(block.figure) && str(block.figure.src)
    ? `<figure class="block-figure"><img src="${escapeHtml(CONTENT_BASE + str(block.figure.src))}" alt="${escapeHtml(str(block.figure.alt))}" loading="lazy" />${block.figure.caption ? `<figcaption>${escapeHtml(str(block.figure.caption))}</figcaption>` : ""}</figure>`
    : "";
  const label = str(block.label);
  return `<article class="block${understood ? " is-understood" : ""}${highlighted ? " is-highlighted" : ""}${isBookmark ? " is-bookmark" : ""}" id="block-${escapeHtml(block.id)}" data-block-id="${escapeHtml(block.id)}" data-block-index="${indexInPaper}" tabindex="-1" aria-label="Block ${escapeHtml(label || block.id)}">
    <div class="block-gutter">
      ${label ? `<span class="block-label">${escapeHtml(label)}</span>` : ""}
      ${isBookmark ? `<span class="block-bookmark" title="Your bookmark" aria-label="Bookmark">¶</span>` : ""}
    </div>
    <div class="block-left">
      <div class="source-text">${left}</div>
      ${figure}
    </div>
    <div class="block-right">
      ${right || `<p class="ann-empty">No annotation for this passage.</p>`}
    </div>
    <div class="block-tools">
      <label class="understood-toggle"><input type="checkbox" data-action="understood" ${understood ? "checked" : ""} aria-label="Mark block ${escapeHtml(label || block.id)} understood" /> <span>Understood</span></label>
      <button type="button" class="tool-btn${highlighted ? " is-on" : ""}" data-action="highlight" aria-pressed="${highlighted}" aria-label="Highlight block" title="Highlight (h)">†</button>
      <button type="button" class="tool-btn${isBookmark ? " is-on" : ""}" data-action="bookmark" aria-pressed="${isBookmark}" aria-label="Bookmark this block" title="Bookmark (b)">¶</button>
      <button type="button" class="tool-btn${note ? " is-on" : ""}" data-action="note" aria-expanded="${note ? "true" : "false"}" aria-label="Personal note" title="Note">✎</button>
    </div>
    <div class="block-note" ${note ? "" : "hidden"}>
      <label class="sr-only" for="note-${escapeHtml(block.id)}">Note on block ${escapeHtml(label || block.id)}</label>
      <textarea id="note-${escapeHtml(block.id)}" class="note-input" data-action="note-input" rows="3" placeholder="Your note on this passage (saved in this browser)">${escapeHtml(note?.text || "")}</textarea>
    </div>
  </article>`;
}

function readerNoteHtml(meta, doc) {
  const mode = str(meta.textMode, "hosted");
  const lic = isObject(meta.license) ? meta.license : {};
  const url = safeUrl(lic.source?.url);
  const parts = [];
  if (mode === "paraphrase") {
    const why = lic.originalStatus === "public-domain"
      ? "This paper is in the US public domain, but we have no checked transcription of it yet"
      : "This paper may still be under US copyright";
    parts.push(`<p><strong>Paraphrase, not the paper.</strong> ${why}, so the left column is a close summary in our own words, block by block. ${url ? `Open <a href="${escapeHtml(url)}" target="_blank" rel="noopener">the published paper</a> alongside this page and read the two together.` : "Read the published paper alongside this page."}</p>`);
  } else if (mode === "working-translation") {
    parts.push(`<p><strong>Working translation.</strong> No public-domain English translation of this paper exists, so the left column is a fresh translation of the argument made for this site from the public-domain original${url ? ` (<a href="${escapeHtml(url)}" target="_blank" rel="noopener">source</a>)` : ""}. It follows the original paragraph by paragraph but is not a critical edition; where the German is compressed the translation is too.</p>`);
  }
  if (str(doc.readerNote)) parts.push(renderMarkdownLite(doc.readerNote));
  if (!parts.length) return "";
  return `<aside class="reader-note reader-note-${escapeHtml(mode)}" role="note">${parts.join("")}</aside>`;
}

function stubBodyHtml(meta, doc) {
  const lic = isObject(meta.license) ? meta.license : {};
  const url = safeUrl(lic.source?.url);
  return `<section class="stub-body">
    <h2>Not yet annotated</h2>
    <div class="prose">${renderMarkdownLite(str(doc.stubNote, "This paper is on the list but the side-by-side annotation has not been written yet. The overview above and the source link are what we have so far."))}</div>
    ${url ? `<p><a class="btn" href="${escapeHtml(url)}" target="_blank" rel="noopener">Read the original at ${escapeHtml(str(lic.source?.name, "the source"))}</a></p>` : ""}
  </section>`;
}

async function renderPaper(id, blockId) {
  const meta = paperById.get(id);
  if (!meta) {
    renderNotFound("That paper is not in the index.");
    return;
  }
  const gen = ++renderGen;
  appEl.innerHTML = `<p class="loading-line">Loading ${escapeHtml(str(meta.title))}…</p>`;
  let doc;
  try {
    doc = await loadPaperDoc(meta);
  } catch (err) {
    if (gen !== renderGen) return;
    appEl.innerHTML = `<section class="page-head"><h1>${escapeHtml(str(meta.title))}</h1><p class="lede">Could not load this paper (${escapeHtml(String(err.message || err))}). If you are offline, only papers you have opened before are available.</p></section>`;
    return;
  }
  if (gen !== renderGen) return;
  const blocks = flattenBlocks(doc);
  currentPaper = { meta, doc, blocks };
  markOpened(meta.id);

  const totalBlocks = blocks.length;
  const done = Math.min(totalBlocks, understoodCount(meta.id));
  const pct = totalBlocks ? Math.round((done / totalBlocks) * 100) : 0;
  const prereqs = listOf(meta.prerequisites).map((pid) => paperById.get(pid)).filter(Boolean);
  const hideRight = Boolean(progress.prefs.hideRight);
  const hideLeft = Boolean(progress.prefs.hideLeft) && !hideRight;
  const mode = str(meta.textMode, "hosted");
  const leftHeading = mode === "paraphrase" ? "Paraphrase of the paper" : mode === "working-translation" ? "Working translation" : str(meta.language) === "en" ? "The paper" : "Translation";

  let sectionsHtml = "";
  let runningIndex = 0;
  for (const section of listOf(doc.sections)) {
    if (!isObject(section)) continue;
    const sectionBlocks = listOf(section.blocks).filter((b) => isObject(b) && str(b.id));
    sectionsHtml += `<section class="paper-section" id="section-${escapeHtml(str(section.id))}">
      <h2 class="section-heading">${escapeHtml(str(section.heading))}</h2>
      ${str(section.intro) ? `<div class="section-intro">${renderMarkdownLite(section.intro, { paperId: meta.id })}</div>` : ""}
      ${sectionBlocks.map((b) => blockHtml(meta, { sectionId: str(section.id), block: b }, runningIndex++)).join("")}
    </section>`;
  }

  appEl.innerHTML = `
    <header class="paper-head">
      <p class="eyebrow"><a href="#/papers" data-nav>Papers</a> › ${escapeHtml(listOf(meta.authors).join(", "))}, ${escapeHtml(str(meta.year))}</p>
      <h1 class="paper-title">${escapeHtml(str(meta.title))}</h1>
      ${str(meta.originalTitle) && meta.originalTitle !== meta.title ? `<p class="paper-original-title" lang="${escapeHtml(str(meta.language, "de"))}">${escapeHtml(str(meta.originalTitle))}</p>` : ""}
      <p class="paper-citation">${escapeHtml(str(meta.citation))}</p>
      <div class="paper-badges">
        ${statusBadge(meta)} ${modeBadge(meta)}
        ${difficultyLabel(meta.difficulty) ? `<span class="badge">${escapeHtml(difficultyLabel(meta.difficulty))}</span>` : ""}
        ${minutesLabel(meta.estimatedMinutes) ? `<span class="badge">${escapeHtml(minutesLabel(meta.estimatedMinutes))}</span>` : ""}
        ${listOf(meta.tags).map((t) => `<span class="badge badge-tag">${escapeHtml(str(t))}</span>`).join("")}
      </div>
      <div class="paper-overview prose">${renderMarkdownLite(meta.overview, { paperId: meta.id })}</div>
      <p class="paper-units"><a href="#/notation" data-nav>Units &amp; notation in these papers</a></p>
      ${prereqs.length ? `<p class="paper-prereqs"><strong>Read first:</strong> ${prereqs.map((p) => `<a href="${paperHref(p)}" data-nav>${escapeHtml(str(p.title))}</a>`).join(" · ")}</p>` : ""}
      ${paperNavHtml(meta)}
      ${licenseBlockHtml(meta)}
      ${str(doc.missing) ? `<p class="paper-missing"><strong>Partial:</strong> ${escapeHtml(str(doc.missing))}</p>` : ""}
    </header>
    ${readerNoteHtml(meta, doc)}
    ${
      totalBlocks
        ? `<div class="reader-toolbar" role="toolbar" aria-label="Reader controls">
      <div class="toolbar-progress">
        <span class="toolbar-count" id="understood-count">${done} / ${totalBlocks} understood</span>
        <div class="mini-bar"><span id="understood-bar" style="width:${pct}%"></span></div>
      </div>
      <div class="toolbar-toggles">
        <button type="button" class="toggle-btn${hideRight ? " is-on" : ""}" id="toggle-right" aria-pressed="${hideRight}" aria-label="Hide annotations (read the original cold)" title="Hide annotations (n)">${hideRight ? "Show annotations" : "Hide annotations"}</button>
        <button type="button" class="toggle-btn${hideLeft ? " is-on" : ""}" id="toggle-left" aria-pressed="${hideLeft}" aria-label="Hide the original text" title="Hide original text (m)">${hideLeft ? "Show original" : "Hide original"}</button>
      </div>
      <p class="toolbar-keys"><kbd>j</kbd>/<kbd>k</kbd> next/prev · <kbd>n</kbd> annotations · <kbd>b</kbd> bookmark · <kbd>u</kbd> understood · <kbd>h</kbd> highlight</p>
    </div>
    <div class="reader${hideRight ? " hide-right" : ""}${hideLeft ? " hide-left" : ""}" id="reader">
      <div class="column-heads" aria-hidden="true">
        <span></span>
        <span class="column-head">${escapeHtml(leftHeading)}</span>
        <span class="column-head column-head-right">Commentary</span>
        <span></span>
      </div>
      ${sectionsHtml}
    </div>`
        : stubBodyHtml(meta, doc)
    }
    <footer class="paper-foot">
      <p class="lic-attr">${escapeHtml(str(meta.license?.attribution))}</p>
      ${paperNavHtml(meta)}
    </footer>`;

  renderMath(appEl);
  wirePaperEvents(meta);

  const target = blockId || positionFor(meta.id)?.blockId;
  if (target) {
    const el = document.getElementById(`block-${target}`);
    if (el) {
      requestAnimationFrame(() => {
        el.scrollIntoView({ block: "start" });
        el.focus({ preventScroll: true });
      });
    }
  } else {
    window.scrollTo(0, 0);
  }
}

function currentBlockEls() {
  return [...appEl.querySelectorAll(".block")];
}

function focusedBlockEl() {
  const active = document.activeElement?.closest?.(".block");
  if (active) return active;
  // otherwise the first block whose top is within the viewport
  const els = currentBlockEls();
  const headerH = document.querySelector(".site-header")?.offsetHeight || 0;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.bottom > headerH + 8) return el;
  }
  return els[0] || null;
}

function moveBlock(delta) {
  const els = currentBlockEls();
  if (!els.length) return;
  const current = focusedBlockEl();
  let i = current ? els.indexOf(current) : -1;
  if (i === -1) i = 0;
  else i = Math.max(0, Math.min(els.length - 1, i + delta));
  const el = els[i];
  el.scrollIntoView({ block: "start" });
  el.focus({ preventScroll: true });
}

function updateUnderstoodChrome(meta) {
  const total = currentPaper?.blocks.length || 0;
  const done = Math.min(total, understoodCount(meta.id));
  const pct = total ? Math.round((done / total) * 100) : 0;
  const count = document.getElementById("understood-count");
  const bar = document.getElementById("understood-bar");
  if (count) count.textContent = `${done} / ${total} understood`;
  if (bar) bar.style.width = `${pct}%`;
}

function setBookmarkOn(meta, blockEl) {
  const blockId = blockEl.getAttribute("data-block-id");
  if (!blockId) return;
  setPosition(meta.id, blockId);
  for (const el of currentBlockEls()) {
    const on = el === blockEl;
    el.classList.toggle("is-bookmark", on);
    const btn = el.querySelector('[data-action="bookmark"]');
    if (btn) {
      btn.classList.toggle("is-on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
    const gutter = el.querySelector(".block-gutter");
    const mark = gutter?.querySelector(".block-bookmark");
    if (on && gutter && !mark) {
      gutter.insertAdjacentHTML("beforeend", `<span class="block-bookmark" title="Your bookmark" aria-label="Bookmark">¶</span>`);
    } else if (!on && mark) {
      mark.remove();
    }
  }
}

function toggleUnderstoodOn(meta, blockEl, forceValue) {
  const blockId = blockEl.getAttribute("data-block-id");
  const box = blockEl.querySelector('[data-action="understood"]');
  const next = typeof forceValue === "boolean" ? forceValue : !isUnderstood(meta.id, blockId);
  setUnderstood(meta.id, blockId, next);
  blockEl.classList.toggle("is-understood", next);
  if (box) box.checked = next;
  updateUnderstoodChrome(meta);
}

function toggleHighlightOn(meta, blockEl) {
  const blockId = blockEl.getAttribute("data-block-id");
  const on = toggleHighlight(meta.id, blockId);
  blockEl.classList.toggle("is-highlighted", on);
  const btn = blockEl.querySelector('[data-action="highlight"]');
  if (btn) {
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  }
}

function toggleNoteOn(blockEl) {
  const panel = blockEl.querySelector(".block-note");
  const btn = blockEl.querySelector('[data-action="note"]');
  if (!panel) return;
  const open = panel.hidden;
  panel.hidden = !open;
  if (btn) btn.setAttribute("aria-expanded", String(open));
  if (open) panel.querySelector("textarea")?.focus();
}

function applyColumnPrefs() {
  const reader = document.getElementById("reader");
  if (!reader) return;
  const hideRight = Boolean(progress.prefs.hideRight);
  const hideLeft = Boolean(progress.prefs.hideLeft) && !hideRight;
  reader.classList.toggle("hide-right", hideRight);
  reader.classList.toggle("hide-left", hideLeft);
  const rBtn = document.getElementById("toggle-right");
  const lBtn = document.getElementById("toggle-left");
  if (rBtn) {
    rBtn.classList.toggle("is-on", hideRight);
    rBtn.setAttribute("aria-pressed", String(hideRight));
    rBtn.textContent = hideRight ? "Show annotations" : "Hide annotations";
  }
  if (lBtn) {
    lBtn.classList.toggle("is-on", hideLeft);
    lBtn.setAttribute("aria-pressed", String(hideLeft));
    lBtn.textContent = hideLeft ? "Show original" : "Hide original";
  }
}

function toggleRight() {
  progress.prefs.hideRight = !progress.prefs.hideRight;
  if (progress.prefs.hideRight) progress.prefs.hideLeft = false;
  saveProgress();
  applyColumnPrefs();
}

function toggleLeft() {
  progress.prefs.hideLeft = !progress.prefs.hideLeft;
  if (progress.prefs.hideLeft) progress.prefs.hideRight = false;
  saveProgress();
  applyColumnPrefs();
}

let paperHandlersAttached = false;

// Per-render: the toolbar buttons are recreated each time, so bind them each render.
// Delegated block handlers are attached to appEl once and look up the current paper at event time.
function wirePaperEvents() {
  document.getElementById("toggle-right")?.addEventListener("click", toggleRight);
  document.getElementById("toggle-left")?.addEventListener("click", toggleLeft);
  if (paperHandlersAttached) return;
  paperHandlersAttached = true;

  appEl.addEventListener("change", (event) => {
    const m = currentPaper?.meta;
    const target = event.target;
    if (!m || !(target instanceof HTMLInputElement) || target.getAttribute("data-action") !== "understood") return;
    const blockEl = target.closest(".block");
    if (blockEl) toggleUnderstoodOn(m, blockEl, target.checked);
  });

  appEl.addEventListener("click", (event) => {
    const m = currentPaper?.meta;
    const btn = event.target.closest?.("button[data-action]");
    if (!m || !btn) return;
    const blockEl = btn.closest(".block");
    if (!blockEl) return;
    const action = btn.getAttribute("data-action");
    if (action === "highlight") toggleHighlightOn(m, blockEl);
    else if (action === "bookmark") setBookmarkOn(m, blockEl);
    else if (action === "note") toggleNoteOn(blockEl);
  });

  appEl.addEventListener("input", (event) => {
    const m = currentPaper?.meta;
    const target = event.target;
    if (!m || !(target instanceof HTMLTextAreaElement) || target.getAttribute("data-action") !== "note-input") return;
    const blockEl = target.closest(".block");
    const blockId = blockEl?.getAttribute("data-block-id");
    if (!blockId) return;
    clearTimeout(noteTimers.get(blockId));
    noteTimers.set(
      blockId,
      setTimeout(() => {
        upsertNote(m.id, blockId, target.value);
        const btn = blockEl.querySelector('[data-action="note"]');
        if (btn) btn.classList.toggle("is-on", Boolean(target.value.trim()));
      }, 400)
    );
  });

  // Soft reading position: remember the first visible block on scroll unless an explicit
  // bookmark (set with ¶ / b) exists for this paper.
  window.addEventListener(
    "scroll",
    () => {
      clearTimeout(positionTimer);
      positionTimer = setTimeout(() => {
        const m = currentPaper?.meta;
        if (!m || parseRoute().name !== "paper") return;
        const explicit = positionFor(m.id);
        if (explicit && !explicit.soft) return;
        const el = focusedBlockEl();
        const blockId = el?.getAttribute("data-block-id");
        if (blockId) {
          progress.position[m.id] = { blockId, updatedAt: new Date().toISOString(), soft: true };
          progress.lastPaperId = m.id;
          safeSetItem(PROGRESS_KEY, JSON.stringify(progress));
        }
      }, 600);
    },
    { passive: true }
  );
}

function onKeydown(event) {
  if (!currentPaper || parseRoute().name !== "paper") return;
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target?.isContentEditable) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const meta = currentPaper.meta;
  switch (event.key) {
    case "j":
      event.preventDefault();
      moveBlock(1);
      break;
    case "k":
      event.preventDefault();
      moveBlock(-1);
      break;
    case "n":
      event.preventDefault();
      toggleRight();
      break;
    case "m":
      event.preventDefault();
      toggleLeft();
      break;
    case "b": {
      const el = focusedBlockEl();
      if (el) {
        event.preventDefault();
        setBookmarkOn(meta, el);
      }
      break;
    }
    case "u": {
      const el = focusedBlockEl();
      if (el) {
        event.preventDefault();
        toggleUnderstoodOn(meta, el);
      }
      break;
    }
    case "h": {
      const el = focusedBlockEl();
      if (el) {
        event.preventDefault();
        toggleHighlightOn(meta, el);
      }
      break;
    }
    default:
      break;
  }
}

/* ---------------- render dispatcher ---------------- */

async function render() {
  const route = parseRoute();
  setNav(route.name);
  if (route.name !== "paper") currentPaper = null;
  try {
    if (route.name === "home") renderHome();
    else if (route.name === "papers") renderPapers();
    else if (route.name === "timeline") renderTimeline();
    else if (route.name === "about") renderAbout();
    else if (route.name === "notation") await renderNotation();
    else if (route.name === "path") renderPath(route.id);
    else if (route.name === "paper") await renderPaper(route.id, route.blockId);
    else renderHome();
    // Paper and path views typeset their own math; cards and summaries on the
    // other views carry $…$ too.
    if (route.name !== "paper" && route.name !== "path") renderMath(appEl);
  } catch (err) {
    appEl.innerHTML = `<section class="page-head"><h1>Something went wrong</h1><p class="lede">${escapeHtml(String(err?.message || err))}</p></section>`;
  }
  updateProgressChrome();
  if (route.name !== "paper") window.scrollTo(0, 0);
}


/* ---------------- boot ---------------- */

async function boot() {
  initTheme();
  initOffline();
  document.addEventListener("click", (event) => {
    const btn = event.target.closest?.("[data-export]");
    if (btn) {
      event.preventDefault();
      runExport(btn.getAttribute("data-export"));
    }
  });
  document.addEventListener("keydown", onKeydown);
  window.addEventListener("hashchange", render);
  try {
    await loadIndex();
  } catch (err) {
    appEl.innerHTML = `<section class="page-head"><h1>Could not load the paper index</h1><p class="lede">${escapeHtml(String(err?.message || err))}. Serve this folder over HTTP (for example <code>python3 -m http.server</code>) rather than opening the file directly.</p></section>`;
    return;
  }
  // Catalog and home build from papers.json only — paper files load on demand.
  render();
}

boot();
