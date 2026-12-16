#!/usr/bin/env node
// design/layout.json  ->  source-gen/Layout.mc + resources/fonts/* (bitmap fonts) + design/layout.resolved.json
// (all inside the build folder: repo root, or variants/<name>/ with VARIANT=<name>, which also gets its own
// manifest.xml, monkey.jungle, strings and launcher icon). Run after `npm run pull` (or `npm run sync`).
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { TEXT_KEYS, ARC_KEYS, ALIASES, SEGMENT_KEYS, FLAG_KEYS } from "./keys.mjs";
import { loadConfig, outPath, root } from "./variant.mjs";

const cfg = loadConfig();
const out = (rel) => outPath(cfg, rel);
const layout = JSON.parse(readFileSync(out("design/layout.json"), "utf8"));
const WEB = cfg.web !== false && !!cfg.web; // public variants have "web": false (no server, no internet permission)
const warn = (m) => console.warn(`  ! ${m}`);
const hexNum = (h) => "0x" + h.replace("#", "").toUpperCase();
const str = (s) => JSON.stringify(s); // Monkey C string literals accept JSON escapes for our charset

// ---- Date formats: copied from the placeholder text ---------------------------------------
const WD_LONG = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
const MO_LONG = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];
const DATE_DEFAULT = { date: [":wd", " ", ":d"], weekday: [":wd"], month: [":mo"], day: [":d"] };
function dateFormat(sample, key) {
  const re = new RegExp(`(${WD_LONG.join("|")})|\\b(${WD_LONG.map((w) => w.slice(0, 3)).join("|")})\\b|(${MO_LONG.join("|")})|\\b(${MO_LONG.map((m) => m.slice(0, 3)).join("|")})\\b|(\\d{4})|(\\d{1,2})`, "gi");
  const parts = [];
  let last = 0, found = false, m;
  while ((m = re.exec(sample))) {
    if (m.index > last) parts.push(sample.slice(last, m.index));
    parts.push(m[1] ? ":wdl" : m[2] ? ":wd" : m[3] ? ":mol" : m[4] ? ":mo" : m[5] ? ":y" : ":d");
    found = true;
    last = m.index + m[0].length;
  }
  if (last < sample.length) parts.push(sample.slice(last));
  return found ? parts : DATE_DEFAULT[key];
}
const fmtCode = (parts) => `[${parts.map((p) => (p.startsWith(":") ? p : str(p))).join(", ")}]`;

// ---- Collect data layers + fonts ------------------------------------------------------------
const screens = { active: layout.active?.elements ?? [], aod: layout.aod?.elements ?? null };
if (!screens.aod) {
  const t = screens.active.find((e) => e.kind === "text" && e.key === "time");
  screens.aod = t ? [{ ...t, color: "#808080" }] : [];
  warn(`no "${cfg.figma.aod}" frame in Figma; always-on mode will show just the time in grey`);
}

