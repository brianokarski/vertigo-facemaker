# Vertigo Facemaker

**Design a Garmin watch face in Figma, sync it into code, and put it on your watch.**
Built for the Forerunner 965 (454×454 round AMOLED). Fonts, sizes, colors and positions come straight from Figma.

![Vertigo watch face on an all-black Forerunner 965](design/mockup.jpg)

- **Name a layer, get live data.** A text layer called `time`, `date`, `temp` or `weeklyMi` gets redrawn by the watch. Everything else (labels, illustrations, icons) is baked into the background.
- **Your own fonts.** Figma fonts are turned into pixel-matched bitmap fonts for the watch.
- **Training data from Intervals.icu (optional):** weekly miles vs plan, tomorrow's workout, resting HR, HRV with a status, and load, via a tiny server you deploy for free ([server/](server/README.md)).
- **Always-on mode** that stays under Garmin's burn-in limit (the sync tells you how close you are).

```
Figma ──(Labor plugin)──▶ npm run sync ──▶ background.png + bitmap fonts + Layout.mc ──▶ npm run build ──▶ .prg ──▶ watch
                                                                  Intervals.icu ──▶ your server ──▶ phone ──▶ watch
```

---

## What you need

- A Mac (these steps are macOS; Windows/Linux work with small changes)
- **Figma desktop**
- A **Garmin account** (to download the watch's developer files)
- **Node 20+** and **Python 3**
- **Claude Code** or **pi** with the [figma-labor](https://github.com/brianokarski/pi-figma-labor) plugin, which lets the scripts read your Figma file
- Optional: an **Intervals.icu** account for training data

## 1. Get the project

```sh
git clone https://github.com/brianokarski/vertigo-facemaker.git
cd vertigo-facemaker
```

## 2. Install the Garmin tools (once)

```sh
brew install openjdk            # Java, for Garmin's compiler
brew install --cask openmtp     # for copying the face onto the watch
```

1. Download the [Connect IQ SDK Manager](https://developer.garmin.com/connect-iq/sdk/), open it and **sign in with your Garmin account**.
2. Download the latest **SDK** and set it as current.
3. Under **Devices**, download your watch (**Forerunner 965**). It may download every device; you can quit once yours is in.
4. Check: `npm run doctor`

## 3. Open the design in Figma

1. In Figma, import [`design/Vertigo Facemaker.fig`](design/) (File → Import, or drag it into the file browser).
2. Install the Labor plugin and its local bridge:
   - **Claude Code:** `claude plugin marketplace add brianokarski/pi-figma-labor` then `claude plugin install figma-labor@pi-figma-labor`
   - **pi:** `pi install https://github.com/brianokarski/pi-figma-labor`
3. In Figma desktop: **Plugins → Development → Import plugin from manifest…** and pick `figma-plugin/manifest.json` from the pi-figma-labor repo
   (`git clone https://github.com/brianokarski/pi-figma-labor` if you don't have it).
4. Keep Claude Code / pi running (it hosts the bridge), and in your Figma file run **Plugins → Development → Labor**. Leave its window open.

## 4. Design

The frame **`Vertigo / fr965`** (454×454) is the watch face. Edit anything. The rules:

- **Data layers are named after what they show.** Text layers: `time`, `hour`, `minute`, `date`, `weekday`, `month`, `day`,
  `temp`, `battery`, `steps`, `distance`, `cal`, `hr`, plus the Intervals.icu ones: `weeklyMi`, `tomorrow`, `restingHr`, `hrv`, `load`.
  Full list: [design/KEYS.md](design/KEYS.md).
- **Everything else is baked** into the background image: labels, illustrations, shapes, icons.
- **The placeholder text sets the format.** `WEDNESDAY` → full weekday, `OCT. 15` → short month + day, `71º` keeps the `º`,
  ALL CAPS stays caps.
- **Alignment matters.** Right-aligned values grow to the left, centered ones stay centered.
- **Use whole-number font sizes** (28, not 28.4).
- **Gauges:** a stroke-only ellipse named `stepsRing`/`batteryRing` becomes a progress ring. A **group** of ellipse arcs named
  `batteryBar`/`stepsBar` becomes a segmented bar; the first segment's color is "on" and the last segment's is "off".
- **Always-on:** by default the same frame is used, with its `bg` dropped (black). Garmin turns the screen off if always-on uses
  10% or more of the screen's brightness, so keep it dark. You can point `figma.aod` in `watchface.config.json` at a separate frame.
- Optional **`icon`** frame (65×65) = the app icon.

### Fonts

The Vertigo design uses ABC Walter and ABC Simon Mono (commercial fonts from [Dinamo](https://abcdinamo.com), **not included**).
Without them the build uses free fallbacks (Archivo Black, IBM Plex Mono) and warns you. To use any font, put the `.otf`/`.ttf` in
`design/fonts/` and map its Figma name in [`watchface.config.json`](watchface.config.json):

```json
"fonts": { "ABC Simon Mono / Medium": "design/fonts/ABCSimonMono-Medium.ttf" }
```

## 5. Sync and preview

```sh
npm run sync      # pulls from Figma, makes fonts + code, renders design/preview.png
```

The sync prints the always-on brightness and any warnings. `design/preview.png` shows the face the way the watch draws it.

## 6. Training data (optional)

Deploy [`server/`](server/README.md) with your Intervals.icu key (free on Vercel, about 5 minutes), then:

```sh
cp .env.example .env    # fill in WATCH_URL and WATCH_TOKEN
npm run secret
```

Skip it and the training rows show `--`.

## 7. Build and test

```sh
npm run build     # bin/vertigowatchface.prg (creates your private signing key the first time)
npm run sim       # opens Garmin's simulator
```

In the simulator, **Settings → Display Mode → Always-On** shows the always-on screen.

## 8. Put it on the watch

1. On the watch: **Settings → System → USB Mode → MTP**.
2. Plug the watch **straight into the Mac** with a Garmin data cable (display/hub ports may only charge).
3. Open **OpenMTP**, go to **GARMIN → APPS** on the watch side, and drag in `bin/vertigowatchface.prg`.
4. Unplug. Hold the middle-left button on the watch face (or Settings → Watch Face) and pick **Vertigo**.

The file disappears from `APPS` after it installs; that's normal. To update, drag the new `.prg` in the same way.
Training rows fill in 5–30 minutes later, through the Garmin Connect app on your phone.

---

## Other watches

The pipeline assumes a 454×454 round screen. For another model, change `device` and `screen` in `watchface.config.json`,
make your Figma frame that size, rename `resources-round-454x454/` to match (e.g. `resources-round-416x416/`), and add the device
id in `manifest.xml`. Device ids and screen sizes are in the SDK Manager.

## What the watch can and can't read

Live on the watch: time, date, battery, steps, calories, distance, heart rate, weather. Garmin also offers Body Battery, sleep score,
recovery time, stress, VO2 max and more ("complications"). **HRV and today's resting HR aren't available to third-party faces**,
which is why those come from Intervals.icu.

## Project layout

```
watchface.config.json   Figma file/frame names, font mapping, server refresh
design/                 .fig file, fonts, layout.json (from Figma), previews, mockup, KEYS.md
scripts/                pull-figma, gen (fonts + Layout.mc), make_fonts, preview, mockup, secret, ciq (build/sim)
source/                 watch code (Monkey C). Layout.mc is generated
server/                 optional Intervals.icu → watch server
AGENTS.md               notes for AI agents working on this repo
```

Using an AI agent (Claude Code, pi)? Point it at [AGENTS.md](AGENTS.md) and say "sync the watch face and build it".

## Credits

Design by [Brian Okarski](https://www.vertigorunning.com). Code is MIT licensed ([LICENSE](LICENSE)). The Vertigo artwork and
`.fig` file are shared for personal use. Free fallback fonts are under the SIL Open Font License (see `design/fonts/free/`).
Garmin, Forerunner and Connect IQ are trademarks of Garmin Ltd.
