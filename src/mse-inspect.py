"""Validate a single portrait and stream a bounded grayscale OCR preview."""
import io
import resource
import sys

from PIL import Image, ImageOps

resource.setrlimit(resource.RLIMIT_AS, (256 * 1024**2,) * 2)
Image.MAX_IMAGE_PIXELS = 16_000_000

with Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=("JPEG", "PNG")) as source:
    w, h = source.size
    if source.getexif().get(274) in (5, 6, 7, 8):
        w, h = h, w
    if (getattr(source, "n_frames", 1) != 1 or w * h > Image.MAX_IMAGE_PIXELS or
            w < 900 or h < 1200 or not 0.5 <= w / h <= 1.05):
        sys.exit(1)
    source.thumbnail((720, 960))
    gray = ImageOps.exif_transpose(source).convert("L")

# Check both dark lettering and white meme captions with a black outline.
# Give the two masks a white margin so edge lettering isn't clipped by OCR.
w, h = gray.size
preview = Image.new("L", (w + 32, 2 * h + 48), 255)
preview.paste(gray.point(lambda p: 0 if p < 88 else 255), (16, 16))
preview.paste(gray.point(lambda p: 0 if p > 220 else 255), (16, h + 32))
preview.save(sys.stdout.buffer, "PPM")
