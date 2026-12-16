#!/usr/bin/env python3
"""Hero mockup: an all-black Forerunner 965 wearing the face, over a background.

  .venv/bin/python scripts/mockup.py FACE.png OUT.jpg [options]

  --photo BG.jpg        background photo (cropped to 3:2, softened, darkened)   default: solid --color
  --color #0a0a0a       solid background color (or tint under the photo)
  --dim 0.72            photo brightness
  --art ART.png         line art / transparent PNG drawn behind the watch (e.g. the face's mountain)
  --art-color #3a3a3a   recolor the art (keeps its alpha)
  --art-opacity 1       0..1
  --art-height 1.1      art height as a fraction of the image height (trimmed to its visible pixels)
  --art-x 0.5 --art-y 0.55   art center, as fractions of width/height
  --art-thin 0          thin the lines by N px (scaling art up thickens its strokes)
  --x 0.5               watch center (fraction of width)
  --scale 1.5           watch size (1 = the simulator image's native size)

FACE.png is the face frame exported from Figma (any size). The watch body is Garmin's simulator image for the fr965
(from your Connect IQ SDK install), recolored all black.
"""
import colorsys
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

DEVICE = os.path.expanduser("~/Library/Application Support/Garmin/ConnectIQ/Devices/fr965/fr965.png")
SCREEN = (113, 233, 454)  # x, y, size of the display inside the device image (simulator.json)
W, H = 2400, 1600


def opt(name, default, cast=float):
    return cast(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def black_device():
    """All-black 965: yellow strap/START mark -> black rubber, silver bezel -> carbon,
    and the image's opaque white background -> transparent."""
    dev = Image.open(DEVICE).convert("RGBA")
    w, h = dev.size
    rgb = dev.convert("RGB")
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        ImageDraw.floodfill(rgb, corner, (255, 0, 255), thresh=40)
    px, out = rgb.load(), dev.load()
    gone = set()
    for y in range(h):
        for x in range(w):
            if px[x, y] == (255, 0, 255):
                out[x, y] = (0, 0, 0, 0)
                gone.add((x, y))
    # Pockets of white the corner fill can't reach (where the case meets the strap): keep removing
    # light pixels that touch removed background, but stay clear of the bezel's white markings.
    cx, cy = SCREEN[0] + SCREEN[2] / 2, SCREEN[1] + SCREEN[2] / 2
    frontier = list(gone)
    while frontier:
        nxt = []
        for x, y in frontier:
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1), (x + 1, y + 1), (x - 1, y - 1), (x + 1, y - 1), (x - 1, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in gone:
                    r, g, b, a = out[nx, ny]
                    if a and min(r, g, b) > 150 and (nx - cx) ** 2 + (ny - cy) ** 2 > 300 ** 2:
                        out[nx, ny] = (0, 0, 0, 0)
                        gone.add((nx, ny))
                        nxt.append((nx, ny))
        frontier = nxt
    # hard mask of what's watch (1) vs background/screen hole (0); smoothed later at the final size
    keep = dev.getchannel("A").point(lambda v: 255 if v > 0 else 0)
    for y in range(h):
        for x in range(w):
            r, g, b, al = out[x, y]
            if al == 0:
                out[x, y] = (0, 0, 0, 0)  # stray colors in transparent pixels bleed when resized
                continue
            hh, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            yellowish = 0.08 < hh < 0.30
            if yellowish and s > 0.30 and v > 0.12:
                c = int(10 + (v ** 1.8) * 40)  # strap: dark rubber, keep the groove shading
            elif (yellowish and s > 0.06) or (s < 0.12 and v < 0.85):
                c = int(255 * (v ** 1.55) * 0.82)  # metal + strap reflections -> carbon DLC
            else:
                continue
            out[x, y] = (c, c, int(c * 1.03), al)
    return dev, keep


def smooth_cutout(dev, keep, size, smooth=1.0, inset=0.35):
    """Resize the device to `size` with a precise, smooth edge.

    The hard pixel mask is traced at 4x the final size, blurred by `smooth` source pixels to round off
    the pixel stair-steps, thresholded into a crisp outline pulled in by `inset` source pixels (drops
    the last traces of the old white background), then box-filtered down so the edge is anti-aliased
    by exact coverage. Edge colors come from the watch body just inside the outline, never from the
    old background.
    """
    import numpy as np

    W, H = dev.size
    S = size[0] / W
    k = 4
    hi = keep.resize((size[0] * k, size[1] * k), Image.BICUBIC)
    hi = hi.filter(ImageFilter.GaussianBlur(smooth * S * k))
    # threshold above 50% = move the outline inward by ~inset px (blur profile is ~linear near the edge)
    thr = int(128 + min(110, inset * 255 / (2.5 * smooth)))
    hi = hi.point(lambda v: 255 if v >= thr else 0)
    alpha = hi.resize(size, Image.BOX)

    # colors: bleed the body 3px past the outline (normalized blur of the eroded interior)
    inner = np.asarray(keep.filter(ImageFilter.MinFilter(5)), dtype=np.float32) / 255
    rgb = np.asarray(dev.convert("RGB"), dtype=np.float32)
    def blur(a, r):
        im = Image.fromarray(np.clip(a + 0.5, 0, 255).astype(np.uint8), "L")
        return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=np.float32)
    wsum = blur(inner * 255, 3) / 255
    bled = np.stack([blur(rgb[..., c] * inner, 3) for c in range(3)], -1) / np.maximum(wsum, 1e-4)[..., None]
    out = np.where(inner[..., None] > 0.99, rgb, bled)
    col = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB").resize(size, Image.LANCZOS)
    col.putalpha(alpha)
    return col


