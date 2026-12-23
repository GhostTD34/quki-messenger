"""Generate crisp, vibrant local demo artwork (avatars, posts, stories, chat media)
so Quki looks alive out of the box with zero external URL dependencies."""
from pathlib import Path
import math
from PIL import Image, ImageDraw, ImageFilter


def _lerp(a: int, b: int, t: float) -> int:
    return int(a + (b - a) * t)


def _gradient_bg(w: int, h: int, c1: tuple, c2: tuple, c3: tuple = None) -> Image.Image:
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        ty = y / max(1, h - 1)
        for x in range(w):
            tx = x / max(1, w - 1)
            t = 0.55 * ty + 0.45 * tx
            if c3 is None:
                r = _lerp(c1[0], c2[0], t)
                g = _lerp(c1[1], c2[1], t)
                b = _lerp(c1[2], c2[2], t)
            else:
                if t < 0.5:
                    k = t * 2
                    r = _lerp(c1[0], c2[0], k)
                    g = _lerp(c1[1], c2[1], k)
                    b = _lerp(c1[2], c2[2], k)
                else:
                    k = (t - 0.5) * 2
                    r = _lerp(c2[0], c3[0], k)
                    g = _lerp(c2[1], c3[1], k)
                    b = _lerp(c2[2], c3[2], k)
            px[x, y] = (r, g, b)
    return img


def _add_glow_orbs(img: Image.Image, orbs: list) -> Image.Image:
    base = img.convert("RGBA")
    overlay = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    w, h = base.size
    for cx, cy, rad, color in orbs:
        x0, y0 = int(cx * w - rad * w), int(cy * h - rad * w)
        x1, y1 = int(cx * w + rad * w), int(cy * h + rad * w)
        draw.ellipse([x0, y0, x1, y1], fill=color)
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=int(min(w, h) * 0.12)))
    return Image.alpha_composite(base, overlay).convert("RGB")


