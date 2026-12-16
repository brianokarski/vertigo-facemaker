# Vertigo Facemaker: agent notes

Public repo: https://github.com/brianokarski/vertigo-facemaker. Never commit `developer_key`, `.env`, `source/Secrets.mc` or
commercial fonts (all gitignored). Missing fonts fall back to `design/fonts/free/` (see `fallbackFonts` in the config).
Training data for other users comes from `server/` (standalone Vercel function, `.env` → `npm run secret`).
`npm run mockup FACE.png BG.jpg OUT.jpg` makes the all-black 965 hero image (`design/mockup.jpg`).

A Garmin Connect IQ watch face for the **Forerunner 965** (454×454 round AMOLED, device id `fr965`).
It's designed in **Figma** and synced into code by scripts. Brian works in **bb**, running Claude through **pi**,
with the **Labor** Figma plugin (`labor_*` tools, bridge on `127.0.0.1:3846`).

## Where the design lives

- Figma file **"Vertigo"**, page **"Watch Faces"**. Names are set in `watchface.config.json`.
- Frame **`Vertigo / fr965`** (454×454). **Any text or ellipse layer named with a data key, anywhere in the face**
  (`time`, `date`, `weeklyMi`, `stepsRing` …), is redrawn by the watch. A `live` frame is just a convention.
  A **group** named `batteryBar`/`stepsBar` holding stroke-only ellipse arcs is a segmented gauge: segments fill clockwise,
  the first segment's color is "on" and the last segment's is "off". **Every other layer (labels, illustrations, icons) is baked into `background.png`.** Full key list: `design/KEYS.md` (generated from `scripts/keys.mjs`).
- **Current setup: one black frame, `Vertigo / fr965`, drives both screens** (`watchface.config.json`: `face` and `aod` are the
  same name). `Vertigo / fr965 / grey` is the earlier grey version, kept as an alternative: swap the frame names (and set `aod` back
  to a separate frame) to use it again.
- A separate always-on frame (`figma.aod`) is optional: Same rules (data layers redrawn, the rest baked into `aod.png`),
  but its `bg` frame is always left out: Garmin blanks always-on screens using ≥10% of screen **luminance** (fr965 rule).
  `npm run preview` prints the luminance (currently 6.5%). The watch shifts always-on content a few px each minute.
  Without this frame, always-on shows just the time in grey.
- Frame **`icon`** (optional, 65×65): the launcher icon. Without it the existing PNG is kept.

Rules the generator relies on:
- Data text layers: one font, size and color per layer, single line, whole-number font size.
- `number` keys keep the text around the digits as a fixed prefix/suffix (`71º`, `51 BPM`).
- Date keys (`date`, `weekday`, `month`, `day`) copy the placeholder's format: `WEDNESDAY` → full weekday,
  `OCT. 15` → short month + "." + day, `Mon 15` → short weekday + day. No dot for "May".
- ALL CAPS placeholder → uppercase output. Horizontal alignment sets which edge stays fixed as values change width.
- Ellipses (stroke only) named `stepsRing`/`batteryRing` become progress arcs; their Figma start angle is kept;
  `sweep=270` in the name makes a partial gauge.
- Every font used by a data layer must be mapped in `watchface.config.json > fonts`
  (key `"<Figma family> / <Figma style>"`, e.g. `"ABC Simon Mono / Medium"`). Files go in `design/fonts/`.

## Training data (web)

`weeklyMi`, `tomorrow`, `restingHr`, `hrv`, `load` come from **`https://www.vertigorunning.com/api/watch`**
(repo `../vertigo-sport-training`, `src/app/api/watch/route.ts` + `src/lib/watch/summary.ts`, with tests). It reads Intervals.icu:
- `wk` "3.0/29": run miles (Run/TrailRun/VirtualRun) Monday→today / planned run miles Mon→Sun.
- `tm` "6MI GA": tomorrow's planned run (distance + tag from the name), else first other workout (CLIMB, LIFT), else REST.
  Vitamin-D lamp entries are ignored.
- `rhr`, `hrv` (last night), `atl` (Intervals fatigue), `hs`: our HRV status. 7-day average vs baseline (mean ± max(SD, 5%) of the
  prior ~8 weeks), giving BAL, LOW or HIGH.
