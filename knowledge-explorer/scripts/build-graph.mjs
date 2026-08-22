#!/usr/bin/env node
/**
 * build-graph.mjs — markdown → graph JSON pipeline.
 *
 * Turns a dictionary of markdown entries (the source format of the
 * reference repo, see docs/data-model.md) into the exact graph artifact
 * the atlas consumes:
 *
 *   - entry per `dictionary/*.md`: frontmatter (description, aliases) +
 *     body + cross-links (`[term](./Term.md)`) → node + edges
 *   - `internal/Curriculum.md`: `## Section N — Title` + `- Entry` list
 *     → section membership + order
 *   - 3D layout via d3-force-3d (charge / collide / x / y / z / link),
 *     seeded for reproducibility; section centroids + radius derived
 *
 * Usage:
 *   node scripts/build-graph.mjs \
 *     --dictionary ../dictionary --curriculum ../internal/Curriculum.md \
 *     --out src/atlas/data/graph.json
 *
 * The atlas only *reads* the artifact — swap the file to swap the content.
 */
import fs from "node:fs";
import path from "node:path";
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  forceX,
  forceY,
  forceZ,
} from "d3-force-3d";

// ── slug helpers ──────────────────────────────────────────────────────────

/** "Tool call.md" -> "tool-call"; "AGENTS.md.md" -> "agents" */
/** "Tool call.md" -> "tool-call"; "AGENTS.md.md" -> "agents"; decodes %20 */
export function slugify(stem) {
  let decoded = stem;
  try {
    decoded = decodeURIComponent(stem); // link targets arrive URL-encoded
  } catch {
    // malformed percent-encoding — fall back to the raw stem
  }
  let s = decoded.toLowerCase();
  while (s.endsWith(".md")) s = s.slice(0, -3);
  return s.replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-+|-+$/g, "") || decoded.toLowerCase();
}

export function titleFromStem(stem) {
  return stem.replace(/\.md$/, "");
}

// ── entry parsing ─────────────────────────────────────────────────────────

