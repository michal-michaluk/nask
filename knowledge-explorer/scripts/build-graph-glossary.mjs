#!/usr/bin/env node
/**
 * build-graph-glossary.mjs — glossary + corpus → knowledge-graph JSON.
 *
 * A second source adapter for the atlas, for knowledge bases organised as
 * "one glossary + a corpus of topic files" (the NASK KB layout — see
 * docs/glossary-to-graph.md). Pipeline:
 *
 *   1. PARSE the glossary (`## domain` sections with `Kluczowe termy`
 *      lists) → nodes (name + aliases) grouped into sections (domains).
 *   2. SCAN the corpus (`*.md` under --corpus, minus research-log /
 *      sources-and-references which are reference-list noise) for each
 *      term (canonical + aliases, word-boundary, case-insensitive).
 *   3. LINKS = co-occurrence: two terms mentioned in the same file get an
 *      edge, weighted by the number of shared files.
 *   4. DEFINITIONS from `## Glossary` tables in the topic READMEs
 *      (`| Skrót | Rozwinięcie |`), with the glossar's own line as
 *      fallback.
 *   5. LAYOUT via d3-force-3d (seeded) → emit the exact blueprint schema.
 *
 * The atlas consumes the output unchanged — drop it into
 * `src/atlas/data/graph.json` to render this knowledge base.
 *
 * Usage:
 *   node scripts/build-graph-glossary.mjs \
 *     --glossary glossar.md --corpus nask/ --out /tmp/nask-graph.json \
 *     [--seed 42] [--occurrences exact|rag] [--rag-collection nask] \
 *     [--max-links 30] [--skip-file 'research-log.md']
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { computeLayout } from "./build-graph.mjs";

/** Polish-safe slug: transliterate diacritics, then lowercase + dashes. */
export function slugify(name) {
  const map = {
    ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
    Ą: "a", Ć: "c", Ę: "e", Ł: "l", Ń: "n", Ó: "o", Ś: "s", Ź: "z", Ż: "z",
  };
  const translit = name.replaceAll(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => map[ch] ?? ch);
  let s2 = translit.toLowerCase();
  while (s2.endsWith(".md")) s2 = s2.slice(0, -3);
  return s2.replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "") || translit.toLowerCase();
}

// ── glossary parsing ──────────────────────────────────────────────────────

