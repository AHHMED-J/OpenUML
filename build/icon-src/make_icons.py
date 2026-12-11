"""
Builds the application and document icons from the logo artwork.

    python3 build/icon-src/make_icons.py        (needs Pillow and NumPy)

The logo source is a photo-like JPEG of the panther drawing on a cream rounded square. The drawing
is lifted off its background as two layers (dark ink, light highlights such as the eyes) and laid on
a freshly drawn rounded square, so every size gets crisp edges and the platform's margins:

- macOS: 824 x 824 body on a 1024 canvas with the standard drop shadow (build/icon.icns, icon.png)
- Windows / Linux: nearly full-bleed body (build/icon.ico, build/icons/<n>x<n>.png)
- 48 px and below: a closer crop on the head, which stays legible where the full drawing is noise
- .mdj documents: a page with a folded corner and the head (build/document.icns, document.ico)
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
BUILD = HERE.parent
RESOURCES = BUILD.parent / 'resources'

# Where the cream square sits in the source picture, and the drawing inside it (square coordinates).
SOURCE_SQUARE = (355, 93, 970, 710)
DRAWING_MARGIN = 30  # the square's bevel and shadow are within this band
HEAD_CROP = (95, 30, 455, 390)  # square coordinates of the head, for the small sizes

BG = 228  # luminance of the cream background in the source
INK = (24, 22, 20)
LIGHT = (252, 251, 244)
CREAM_TOP = (240, 237, 218)
CREAM_BOTTOM = (226, 222, 199)
SS = 4  # supersampling for anti-aliased shapes


def drawing_layers() -> tuple[Image.Image, Image.Image]:
    """The drawing as RGBA ink (darker than the background) and light (lighter) layers, square-sized."""
    square = Image.open(HERE / 'logo-source.jpg').convert('RGB').crop(SOURCE_SQUARE)
    lum = np.asarray(square.convert('L')).astype(np.float32)
    h, w = lum.shape
    inside = np.zeros((h, w), np.float32)
    m = DRAWING_MARGIN
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((m, m, w - m, h - m), radius=90, fill=255)
    inside = np.asarray(mask.filter(ImageFilter.GaussianBlur(4))).astype(np.float32) / 255

    ink_alpha = np.clip((BG - 6 - lum) / (BG - 6 - 18), 0, 1) * inside
    # Highlights only within the animal (near ink), not on the paper.
    near_ink = np.asarray(Image.fromarray((ink_alpha > 0.25).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9))) / 255
    light_alpha = np.clip((lum - BG - 5) / (255 - BG - 5), 0, 1) * inside * near_ink

    def layer(color: tuple[int, int, int], alpha: np.ndarray) -> Image.Image:
        img = Image.new('RGBA', (w, h), color + (0,))
        img.putalpha(Image.fromarray((alpha * 255).round().astype(np.uint8)))
        return img

    return layer(INK, ink_alpha), layer(LIGHT, light_alpha)


def squircle_mask(size: int, body: int, offset: int) -> Image.Image:
    """Anti-aliased superellipse (n = 5, the continuous-corner look of app icons)."""
    big = size * SS
    yy, xx = np.mgrid[0:big, 0:big].astype(np.float32)
    r = body * SS / 2
    c = offset * SS + r
    inside = (np.abs((xx + 0.5 - c) / r) ** 5 + np.abs((yy + 0.5 - c) / r) ** 5) <= 1
    return Image.fromarray(inside.astype(np.uint8) * 255).resize((size, size), Image.LANCZOS)


def cream(size: int) -> Image.Image:
    t = np.linspace(0, 1, size, dtype=np.float32)[:, None, None]
    grad = np.array(CREAM_TOP, np.float32) * (1 - t) + np.array(CREAM_BOTTOM, np.float32) * t
    return Image.fromarray(np.broadcast_to(grad, (size, size, 3)).round().astype(np.uint8)).convert('RGBA')


def crop_fade(width: int, height: int) -> np.ndarray:
    """Fades a crop out toward its bottom and right edges, so the neck does not end in a straight cut."""
    x = np.linspace(0, 1, width, dtype=np.float32)[None, :]
    y = np.linspace(0, 1, height, dtype=np.float32)[:, None]
    fade_x = np.clip((1 - x) / 0.22, 0, 1)
    fade_y = np.clip((1 - y) / 0.30, 0, 1)
    return (fade_x * fade_y) ** 1.5


def place(canvas: Image.Image, layers: tuple[Image.Image, Image.Image], box: tuple[int, int, int, int], crop: tuple[int, int, int, int] | None) -> None:
    left, top, width, height = box
    for i, layer in enumerate(layers):
        part = layer.crop(crop) if crop else layer
        part = part.resize((width, height), Image.LANCZOS)
        alpha = np.asarray(part.getchannel('A')).astype(np.float32) / 255
        if crop:
            alpha *= crop_fade(width, height)
        if i == 0 and width <= 48:
            # Tiny sizes: the stippled ink averages to grey; darken it so the head reads as a shape.
            alpha = alpha ** 0.55
        part.putalpha(Image.fromarray((alpha * 255).round().astype(np.uint8)))
        if width >= 128:
            part = part.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
        canvas.alpha_composite(part, (left, top))


def app_icon(size: int, platform: str, layers, small: bool) -> Image.Image:
    """`platform` 'mac' (824/1024 body, shadow) or 'full' (Windows/Linux, almost full-bleed)."""
    body = round(size * (824 / 1024 if platform == 'mac' else 0.94))
    offset = (size - body) // 2
    mask = squircle_mask(size, body, offset)
    tile = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    face = cream(size)
    if small:
        # Head only, filling most of the tile.
        inset = round(body * 0.06)
        place(face, layers, (offset + inset, offset + inset, body - 2 * inset, body - 2 * inset), HEAD_CROP)
    else:
        place(face, layers, (offset, offset, body, body), None)
    tile.paste(face, (0, 0), mask)
    if platform == 'mac' and size >= 64:
        shadow = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        shadow.putalpha(mask.point(lambda a: a * 0.32))
        shadow = ImageChops.offset(shadow, 0, round(size * 12 / 1024)).filter(ImageFilter.GaussianBlur(size * 14 / 1024))
        shadow.alpha_composite(tile)
        tile = shadow
    return tile


def document_icon(size: int, layers) -> Image.Image:
    """A page with a folded corner and the head, for .mdj files."""
    big = size * SS
    page = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(page)
    l, t, r, b = big * 0.19, big * 0.08, big * 0.81, big * 0.92
    fold = (r - l) * 0.28
    outline = (150, 146, 128, 255)
    d.polygon([(l, t), (r - fold, t), (r, t + fold), (r, b), (l, b)], fill=(252, 251, 246, 255), outline=outline, width=max(SS, big // 128))
    d.polygon([(r - fold, t), (r - fold, t + fold), (r, t + fold)], fill=(226, 222, 199, 255), outline=outline, width=max(SS, big // 128))
    page = page.resize((size, size), Image.LANCZOS)
    head = round(size * 0.46)
    place(page, layers, ((size - head) // 2, round(size * 0.40), head, head), HEAD_CROP)
    return page


def save_ico(path: Path, images: dict[int, Image.Image]) -> None:
    sizes = sorted(images)
    largest = images[sizes[-1]]
    largest.save(path, format='ICO', sizes=[(s, s) for s in sizes], append_images=[images[s] for s in sizes[:-1]])


def main() -> None:
    layers = drawing_layers()
    (BUILD / 'icons').mkdir(exist_ok=True)
    RESOURCES.mkdir(exist_ok=True)

    mac = {s: app_icon(s, 'mac', layers, small=s <= 48) for s in (16, 32, 64, 128, 256, 512, 1024)}
    full = {s: app_icon(s, 'full', layers, small=s <= 48) for s in (16, 24, 32, 48, 64, 128, 256, 512, 1024)}
    doc = {s: document_icon(s, layers) for s in (16, 32, 48, 64, 128, 256, 512, 1024)}

    mac[1024].save(BUILD / 'icon.png')
    mac[1024].save(BUILD / 'icon.icns', append_images=[mac[s] for s in (16, 32, 64, 128, 256, 512)])
    save_ico(BUILD / 'icon.ico', {s: full[s] for s in (16, 24, 32, 48, 64, 128, 256)})
    for s in (16, 24, 32, 48, 64, 128, 256, 512, 1024):
        full[s].save(BUILD / 'icons' / f'{s}x{s}.png')
    full[512].save(RESOURCES / 'icon.png')

    doc[1024].save(BUILD / 'document.icns', append_images=[doc[s] for s in (16, 32, 64, 128, 256, 512)])
    save_ico(BUILD / 'document.ico', {s: doc[s] for s in (16, 32, 48, 64, 128, 256)})
    print('icons written to', BUILD, 'and', RESOURCES)


def head_picture(size: int, layers) -> Image.Image:
    """The panther head alone on a transparent background (no cream square), `size` px square.

    The ink and the light highlights are composited on transparent pixels, so the cream paper of the
    source is left out entirely: no white halo, and the edges are the anti-aliased edges of the ink.
    """
    ink, light = layers
    # The silhouette of the animal: the ink, closed so that the eyes and the light marks count as inside. A closing
    # (dilate, then erode) only fills gaps narrower than the filter, so it does not grow the outline outward.
    solid = ink.getchannel('A').point(lambda v: 255 if v > 64 else 0).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.MinFilter(7))
    # Light marks (eyes, whiskers) only inside the silhouette: outside it they would be a white halo.
    highlight = Image.new('RGBA', ink.size, LIGHT + (0,))
    highlight.putalpha(ImageChops.multiply(light.getchannel('A'), solid))
    head = Image.new('RGBA', ink.size, (0, 0, 0, 0))
    head.alpha_composite(ink)
    head.alpha_composite(highlight)
    head = head.crop(HEAD_CROP).resize((size, size), Image.LANCZOS)
    alpha = np.asarray(head.getchannel('A')).astype(np.float32) / 255 * crop_fade(size, size)
    head.putalpha(Image.fromarray((alpha * 255).round().astype(np.uint8)))
    return head


def head_icon(size: int, layers) -> Image.Image:
    """The .ssp icon: the head alone, no sheet and no box. It is cropped to its own silhouette with a small margin,
    so it fills the canvas; at small sizes the ink is thickened, and a thin light edge outside the silhouette keeps
    a dark head readable on dark Finder and Explorer backgrounds (the edge is a glow, not a frame)."""
    full = head_picture(1024, layers)
    alpha = full.getchannel('A').point(lambda v: 255 if v > 8 else 0)
    left, top, right, bottom = alpha.getbbox()
    side = max(right - left, bottom - top)
    margin = round(side * 0.03)
    cx, cy = (left + right) / 2, (top + bottom) / 2
    square = (round(cx - side / 2 - margin), round(cy - side / 2 - margin), round(cx + side / 2 + margin), round(cy + side / 2 + margin))
    head = full.crop(square).resize((size, size), Image.LANCZOS)
    ink = np.asarray(head.getchannel('A')).astype(np.float32) / 255
    if size <= 48:
        ink = ink ** 0.55  # thicker strokes where the stippling would average to grey
    head.putalpha(Image.fromarray((ink * 255).round().astype(np.uint8)))
    radius = max(1, round(size * 0.012))
    edge = head.getchannel('A').filter(ImageFilter.MaxFilter(2 * radius + 1))
    glow = Image.new('RGBA', (size, size), (246, 244, 236, 0))
    glow.putalpha(edge.point(lambda v: round(v * 0.9)))
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(head)
    return out


def simplespace_document_icon(size: int, layers, variant: str) -> Image.Image:
    """The .ssp document icon. `page`: a sheet with a folded corner (cool grey, to tell it from .mdj's cream
    sheet) and the head centered on it. `head`: the head alone (the chosen one), see head_icon."""
    if variant == 'head':
        return head_icon(size, layers)
    big = size * SS
    page = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(page)
    l, t, r, b = big * 0.19, big * 0.08, big * 0.81, big * 0.92
    fold = (r - l) * 0.28
    outline = (96, 110, 128, 255)
    d.polygon([(l, t), (r - fold, t), (r, t + fold), (r, b), (l, b)], fill=(236, 241, 247, 255), outline=outline, width=max(SS, big // 128))
    d.polygon([(r - fold, t), (r - fold, t + fold), (r, t + fold)], fill=(196, 208, 222, 255), outline=outline, width=max(SS, big // 128))
    page = page.resize((size, size), Image.LANCZOS)
    # Larger than the .mdj head: at 16 and 32 px the head is what tells the two files apart.
    head = round(size * 0.56)
    place(page, layers, ((size - head) // 2, round(size * 0.36), head, head), HEAD_CROP)
    return page


def write_icns(path: Path, images: dict[int, Image.Image]) -> None:
    """An .icns with every size Finder uses (16 to 512, and their @2x). Built with iconutil on macOS, so no size is
    missing; elsewhere Pillow's own writer is used (it leaves out the 16 px and 32 px entries)."""
    import shutil
    import subprocess
    import tempfile

    if shutil.which('iconutil') is None:
        images[1024].save(path, append_images=[images[s] for s in (16, 32, 64, 128, 256, 512)])
        return
    names = {16: ['icon_16x16.png'], 32: ['icon_16x16@2x.png', 'icon_32x32.png'], 64: ['icon_32x32@2x.png'], 128: ['icon_128x128.png'],
             256: ['icon_128x128@2x.png', 'icon_256x256.png'], 512: ['icon_256x256@2x.png', 'icon_512x512.png'], 1024: ['icon_512x512@2x.png']}
    with tempfile.TemporaryDirectory() as tmp:
        iconset = Path(tmp) / 'icon.iconset'
        iconset.mkdir()
        for size, files in names.items():
            for file in files:
                images[size].save(iconset / file)
        subprocess.run(['iconutil', '-c', 'icns', str(iconset), '-o', str(path)], check=True)


