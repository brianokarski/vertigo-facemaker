#!/usr/bin/env node
// Pull the watch face from Figma through the Labor bridge (127.0.0.1:3846).
//   - background.png = the whole face frame with the *data* layers hidden
//     (so labels, art, shapes … anything not named as a data key is baked in)
//   - launcher_icon.png = the `icon` frame (if it exists)
//   - design/layout.json = every data layer anywhere in the face (position, font, color, placeholder)
// Needs: Figma open on the file with the Labor plugin running, and pi/bb running (it hosts the bridge).
import { writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ALL_KEYS, ALIASES, SEGMENT_KEYS, FLAG_KEYS } from "./keys.mjs";
import { loadConfig, root } from "./variant.mjs";

const cfg = loadConfig();
const OUT = cfg.out; // "." for your personal build, e.g. "variants/public" for VARIANT=public
const BRIDGE = process.env.LABOR_BRIDGE ?? "http://127.0.0.1:3846";

// Runs inside the Figma plugin. Keep it self-contained.
const pluginCode = (c) => `
const C = ${JSON.stringify(c)};
const KEYS = new Set(${JSON.stringify(ALL_KEYS)});
const SEG_KEYS = new Set(${JSON.stringify(Object.keys(SEGMENT_KEYS))});
const FLAGS = new Set(${JSON.stringify(Object.keys(FLAG_KEYS))});
const ALIASES = ${JSON.stringify(ALIASES)};
// Use the configured page; otherwise the first page that has the face frame.
let page = figma.root.children.find(p => p.name === C.page);
if (!page || !page.children.some(n => n.name === C.face)) {
  if (figma.loadAllPagesAsync) await figma.loadAllPagesAsync();
  page = figma.root.children.find(p => p.children.some(n => n.name === C.face)) || page;
}
if (!page) throw new Error('No page has a frame named "' + C.face + '"');
if (page.loadAsync) await page.loadAsync();
const top = name => page.children.find(n => n.name === name);
const hex = (c) => '#' + [c.r, c.g, c.b].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
const paint = arr => {
  if (!Array.isArray(arr)) return null;
  const p = arr.find(f => f.type === 'SOLID' && f.visible !== false);
  return p ? hex(p.color) : null;
};
const parseName = raw => {
  const [first, ...rest] = raw.trim().split(/\\s+/);
  const opts = {};
  for (const r of rest) { const [k, v] = r.split('='); if (k && v !== undefined) opts[k] = isNaN(+v) ? v : +v; }
  return { key: ALIASES[first] ?? first, raw: first, opts };
};
const firstWord = n => n.name.trim().split(/\\s+/)[0];
const isData = n => (KEYS.has(firstWord(n)) && (n.type === 'TEXT' || n.type === 'ELLIPSE'))
  || (SEG_KEYS.has(firstWord(n)) && (n.type === 'GROUP' || n.type === 'FRAME'))
  || FLAGS.has(firstWord(n));
const deg = r => r * 180 / Math.PI;
const arcOf = (n, fb) => {
  const b = n.absoluteBoundingBox; // full ellipse bounds come from x/y/size, not the arc's visible box
  const m = n.absoluteTransform; const ex = m[0][2] - fb.x, ey = m[1][2] - fb.y;
  const sw = typeof n.strokeWeight === 'number' ? n.strokeWeight : 1;
  let r = n.width / 2;
  if (n.strokeAlign === 'INSIDE') r -= sw / 2; else if (n.strokeAlign === 'OUTSIDE') r += sw / 2;
  return { cx: ex + n.width / 2, cy: ey + n.height / 2, r, width: sw, a1: deg(n.arcData.startingAngle), a2: deg(n.arcData.endingAngle), color: paint(n.strokes) ?? '#ffffff' };
};

const readFace = frame => {
  if (!frame) return null;
  const fb = frame.absoluteBoundingBox;
  const out = [], data = [], statics = [], icons = [];
  const visit = n => {
    if (n.visible === false) return;
    if (!isData(n)) {
      if ('children' in n && n.type !== 'BOOLEAN_OPERATION' && n.type !== 'INSTANCE') n.children.forEach(visit);
      else statics.push(n.name);
      return;
    }
    data.push(n);
    const b = n.absoluteBoundingBox;
    const box = { x: b.x - fb.x, y: b.y - fb.y, w: b.width, h: b.height };
    const { key, opts } = parseName(n.name);
    if (FLAGS.has(key) && n.type !== 'TEXT') {
      // conditional icon: exported on its own as a small PNG (see exportIcons)
      const rb = n.absoluteRenderBounds || b;
      const el = { kind: 'icon', key, opts, box: { x: rb.x - fb.x, y: rb.y - fb.y, w: rb.width, h: rb.height } };
      out.push(el); icons.push({ el, node: n });
      return;
    }
    if (n.type === 'TEXT') {
      if (n.fontName === figma.mixed || n.fontSize === figma.mixed) throw new Error('Text layer "' + n.name + '" mixes fonts/sizes; use one style per layer.');
      const ls = n.letterSpacing === figma.mixed ? { unit: 'PIXELS', value: 0 } : n.letterSpacing;
      out.push({ kind: 'text', key, opts, box,
        family: n.fontName.family, style: n.fontName.style, size: n.fontSize,
        letterSpacing: ls.unit === 'PERCENT' ? n.fontSize * ls.value / 100 : ls.value,
        align: n.textAlignHorizontal, textCase: n.textCase === figma.mixed ? 'ORIGINAL' : n.textCase,
        color: paint(n.fills === figma.mixed ? [] : n.fills) ?? '#ffffff', sample: n.characters });
    } else if (n.type === 'GROUP' || n.type === 'FRAME') {
      const norm = a => ((a + 180) % 360 + 360) % 360 - 180;
      const segs = n.children.filter(c => c.type === 'ELLIPSE' && c.visible !== false).map(c => arcOf(c, fb))
        .sort((p, q) => norm(p.a1) - norm(q.a1));
      if (!segs.length) throw new Error('Segment group "' + n.name + '" needs stroke-only ellipse arcs inside it.');
      const on = segs[0].color, off = segs[segs.length - 1].color;
      out.push({ kind: 'segments', key, opts, box, segs, on, off, placeholderOn: segs.filter(s => s.color === on).length });
    } else {
      const sw = typeof n.strokeWeight === 'number' ? n.strokeWeight : 1;
      let r = n.width / 2;
      if (n.strokeAlign === 'INSIDE') r -= sw / 2; else if (n.strokeAlign === 'OUTSIDE') r += sw / 2;
      out.push({ kind: 'arc', key, opts, box, cx: box.x + n.width / 2, cy: box.y + n.height / 2, r, width: sw,
        color: paint(n.strokes) ?? '#ffffff', startDeg: n.arcData.startingAngle * 180 / Math.PI });
    }
  };
  // Data layers count anywhere in the face (inside \`live\` or not); everything else is baked.
  frame.children.forEach(visit);
  return { name: frame.name, w: frame.width, h: frame.height, elements: out, data, statics, icons };
};

const png = async n => figma.base64Encode(await n.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: 1 } }));
// Background = the frame with its data layers (and anything in \`hide\`) hidden; always restored.
const exportBg = async (frame, info, hide = []) => {
  const nodes = [...info.data, ...hide].filter(n => n.visible !== false);
  nodes.forEach(n => (n.visible = false));
  try { return await png(frame); } finally { nodes.forEach(n => (n.visible = true)); }
};
const exportIcons = async info => {
  if (!info) return;
  for (const { el, node } of info.icons) el.png = await png(node);
};
const dupes = page.children.filter(n => n.name === C.face || n.name === C.aod);
if (new Set(dupes.map(n => n.name)).size !== dupes.length) throw new Error('Two frames share the name "' + C.face + '" or "' + C.aod + '". Rename one.');
const face = top(C.face);
if (!face) throw new Error('Frame not found on page "' + C.page + '": ' + C.face);
const active = readFace(face);
const bgPng = await exportBg(face, active);
const aodFrame = top(C.aod);
const aod = readFace(aodFrame);
// Always-on: black pixels are off. A filled \`bg\` frame would light the whole screen, so it's left out.
const aodBgFrame = aodFrame && aodFrame.children.find(n => n.name === 'bg');
const aodBgFill = aodBgFrame ? paint(aodBgFrame.fills) : null;
let aodFrameFill = null;
// …and so is the frame's own fill (exported transparent; the watch draws it on black).
let aodPng = null;
if (aodFrame) {
  const frameFills = aodFrame.fills;
  const frameFill = paint(frameFills);
  aodFrame.fills = [];
  try { aodPng = await exportBg(aodFrame, aod, aodBgFrame ? [aodBgFrame] : []); } finally { aodFrame.fills = frameFills; }
  if (!aodBgFill && frameFill && frameFill !== '#000000') aodFrameFill = frameFill;
}
await exportIcons(active);
if (aod !== active) await exportIcons(aod);
const icon = top(C.icon);
const strip = f => f && { name: f.name, w: f.w, h: f.h, elements: f.elements, baked: f.statics.length };
return {
  active: strip(active),
  aod: strip(aod),
  aodBgFill: (aodBgFill && aodBgFill !== '#000000' ? aodBgFill : null) || aodFrameFill,
  bg: { w: face.width, h: face.height, png: bgPng },
  aodBg: aodPng && aod.statics.length ? { png: aodPng } : null,
  icon: icon ? { w: icon.width, h: icon.height, png: await png(icon) } : null,
};`;