export function splitTopLevel(text, sep) {
  // split on sep, ignoring separators inside parentheses
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Parse one glossary entry into { name, aliases }.
 * Handles: "PIB (państwowy instytut badawczy)", "CSIRT NASK/GOV/MON",
 * "KRS 0000012938". Returns null for non-term lines ("X vs Y" notes,
 * phrases with " — ").
 */
export function parseTerm(entry) {
  let e = entry.trim();
  if (!e) return null;
  if (e.includes(" vs ") || e.includes(" — ")) return null; // note, not a term

  const aliases = [];
  // strip parenthetical note: keep it as an alias if it is short
  const paren = e.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (paren) {
    e = paren[1].trim();
    const note = paren[2].trim();
    if (note.split(/\s+/).length <= 4 && !note.includes(",")) aliases.push(note);
  }
  if (!e) return null;

  // slash variants: "CSIRT NASK/GOV/MON" -> name "CSIRT NASK",
  // aliases "CSIRT", "CSIRT GOV", "CSIRT MON", "GOV", "MON"
  if (e.includes("/")) {
    const parts = e.split("/").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const head = parts[0] ?? "";
      const tail = parts.slice(1);
      const headWords = head.split(/\s+/);
      const prefix = headWords.slice(0, -1).join(" ");
      aliases.push(head);
      if (prefix && headWords.length > 1) aliases.push(prefix); // bare "CSIRT"
      for (const t of tail) {
        aliases.push(t);
        if (prefix && headWords.length > 1) aliases.push(`${prefix} ${t}`);
      }
      e = head;
    }
  }

  const name = e.replaceAll(/^["']|["']$/g, "").trim();
  if (!name || name.length < 2) return null;
  return { name, aliases: [...new Set(aliases.filter(Boolean))] };
}

/** Parse glossar.md → { sections: [{slug,title,slugs:[],notes}], terms: [...] } */
export function parseGlossary(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const sections = [];
  const terms = [];
  let current = null;

  for (const line of raw.split("\n")) {
    const sec = line.match(/^##\s+(.+)$/);
    if (sec) {
      current = { slug: slugify(sec[1]), title: sec[1].trim(), slugs: [], notes: [] };
      sections.push(current);
      continue;
    }
    const keys = line.match(/^[-*]\s*\*\*Kluczowe termy[^*]*:\*\*\s*(.*)$/);
    if (keys && current) {
      for (const entry of splitTopLevel(keys[1], ",").flatMap((e) => splitTopLevel(e, ";"))) {
        const term = parseTerm(entry);
        if (!term) continue;
        const slug = slugify(term.name);
        const existing = terms.find((t) => t.slug === slug);
        if (existing) {
          // same term listed in another domain — merge aliases, keep first section
          existing.aliases = [...new Set([...existing.aliases, ...term.aliases])];
        } else {
          terms.push({ ...term, slug, section: current.slug });
          current.slugs.push(slug);
        }
      }
      continue;
    }
    const note = line.match(/^[-*]\s*\*\*(Korekty|Pułapka|Rozróżnienie)[^*]*:\*\*\s*(.*)$/);
    if (note && current) current.notes.push(`${note[1]}: ${note[2].trim()}`);
  }
  return { sections, terms };
}

// ── corpus scanning ───────────────────────────────────────────────────────

const DEFAULT_SKIP = [
  "research-log.md",
  "sources-and-references.md",
  "index.md", // taxonomy map — mentions every term, would connect everything
  "glossar.md", // the glossary itself — same reason
];

export function collectFiles(corpusDir, skipFiles = DEFAULT_SKIP) {
  const out = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith(".md") && !skipFiles.includes(f.name)) out.push(p);
    }
  };
  walk(corpusDir);
  return out.sort();
}