- Auth: `Authorization: Bearer <token>`, token = HMAC-SHA256(MCP_SHARED_SECRET, "vertigo-watch-v1"), first 32 hex chars.
  `npm run secret` writes it into `source/Secrets.mc` (gitignored) from the site's `.env.local`.

On the watch: `source/TrainingService.mc` (background, every `web.refreshMinutes`, min 5) → Garmin Connect phone app →
endpoint → `VertigoWatchFaceApp.onBackgroundData` → `Application.Storage["train"]` → the view. `tomorrow` shows `--` if the
stored data isn't from today. Everything shows `--` until the first fetch succeeds (needs the phone nearby).
Sideloaded apps can't use phone-side settings, which is why the token is compiled in.

## Pipeline

```
npm run sync     # Figma -> background.png + design/layout.json -> bitmap fonts + source/Layout.mc -> design/preview.png (live numbers)
npm run preview  # re-render design/preview.png from current files (no Figma needed)
npm run secret   # write source/Secrets.mc (watch token)
npm run doctor   # check Java / Connect IQ SDK / fr965 device / signing key
npm run build    # monkeyc -> bin/vertigowatchface.prg
npm run sim      # build + run in the Connect IQ simulator
```

- `scripts/pull-figma.mjs` POSTs a plugin script to the Labor bridge (`/command`, `run_script`, target = file name). It hides data
  layers, exports the face as the background, and restores them. It needs bb/pi running (it hosts the bridge) and the Labor plugin open.
- `scripts/gen.mjs` writes **generated** files: `source/Layout.mc`, `resources/fonts/*`, `design/layout.resolved.json`, `design/KEYS.md`.
  Never hand-edit them.
- `scripts/make_fonts.py`: fonts → BMFont `.fnt` + **8-bit grayscale** `.png` (RGBA atlases lose anti-aliasing in Garmin's
  compiler and render bold/jagged) (Pillow + fontTools in `.venv`, created automatically). Line metrics follow the
  font's `hhea` table, the same as Figma's auto line height, so text lands where Figma shows it.
- `scripts/preview.py`: draws the face the way the watch does. `--live` uses real training numbers, `--diff figma.png` compares against
  a Figma export. Show the preview inline to Brian before calling a design change done.
- **New data key**: add it to `scripts/keys.mjs` (charset + kind + source), handle it in `valueFor` in `VertigoWatchFaceView.mc`, and for web
  data add it to the site's `summary.ts` + tests and to `live_values()` in `preview.py`.

## Setup state / gotchas

- Installed here: Homebrew `openjdk` (keg-only; `scripts/ciq.sh` adds it to PATH), Connect IQ SDK 9.3.1 in
  `~/Library/Application Support/Garmin/ConnectIQ/Sdks/`, SDK Manager in `~/Applications/SdkManager.app`.
- fr965 device files are downloaded (SdkManager, Brian's login). `npm run build` works.
- Testing in the simulator: `npm run sim`. Settings → Display Mode → Always-On switches to the always-on screen. Background web
  fetches work in the simulator. To screenshot it, get the window id with CGWindowListCopyWindowInfo, then `screencapture -l <id>`.
- Other frames on the page must not reuse the face/aod names (the sync refuses). Old versions: rename them, e.g. `… / swirl (old)`.
- Chat previews: `::inline-vis` only takes .html/.md. Show `design/preview.html` (wraps `design/simulator.png`), not the PNG.
- `Gregorian.info` returns short names ("Wed") even with FORMAT_LONG, so full names come from tables in the view (English only).
- In Figma's Plugin API, the Walter font is family `"ABC Walter"`, style `"Neue Extrafett"`.
- `design/fonts/ABCWalterAlte-Roentgentherapie-Trial.otf` is a **trial** font; don't ship it.
- `developer_key` is the private signing key (DER). Keep it.
- Sideloading: copy `bin/vertigowatchface.prg` to `GARMIN/APPS/` on the watch. macOS needs an MTP app (`brew install --cask openmtp`).
- `bin/old/` has the February builds made before this pipeline.
