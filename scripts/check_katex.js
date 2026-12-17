#!/usr/bin/env node
/**
 * Render every $...$ / $$...$$ span in papers.json and content/papers/*.json
 * with the vendored KaTeX (throwOnError: true). Offline; no network.
 *
 * Usage: node scripts/check_katex.js
 * Exit 0 on success, 1 if any expression fails.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const katex = require(path.join(ROOT, "assets/vendor/katex/katex.min.js"));

const MATH_RE = /\$\$([\s\S]+?)\$\$|\$((?:\\\$|[^$])+?)\$/g;

function extractMath(text) {
  const out = [];
  if (typeof text !== "string" || !text.includes("$")) return out;
  let m;
  MATH_RE.lastIndex = 0;
  while ((m = MATH_RE.exec(text)) !== null) {
    if (m[1] !== undefined) {
      out.push({ display: true, tex: m[1].trim(), raw: m[0] });
    } else {
      out.push({ display: false, tex: m[2].trim(), raw: m[0] });
    }
  }
  return out;
}

function walkStrings(value, visit) {
  if (typeof value === "string") visit(value);
  else if (Array.isArray(value)) value.forEach((v) => walkStrings(v, visit));
  else if (value && typeof value === "object") {
    for (const k of Object.keys(value)) walkStrings(value[k], visit);
  }
}

function checkFile(relPath, data, failures) {
  // Prefer structured walk of paper bodies so failures name block/field.
  if (data && Array.isArray(data.sections)) {
    for (const section of data.sections) {
      const sid = section.id || "?";
      for (const field of ["heading", "intro"]) {
        if (typeof section[field] === "string") {
          checkText(relPath, `${sid}.${field}`, section[field], failures);
        }
      }
      for (const block of section.blocks || []) {
        const bid = block.id || "?";
        for (let i = 0; i < (block.left || []).length; i++) {
          checkText(relPath, `${bid}.left[${i}]`, block.left[i], failures);
        }
        for (let i = 0; i < (block.right || []).length; i++) {
          const ann = block.right[i] || {};
          if (ann.title) checkText(relPath, `${bid}.right[${i}].title`, ann.title, failures);
          if (ann.body) checkText(relPath, `${bid}.right[${i}].body`, ann.body, failures);
          if (ann.answer) checkText(relPath, `${bid}.right[${i}].answer`, ann.answer, failures);
        }
        if (block.figure) {
          for (const f of ["alt", "caption"]) {
            if (block.figure[f]) {
              checkText(relPath, `${bid}.figure.${f}`, block.figure[f], failures);
            }
          }
        }
      }
    }
    for (const top of ["readerNote", "stubNote", "missing", "title"]) {
      if (typeof data[top] === "string") checkText(relPath, top, data[top], failures);
    }
    return;
  }

  // papers.json and other blobs: walk every string.
  walkStrings(data, (text) => checkText(relPath, "(string)", text, failures));
}

function checkText(relPath, where, text, failures) {
  for (const span of extractMath(text)) {
    try {
      katex.renderToString(span.tex, {
        throwOnError: true,
        displayMode: span.display,
        strict: "ignore",
      });
    } catch (err) {
      failures.push({
        file: relPath,
        where,
        display: span.display,
        tex: span.tex.slice(0, 200),
        error: String(err.message || err),
      });
    }
  }
}

function main() {
  const failures = [];
  const indexPath = path.join(ROOT, "content/papers.json");
  const index = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  checkFile("content/papers.json", index, failures);
  const notationPath = path.join(ROOT, "content/notation.json");
  if (fs.existsSync(notationPath)) {
    checkFile("content/notation.json", JSON.parse(fs.readFileSync(notationPath, "utf8")), failures);
  }

  const papersDir = path.join(ROOT, "content/papers");
  const files = fs.readdirSync(papersDir).filter((f) => f.endsWith(".json")).sort();
  for (const f of files) {
    const rel = `content/papers/${f}`;
    const data = JSON.parse(fs.readFileSync(path.join(papersDir, f), "utf8"));
    checkFile(rel, data, failures);
  }

  if (failures.length) {
    console.error(`KaTeX check FAILED: ${failures.length} expression(s)\n`);
    for (const f of failures) {
      const mode = f.display ? "$$" : "$";
      console.error(`${f.file} :: ${f.where}`);
      console.error(`  ${mode} ${f.tex}${f.tex.length >= 200 ? "…" : ""} ${mode}`);
      console.error(`  ${f.error}\n`);
    }
    process.exit(1);
  }

  console.log(`OK KaTeX: scanned content/papers.json + ${files.length} paper files; no render errors.`);
}

main();
