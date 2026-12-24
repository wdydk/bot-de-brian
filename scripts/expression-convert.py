"""Convert a bounded Discord image to a compliant emoji or sticker."""
import io
import sys
import warnings
from PIL import Image, ImageOps, ImageSequence

Image.MAX_IMAGE_PIXELS = 4_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)


class StickerOutput(io.BytesIO):
    # Stop an oversized APNG early instead of encoding every remaining frame.
    def write(self, data):
        if self.tell() + len(data) > 512 * 1024:
            raise OverflowError("sticker size")
        return super().write(data)


def fit_sticker(frame, size):
    img = ImageOps.contain(frame, (size, size), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (320, 320))
    canvas.paste(img, ((320 - img.width) // 2, (320 - img.height) // 2))
    return canvas


def animated_sticker(source, count):
    if count > 150 or source.width * source.height * count > 40_000_000:
        sys.exit(43)
    frames, durations = [], []
    for i, frame in enumerate(ImageSequence.Iterator(source)):
        if i == 0 and source.info.get("default_image"):  # APNG cover, not a timed frame
            continue
        if frame.width * frame.height * count > 40_000_000:
            sys.exit(43)
        frames.append(fit_sticker(ImageOps.exif_transpose(frame).convert("RGBA"), 320))
        durations.append(frame.info.get("duration") or 100)
        if sum(durations) > 5000:
            sys.exit(42)

    # Keep every frame at full quality first. On retries, add skipped delays
    # to the preceding frame so the animation never speeds up or loses its tail.
    count = len(frames)
    changed = next((i for i, frame in enumerate(frames) if frame != frames[0]), None)
    for limit, size, colors in ((150, 320, 0), (30, 320, 128), (20, 256, 64),
                                (12, 208, 48), (8, 160, 32), (5, 128, 0)):
        n = min(count, limit)
        keep = {round(i * (count - 1) / max(1, n - 1)) for i in range(n)}
        # Sampling a periodic animation can otherwise select only one pose.
        if changed and all(frames[i] == frames[0] for i in keep):
            keep.add(changed)
        selected, delays = [], []
        for i, frame in enumerate(frames):
            if i in keep:
                if size < 320:
                    frame = fit_sticker(frame, size)
                if colors:
                    frame = frame.quantize(colors=colors, method=Image.Quantize.FASTOCTREE).convert("RGBA")
                selected.append(frame)
                delays.append(0)
            delays[-1] += durations[i]
        output = StickerOutput()
        try:
            selected[0].save(output, "PNG", save_all=True, append_images=selected[1:],
                             duration=delays, loop=0, disposal=0, blend=0, compress_level=6)
        except OverflowError:
            continue
        if not changed or Image.open(output).is_animated:
            return output.getvalue()
    raise ValueError("size")


def convert(raw, kind):
    if kind not in ("emoji", "sticker") or not raw or len(raw) > 10 * 1024 * 1024:
        raise ValueError("input")
    cap = 256 * 1024 if kind == "emoji" else 512 * 1024
    base = 128 if kind == "emoji" else 320
    with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "GIF", "WEBP"]) as source:
        count = getattr(source, "n_frames", 1)
        if kind == "sticker" and count > 1:
            return animated_sticker(source, count)
        if count > 60 or source.width * source.height * count > 32_000_000:
            raise ValueError("frames")
        frames, durations = [], []
        for frame in ImageSequence.Iterator(source):
            frames.append(ImageOps.exif_transpose(frame).convert("RGBA"))
            durations.append(max(20, min(1000, int(frame.info.get("duration", 100) or 100))))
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
                else:
                    scaled[0].save(output, "GIF", save_all=True, append_images=scaled[1:], duration=durations, loop=0, disposal=2, optimize=True)
                if output.tell() <= cap:
                    return output.getvalue()
                if len(scaled) > 1 and kind == "emoji":
                    break
    raise ValueError("size")

if __name__ == "__main__":
    try:
        raw = sys.stdin.buffer.read(10 * 1024 * 1024 + 1)
        sys.stdout.buffer.write(convert(raw, sys.argv[1]))
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        sys.exit(43 if sys.argv[1] == "sticker" else 1)
    except Exception:
        sys.exit(1)