def _draw_geometric_scene(img: Image.Image, style: str) -> Image.Image:
    base = img.convert("RGBA")
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    w, h = base.size

    if style == "neon_city":
        # Stylized night skyline + glowing horizon moon
        d.ellipse([int(w * 0.55), int(h * 0.15), int(w * 0.85), int(h * 0.45)], fill=(255, 110, 199, 170))
        d.ellipse([int(w * 0.58), int(h * 0.18), int(w * 0.82), int(h * 0.42)], fill=(255, 210, 240, 210))
        # Horizon reflection lines
        for i in range(12):
            y = int(h * 0.68 + i * (h * 0.024))
            d.line([(0, y), (w, y)], fill=(6, 182, 212, max(20, 120 - i * 8)), width=2)
        # Skyline silhouettes
        buildings = [
            (0.03, 0.42, 0.14), (0.13, 0.32, 0.23), (0.24, 0.48, 0.35),
            (0.36, 0.28, 0.48), (0.49, 0.40, 0.59), (0.60, 0.35, 0.72),
            (0.73, 0.46, 0.86), (0.85, 0.30, 0.98)
        ]
        for bx1, by, bx2 in buildings:
            x1, y1, x2, y2 = int(bx1 * w), int(by * h), int(bx2 * w), int(h * 0.68)
            d.rectangle([x1, y1, x2, y2], fill=(12, 10, 28, 235), outline=(124, 58, 237, 130), width=2)
            # Windows
            for wy in range(y1 + 14, y2 - 12, 18):
                for wx in range(x1 + 10, x2 - 10, 16):
                    if (wx + wy) % 3 != 0:
                        col = (6, 182, 212, 180) if (wx * wy) % 2 == 0 else (236, 72, 153, 175)
                        d.rectangle([wx, wy, wx + 6, wy + 8], fill=col)

    elif style == "aurora_peaks":
        # Flowing ribbon waves + mountain ridges
        for k in range(5):
            pts = []
            for x in range(0, w + 20, 20):
                y = int(h * (0.22 + k * 0.06) + math.sin(x * 0.012 + k * 0.9) * (h * 0.07))
                pts.append((x, y))
            d.line(pts, fill=(56, 239, 125, 95 + k * 15) if k % 2 == 0 else (6, 182, 212, 110), width=14)
        # Stars
        for i in range(45):
            sx = (i * 173 + 37) % w
            sy = (i * 97 + 19) % int(h * 0.55)
            r = 2 if i % 3 == 0 else 1
            d.ellipse([sx - r, sy - r, sx + r, sy + r], fill=(255, 255, 255, 210))
        # Mountain layers
        d.polygon([(0, h), (0, int(h * 0.68)), (int(w * 0.25), int(h * 0.45)), (int(w * 0.52), int(h * 0.66)),
                   (int(w * 0.78), int(h * 0.42)), (w, int(h * 0.60)), (w, h)], fill=(15, 23, 42, 210))
        d.polygon([(0, h), (0, int(h * 0.78)), (int(w * 0.35), int(h * 0.58)), (int(w * 0.65), int(h * 0.75)),
                   (int(w * 0.88), int(h * 0.56)), (w, int(h * 0.72)), (w, h)], fill=(8, 12, 24, 245))

    elif style == "glass_rings":
        # Abstract 3D glass rings & floating spheres
        cx, cy = w // 2, h // 2
        for rad, col, width in [
            (int(min(w, h) * 0.36), (255, 255, 255, 90), 18),
            (int(min(w, h) * 0.26), (236, 72, 153, 140), 14),
            (int(min(w, h) * 0.16), (6, 182, 212, 170), 10),
        ]:
            d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], outline=col, width=width)
        # Floating glass pills
        d.rounded_rectangle([int(w * 0.12), int(h * 0.15), int(w * 0.48), int(h * 0.30)], radius=32,
                            fill=(255, 255, 255, 38), outline=(255, 255, 255, 110), width=2)
        d.rounded_rectangle([int(w * 0.50), int(h * 0.70), int(w * 0.88), int(h * 0.85)], radius=32,
                            fill=(255, 255, 255, 38), outline=(255, 255, 255, 110), width=2)

    elif style == "sunset_ocean":
        # Golden sunset sun + ocean ripples
        cx, cy = w // 2, int(h * 0.44)
        rad = int(min(w, h) * 0.22)
        d.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=(255, 214, 102, 225))
        d.rectangle([0, int(h * 0.56), w, h], fill=(18, 12, 36, 180))
        for i in range(18):
            y = int(h * 0.58 + i * (h * 0.022))
            span = int(w * (0.34 - i * 0.014))
            if span > 15:
                d.rounded_rectangle([cx - span, y, cx + span, y + 6], radius=3,
                                    fill=(255, 159, 104, max(40, 210 - i * 9)))

    elif style == "coffee_vibe":
        # Minimalist warm aesthetic studio table with cup ring
        cx, cy = w // 2, h // 2
        r1 = int(min(w, h) * 0.30)
        r2 = int(min(w, h) * 0.22)
        d.ellipse([cx - r1, cy - r1, cx + r1, cy + r1], fill=(255, 245, 235, 36), outline=(255, 228, 196, 140), width=4)
        d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], fill=(64, 34, 24, 210), outline=(245, 208, 169, 190), width=8)
        # Latte heart art
        d.ellipse([cx - 38, cy - 34, cx + 2, cy + 6], fill=(255, 244, 230, 190))
        d.ellipse([cx - 2, cy - 34, cx + 38, cy + 6], fill=(255, 244, 230, 190))
        d.polygon([(cx - 36, cy - 8), (cx + 36, cy - 8), (cx, cy + 44)], fill=(255, 244, 230, 190))

    elif style == "cyber_vinyl":
        # Vinyl record + neon equalizer bars
        cx, cy = w // 2, int(h * 0.44)
        r_out = int(min(w, h) * 0.31)
        d.ellipse([cx - r_out, cy - r_out, cx + r_out, cy + r_out], fill=(10, 10, 18, 240), outline=(168, 85, 247, 170), width=5)
        for rr in [0.25, 0.21, 0.17]:
            r = int(min(w, h) * rr)
            d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 255, 255, 45), width=2)
        r_in = int(min(w, h) * 0.11)
        d.ellipse([cx - r_in, cy - r_in, cx + r_in, cy + r_in], fill=(236, 72, 153, 230))
        d.ellipse([cx - 12, cy - 12, cx + 12, cy + 12], fill=(10, 10, 18, 255))
        # Equalizer bars at bottom
        bars = 14
        bar_w = int(w * 0.04)
        start_x = int(w * 0.12)
        gap = int((w * 0.76) / bars)
        heights = [0.06, 0.12, 0.18, 0.10, 0.20, 0.15, 0.22, 0.16, 0.11, 0.19, 0.14, 0.09, 0.15, 0.07]
        for i, bh in enumerate(heights):
            x = start_x + i * gap
            y_top = int(h * (0.90 - bh))
            col = (6, 182, 212, 210) if i % 2 == 0 else (236, 72, 153, 210)
            d.rounded_rectangle([x, y_top, x + bar_w, int(h * 0.90)], radius=6, fill=col)

    return Image.alpha_composite(base, layer).convert("RGB")