export function parseEntry(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const stem = path.basename(filePath);
  const slug = slugify(stem);

  // frontmatter: `---\nkey: value\n---`
  let description = "";
  let aliases = [];
  let body = raw;
  const fm = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  if (fm) {
    body = raw.slice(fm[0].length);
    for (const line of fm[1].split("\n")) {
      const m = line.match(/^([A-Za-z-]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].toLowerCase();
      const value = m[2].replaceAll(/^["']|["']$/g, "");
      if (key === "description") description = value;
      if (key === "aliases") {
        aliases = value
          .split(/[,[\]]+/)
          .map((s) => s.trim().replaceAll(/^["']|["']$/g, ""))
          .filter(Boolean);
      }
    }
  }

  // cross-links: every `[text](./Target.md)` occurrence, deduped
  const links = new Set();
  for (const m of body.matchAll(/\]\(\.\/([^)]+\.md)\)/g)) {
    const target = m[1];
    if (!target) continue;
    const targetSlug = slugify(target.replace(/^\.\//, ""));
    if (targetSlug !== slug) links.add(targetSlug);
  }

  return { slug, title: titleFromStem(stem), description, aliases, body, links: [...links] };
}

// ── curriculum parsing ────────────────────────────────────────────────────

export function parseCurriculum(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const sections = [];
  let current = null;
  for (const line of raw.split("\n")) {
    const sec = line.match(/^##\s*Section\s+(\d+)\s*[—–-]\s*(.+)$/);
    if (sec) {
      current = { index: Number(sec[1]) - 1, title: sec[2].trim(), slugs: [] };
      sections.push(current);
      continue;
    }
    const item = line.match(/^[-*]\s+(.+)$/);
    if (item && current) {
      const slug = slugify(item[1]);
      if (slug) current.slugs.push(slug);
    }
  }
  return sections;
}

// ── seeded RNG (deterministic layouts) ────────────────────────────────────

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = Math.trunc(a);
    a = (a + 0x6D_2B_79_F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// ── graph build ───────────────────────────────────────────────────────────

/**
 * 3D force layout for a node/edge set — charge / collide / x / y / z / link,
 * seeded for reproducibility. Writes `layout: [x,y,z]` onto every node.
 *
 * Spacing adapts to the graph: more nodes -> stronger repulsion and longer
 * links, then the whole layout is scaled up to fill `targetRadius` (the
 * atlas overview frames a ~230-unit sphere), so dense graphs with big hubs
 * spread out instead of collapsing into a cluster.
 *
 * `indexOf` maps node.slug -> array index (used for link sources/targets).
 */
export function computeLayout(nodes, edges, indexOf, options = {}) {
  const N = nodes.length;
  const adapt = Math.max(1, N / 70); // dictionary-sized graph = baseline
  // spacing scales the whole layout (clearance, links, target radius) —
  // dense graphs with big hubs need more room; the atlas frames whatever
  // extent the data ends up with (see data.ts graphExtent)
  const spacing = options.spacing ?? 1;
  const targetRadius = (options.targetRadius ?? 205) * spacing;
  const rng = mulberry32(options.seed ?? 42);
  const originalRandom = Math.random;
  Math.random = rng;
  try {
    const simNodes = nodes.map((n) => ({ ...n, r: radius(n.inDegree ?? 0) }));
    const simEdges = edges.map((e) => ({
      source: indexOf.get(e.source),
      target: indexOf.get(e.target),
    }));
    const simulation = forceSimulation(simNodes, 3)
      .force("charge", forceManyBody().strength(-30 * adapt * 1.5))
      // collide scales WITH node size and spacing: big hubs keep clearance
      .force("collide", forceCollide().radius((d) => d.r * 1.35 + 2 * spacing))
      .force("x", forceX().strength(0.06))
      .force("y", forceY().strength(0.06))
      .force("z", forceZ().strength(0.06))
      .force(
        "link",
        forceLink(simEdges)
          .id((d) => indexOf.get(d.slug))
          .distance(40 * (0.7 + 0.3 * adapt) * 1.3 * spacing)
          .strength(0.25),
      )
      .stop();
    for (let i = 0; i < 500; i++) simulation.tick();
    for (const [i, n] of simNodes.entries()) {
      nodes[i].layout = [n.x ?? 0, n.y ?? 0, n.z ?? 0];
    }
  } finally {
    Math.random = originalRandom;
  }

  // hard clearance pass: the force simulation may not fully converge on the
  // collide contract for dense hub pairs — push overlapping/too-close pairs
  // apart along their axis until every pair satisfies it (a few passes)
  const clearance = (n) => radius(n.inDegree ?? 0) * 1.35 + 2 * spacing;
  for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i].layout;
        const b = nodes[j].layout;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const dz = b[2] - a[2];
        const d = Math.hypot(dx, dy, dz) || 1e-6;
        const min = clearance(nodes[i]) + clearance(nodes[j]);
        if (d >= min) continue;
        const push = (min - d) / 2;
        const ux = dx / d;
        const uy = dy / d;
        const uz = dz / d;
        a[0] -= ux * push;
        a[1] -= uy * push;
        a[2] -= uz * push;
        b[0] += ux * push;
        b[1] += uy * push;
        b[2] += uz * push;
        moved = true;
      }
    }
    if (!moved) break;
  }

  // scale-to-fit: normalise the whole graph to the target radius (spread
  // dense graphs out, pull over-scattered ones back inside the frame)
  let R = 0;
  for (const n of nodes) R = Math.max(R, Math.hypot(n.layout[0] ?? 0, n.layout[1] ?? 0, n.layout[2] ?? 0));
  if (R > 0 && Math.abs(R - targetRadius) > 1) {
    const k = targetRadius / R;
    for (const n of nodes) n.layout = n.layout.map((v) => v * k);
  }
  return nodes;
}

export function buildGraph(dictDir, curriculumPath, options = {}) {
  const entries = fs
    .readdirSync(dictDir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseEntry(path.join(dictDir, f)));

  const bySlug = new Map(entries.map((e) => [e.slug, e]));
  const sections = parseCurriculum(curriculumPath);
  const sectionBySlug = new Map();
  for (const sec of sections) {
    for (const slug of sec.slugs) {
      if (bySlug.has(slug)) sectionBySlug.set(slug, sec.index);
    }
  }

  const nodes = entries.map((e) => ({
    slug: e.slug,
    title: e.title,
    description: e.description,
    aliases: e.aliases,
    section: sectionBySlug.get(e.slug) ?? 0,
    inDegree: 0,
    links: e.links.filter((l) => bySlug.has(l)),
    layout: [0, 0, 0],
    body: e.body,
    usage: [],
    avoid: "",
  }));
  const nodeIndex = new Map(nodes.map((n, i) => [n.slug, i]));

  // in-degree: how many entries link here
  for (const n of nodes) {
    for (const l of n.links) {
      const idx = nodeIndex.get(l);
      if (idx !== undefined) nodes[idx].inDegree += 1;
    }
  }

  const edges = [];
  for (const n of nodes) {
    for (const l of n.links) {
      if (nodeIndex.get(l) === undefined) continue;
      edges.push({ source: n.slug, target: l });
    }
  }

  // ── 3D force layout (mirrors the reference: charge/collide/x/y/z/link) ──
  computeLayout(nodes, edges, nodeIndex, { seed: options.seed ?? 42 });

  // section centroids + radius from the laid-out nodes
  for (const sec of sections) {
    const pts = sec.slugs
      .map((slug) => nodeIndex.get(slug))
      .filter((i) => i !== undefined)
      .map((i) => nodes[i].layout);
    if (pts.length === 0) continue;
    const centroid = [
      pts.reduce((a, p) => a + p[0], 0) / pts.length,
      pts.reduce((a, p) => a + p[1], 0) / pts.length,
      pts.reduce((a, p) => a + p[2], 0) / pts.length,
    ];
    let radius = 0;
    for (const p of pts) {
      radius = Math.max(radius, Math.hypot(p[0] - centroid[0], p[1] - centroid[1], p[2] - centroid[2]));
    }
    sec.centroid = centroid;
    sec.radius = radius;
  }

  return {
    generatedFrom: path.basename(dictDir),
    sections,
    nodes,
    edges,
  };
}

// visual radius used for collision (matches the atlas nodeRadius)
export function radius(inDegree) {
  return 2.2 + (Math.log1p(inDegree) / Math.log1p(37)) * 6.5;
}

// ── CLI ───────────────────────────────────────────────────────────────────

function main() {
  const argv = process.argv.slice(2);
  const get = (flag) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const dictDir = get("--dictionary");
  const curriculum = get("--curriculum");
  const out = get("--out");
  if (!dictDir || !curriculum || !out) {
    console.error("usage: build-graph.mjs --dictionary DIR --curriculum FILE --out FILE [--seed N]");
    process.exit(1);
  }
  const seed = Number(get("--seed") ?? 42);
  const graph = buildGraph(dictDir, curriculum, { seed });
  fs.writeFileSync(out, JSON.stringify(graph));
  console.log(
    `graph: ${graph.nodes.length} nodes, ${graph.edges.length} edges, ` +
      `${graph.sections.length} sections -> ${out} (seed ${seed})`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
