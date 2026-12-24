"""Decode a bounded animation, optionally round-trip one contact sheet, then encode."""
import json
import math
import resource
import sys
import textwrap
import warnings
from pathlib import Path

from PIL import GifImagePlugin, Image, ImageDraw, ImageEnhance, ImageFont, ImageOps

resource.setrlimit(resource.RLIMIT_AS, (384 * 1024**2,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (20, 21))
resource.setrlimit(resource.RLIMIT_FSIZE, (16 * 1024**2,) * 2)
Image.MAX_IMAGE_PIXELS = 12_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
LANCZOS = Image.Resampling.LANCZOS
LIMIT = 7 * 1024**2


def probe(source):
    # Avoid n_frames: it would seek through an unbounded input before validation.
    times = []
    size = source.size
    for index in range(301):
        try:
            source.seek(index)
        except EOFError:
            break
        if (index >= 300 or source.size != size or max(size) > 4096 or
                size[0] * size[1] * (index + 1) > 120_000_000):
            sys.exit(41)
        times.append(source.info.get("duration") or 100)
        if sum(times) > 30000:
            sys.exit(41)
        source.load()
    if len(times) < 2:
        sys.exit(40)
    return times


def dimensions(size, fmt, count):
    w, h = size
    if fmt == "avatar":
        w = h = min(w, h)
    if fmt == "banner":
        unit = max(1, min(w // 5, h // 2))
        w, h = unit * 5, unit * 2
    scale = min(1, 768 / max(w, h), math.sqrt(12_000_000 / (w * h * count)))
    return scaled((w, h), scale, fmt)


def scaled(size, scale, fmt):
    if fmt == "banner":
        unit = max(1, int(size[0] * scale / 5))
        return unit * 5, unit * 2
    return tuple(max(1, int(x * scale)) for x in size)


def read_frames(source, indices, size):
    frames = []
    for i in indices:
        source.seek(i)
        # Pillow composites GIF delta frames and applies their disposal method on seek.
        frame = source.convert("RGBA")
        frames.append(ImageOps.fit(frame, size, method=LANCZOS) if frame.size != size else frame)
    return frames


def prepare(source, times, loop, fmt):
    count = min(16, len(times))
    indices = [round(i * (len(times) - 1) / (count - 1)) for i in range(count)]
    # Keep the original time budget of every sampled interval, including the tail.
    delays = [sum(times[a:b]) for a, b in zip(indices, indices[1:] + [len(times)])]
    width, height = dimensions(source.size, fmt, count)
    cols = max(1, min(count, round(math.sqrt(count * height / width))))
    rows = math.ceil(count / cols)
    scale = min(1536 / (width * cols), 1536 / (height * rows), 512 / max(width, height))
    w, h = scaled((width, height), scale, fmt)
    sheet = Image.new("RGBA", (w * cols, h * rows))
    for i, frame in enumerate(read_frames(source, indices, (w, h))):
        sheet.paste(frame, (i % cols * w, i // cols * h))
    sheet.save("sheet.png")
    Path("grid.json").write_text(json.dumps(dict(cols=cols, rows=rows, count=count,
                                                 width=w, height=h, times=delays, loop=loop)))


def split():
    grid = json.loads(Path("grid.json").read_text())
    w, h, cols, rows = (grid[key] for key in ("width", "height", "cols", "rows"))
    with Image.open("edited", formats=["PNG", "JPEG", "WEBP"]) as sheet, Image.open("sheet.png") as original:
        if (getattr(sheet, "is_animated", False) or max(sheet.size) > 4096
                or sheet.width < cols or sheet.height < rows):
            sys.exit(42)
        frames = []
        for i in range(grid["count"]):
            x, y = i % cols, i // cols
            # Provider output sizes need not be exact multiples of the grid size.
            left, right = [round(v * sheet.width / cols) for v in (x, x + 1)]
            top, bottom = [round(v * sheet.height / rows) for v in (y, y + 1)]
            frame = sheet.crop((left, top, right, bottom)).convert("RGBA").resize((w, h), LANCZOS)
            if frame.getchannel("A").getextrema()[0] == 255:
                # A JPEG or flattened generation cannot carry the original cutout.
                frame.putalpha(original.crop((x*w, y*h, (x+1)*w, (y+1)*h)).getchannel("A"))
            frames.append(frame)
    return frames, grid["times"], grid["loop"]


def caption(size, text):
    w, h = size
    layer = Image.new("RGBA", size)
    draw = ImageDraw.Draw(layer)
    for n in range(min(64, max(8, h // 7)), 5, -1):
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", n)
        lines = textwrap.fill(text, width=max(1, int(w * 1.45 / n)))
        stroke = max(1, n // 18)
        box = draw.multiline_textbbox((0, 0), lines, font=font, align="center", stroke_width=stroke)
        width, height = box[2] - box[0], box[3] - box[1]
        if width <= w * .96 and height <= h * .55:
            draw.multiline_text(((w-width)/2 - box[0], h*.96 - box[3]), lines, font=font, fill="white",
                                align="center", stroke_width=stroke, stroke_fill="black")
            return layer
    sys.exit(44)


def effect(frame, action, phase):
    w, h = frame.size
    angle = phase * 2 * math.pi
    if action == "mirror":
        return ImageOps.mirror(frame)
    if action == "pixel":
        step = max(2, max(w, h) // 48)
        return frame.resize((max(1, w//step), max(1, h//step)), Image.Resampling.BOX).resize(frame.size, Image.Resampling.NEAREST)
    if action in ("gray", "sepia", "invert"):
        rgb = frame.convert("RGB")
        if action == "invert":
            out = ImageOps.invert(rgb)
        else:
            gray = ImageOps.grayscale(rgb)
            out = ImageOps.colorize(gray, "#301b10", "#fff1c4") if action == "sepia" else gray.convert("RGB")
        out.putalpha(frame.getchannel("A"))
        return out
    if action == "flash":
        return ImageEnhance.Brightness(frame).enhance(1.1 - .1 * math.cos(angle))
    if action == "rotate":
        return frame.rotate(-360 * phase, resample=Image.Resampling.BICUBIC)
    if action == "zoom":
        inset = (1 - math.cos(angle)) * .05
        return frame.resize(frame.size, LANCZOS, (w*inset, h*inset, w*(1-inset), h*(1-inset)))
    if action in ("bounce", "shake"):
        out = Image.new("RGBA", frame.size)
        if action == "bounce":
            offset = (0, -round(.12 * h * math.sin(angle / 2)))
        else:
            offset = (round(.04*w*math.cos(5*angle)), round(.04*h*math.sin(3*angle)))
        out.paste(frame, offset)
        return out
    return frame


def palette(frame):
    # Reserve index 255 for transparent pixels in every frame, even after a resize.
    indexed = frame.convert("RGB").quantize(colors=255, method=Image.Quantize.FASTOCTREE)
    indexed.putpalette(bytes(indexed.getpalette()).ljust(768, b"\x00"))
    indexed.paste(255, mask=frame.getchannel("A").point(lambda a: 255 if a < 128 else 0))
    return indexed


def encode(frames, times, loop, options):
    action, text = options["effect"], " ".join(options["text"].split())
    overlay = caption(frames[0].size, text) if text else None
    total = sum(times)
    elapsed = 0
    for i, frame in enumerate(frames):
        result = effect(frame, action, elapsed / total)
        if overlay:
            result.alpha_composite(overlay)
        frames[i] = result
        elapsed += times[i]
    order = list(range(len(frames)))
    if action == "reverse":
        order.reverse()
    elif action == "pingpong":
        order += order[-2:0:-1]
    # Write full, independently paletted frames. This avoids both ghost trails
    # on transparent backgrounds and Pillow merging identical consecutive frames.
    for scale in (1, .72, .50, .35):
        size = scaled(frames[0].size, scale, options["format"])
        with open("result.gif", "wb") as out:
            elapsed = written = 0
            for pos, i in enumerate(order):
                frame = palette(frames[i] if scale == 1 else frames[i].resize(size, LANCZOS))
                if not pos:
                    info = dict(background=255, transparency=255)
                    if loop is not None:
                        info["loop"] = loop
                    header, _ = GifImagePlugin.getheader(frame, info=info)
                    out.writelines(header)
                elapsed += times[i]
                # Round the cumulative timeline to GIF centiseconds to avoid drift.
                delay = max(10, 10 * round(elapsed / options["speed"] / 10) - written)
                written += delay
                out.writelines(GifImagePlugin.getdata(frame, duration=delay, disposal=2,
                                                      transparency=255, include_color_table=bool(pos)))
                if out.tell() >= LIMIT:
                    break
            else:
                out.write(b";")
                return
    sys.exit(43)


def main(mode):
    options = json.loads(Path("options.json").read_text())
    if mode == "assemble":
        frames, times, loop = split()
    else:
        with Image.open("input.gif", formats=["GIF"]) as source:
            loop = source.info.get("loop")
            times = probe(source)
            if mode == "prepare":
                return prepare(source, times, loop, options["format"])
            frames = read_frames(source, range(len(times)), dimensions(source.size, options["format"], len(times)))
    encode(frames, times, loop, options)


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except (Image.DecompressionBombError, Image.DecompressionBombWarning, MemoryError):
        sys.exit(41)
    except (OSError, ValueError, SyntaxError, IndexError):
        sys.exit(42 if sys.argv[1] == "assemble" else 40)
