"""Draws SameWay's app icons and Google Play images into assets/.

The mark: two roads that join into one, with a yellow dot where they go.
Run once with Python 3 and Pillow: python scripts/make-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

GREEN = (11, 110, 79)
WHITE = (255, 255, 255)
YELLOW = (255, 200, 40)
ASSETS = Path(__file__).resolve().parent.parent / "assets"
SCALE = 4  # draw large, then shrink, for smooth edges


def line(draw, a, b, width, fill):
    draw.line([a, b], fill=fill, width=width)
    r = width / 2
    for x, y in (a, b):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def draw_mark(draw, cx, cy, size, road=WHITE, dot=YELLOW):
    """The mark, centred on (cx, cy), about `size` tall."""
    w = size * 0.16
    join = (cx, cy + size * 0.02)
    line(draw, (cx - size * 0.32, cy + size * 0.42), join, int(w), road)
    line(draw, (cx + size * 0.32, cy + size * 0.42), join, int(w), road)
    line(draw, join, (cx, cy - size * 0.14), int(w), road)
    r = size * 0.13
    top = cy - size * 0.42
    draw.ellipse([cx - r, top - r, cx + r, top + r], fill=dot)


def canvas(w, h, bg):
    return Image.new("RGBA", (w * SCALE, h * SCALE), bg)


def save(img, w, h, name, mode="RGBA"):
    img.resize((w, h), Image.LANCZOS).convert(mode).save(ASSETS / name)


def main():
    # Full icon, square, green.
    img = canvas(1024, 1024, GREEN + (255,))
    draw_mark(ImageDraw.Draw(img), 512 * SCALE, 540 * SCALE, 640 * SCALE)
    save(img, 1024, 1024, "icon.png", "RGB")
    save(img, 512, 512, "store/play-icon-512.png", "RGB")

    # Android adaptive icon: the mark must sit in the middle 66%.
    fg = canvas(512, 512, (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(fg), 256 * SCALE, 268 * SCALE, 250 * SCALE)
    save(fg, 512, 512, "android-icon-foreground.png")
    save(canvas(512, 512, GREEN + (255,)), 512, 512, "android-icon-background.png")
    mono = canvas(512, 512, (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(mono), 256 * SCALE, 268 * SCALE, 250 * SCALE, WHITE, WHITE)
    save(mono, 512, 512, "android-icon-monochrome.png")

    # Splash screen image (the mark on its own).
    splash = canvas(1024, 1024, (0, 0, 0, 0))
    draw_mark(ImageDraw.Draw(splash), 512 * SCALE, 540 * SCALE, 640 * SCALE, GREEN, YELLOW)
    save(splash, 1024, 1024, "splash-icon.png")

    # Google Play feature graphic, 1024 x 500.
    fg2 = canvas(1024, 500, GREEN + (255,))
    d = ImageDraw.Draw(fg2)
    draw_mark(d, 230 * SCALE, 255 * SCALE, 300 * SCALE)
    bold = ImageFont.truetype("DejaVuSans-Bold.ttf", 96 * SCALE)
    plain = ImageFont.truetype("DejaVuSans.ttf", 40 * SCALE)
    d.text((420 * SCALE, 150 * SCALE), "SameWay", font=bold, fill=WHITE)
    d.text((424 * SCALE, 280 * SCALE), "Share the ride to work", font=plain, fill=WHITE)
    d.text((424 * SCALE, 335 * SCALE), "and school in Accra", font=plain, fill=WHITE)
    save(fg2, 1024, 500, "store/play-feature-graphic.png", "RGB")


if __name__ == "__main__":
    main()