const missingFonts = new Set();
const fonts = new Map(); // spec -> {file, size, letterSpacing, chars:Set, slug, id}
const usable = { active: [], aod: [] };
for (const [screen, els] of Object.entries(screens)) {
  for (const el of els) {
    const key = ALIASES[el.key] ?? el.key;
    if (el.kind === "arc") {
      if (ARC_KEYS[key]) usable[screen].push({ ...el, key });
      continue;
    }
    if (el.kind === "segments") {
      if (SEGMENT_KEYS[key]) usable[screen].push({ ...el, key });
      continue;
    }
    if (el.kind === "icon") {
      if (FLAG_KEYS[key] && el.file) usable[screen].push({ ...el, key, when: key });
      continue;
    }
    // a flag text layer ("×", "DONE"): its placeholder is drawn as-is, only when the flag is on
    const flag = FLAG_KEYS[key] ? key : null;
    const def = flag ? { kind: "flag", chars: "" } : TEXT_KEYS[key];
    if (!def) continue;
    let fontKey = `${el.family} / ${el.style}`;
    let file = cfg.fonts[fontKey];
    if (!file || !existsSync(join(root, file))) {
      const fb = cfg.fallbackFonts?.[el.size >= 60 ? "display" : "text"];
      if (!fb || !existsSync(join(root, fb))) throw new Error(`No font file for "${fontKey}" (layer "${el.key}"). Put it in design/fonts/ and map it in watchface.config.json > fonts.`);
      if (!missingFonts.has(fontKey)) warn(`font "${fontKey}" ${file ? `file missing (${file})` : "not mapped"}; using free fallback ${fb.split("/").pop()}. Add the real font to design/fonts/ to match Figma.`);
      missingFonts.add(fontKey);
      file = fb;
      fontKey = `fallback ${fb}`;
    }
    const spec = `${fontKey}|${el.size}|${el.letterSpacing.toFixed(2)}`;
    if (!fonts.has(spec)) fonts.set(spec, { file, size: Math.round(el.size), letterSpacing: el.letterSpacing, chars: new Set(), slug: (fontKey.startsWith("fallback") ? `${file.split("/").pop().split(/[-.]/)[0]}${Math.round(el.size)}` : `${el.family.replace(/^ABC /, "")}${el.style}${Math.round(el.size)}`).replace(/[^A-Za-z0-9]/g, "") });
    if (!Number.isInteger(el.size)) warn(`"${el.key}" font size ${el.size} rounded to ${Math.round(el.size)}; use whole sizes in Figma`);
    const f = fonts.get(spec);
    let pre = flag ? el.sample : "", suf = "", fmt = null;
    if (def.kind === "number") {
      const m = el.sample.match(/^(\D*?)(-?\d[\d.,:]*)(.*)$/s);
      if (m) { pre = m[1]; suf = m[3]; }
    } else if (def.kind === "date") {
      fmt = dateFormat(el.sample, key);
    }
    const letters = el.sample.replace(/[^A-Za-z]/g, "");
    const caseMode = el.textCase === "UPPER" || (letters && letters === letters.toUpperCase()) ? "upper"
      : el.textCase === "LOWER" || (letters && letters === letters.toLowerCase()) ? "lower" : "";
    for (const c of def.chars + "-" + pre + suf + el.sample) f.chars.add(c);
    usable[screen].push({ ...el, key: flag ? "flag" : key, when: flag, spec, pre, suf, fmt, caseMode: flag ? "" : caseMode });
  }
}

// ---- Bitmap fonts ---------------------------------------------------------------------------
const fontDir = out("resources/fonts");
mkdirSync(fontDir, { recursive: true });
for (const f of readdirSync(fontDir)) if (/^F\d+_.*\.(fnt|png)$/.test(f) || f === "fonts.xml") rmSync(join(fontDir, f));
[...fonts.values()].forEach((f, i) => (f.id = `F${i}_${f.slug}`));

