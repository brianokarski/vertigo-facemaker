# Vertigo Facemaker: agent guide

You're an AI agent helping someone build a **Garmin watch face from a Figma design** with this repo.
Repo: https://github.com/brianokarski/vertigo-facemaker. Read this file first, then follow **Onboarding** step by step.

Output: a Connect IQ watch face (`bin/vertigowatchface.prg`) for the **Forerunner 965** (454×454 round AMOLED, device id `fr965`).
Design lives in Figma, and `npm run sync` turns it into code.

## Ground rules

- **Never commit or print secrets:** `developer_key`, `.env`, `source/Secrets.mc` (all gitignored). Never commit commercial fonts
  (`design/fonts/*` is gitignored except `design/fonts/free/`).
- **Human-only steps** are marked 👤 below. Explain exactly what to click, then wait for the user to confirm. Don't pretend to do them.
- **Ask before** deploying anything to the user's accounts (Vercel), installing things beyond `npm run setup`, or changing their Figma file.
- **Show, don't tell:** after a sync, look at `design/preview.png` (and the simulator if possible) and show it to the user.
- If the user isn't on a Forerunner 965, read "Other watches" in README.md before starting.

## Onboarding (new user)

1. **Clone and set up.** `git clone https://github.com/brianokarski/vertigo-facemaker && cd vertigo-facemaker && npm run setup`
   (macOS). It installs Java, OpenMTP, Python packages, the Connect IQ SDK, the SDK Manager and the Labor bridge (into `.labor/`),
   skips anything already installed, and ends with a "Your turn" list. Not on macOS? Follow README.md by hand.
2. 👤 **Garmin device files.** The user opens `SdkManager.app`, signs in with their Garmin account, Devices → downloads
   **Forerunner 965** (it may grab every device; they can quit once fr965 is there). Check with `npm run doctor`.
