#!/usr/bin/env python3
"""Hero mockup: an all-black Forerunner 965 wearing the face, over a background photo.

  .venv/bin/python scripts/mockup.py FACE.png BACKGROUND.jpg OUT.png [--x 0.68] [--scale 1.5]

FACE.png     the face frame exported from Figma (circle, any size; it's resized to the screen)
BACKGROUND   any photo; it's cropped to 3:2, softened and darkened
The watch body is Garmin's simulator image for the fr965 (from your Connect IQ SDK install),
with the yellow strap recolored to black.
"""
import colorsys
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

DEVICE = os.path.expanduser("~/Library/Application Support/Garmin/ConnectIQ/Devices/fr965/fr965.png")
SCREEN = (113, 233, 454)  # x, y, size of the display inside the device image (simulator.json)


def arg(name, default):
    return float(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def black_strap(dev):
    """All-black 965: yellow strap/START mark -> black rubber, silver bezel -> carbon,
    and the image's opaque white background -> transparent."""
    # 1) white background -> transparent (flood from the corners so white text on the watch survives)
    W, H = dev.size
    key = Image.new("L", (W, H), 0)
    rgb = dev.convert("RGB")
    for corner in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)]:
        ImageDraw.floodfill(rgb, corner, (255, 0, 255), thresh=40)
    px, out = rgb.load(), dev.load()
    for y in range(H):
        for x in range(W):
            if px[x, y] == (255, 0, 255):
                out[x, y] = (0, 0, 0, 0)
    # pull the cut edge in 1px (drops the white fringe), then soften it
    a = dev.getchannel("A").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    dev.putalpha(a)
    # 2) recolor
    for y in range(H):
        for x in range(W):
            r, g, b, al = out[x, y]
            if al == 0:
                continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            yellowish = 0.08 < h < 0.30
            if yellowish and s > 0.30 and v > 0.12:
                c = int(10 + (v ** 1.8) * 40)  # strap: dark rubber, keep the groove shading
            elif yellowish and s > 0.06:
                c = int(255 * (v ** 1.55) * 0.82)  # strap reflections on the case: neutralize like metal
            elif s < 0.12 and v < 0.85:
                c = int(255 * (v ** 1.55) * 0.82)  # silver/grey metal -> carbon DLC (continuous, no speckle)
            else:
                continue
            out[x, y] = (c, c, int(c * 1.03), al)
    # transparent pixels carry stray colors (e.g. red in the screen hole) that bleed when resized
    for y in range(H):
        for x in range(W):
            if out[x, y][3] == 0:
                out[x, y] = (0, 0, 0, 0)
    return dev


def main():
    face_path, bg_path, out_path = sys.argv[1:4]
    S = arg("--scale", 1.5)
    xpos = arg("--x", 0.68)
    W, H = int(2400), int(1600)

    # background: cover-crop to 3:2, soften, darken
    bg = Image.open(bg_path).convert("RGB")
    k = max(W / bg.width, H / bg.height)
    bg = bg.resize((int(bg.width * k), int(bg.height * k)), Image.LANCZOS)
    left, top = (bg.width - W) // 2, (bg.height - H) // 2
    bg = bg.crop((left, top, left + W, top + H)).filter(ImageFilter.GaussianBlur(6))
    bg = ImageEnhance.Brightness(bg).enhance(0.72)
    # vignette
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).ellipse((-W * 0.25, -H * 0.35, W * 1.25, H * 1.35), fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(220))
    bg = Image.composite(bg, Image.new("RGB", (W, H), (0, 0, 0)), vig).convert("RGBA")

    # watch: recolored device + face in the screen hole
    dev = black_strap(Image.open(DEVICE).convert("RGBA"))
    sx, sy, ss = SCREEN
    face = Image.open(face_path).convert("RGBA").resize((ss, ss), Image.LANCZOS)
    mask = Image.new("L", (ss * 4, ss * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, ss * 4 - 1, ss * 4 - 1), fill=255)
    mask = mask.resize((ss, ss), Image.LANCZOS)
    under = Image.new("RGBA", dev.size, (0, 0, 0, 0))
    under.paste(face, (sx, sy), mask)
    watch = Image.alpha_composite(under, dev)

    # glass: faint highlight across the top of the screen
    glass = Image.new("L", (ss, ss), 0)
    ImageDraw.Draw(glass).ellipse((-ss * 0.3, -ss * 0.85, ss * 1.3, ss * 0.42), fill=22)
    glass = ImageChops.multiply(glass.filter(ImageFilter.GaussianBlur(30)), mask)
    hl = Image.new("RGBA", dev.size, (0, 0, 0, 0))
    hl.paste(Image.new("RGBA", (ss, ss), (255, 255, 255, 255)), (sx, sy), glass)
    watch = Image.alpha_composite(watch, hl)

    # scale up (face is exported larger than the screen and resized, so it stays crisp-ish)
    if S != 1:
        big_face = Image.open(face_path).convert("RGBA").resize((int(ss * S), int(ss * S)), Image.LANCZOS)
        watch = watch.resize((int(dev.width * S), int(dev.height * S)), Image.LANCZOS)
        bm = mask.resize(big_face.size, Image.LANCZOS)
        crisp = Image.new("RGBA", watch.size, (0, 0, 0, 0))
        crisp.paste(big_face, (int(sx * S), int(sy * S)), bm)
        # crisp face under the scaled bezel, then the glass highlight again
        dev_big = black_strap(Image.open(DEVICE).convert("RGBA")).resize(watch.size, Image.LANCZOS)
        watch = Image.alpha_composite(Image.alpha_composite(crisp, dev_big), hl.resize(watch.size, Image.LANCZOS))

    wx = int(W * xpos - watch.width / 2)
    wy = int((H - watch.height) / 2)
    # drop shadow: a wide soft one plus a tighter one close to the watch
    out = bg
    for dx, dy, blur, op in [(40, 70, 70, 0.85), (14, 24, 16, 0.7)]:
        sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        alpha = watch.getchannel("A").point(lambda a, op=op: int(a * op))
        sh.paste(Image.new("RGBA", watch.size, (0, 0, 0, 255)), (wx + dx, wy + dy), alpha)
        out = Image.alpha_composite(out, sh.filter(ImageFilter.GaussianBlur(blur)))
    out.alpha_composite(watch, (wx, wy))
    out.convert("RGB").save(out_path, quality=92)
    print(f"  wrote {out_path} ({W}x{H})")


if __name__ == "__main__":
    main()