def make_watch(face_path, S):
    """Recolored device at scale S with the face in the screen (face resized straight to its final size)."""
    dev, keep = black_device()
    sx, sy, ss = SCREEN
    size = (int(dev.width * S), int(dev.height * S))
    dev = smooth_cutout(dev, keep, size)
    fs = int(ss * S)
    face = Image.open(face_path).convert("RGBA").resize((fs, fs), Image.LANCZOS)
    mask = Image.new("L", (fs * 4, fs * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, fs * 4 - 1, fs * 4 - 1), fill=255)
    mask = mask.resize((fs, fs), Image.LANCZOS)
    under = Image.new("RGBA", size, (0, 0, 0, 0))
    under.paste(face, (int(sx * S), int(sy * S)), mask)
    watch = Image.alpha_composite(under, dev)
    # glass: faint highlight across the top of the screen
    glass = Image.new("L", (fs, fs), 0)
    ImageDraw.Draw(glass).ellipse((-fs * 0.3, -fs * 0.85, fs * 1.3, fs * 0.42), fill=22)
    glass = ImageChops.multiply(glass.filter(ImageFilter.GaussianBlur(30 * S)), mask)
    hl = Image.new("RGBA", size, (0, 0, 0, 0))
    hl.paste(Image.new("RGBA", (fs, fs), (255, 255, 255, 255)), (int(sx * S), int(sy * S)), glass)
    return Image.alpha_composite(watch, hl)


def background():
    color = hex_rgb(opt("--color", "#0a0a0a", str))
    photo = opt("--photo", None, str)
    if not photo:
        return Image.new("RGBA", (W, H), color + (255,))
    bg = Image.open(photo).convert("RGB")
    k = max(W / bg.width, H / bg.height)
    bg = bg.resize((int(bg.width * k), int(bg.height * k)), Image.LANCZOS)
    left, top = (bg.width - W) // 2, (bg.height - H) // 2
    bg = bg.crop((left, top, left + W, top + H)).filter(ImageFilter.GaussianBlur(6))
    bg = ImageEnhance.Brightness(bg).enhance(opt("--dim", 0.72))
    vig = Image.new("L", (W, H), 0)
    ImageDraw.Draw(vig).ellipse((-W * 0.25, -H * 0.35, W * 1.25, H * 1.35), fill=255)
    vig = vig.filter(ImageFilter.GaussianBlur(220))
    return Image.composite(bg, Image.new("RGB", (W, H), color), vig).convert("RGBA")


def art_layer():
    path = opt("--art", None, str)
    if not path:
        return None
    art = Image.open(path).convert("RGBA")
    art = art.crop(art.getchannel("A").getbbox())  # trim to the visible drawing
    th = int(H * opt("--art-height", 1.1))
    art = art.resize((int(art.width * th / art.height), th), Image.LANCZOS)
    a = art.getchannel("A")
    thin = int(opt("--art-thin", 0))
    if thin:
        a = a.filter(ImageFilter.MinFilter(thin * 2 + 1)).filter(ImageFilter.GaussianBlur(0.8))
    a = a.point(lambda v: int(v * opt("--art-opacity", 1.0)))
    color = opt("--art-color", None, str)
    if color:
        art = Image.new("RGBA", art.size, hex_rgb(color) + (255,))
    art.putalpha(a)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    x, y = int(W * opt("--art-x", 0.5) - art.width / 2), int(H * opt("--art-y", 0.55) - art.height / 2)
    layer.paste(art, (x, y), art)
    return layer


def main():
    face_path, out_path = sys.argv[1:3]
    out = background()
    art = art_layer()
    if art:
        out = Image.alpha_composite(out, art)
    watch = make_watch(face_path, opt("--scale", 1.5))
    wx, wy = int(W * opt("--x", 0.5) - watch.width / 2), int((H - watch.height) / 2)
    # drop shadow: a wide soft one plus a tighter one close to the watch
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