// The configured file if it's open in Figma; otherwise the only open file.
async function pickFile() {
  let status;
  try {
    status = await (await fetch(`${BRIDGE}/status`)).json();
  } catch {
    throw new Error(`Labor bridge not reachable at ${BRIDGE}. Start Claude Code or pi (with the figma-labor plugin) and open the Labor plugin in Figma.`);
  }
  const files = status.files ?? [];
  if (!files.length) throw new Error("Figma isn't connected. Open your file and run Plugins → Development → Labor.");
  const want = cfg.figma.file;
  if (files.some((f) => f.file === want)) return want;
  if (files.length === 1) {
    console.log(`  using Figma file "${files[0].file}" (no file named "${want}" is open)`);
    return files[0].id;
  }
  throw new Error(`Several Figma files are open (${files.map((f) => f.file).join(", ")}). Set "figma.file" in watchface.config.json or FIGMA_FILE=...`);
}

async function main() {
  const target = await pickFile();
  let res;
  try {
    res = await fetch(`${BRIDGE}/command`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ command: "run_script", target, timeout: 60000, params: { code: pluginCode(cfg.figma) } }),
    });
  } catch {
    throw new Error(`Labor bridge not reachable at ${BRIDGE}. Start pi/bb (it hosts the bridge) and open the Labor plugin in Figma.`);
  }
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(body.error ?? `bridge HTTP ${res.status}`);
  const data = body.result;
  if (typeof data === "string") throw new Error(data);

  if (cfg.variant) console.log(`  variant "${cfg.variant}": frame "${cfg.figma.face}" -> ${OUT}/`);
  const write = (rel, b64) => {
    rel = join(OUT, rel);
    const p = join(root, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, Buffer.from(b64, "base64"));
    console.log(`  wrote ${rel}`);
  };
  if (data.bg.w !== cfg.screen || data.bg.h !== cfg.screen) console.warn(`  ! face is ${data.bg.w}x${data.bg.h}, expected ${cfg.screen}x${cfg.screen}`);
  write("resources-round-454x454/drawables/background.png", data.bg.png);
  if (data.icon) write("resources/drawables/launcher_icon.png", data.icon.png);
  else console.warn(`  ! no "${cfg.figma.icon}" frame; keeping the existing launcher icon`);
  const aodPath = join(root, OUT, "resources-round-454x454/drawables/aod.png");
  if (data.aodBg) write("resources-round-454x454/drawables/aod.png", data.aodBg.png);
  else if (existsSync(aodPath)) rmSync(aodPath);
  if (data.aodBgFill) console.warn(`  ! aod "bg" fill ${data.aodBgFill} left out: in always-on, lit pixels must stay under ~10%, so the background is black`);

  // conditional icons (todayDone, …) -> their own PNGs
  const drawDir = "resources-round-454x454/drawables";
  for (const f of readdirSync(join(root, OUT, drawDir))) if (/^flag_.*\.png$/.test(f)) rmSync(join(root, OUT, drawDir, f));
  for (const screen of ["active", "aod"]) {
    (data[screen]?.elements ?? []).filter((e) => e.kind === "icon").forEach((e, i) => {
      e.file = `${drawDir}/flag_${screen}_${e.key}_${i}.png`; // relative to the build folder
      write(e.file, e.png);
      delete e.png;
    });
  }

  const layout = { source: { file: cfg.figma.file, page: cfg.figma.page, pulledAt: new Date().toISOString() }, active: data.active, aod: data.aod };
  mkdirSync(join(root, OUT, "design"), { recursive: true });
  writeFileSync(join(root, OUT, "design/layout.json"), JSON.stringify(layout, null, 2) + "\n");
  console.log(`  wrote ${join(OUT, "design/layout.json")} (${data.active.elements.length} data layers, ${data.active.baked} baked into background${data.aod ? `; aod: ${data.aod.elements.length} data, ${data.aod.baked} baked` : "; no aod frame"})`);
}

main().catch((e) => { console.error(`pull failed: ${e.message}`); process.exit(1); });