3. 👤 **Figma.** In Figma desktop:
   - Plugins → Development → **Import plugin from manifest…** → `<repo>/.labor/figma-plugin/manifest.json` (once).
   - Import `design/Vertigo Facemaker.fig` (drag it into Figma's file browser), or use their own file with a 454×454 frame named `Vertigo / fr965`.
   - Open that file, run **Plugins → Development → Labor**, and keep the plugin window open.
4. **Bridge.** If your harness doesn't already run the Labor bridge (Claude Code / pi with the `figma-labor` plugin do),
   start it in the background: `npm run bridge &`. Check: `npm run figma` should list their file with `"plugin":"connected"`.
5. **Sync.** `npm run sync`, then show `design/preview.png`. Read the warnings:
   - "using free fallback": the Figma fonts aren't in `design/fonts/`. The Vertigo design uses ABC Walter + ABC Simon Mono
     (commercial, Dinamo). Ask if they own them; if so, copy the files into `design/fonts/` and map them in
     `watchface.config.json > fonts` (key `"<Figma family> / <Figma style>"`, e.g. `"ABC Simon Mono / Medium"`). Otherwise the free fallbacks are fine.
   - Always-on luminance ≥ 10%: Garmin will blank it. Suggest dimming or removing elements.
6. **Training data (optional, ask first).** Only if they use Intervals.icu. Walk them through `server/README.md`: they get their API key
   and athlete ID (👤), you deploy `server/` with `npx vercel` (they may need to log in, 👤), set env vars, test with curl, then
   `cp .env.example .env`, fill `WATCH_URL`/`WATCH_TOKEN`, `npm run secret`. Skipping is fine; those rows show `--`.
7. **Build and test.** `npm run build` (creates their signing key on first run; tell them to keep `developer_key` safe).
   `npm run sim` opens Garmin's simulator; Settings → Display Mode → Always-On shows the always-on screen.
8. 👤 **Install on the watch.**
   - Watch: Settings → System → **USB Mode → MTP**.
   - Plug the watch **directly** into the Mac with a Garmin data cable (display/hub ports often only charge).
   - Open **OpenMTP** → watch side → **GARMIN/APPS** → drag in `bin/vertigowatchface.prg` → unplug.
   - On the watch: hold the middle-left button on the face (or Settings → Watch Face) → **Vertigo**.
   - The `.prg` disappears from APPS after install (normal). To update later, drag in the new build the same way.
   - To check the Mac sees the watch: `system_profiler SPUSBHostDataType | grep -A4 0x091e` (Garmin vendor id). Product id
     `0x0003` means it's not in MTP mode yet.

## Builds: personal and public

- **Personal** (repo root): `npm run sync / build`. Intervals.icu rows via the server, `.prg` in `bin/vertigowatchface.prg`.
- **Public** (`variants/public/`, `watchface.config.json > variants.public`): Garmin data only, no server, no internet
  permission, own app id and name, built from Figma frame `Vertigo / public / fr965` for 12 watches with 454×454 screens.
  `npm run sync:public`, `build:public`, `preview:public`, `package:public` (makes `bin/vertigo-public.iq`, the store upload).
- Variants share `source/`. Web-only code is annotated `(:web)` (TrainingService, Secrets, the web app class) and the
  no-web app class `(:noweb)`; each jungle excludes one. Generated files live in `<build>/source-gen`, `<build>/resources/fonts`,
  `<build>/resources-round-454x454/drawables`, `<build>/design`. A variant also gets a generated `manifest.xml`, `monkey.jungle`,
  strings and launcher icon. Paths: `scripts/variant.mjs`.
- Without web data, `restingHr` falls back to the watch's 7-day average and `weeklyMi` to the watch's weekly run distance.

## Day-to-day loop

Edit in Figma → `npm run sync` → look at the preview → `npm run build` → copy to the watch.

```
npm run setup    # one-time installs (idempotent)
npm run bridge   # Labor bridge on 127.0.0.1:3846 (foreground); `npm run figma` shows status
npm run sync     # Figma -> background.png + design/layout.json -> bitmap fonts + source/Layout.mc -> design/preview.png
npm run preview  # re-render the preview from current files (no Figma needed)
npm run secret   # .env -> source/Secrets.mc (watch URL + token)
npm run doctor   # check Java / SDK / device / signing key
npm run build    # bin/vertigowatchface.prg
npm run sim      # build + Garmin simulator
npm run mockup:hero   # design/mockup.jpg: all-black 965 + design/face-export.png over design/mockup-bg.jpg + design/mountain-art.png
                      # (refresh face-export.png by exporting the face frame from Figma at 2x; options: scripts/mockup.py --help-ish header)
npm run test:server
```

## How the design maps to the watch

- Frame **`Vertigo / fr965`** (454×454) = the face. Names are set in `watchface.config.json` (`figma.file`, `face`, `aod`, `icon`).
  If `figma.file` isn't open but exactly one Figma file is, the sync uses that one. The page doesn't matter.
- **Any text or ellipse layer named with a data key, anywhere in the frame,** is redrawn by the watch. Key list: `design/KEYS.md`
  (generated from `scripts/keys.mjs`). **Every other layer is baked into `background.png`.**
- A **group** named `batteryBar`/`stepsBar` holding stroke-only ellipse arcs = segmented gauge (fills clockwise; first segment's color
  = on, last = off). Stroke-only ellipses named `stepsRing`/`batteryRing` = progress rings (`sweep=270` in the name for a partial gauge).
- **Always-on** (`figma.aod`): currently the same frame as the face. Its `bg` child frame is dropped (black) and the rest is baked
  into `aod.png`. Garmin blanks always-on screens using ≥ 10% of screen luminance; `npm run preview` prints it. Content shifts a
  few px each minute for burn-in.
- **Flag layers** `todayDone` / `todayPending` (any layer type) are drawn only when true. Text layers draw their placeholder
  (e.g. `×`); anything else (a vector check, a group) is exported as its own PNG (`drawables/flag_*.png`). `todayDone` = a run was
  recorded today: the watch checks its own activity history (`UserProfile.getUserActivityHistory`, instant) or the server's `td`.
  `todayPending` = today has a planned run (`ty`) that isn't done.
- Optional frame **`icon`** (65×65) = launcher icon.
- Frame names must be unique on the page (the sync refuses duplicates). Rename old versions, e.g. `Vertigo / fr965 / grey`.

Generator rules:
- Data text layers: one font, size and color per layer, single line, **whole-number font sizes** (the sync warns and rounds).
- `number` keys keep the text around the digits (`71º`, `51 BPM`). Date keys copy the placeholder format: `WEDNESDAY` → full weekday,
  `OCT. 15` → short month + "." + day (no dot for "May"), `Mon 15` → short weekday + day. ALL CAPS placeholder → uppercase.
- Horizontal alignment sets which edge stays fixed as values change width.
- Fonts: mapped in `watchface.config.json > fonts`; missing ones fall back to `fallbackFonts` (Archivo Black ≥ 60px, IBM Plex Mono otherwise).

## Data sources

- **Watch (live):** time, date, battery, steps, calories, distance, heart rate, temperature, plus Garmin's own metrics via the
  Complications API (`ComplicationSubscriber` permission): `bodyBattery`, `stress`, `recovery`, `trainingStatus`, `vo2max`,
  `weeklyRun`, `intensityMin`, `floors`, `pulseOx`, `respiration`, `sunrise`, `sunset`, `notifications`, `race5k/10k/Half/Marathon`,
  `sleepScore` (API 6.0.2: not on the 965), `bodyBatteryRing`/`bodyBatteryBar`. Code: `complicationText`/`comp` in the view.
  **HRV and today's resting HR are not available to third-party watch faces**; `UserProfile` only has the configured resting HR and a 7-day average.
- **Intervals.icu (via `server/`):** `today`, `weeklyMi`, `tomorrow`, `restingHr`, `hrv`, `load`. Logic: `server/lib/summary.mjs` (tested).
  The watch's `source/TrainingService.mc` fetches `WATCH_URL` in the background every `web.refreshMinutes` (min 5) through the Garmin
  Connect phone app and stores it in `Application.Storage["train"]`. `today`/`tomorrow` show `--` if the stored data isn't from today. Workout labels use lowercase `mi` (`6mi GA`); an ALL CAPS
  placeholder uppercases them.
  Sideloaded apps can't use phone-side settings, which is why the URL and token are compiled in (`source/Secrets.mc`).

## Code map

- `scripts/pull-figma.mjs`: sends a plugin script to the Labor bridge (`POST /command`, `run_script`). Hides data layers, exports the
  frame as the background, restores them, and writes `design/layout.json`.
- `scripts/gen.mjs`: **generated** files: `source/Layout.mc`, `resources/fonts/*`, `design/layout.resolved.json`, `design/KEYS.md`,
  drawables.xml. Never hand-edit them.
- `scripts/make_fonts.py`: fonts → BMFont `.fnt` + **8-bit grayscale** `.png`. RGBA atlases lose anti-aliasing in Garmin's compiler
  and look bold. Line metrics follow the font's `hhea` table, like Figma's auto line height, so text lands where Figma shows it.
- `scripts/preview.py`: renders like the watch (`--live` uses real training numbers, `--diff figma.png` compares).
- `source/VertigoWatchFaceView.mc`: turns keys into values (`valueFor`, `progressFor`, `formatDate`), draws text, arcs and segments.
- **Adding a data key:** `scripts/keys.mjs` (charset, kind, source) → `valueFor` in the view; for web data also `server/lib/summary.mjs`
  (+ test) and `live_values()` in `preview.py`.

## Gotchas

- `Gregorian.info` returns short names ("Wed") even with FORMAT_LONG; full names come from tables in the view (English only).
- In Figma's Plugin API, ABC Walter's family is `"ABC Walter"` and style `"Neue Extrafett"`.
- Simulator screenshot (macOS): get the window id via `CGWindowListCopyWindowInfo` (Swift), then `screencapture -l <id>`.
  The display mode menu is under Settings → Display Mode.
- Test another frame without renaming: `FIGMA_FILE="File" FIGMA_FACE="Frame / name" npm run sync` (then re-sync normally).
- Simulator: Simulation → Background Events → OK fires the training fetch immediately.
- Homebrew `openjdk` is keg-only; `scripts/ciq.sh` adds it to PATH.

## Original author's setup (Brian)

Only applies on Brian's machine. Brian works in **bb** (Claude through **pi**) with Labor tools, in Figma file **"Vertigo"**, page
"Watch Faces". His training data comes from `https://www.vertigorunning.com/api/watch` (repo `../vertigo-sport-training`,
`src/app/api/watch/route.ts`, `src/lib/watch/summary.ts`). `npm run secret` derives his token from that repo's `.env.local`
(HMAC-SHA256(MCP_SHARED_SECRET, "vertigo-watch-v1")[:32]) when there's no `.env`. In bb chat, `::inline-vis` only takes .html/.md:
show `design/preview.html` / `design/mockup.html`, not PNGs. `design/fonts/ABCWalterAlte-Roentgentherapie-Trial.otf` is a trial
font; don't ship it.