export function escapeRegex(s) {
  return s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** Which terms occur in `text` — word-boundary, case-insensitive. */
export function findTerms(text, terms) {
  const found = [];
  for (const t of terms) {
    for (const variant of [t.name, ...t.aliases]) {
      if (!variant) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(variant)}(?![\\p{L}\\p{N}])`, "iu");
      if (re.test(text)) {
        found.push(t.slug);
        break;
      }
    }
  }
  return [...new Set(found)];
}

// ── definitions from README glossary tables ───────────────────────────────

export function parseGlossaryTables(corpusDir) {
  const map = new Map();
  for (const file of collectFiles(corpusDir, [])) {
    if (!file.endsWith("README.md")) continue;
    const raw = fs.readFileSync(file, "utf8");
    // take the block under a "## Glossary" heading (any heading level)
    const blocks = raw.split(/^#{1,3}\s+/m);
    for (const block of blocks) {
      if (!block.startsWith("Glossary")) continue;
      for (const row of block.split("\n")) {
        const m = row.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/);
        if (!m) continue;
        const key = m[1]?.trim() ?? "";
        const def = m[2]?.trim() ?? "";
        if (key && def && !key.includes("---") && key !== "Skrót") map.set(key, def);
      }
      break;
    }
  }
  return map;
}

// ── semantic occurrences (rag CLI) ────────────────────────────────────────

export function ragOccurrences(terms, collection, topK = 8, scoreThreshold = 0.25) {
  const out = {};
  for (const t of terms) {
    const json = execFileSync("rag", ["search", t.name, "--json", "-k", String(topK), "--collection", collection], {
      encoding: "utf8",
    });
    const hits = JSON.parse(json);
    const files = {};
    for (const h of hits) {
      if ((h.score ?? 0) < scoreThreshold) continue;
      // the rag index includes reference-list files — drop them (noise)
      if (h.file.includes("research-log") || h.file.includes("sources-and-references")) continue;
      files[h.file] = h.score;
    }
    out[t.slug] = files;
  }
  return out;
}

// ── graph build ───────────────────────────────────────────────────────────

export function buildGraphFromGlossary(glossaryPath, corpusDir, options = {}) {
  const { seed = 42, maxLinks = 30, minWeight = 1, occurrences } = options;
  const { sections, terms } = parseGlossary(glossaryPath);
  const files = collectFiles(corpusDir, options.skipFiles);

  // occurrences: exact (word-boundary, paragraph-level) or semantic (rag CLI)
  const pairCounts = new Map(); // "a\u0000b" -> count of shared paragraphs
  let occByTerm;
  if (occurrences === "rag") {
    const rag = ragOccurrences(terms, options.ragCollection ?? "nask");
    occByTerm = rag;
    // rag mode links at file level: shared files
    for (const [slug, files_] of Object.entries(occByTerm)) {
      for (const [other, ofiles] of Object.entries(occByTerm)) {
        if (other <= slug) continue;
        const shared = Object.keys(files_).filter((f) => ofiles[f]).length;
        if (shared > 0) pairCounts.set(`${slug}\u0000${other}`, shared);
      }
    }
  } else {
    const perFile = new Map();
    for (const file of files) {
      const text = fs.readFileSync(file, "utf8");
      const fileTerms = new Set();
      for (const para of text.split(/\n\s*\n/)) {
        const found = findTerms(para, terms);
        if (found.length === 0) continue;
        for (const slug of found) fileTerms.add(slug);
        for (let i = 0; i < found.length; i++) {
          for (let j = i + 1; j < found.length; j++) {
            const [a, b] = [found[i], found[j]].sort();
            const key = `${a}\u0000${b}`;
            pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
          }
        }
      }
      perFile.set(file, [...fileTerms]);
    }
    occByTerm = {};
    for (const [file, found] of perFile) {
      for (const slug of found) {
        (occByTerm[slug] ??= {})[file] = 1;
      }
    }
  }

  const sectionIndex = new Map(sections.map((s, i) => [s.slug, i]));
  const definitions = parseGlossaryTables(corpusDir);
  const sectionTitle = (slug) => sections.find((s) => s.slug === slug)?.title ?? slug;

  // nodes
  // occurrence paths are relativized against the corpus root so the graph
  // is portable (no absolute machine paths in the artifact)
  const rel = (f) => path.relative(corpusDir, f);

  const nodes = terms.map((t) => {
    const section = sectionIndex.get(t.section) ?? 0;
    const occFiles = Object.keys(occByTerm[t.slug] ?? {}).map(rel);
    const def = definitions.get(t.name) ?? "";
    const notes = sections[section]?.notes.join(" ") ?? "";
    const shown = occFiles.slice(0, 8);
    const more = occFiles.length - shown.length;
    const occurrences =
      occFiles.length === 0
        ? ""
        : `\n\nWystępuje w: ${shown.join(", ")}${more > 0 ? ` i ${more} innych` : ""}`;
    const body = [def, notes ? `\n\n${notes}` : "", occurrences].filter(Boolean).join("");
    return {
      slug: t.slug,
      title: t.name,
      description: (def || `Term z domeny „${sectionTitle(t.section)}”`).slice(0, 140),
      aliases: t.aliases,
      section,
      inDegree: 0,
      links: [],
      layout: [0, 0, 0],
      body,
      usage: occFiles.slice(0, 6),
      avoid: "",
    };
  });
  const nodeIndex = new Map(nodes.map((n, i) => [n.slug, i]));

  // layout spacing config: denser graphs get more room; overridable via
  // --layout-spacing (the atlas frames whatever extent the data has)
  const spacing =
    options.layoutSpacing ?? Math.min(2.2, Math.max(1, 0.7 + 0.6 * (nodes.length / 70)));

  // edges: co-occurrence pairs (shared paragraphs/files), weighted
  const edges = [];
  for (const [key, weight] of pairCounts) {
    if (weight < minWeight) continue; // drop one-off co-occurrences
    const [a, b] = key.split("\u0000");
    if (!nodeIndex.has(a) || !nodeIndex.has(b)) continue;
    edges.push({ source: a, target: b, weight });
  }

  // links per node = strongest co-occurrences
  for (const n of nodes) {
    const scored = [];
    for (const e of edges) {
      if (e.source === n.slug) scored.push([e.target, e.weight]);
      else if (e.target === n.slug) scored.push([e.source, e.weight]);
    }
    scored.sort((x, y) => (y[1] ?? 0) - (x[1] ?? 0));
    n.links = scored.slice(0, maxLinks).map(([slug]) => slug);
  }
  for (const n of nodes) {
    n.inDegree = nodes.filter((m) => m.links.includes(n.slug)).length;
  }

  computeLayout(nodes, edges, nodeIndex, { seed, spacing });

  // section centroids/radius from layouts
  for (const s of sections) {
    const pts = s.slugs
      .map((slug) => nodeIndex.get(slug))
      .filter((i) => i !== undefined)
      .map((i) => nodes[i].layout);
    if (pts.length === 0) continue;
    const centroid = [
      pts.reduce((a, p) => a + p[0], 0) / pts.length,
      pts.reduce((a, p) => a + p[1], 0) / pts.length,
      pts.reduce((a, p) => a + p[2], 0) / pts.length,
    ];
    let r = 0;
    for (const p of pts) r = Math.max(r, Math.hypot(p[0] - centroid[0], p[1] - centroid[1], p[2] - centroid[2]));
    s.centroid = centroid;
    s.radius = r;
  }

  const outSections = sections.map((sec, i) => ({
    title: sec.title,
    index: i,
    slugs: sec.slugs,
    centroid: sec.centroid ?? [0, 0, 0],
    radius: sec.radius ?? 0,
  }));
  const meta = {
    ...(options.title || options.subtitle ? { title: options.title, subtitle: options.subtitle } : {}),
    layout: { spacing },
  };
  return { generatedFrom: path.basename(corpusDir), meta, sections: outSections, nodes, edges };
}

// ── CLI ───────────────────────────────────────────────────────────────────

function main() {
  const argv = process.argv.slice(2);
  const get = (flag) => {
    const i = argv.indexOf(flag);
    if (i === -1) return;
    return argv[i + 1];
  };
  const glossary = get("--glossary");
  const corpus = get("--corpus");
  const out = get("--out");
  if (!glossary || !corpus || !out) {
    console.error(
      "usage: build-graph-glossary.mjs --glossary FILE --corpus DIR --out FILE [--seed N] [--occurrences exact|rag] [--rag-collection NAME] [--max-links N] [--min-weight N] [--skip-file NAME] [--title T] [--subtitle T] [--layout-spacing N]",
    );
    process.exit(1);
  }
  const skipFiles = argv
    .map((a, i) => (a === "--skip-file" ? argv[i + 1] : undefined))
    .filter(Boolean);
  const graph = buildGraphFromGlossary(glossary, corpus, {
    seed: Number(get("--seed") ?? 42),
    maxLinks: Number(get("--max-links") ?? 30),
    minWeight: Number(get("--min-weight") ?? 1),
    title: get("--title"),
    subtitle: get("--subtitle"),
    layoutSpacing: get("--layout-spacing") ? Number(get("--layout-spacing")) : undefined,
    occurrences: get("--occurrences") ?? "exact",
    ragCollection: get("--rag-collection"),
    skipFiles: skipFiles.length > 0 ? skipFiles : undefined,
  });
  fs.writeFileSync(out, JSON.stringify(graph));
  console.log(
    `glossary graph: ${graph.nodes.length} nodes, ${graph.edges.length} edges, ` +
      `${graph.sections.length} sections -> ${out}`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
