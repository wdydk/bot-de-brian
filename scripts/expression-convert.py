"""Convert a bounded Discord image to a compliant emoji or sticker."""
import io
import sys
import warnings
from PIL import Image, ImageOps, ImageSequence

Image.MAX_IMAGE_PIXELS = 4_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)

def convert(raw, kind):
    if kind not in ("emoji", "sticker") or not raw or len(raw) > 10 * 1024 * 1024:
        raise ValueError("input")
    cap = 256 * 1024 if kind == "emoji" else 512 * 1024
    base = 128 if kind == "emoji" else 320
    with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "GIF", "WEBP"]) as source:
        count = getattr(source, "n_frames", 1)
        if count > 60 or source.width * source.height * count > 32_000_000:
            raise ValueError("frames")
        frames, durations = [], []
        for frame in ImageSequence.Iterator(source):
            frames.append(ImageOps.exif_transpose(frame).convert("RGBA"))
            durations.append(max(20, min(1000, int(frame.info.get("duration", 100) or 100))))
        if kind == 'sticker' and len(frames) > 1 and sum(durations) > 5000:
            raise ValueError('duration')
        if not frames:
            raise ValueError("empty")
        for size in (base, int(base * .75), base // 2):
            scaled = []
            for frame in frames:
                img = ImageOps.contain(frame, (size, size), Image.Resampling.LANCZOS)
                canvas = Image.new("RGBA", (base, base))
                canvas.paste(img, ((base - img.width) // 2, (base - img.height) // 2))
                scaled.append(canvas)
            for colors in (256, 128, 64):
                output = io.BytesIO()
                if len(scaled) == 1:
                    scaled[0].quantize(colors=colors, method=Image.Quantize.FASTOCTREE).save(output, "PNG", optimize=True)
                elif kind == "emoji":
                    scaled[0].save(output, "GIF", save_all=True, append_images=scaled[1:], duration=durations, loop=0, disposal=2, optimize=True)
                else:
                    quantized = [img.quantize(colors=colors, method=Image.Quantize.FASTOCTREE).convert("RGBA") for img in scaled]
                    quantized[0].save(output, "PNG", save_all=True, append_images=quantized[1:], duration=durations, loop=0, optimize=True, disposal=1, blend=0)
                if output.tell() <= cap:
                    return output.getvalue()
                if len(scaled) > 1 and kind == "emoji":
                    break
    raise ValueError("size")

if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(10 * 1024 * 1024 + 1)
        sys.stdout.buffer.write(convert(raw, sys.argv[1]))
    except Exception:
        sys.exit(1)