function python() {
  const venvPy = join(root, ".venv/bin/python");
  if (!existsSync(venvPy)) {
    console.log("  setting up .venv (Pillow + fontTools) ...");
    execFileSync("python3", ["-m", "venv", join(root, ".venv")], { stdio: "inherit" });
    try { execFileSync("xattr", ["-w", "com.dropbox.ignored", "1", join(root, ".venv")]); } catch {}
    execFileSync(venvPy, ["-m", "pip", "install", "-q", "pillow", "fonttools"], { stdio: "inherit" });
  }
  return venvPy;
}
let metrics = {};
if (fonts.size) {
  const jobs = [...fonts.values()].map((f) => ({ id: f.id, file: join(root, f.file), size: f.size, letterSpacing: f.letterSpacing, chars: [...f.chars].join("") }));
  metrics = JSON.parse(execFileSync(python(), [join(root, "scripts/make_fonts.py")], { input: JSON.stringify({ outDir: fontDir, jobs }), encoding: "utf8" }));
  const xml = [...fonts.values()].map((f) => `    <font id="${f.id}" filename="${f.id}.fnt" antialias="true" />`).join("\n");
  writeFileSync(join(fontDir, "fonts.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated by scripts/gen.mjs. Do not edit. -->\n<fonts>\n${xml}\n</fonts>\n`);
  for (const f of fonts.values()) console.log(`  font ${f.id}: ${relative(root, join(root, f.file))} @${f.size}px, ${f.chars.size} glyphs, atlas ${metrics[f.id].atlas.join("x")}`);
}

// ---- Layout.mc ------------------------------------------------------------------------------
const JUST = { LEFT: "Graphics.TEXT_JUSTIFY_LEFT", CENTER: "Graphics.TEXT_JUSTIFY_CENTER", RIGHT: "Graphics.TEXT_JUSTIFY_RIGHT", JUSTIFIED: "Graphics.TEXT_JUSTIFY_CENTER" };
const resolved = { active: [], aod: [] };
const icons = [];
const gdeg = (a) => Math.round(((-a % 360) + 360) % 360); // Figma: clockwise from 3 o'clock; Garmin: counter-clockwise
function entry(el, screen) {
  if (el.kind === "icon") {
    const id = "Flag_" + el.file.split("/").pop().replace(/^flag_|\.png$/g, "");
    icons.push({ id, file: el.file.split("/").pop() });
    const x = Math.round(el.box.x), y = Math.round(el.box.y);
    resolved[screen].push({ kind: "icon", when: el.when, x, y, file: el.file });
    return `{:kind=>:icon, :when=>:${el.when}, :x=>${x}, :y=>${y}, :bmp=>Rez.Drawables.${id}}`;
  }
  if (el.kind === "segments") {
    const segs = el.segs.map((g) => ({ x: Math.round(g.cx), y: Math.round(g.cy), r: Math.round(g.r), w: Math.max(1, Math.round(g.width)), g1: gdeg(g.a1), g2: gdeg(g.a2), a1: g.a1, a2: g.a2 }));
    resolved[screen].push({ kind: "segments", key: el.key, on: el.on, off: el.off, placeholderOn: el.placeholderOn, segs });
    const arr = segs.map((g) => `[${g.x}, ${g.y}, ${g.r}, ${g.w}, ${g.g1}, ${g.g2}]`).join(", ");
    return `{:kind=>:segs, :key=>:${el.key}, :on=>${hexNum(el.on)}, :off=>${hexNum(el.off)}, :segs=>[${arr}]}`;
  }
  if (el.kind === "arc") {
    const start = Math.round(((-el.startDeg % 360) + 360) % 360); // Figma: clockwise from 3 o'clock; Garmin: counter-clockwise
    const sweep = el.opts?.sweep ?? 360;
    const r = { kind: "arc", key: el.key, x: Math.round(el.cx), y: Math.round(el.cy), r: Math.round(el.r), w: Math.max(1, Math.round(el.width)), color: el.color, start, sweep };
    resolved[screen].push(r);
    return `{:kind=>:arc, :key=>:${r.key}, :x=>${r.x}, :y=>${r.y}, :r=>${r.r}, :w=>${r.w}, :color=>${hexNum(r.color)}, :start=>${r.start}, :sweep=>${r.sweep}}`;
  }
  const f = fonts.get(el.spec);
  const m = metrics[f.id];
  // Figma puts the baseline at boxTop + (boxH - hheaLineHeight)/2 + ascent; the .fnt puts it at y + base.
  const y = Math.round(el.box.y + (el.box.h - m.hheaLineHeight) / 2 + m.ascent - m.base);
  const x = Math.round(el.align === "LEFT" ? el.box.x : el.align === "RIGHT" ? el.box.x + el.box.w : el.box.x + el.box.w / 2);
  if (Math.abs(el.box.h - m.hheaLineHeight) > 1.5) warn(`"${el.key}" has a fixed line height in Figma (${el.box.h}px vs auto ${m.hheaLineHeight.toFixed(1)}px); positioned by its center`);
  resolved[screen].push({ kind: "text", key: el.key, when: el.when ?? undefined, sample: el.sample, x, y, font: f.id, just: el.align, color: el.color, pre: el.pre, suf: el.suf, fmt: el.fmt, case: el.caseMode });
  const extra = el.fmt ? `, :fmt=>${fmtCode(el.fmt)}` : `, :pre=>${str(el.pre)}, :suf=>${str(el.suf)}`;
  const when = el.when ? `, :when=>:${el.when}` : "";
  return `{:kind=>:text, :key=>:${el.key}, :x=>${x}, :y=>${y}, :font=>Rez.Fonts.${f.id}, :just=>${JUST[el.align] ?? JUST.CENTER}, :color=>${hexNum(el.color)}, :case=>${el.caseMode ? ":" + el.caseMode : "null"}${extra}${when}}`;
}
const fn = (name, els, note) => {
  const entries = els.map((e) => entry(e, name));
  return `    // ${note}\n    function ${name}() as Array<Dictionary> {\n        return [\n${entries.map((e) => "            " + e).join(",\n")}${entries.length ? "\n" : ""}        ] as Array<Dictionary>;\n    }`;
};
// Drawables: background always; aod.png only if the aod frame has baked (non-data) layers; flag icons.
const drawDir = out("resources-round-454x454/drawables");
const hasAodBg = existsSync(join(drawDir, "aod.png"));
const webLayers = [...usable.active, ...usable.aod].filter((e) => TEXT_KEYS[e.key]?.source === "web").map((e) => e.key);
if (!WEB && webLayers.length) warn(`no web data in this build: ${[...new Set(webLayers)].join(", ")} will use watch values where there is one, else "--"`);
const usesWeb = WEB && (webLayers.length > 0 || [...usable.active, ...usable.aod].some((e) => e.when));

const mc = `// Generated by scripts/gen.mjs from Figma "${layout.source.file}" > "${layout.source.page}" (${layout.source.pulledAt}).
// Do not edit by hand: change the design in Figma and run \`npm run sync\`.
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.WatchUi;

module Layout {
    // true if any layer needs training data from vertigorunning.com/api/watch
    const USES_WEB = ${usesWeb};

    // baked labels/art for the always-on screen, or null
    function aodBackground() as ResourceId? {
        return ${hasAodBg ? "Rez.Drawables.AodBackground" : "null"};
    }

${fn("active", usable.active, `"${cfg.figma.face}"`)}

${fn("aod", usable.aod, layout.aod ? `"${cfg.figma.aod}" (always-on / low power${cfg.figma.aod === cfg.figma.face ? ", same frame as awake" : ""})` : "fallback: no aod frame in Figma")}
}
`;
mkdirSync(out("source-gen"), { recursive: true });
writeFileSync(out("source-gen/Layout.mc"), mc);
writeFileSync(join(drawDir, "drawables.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated by scripts/gen.mjs (images exported by scripts/pull-figma.mjs). Do not edit. -->\n<drawables>\n    <bitmap id="Background" filename="background.png" />\n${hasAodBg ? '    <bitmap id="AodBackground" filename="aod.png" />\n' : ""}${icons.map((i) => `    <bitmap id="${i.id}" filename="${i.file}" />\n`).join("")}</drawables>\n`);
writeFileSync(out("design/layout.resolved.json"), JSON.stringify({ ...resolved, usesWeb }, null, 2) + "\n");
console.log(`  wrote ${relative(root, out("source-gen/Layout.mc"))} (${usable.active.length} active, ${usable.aod.length} aod${usesWeb ? ", uses web data" : ""})`);

// Key reference for humans and agents.
const table = ["| Layer name | Type | Shows | From |", "| --- | --- | --- | --- |",
  ...Object.entries(TEXT_KEYS).map(([k, d]) => `| \`${k}\` | text | ${d.desc} | ${d.source === "web" ? "vertigorunning.com" : "watch"} |`),
  ...Object.entries(ARC_KEYS).map(([k, d]) => `| \`${k}\` | ellipse (stroke) | progress arc: ${d} | watch |`),
  ...Object.entries(FLAG_KEYS).map(([k, d]) => `| \`${k}\` | any layer (text, vector, group) | ${d} | watch + vertigorunning.com |`),
  ...Object.entries(SEGMENT_KEYS).map(([k, d]) => `| \`${k}\` | group of ellipse arcs | segmented gauge: ${d}. Segments fill clockwise; first segment's color = on, last = off | watch |`)].join("\n");
if (cfg.variant) writeVariantProject();
else writeFileSync(join(root, "design/KEYS.md"), `# Live layer names\n\nGenerated by scripts/gen.mjs. Inside the \`live\` frame, a text or ellipse layer named with one of these keys is redrawn with live data. Every other layer is baked into the background image. Aliases: ${Object.entries(ALIASES).map(([a, k]) => `\`${a}\`→\`${k}\``).join(", ")}.\n\n${table}\n`);

// A variant is a separate app: own id, name, manifest, jungle, strings and launcher icon. Shared code in source/;
// web code (TrainingService, Secrets) is annotated (:web) and excluded when the variant has no web data.
function writeVariantProject() {
  const x = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  if (!cfg.appId) throw new Error(`variants.${cfg.variant}.appId is missing in watchface.config.json`);
  const products = cfg.products ?? [cfg.device];
  const perms = ["UserProfile", "ComplicationSubscriber", ...(WEB ? ["Background", "Communications"] : [])];
  writeFileSync(out("manifest.xml"), `<?xml version="1.0"?>
<!-- Generated by scripts/gen.mjs from watchface.config.json > variants.${cfg.variant}. Do not edit. -->
<iq:manifest xmlns:iq="http://www.garmin.com/xml/connectiq" version="3">
    <iq:application entry="VertigoWatchFaceApp" id="${cfg.appId}" launcherIcon="@Drawables.LauncherIcon" minSdkVersion="3.0.0" name="@Strings.AppName" type="watchface" version="${cfg.version ?? "1.0.0"}">
        <iq:products>
${products.map((p) => `            <iq:product id="${p}"/>`).join("\n")}
        </iq:products>
        <iq:permissions>
${perms.map((p) => `            <iq:uses-permission id="${p}"/>`).join("\n")}
        </iq:permissions>
        <iq:languages>
            <iq:language>eng</iq:language>
        </iq:languages>
        <iq:barrels/>
    </iq:application>
</iq:manifest>
`);
  writeFileSync(out("monkey.jungle"), `# Generated by scripts/gen.mjs. Do not edit.
project.manifest = manifest.xml
base.sourcePath = ../../source;source-gen
base.resourcePath = resources
base.excludeAnnotations = ${WEB ? "noweb" : "web"}
`);
  mkdirSync(out("resources/strings"), { recursive: true });
  writeFileSync(out("resources/strings/strings.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<strings>\n    <string id="AppName">${x(cfg.name ?? "Watch Face")}</string>\n</strings>\n`);
  mkdirSync(out("resources/drawables"), { recursive: true });
  if (!existsSync(out("resources/drawables/launcher_icon.png"))) copyFileSync(join(root, "resources/drawables/launcher_icon.png"), out("resources/drawables/launcher_icon.png"));
  writeFileSync(out("resources/drawables/drawables.xml"), `<?xml version="1.0" encoding="utf-8"?>\n<drawables>\n    <bitmap id="LauncherIcon" filename="launcher_icon.png" />\n</drawables>\n`);
  console.log(`  wrote ${cfg.out}/manifest.xml, monkey.jungle (${products.length} watches, ${WEB ? "web data" : "watch data only"})`);
}
