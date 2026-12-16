#!/usr/bin/env python3
"""Render the watch face the way the watch draws it (bitmap fonts + generated coordinates),
using the Figma placeholder text as data. No Garmin SDK needed.

  .venv/bin/python scripts/preview.py            -> design/preview.png, design/preview-aod.png
  .venv/bin/python scripts/preview.py --diff F.png  also writes design/preview-diff.png vs a Figma export
  .venv/bin/python scripts/preview.py --live        training numbers from vertigorunning.com instead of placeholders
"""
import json
import math
import os
import re
import sys
import urllib.request

from PIL import Image, ImageChops, ImageDraw

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
# build folder: repo root, or variants/<name> for VARIANT=<name> (same layout inside)
def _out_dir():
    v = os.environ.get("VARIANT")
    if not v:
        return REPO
    cfg = json.load(open(os.path.join(REPO, "watchface.config.json")))
    return os.path.join(REPO, cfg["variants"][v].get("out", "variants/" + v))
ROOT = _out_dir()
FONT_DIR = os.path.join(ROOT, "resources/fonts")
PROGRESS = 0.62  # arcs are drawn at this fill in the preview


def load_fnt(fid):
    chars, common = {}, {}
    with open(os.path.join(FONT_DIR, f"{fid}.fnt")) as f:
        for line in f:
            tag, *pairs = line.split()
            kv = {}
            for p in pairs:
                if "=" in p:
                    k, v = p.split("=", 1)
                    kv[k] = v.strip('"')
            if tag == "common":
                common = kv
            elif tag == "char":
                chars[int(kv["id"])] = {k: int(v) for k, v in kv.items()}
    atlas = Image.open(os.path.join(FONT_DIR, f"{fid}.png")).convert("L")  # grayscale = coverage
    return {"chars": chars, "common": common, "atlas": atlas}


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def draw_text(img, el, font):
    text = el["sample"]
    width = sum(font["chars"].get(ord(c), {"xadvance": 0})["xadvance"] for c in text)
    x = el["x"] - (width // 2 if el["just"] in ("CENTER", "JUSTIFIED") else width if el["just"] == "RIGHT" else 0)
    color = Image.new("RGBA", font["atlas"].size, hex_rgb(el["color"]) + (255,))
    for c in text:
        g = font["chars"].get(ord(c))
        if not g:
            print(f"  ! glyph {c!r} missing from {el['font']}", file=sys.stderr)
            continue
        if g["width"] and g["height"]:
            box = (g["x"], g["y"], g["x"] + g["width"], g["y"] + g["height"])
            mask = font["atlas"].crop(box)
            img.paste(color.crop(box), (x + g["xoffset"], el["y"] + g["yoffset"]), mask)
        x += g["xadvance"]


def draw_arc(img, el):
    d = ImageDraw.Draw(img)
    deg = el["sweep"] * PROGRESS
    r, w = el["r"], el["w"]
    box = (el["x"] - r - w / 2, el["y"] - r - w / 2, el["x"] + r + w / 2, el["y"] + r + w / 2)
    # Garmin start is counter-clockwise from 3 o'clock; PIL angles go clockwise from 3 o'clock.
    start = -el["start"]
    d.arc(box, start, start + deg, fill=hex_rgb(el["color"]), width=w)


def draw_segments(img, el):
    d = ImageDraw.Draw(img)
    for i, g in enumerate(el["segs"]):
        color = el["on"] if i < el["placeholderOn"] else el["off"]
        r, w = g["r"], g["w"]
        box = (g["x"] - r - w / 2, g["y"] - r - w / 2, g["x"] + r + w / 2, g["y"] + r + w / 2)
        d.arc(box, g["a1"], g["a2"], fill=hex_rgb(color), width=w)


FLAGS = {"todayDone": True, "todayPending": False}  # placeholder preview: show the "done" state; --live uses real data


def render(elements, bg):
    img = bg.copy() if bg else Image.new("RGBA", (454, 454), (0, 0, 0, 255))
    fonts = {}
    for el in elements:
        if el.get("when") and not FLAGS.get(el["when"], False):
            continue
        if el["kind"] == "icon":
            ic = Image.open(os.path.join(ROOT, el["file"])).convert("RGBA")
            img.alpha_composite(ic, (el["x"], el["y"]))
        elif el["kind"] == "text":
            fonts.setdefault(el["font"], load_fnt(el["font"]))
            draw_text(img, el, fonts[el["font"]])
        elif el["kind"] == "segments":
            draw_segments(img, el)
        else:
            draw_arc(img, el)
    # round screen mask
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, img.size[0] - 1, img.size[1] - 1), fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 255))
    out.paste(img, (0, 0), mask)
    return out