def _make_avatar(path: Path, c1: tuple, c2: tuple, ring_col: tuple, shape: str):
    if path.exists():
        return
    img = _gradient_bg(256, 256, c1, c2)
    img = _add_glow_orbs(img, [(0.25, 0.25, 0.35, (*ring_col, 150)), (0.8, 0.8, 0.3, (255, 255, 255, 90))])
    base = img.convert("RGBA")
    d = ImageDraw.Draw(base)
    # Stylish minimalist silhouette/emblem
    if shape == "person":
        d.ellipse([86, 56, 170, 140], fill=(255, 255, 255, 220))
        d.pieslice([44, 146, 212, 280], 180, 360, fill=(255, 255, 255, 200))
    elif shape == "spark":
        pts = [(128, 42), (152, 104), (214, 128), (152, 152), (128, 214), (104, 152), (42, 128), (104, 104)]
        d.polygon(pts, fill=(255, 255, 255, 230))
    elif shape == "wave":
        d.ellipse([60, 60, 196, 196], outline=(255, 255, 255, 220), width=16)
        d.ellipse([96, 96, 160, 160], fill=(255, 255, 255, 220))
    elif shape == "group":
        d.ellipse([60, 74, 122, 136], fill=(255, 255, 255, 200))
        d.ellipse([134, 74, 196, 136], fill=(255, 255, 255, 230))
        d.rounded_rectangle([42, 146, 214, 210], radius=32, fill=(255, 255, 255, 195))
    elif shape == "bolt":
        pts = [(146, 36), (76, 136), (126, 136), (110, 220), (180, 118), (130, 118)]
        d.polygon(pts, fill=(255, 255, 255, 235))
    base.convert("RGB").save(path, "JPEG", quality=92)