def simplespace_main(work: Path | None) -> None:
    """Writes build/simplespace-document.icns and .ico (page variant), and the head PNG sample.

    `work` (optional) receives the intermediates: both variants and a contact sheet at 16, 32 and 256 px.
    """
    layers = drawing_layers()
    head = head_picture(1024, layers)
    if work is not None:
        work.mkdir(parents=True, exist_ok=True)
        head.save(work / 'panther-head-1024.png')
    variants = {v: {s: simplespace_document_icon(s, layers, v) for s in (16, 32, 48, 64, 128, 256, 512, 1024)} for v in ('page', 'head')}
    chosen = variants[CHOSEN]
    write_icns(BUILD / 'simplespace-document.icns', chosen)
    save_ico(BUILD / 'simplespace-document.ico', {s: chosen[s] for s in (16, 32, 48, 64, 128, 256)})
    if work is not None:
        sheet = Image.new('RGBA', (900, 300), (255, 255, 255, 255))
        x = 20
        for v in ('page', 'head'):
            for s in (16, 32, 256):
                sheet.alpha_composite(variants[v][s], (x, 20 if v == 'page' else 160))
                x += s + 24
            x = 20 if x > 1000 else x
        sheet.save(work / 'variants-contact-sheet.png')
        for v in ('page', 'head'):
            variants[v][256].save(work / f'document-{v}-256.png')
            variants[v][32].save(work / f'document-{v}-32.png')
            variants[v][16].save(work / f'document-{v}-16.png')
    print('simplespace icons written to', BUILD)


CHOSEN = 'head'  # the head alone, as chosen by the user (no sheet)


if __name__ == '__main__':
    import sys

    if '--simplespace' in sys.argv:
        idx = sys.argv.index('--simplespace')
        work = Path(sys.argv[idx + 1]) if len(sys.argv) > idx + 1 else None
        simplespace_main(work)
    else:
        main()