def live_values():
    """Fetch /api/watch with the token in source/Secrets.mc; map to layer keys like the watch does."""
    try:
        src = open(os.path.join(REPO, "source/Secrets.mc")).read()
        url = re.search(r'WATCH_URL = "(.*?)"', src).group(1)
        token = re.search(r'WATCH_TOKEN = "(.*?)"', src).group(1)
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}", "User-Agent": "vertigo-watchface-preview"})
        d = json.load(urllib.request.urlopen(req, timeout=15))
    except Exception as e:  # noqa: BLE001
        print(f"  ! --live: couldn't fetch training data ({e}); using placeholders", file=sys.stderr)
        return {}
    s = lambda v: "--" if v is None else str(v)
    print(f"  live data: {json.dumps(d)}")
    ty = s(d.get("ty"))
    FLAGS["todayDone"] = d.get("td") == 1
    FLAGS["todayPending"] = ty not in ("--", "REST") and d.get("td") != 1
    return {"today": ty, "weeklyMi": s(d.get("wk")), "tomorrow": s(d.get("tm")), "restingHr": s(d.get("rhr")),
            "load": s(d.get("atl")), "hrv": "--" if d.get("hrv") is None else f"{d['hrv']}/{d.get('hs', '--')}"}


def main():
    resolved = json.load(open(os.path.join(ROOT, "design/layout.resolved.json")))
    resolved.pop("usesWeb", None) if "--live" not in sys.argv else None
    if "--live" in sys.argv and resolved.pop("usesWeb", False):
        values = live_values()
        for screen in resolved.values():
            for el in screen:
                if el.get("key") in values and el["kind"] == "text":
                    el["sample"] = el["pre"] + values[el["key"]] + el["suf"]
    bg = Image.open(os.path.join(ROOT, "resources-round-454x454/drawables/background.png")).convert("RGBA")
    active = render(resolved["active"], bg)
    active.save(os.path.join(ROOT, "design/preview.png"))
    aod_path = os.path.join(ROOT, "resources-round-454x454/drawables/aod.png")
    aod_bg = Image.open(aod_path).convert("RGBA") if os.path.exists(aod_path) else None
    if aod_bg:  # black under the baked layers, like the watch
        aod_bg = Image.alpha_composite(Image.new("RGBA", aod_bg.size, (0, 0, 0, 255)), aod_bg)
    aod = render(resolved["aod"], aod_bg)
    aod.save(os.path.join(ROOT, "design/preview-aod.png"))
    # Garmin (Venu 2 and newer, incl. fr965): always-on must use < 10% of the screen's luminance.
    # Conservative estimate: mean of gamma-encoded luma over the round screen.
    px = list(aod.convert("L").get_flattened_data())
    area = math.pi * 227 * 227
    lum = sum(px) / 255 / area * 100
    lit = sum(1 for p in px if p > 8) / area * 100
    print(f"  always-on: {lum:.1f}% luminance, {lit:.1f}% of pixels lit" + ("  ! over Garmin's 10% luminance limit; the watch will blank it" if lum >= 10 else " (limit: under 10% luminance)"))
    print(f"  wrote {os.path.relpath(os.path.join(ROOT, 'design/preview.png'), REPO)}, preview-aod.png")
    if "--diff" in sys.argv:
        ref = Image.open(sys.argv[sys.argv.index("--diff") + 1]).convert("RGBA")
        diff = ImageChops.difference(active.convert("RGB"), ref.convert("RGB"))
        px = sum(1 for p in diff.get_flattened_data() if max(p) > 64)
        ImageChops.invert(diff).save(os.path.join(ROOT, "design/preview-diff.png"))
        print(f"  diff vs {os.path.basename(sys.argv[-1])}: {px} pixels differ by >25% ({px / (454 * 454) * 100:.2f}%)")


if __name__ == "__main__":
    main()