def ensure_seed_media(uploads_dir: Path, assets_dir: Path):
    seed_dir = uploads_dir / "seed"
    seed_dir.mkdir(parents=True, exist_ok=True)

    # Create clean cropped PNG logo from quki-logo.jpg if present (skip when assets_dir is read-only)
    logo_jpg = assets_dir / "quki-logo.jpg"
    logo_png = assets_dir / "quki-logo.png"
    if logo_jpg.exists() and not logo_png.exists():
        try:
            assets_dir.mkdir(parents=True, exist_ok=True)
            im = Image.open(logo_jpg).convert("RGBA")
            w, h = im.size
            # Slight center crop to make the squircle icon pop nicely in small nav/favicons
            pad = int(min(w, h) * 0.14)
            cropped = im.crop((pad, pad, w - pad, h - pad)).resize((256, 256), Image.Resampling.LANCZOS)
            cropped.save(logo_png, "PNG")
        except OSError:
            pass

    # Avatars
    avatars = [
        ("av_alex.jpg", (99, 102, 241), (6, 182, 212), (167, 139, 250), "person"),
        ("av_mira.jpg", (236, 72, 153), (124, 58, 237), (251, 113, 133), "spark"),
        ("av_timur.jpg", (16, 185, 129), (14, 165, 233), (52, 211, 153), "wave"),
        ("av_sofia.jpg", (249, 115, 22), (236, 72, 153), (251, 191, 36), "person"),
        ("av_group.jpg", (124, 58, 237), (236, 72, 153), (6, 182, 212), "group"),
        ("av_channel.jpg", (14, 165, 233), (99, 102, 241), (56, 189, 248), "bolt"),
    ]
    for name, c1, c2, rc, sh in avatars:
        _make_avatar(seed_dir / name, c1, c2, rc, sh)

    # Posts & Stories artwork (square 800x800 for posts, portrait 720x1100 for stories)
    artworks = [
        ("post_neon_city.jpg", 800, 800, (18, 12, 42), (91, 33, 182), (219, 39, 119),
         [(0.2, 0.25, 0.35, (6, 182, 212, 110)), (0.78, 0.3, 0.32, (236, 72, 153, 130))], "neon_city"),
        ("post_aurora.jpg", 800, 800, (8, 20, 44), (13, 71, 96), (16, 185, 129),
         [(0.3, 0.3, 0.4, (52, 211, 153, 110)), (0.75, 0.2, 0.35, (124, 58, 237, 110))], "aurora_peaks"),
        ("post_glass.jpg", 800, 800, (30, 15, 70), (124, 58, 237), (6, 182, 212),
         [(0.25, 0.2, 0.35, (236, 72, 153, 130)), (0.8, 0.75, 0.38, (56, 189, 248, 130))], "glass_rings"),
        ("post_sunset.jpg", 800, 800, (49, 16, 66), (225, 29, 72), (251, 146, 60),
         [(0.5, 0.4, 0.35, (253, 224, 71, 120))], "sunset_ocean"),
        ("post_coffee.jpg", 800, 800, (36, 22, 18), (92, 52, 36), (180, 118, 78),
         [(0.7, 0.2, 0.4, (251, 191, 36, 95))], "coffee_vibe"),
        ("post_vinyl.jpg", 800, 800, (14, 12, 32), (88, 28, 135), (14, 116, 144),
         [(0.25, 0.3, 0.35, (236, 72, 153, 125)), (0.8, 0.7, 0.32, (6, 182, 212, 125))], "cyber_vinyl"),
        ("post_tokyo.jpg", 800, 800, (18, 12, 42), (91, 33, 182), (219, 39, 119),
         [(0.22, 0.28, 0.36, (6, 182, 212, 115)), (0.76, 0.32, 0.30, (236, 72, 153, 125))], "neon_city"),
        ("post_brutalist.jpg", 800, 800, (24, 26, 36), (62, 68, 86), (112, 122, 144),
         [(0.3, 0.22, 0.38, (251, 191, 36, 75)), (0.78, 0.74, 0.34, (56, 189, 248, 85))], "glass_rings"),
        ("post_lake.jpg", 800, 800, (8, 20, 44), (13, 71, 96), (16, 185, 129),
         [(0.35, 0.32, 0.42, (52, 211, 153, 105)), (0.72, 0.22, 0.32, (59, 130, 246, 105))], "aurora_peaks"),
        ("post_espresso.jpg", 800, 800, (36, 22, 18), (92, 52, 36), (180, 118, 78),
         [(0.68, 0.22, 0.40, (251, 191, 36, 95))], "coffee_vibe"),
        # Stories (portrait)
        ("story_mira.jpg", 640, 1024, (26, 10, 56), (147, 51, 234), (236, 72, 153),
         [(0.3, 0.25, 0.4, (6, 182, 212, 130)), (0.7, 0.72, 0.4, (244, 114, 182, 130))], "neon_city"),
        ("story_timur.jpg", 640, 1024, (8, 18, 38), (15, 118, 110), (59, 130, 246),
         [(0.5, 0.3, 0.42, (52, 211, 153, 125))], "aurora_peaks"),
        ("story_sofia.jpg", 640, 1024, (45, 12, 48), (219, 39, 119), (249, 115, 22),
         [(0.5, 0.42, 0.38, (253, 224, 71, 125))], "sunset_ocean"),
        ("story_alex.jpg", 640, 1024, (15, 12, 38), (79, 70, 229), (6, 182, 212),
         [(0.3, 0.35, 0.4, (168, 85, 247, 130))], "cyber_vinyl"),
        # Secret chat photo
        ("secret_drop.jpg", 720, 720, (24, 12, 54), (168, 85, 247), (236, 72, 153),
         [(0.5, 0.5, 0.42, (6, 182, 212, 150))], "glass_rings"),
    ]
    for fname, w, h, c1, c2, c3, orbs, style in artworks:
        p = seed_dir / fname
        if not p.exists():
            im = _gradient_bg(w, h, c1, c2, c3)
            im = _add_glow_orbs(im, orbs)
            im = _draw_geometric_scene(im, style)
            im.save(p, "JPEG", quality=90)
