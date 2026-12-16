#!/usr/bin/env python3
"""Rasterize .otf/.ttf fonts into BMFont (.fnt + .png) bitmap fonts for Connect IQ.

Reads a JSON job list on stdin:
  {"outDir": "resources/fonts", "jobs": [{"id": "F0", "file": "...otf", "size": 100,
    "letterSpacing": 0, "chars": "0123456789:"}]}
Prints JSON metrics per id: {"F0": {"lineHeight": 129, "base": 97, "hheaLineHeight": 128.8}}

Line metrics follow the font's hhea table, which is what Figma uses for "auto" line height,
so a glyph drawn at y = top of the Figma text box lands where Figma shows it.
"""
import json
import math
import os
import sys

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

PAD = 2  # px between glyphs in the atlas (avoids bleeding when the watch filters)


def build(job, out_dir):
    path, size, ls = job["file"], job["size"], float(job.get("letterSpacing", 0))
    chars = sorted(set(job["chars"]) | {" "})

    tt = TTFont(path)
    upm = tt["head"].unitsPerEm
    hhea = tt["hhea"]
    asc = hhea.ascent * size / upm
    line = (hhea.ascent - hhea.descent + hhea.lineGap) * size / upm
    base = round(asc)
    line_h = round(line)

    font = ImageFont.truetype(path, size)
    glyphs = []
    for ch in chars:
        l, t, r, b = font.getbbox(ch, anchor="ls")  # relative to the baseline origin
        w, h = max(0, r - l), max(0, b - t)
        adv = round(font.getlength(ch) + ls)
        glyphs.append({"ch": ch, "l": l, "t": t, "w": w, "h": h, "adv": adv})

    # Simple shelf packing into a power-of-two-wide atlas.
    total = sum((g["w"] + PAD) * (g["h"] + PAD) for g in glyphs)
    width = 64
    while width * width < total * 1.4 or width < max(g["w"] for g in glyphs) + PAD * 2:
        width *= 2
    x = y = PAD
    row_h = 0
    for g in glyphs:
        if x + g["w"] + PAD > width:
            x, y, row_h = PAD, y + row_h + PAD, 0
        g["x"], g["y"] = x, y
        x += g["w"] + PAD
        row_h = max(row_h, g["h"])
    height = 1 << math.ceil(math.log2(y + row_h + PAD))

    # Garmin's font compiler wants an 8-bit grayscale PNG (white glyphs on black = coverage).
    # RGBA atlases lose their anti-aliasing (edges get snapped to fully on, which looks bold).
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    for g in glyphs:
        if g["w"] and g["h"]:
            draw.text((g["x"] - g["l"], g["y"] - g["t"]), g["ch"], font=font, anchor="ls", fill=255)

    img = mask

    fid = job["id"]
    png = f"{fid}.png"
    img.save(os.path.join(out_dir, png))

    name = os.path.splitext(os.path.basename(path))[0]
    lines = [
        f'info face="{name}" size={size} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing={PAD},{PAD}',
        f"common lineHeight={line_h} base={base} scaleW={width} scaleH={height} pages=1 packed=0",
        f'page id=0 file="{png}"',
        f"chars count={len(glyphs)}",
    ]
    for g in glyphs:
        lines.append(
            f"char id={ord(g['ch'])} x={g['x']} y={g['y']} width={g['w']} height={g['h']} "
            f"xoffset={g['l']} yoffset={base + g['t']} xadvance={g['adv']} page=0 chnl=15"
        )
    with open(os.path.join(out_dir, f"{fid}.fnt"), "w") as f:
        f.write("\n".join(lines) + "\n")
    return {"lineHeight": line_h, "base": base, "ascent": asc, "hheaLineHeight": line, "atlas": [width, height], "glyphs": len(glyphs)}


def main():
    req = json.load(sys.stdin)
    out_dir = req["outDir"]
    os.makedirs(out_dir, exist_ok=True)
    print(json.dumps({job["id"]: build(job, out_dir) for job in req["jobs"]}))


if __name__ == "__main__":
    main()
