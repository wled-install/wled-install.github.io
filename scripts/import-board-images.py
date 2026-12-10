"""Convert the owner's product photos into small WebP files for the board cards.

    python scripts/import-board-images.py [input folder]   (default: ../../assets-input/abc-boards)

Takes v43.*, v57.*, v73.* (any common image format), trims the white (or transparent) border,
fits the whole board into 7:5 on white without cutting it off, scales to 280 px width
(sharp at 2x for the 56 px thumbnail and the larger card image) and writes src/assets/boards/<id>.webp (only existing images are bundled).
Originals stay outside Git (hard rule 5).
"""
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageOps

W, H, MARGIN = 280, 200, 8


def flatten(im: Image.Image) -> Image.Image:
    """Transparent areas become white, like the photo backgrounds."""
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, 'white')
        return Image.alpha_composite(bg, im).convert('RGB')
    return im.convert('RGB')


def trim(im: Image.Image) -> Image.Image:
    """Cut the near-white border around the product."""
    diff = ImageChops.difference(im, Image.new('RGB', im.size, 'white')).convert('L').point(lambda v: 255 if v > 18 else 0)
    box = diff.getbbox()
    return im.crop(box) if box else im

src = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parents[3] / 'assets-input' / 'abc-boards')
out = Path(__file__).resolve().parents[1] / 'src' / 'assets' / 'boards'
out.mkdir(parents=True, exist_ok=True)
done = 0
for f in sorted(src.iterdir()):
    if f.suffix.lower() not in {'.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff'}:
        continue
    im = trim(flatten(ImageOps.exif_transpose(Image.open(f))))
    im = ImageOps.contain(im, (W - 2 * MARGIN, H - 2 * MARGIN), Image.LANCZOS)
    canvas = Image.new('RGB', (W, H), 'white')
    canvas.paste(im, ((W - im.width) // 2, (H - im.height) // 2))
    im = canvas
    target = out / f'{f.stem.lower()}.webp'
    im.save(target, 'WEBP', quality=82, method=6)
    print(f'{f.name} -> {target.relative_to(out.parents[2])} ({target.stat().st_size // 1024} KB)')
    done += 1
print(f'{done} Bild(er) übernommen' if done else f'Keine Bilder in {src} gefunden')
