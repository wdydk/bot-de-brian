"""Decode a bounded animation, optionally round-trip one contact sheet, then encode."""
import json
import math
import resource
import sys
import textwrap
import warnings
from pathlib import Path

from PIL import GifImagePlugin, Image, ImageChops, ImageColor, ImageDraw, ImageEnhance, ImageFont, ImageOps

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


def layout(width, height, count):
    # Prefer a nearly square, densely packed sheet. Keep cells aligned to the
    # model's 16px size steps and leave room under the PNG transfer limit.
    def score(cols):
        rows = math.ceil(count / cols)
        aspect = (width * cols) / (height * rows)
        return abs(math.log(aspect)) + 2 * (cols * rows - count) / count

    cols = min(range(math.ceil(count / 8), min(count, 8) + 1), key=score)
    rows = math.ceil(count / cols)
    aspect = max(.4, min(2.5, (width * cols) / (height * rows)))
    pixels = min(4_000_000, max(1024**2, width * height * cols * rows * 1.5))
    w = int(math.sqrt(pixels * aspect) / cols / 16) * 16
    h = int(math.sqrt(pixels / aspect) / rows / 16) * 16
    return cols, rows, w, h


def prepare(source, times, loop, options):
    masking = bool(options.get("tint"))
    count = min(36 if masking else 25, len(times))
    indices = [round(i * (len(times) - 1) / (count - 1)) for i in range(count)]
    width, height = dimensions(source.size, options["format"], len(times) if masking else count)
    cols, rows, w, h = layout(width, height, count)
    sheet = Image.new("RGBA", (w * cols, h * rows))
    # Crop to avatar/banner once. Rounding cell dimensions must not crop the scene again.
    for i, frame in enumerate(read_frames(source, indices, (width, height))):
        sheet.paste(frame.resize((w, h), LANCZOS), (i % cols * w, i // cols * h))
    sheet.save("sheet.png")
    if not masking:
        # Retain detail generated for low-resolution sources, within the output cap.
        scale = max(1, min(w / width, h / height, 768 / max(width, height)))
        width, height = scaled((width, height), scale, options["format"])
    Path("grid.json").write_text(json.dumps(dict(cols=cols, rows=rows, count=count,
                                                 sheetWidth=sheet.width, sheetHeight=sheet.height,
                                                 width=width, height=height, times=times, loop=loop, indices=indices)))


def split():
    grid = json.loads(Path("grid.json").read_text())
    w, h, cols, rows = (grid[key] for key in ("width", "height", "cols", "rows"))
    with Image.open("edited", formats=["PNG", "JPEG", "WEBP"]) as sheet:
        if (getattr(sheet, "is_animated", False) or max(sheet.size) > 4096 or
                sheet.width < cols * 32 or sheet.height < rows * 32):
            sys.exit(42)
        frames = []
        for i in range(grid["count"]):
            x, y = i % cols, i // cols
            # Provider output sizes need not be exact multiples of the grid size.
            left, right = [round(v * sheet.width / cols) for v in (x, x + 1)]
            top, bottom = [round(v * sheet.height / rows) for v in (y, y + 1)]
            frame = sheet.crop((left, top, right, bottom)).convert("RGBA").resize((w, h), LANCZOS)
            frames.append(frame)
    return grid, frames


def hair_masks(cells):
    masks = []
    covered = 0
    for cell in cells:
        # A model may return a portrait instead of the requested matte. Never
        # use the brightness of that portrait as a mask over the entire face.
        area = cell.width * cell.height
        r, g, b, alpha = cell.split()
        chroma = ImageChops.lighter(ImageChops.difference(r, g), ImageChops.difference(g, b))
        gray = ImageChops.multiply(cell.convert("L"), alpha)
        histogram = gray.histogram()
        if sum(ImageChops.multiply(chroma, alpha).histogram()[36:]) > area * .05:
            sys.exit(45)
        if sum(histogram[48:208]) > area * .15 or sum(histogram[208:]) > area * .93:
            sys.exit(45)
        covered += sum(histogram[208:])
        masks.append(gray.point(lambda v: (v - 48) * 255 / 160))
    if not covered:
        sys.exit(45)
    return masks


def recolor(frames, masks, indices, times, tint):
    # Keep real motion, features and texture from every original frame. The
    # model supplies only the region. A fixed color ramp avoids hue flicker.
    color = ImageColor.getrgb(tint)
    shadow = tuple(round(v * .14) for v in color)
    light = tuple(round(v * .32 + 173) for v in color)
    for j, start in enumerate(indices):
        stop = indices[j + 1] if j + 1 < len(indices) else len(frames)
        interval = sum(times[start:stop])
        elapsed = 0
        first = frames[start]
        for i in range(start, stop):
            original = frames[i]
            mask = masks[j]
            if i > start:
                # Favor the neighboring mask whose original pixels most closely
                # resemble this frame, especially near a moving hairline.
                before = ImageChops.difference(original, first).convert("L")
                after = ImageChops.difference(original, frames[stop]).convert("L")
                weight = ImageChops.subtract(before, after, scale=.5, offset=round(255 * elapsed / interval))
                mask = Image.composite(masks[j+1], mask, weight)
            tinted = ImageOps.colorize(original.convert("L"), shadow, light, mid=color, midpoint=128)
            tinted.putalpha(original.getchannel("A"))
            frames[i] = Image.composite(tinted, original, mask)
            elapsed += times[i]


def assemble(options):
    tint = options.get("tint")
    grid, cells = split()
    times, indices = grid["times"], grid["indices"]
    size = grid["width"], grid["height"]
    with Image.open("input.gif", formats=["GIF"]) as source:
        if tint:
            frames = read_frames(source, range(len(times)), size)
            recolor(frames, hair_masks(cells), indices, times, tint)
            return frames, times, grid["loop"]
        for frame, index in zip(cells, indices):
            if frame.getchannel("A").getextrema()[0] == 255:
                # A flattened generation cannot carry the original cutout.
                frame.putalpha(read_frames(source, [index], size)[0].getchannel("A"))
    delays = [sum(times[a:b]) for a, b in zip(indices, indices[1:] + [len(times)])]
    return cells, delays, grid["loop"]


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


def palette(frame, shared):
    rgb = frame.convert("RGB")
    if rgb.getcolors(256) is not None:
        # Preserve flat artwork and existing GIF colors without remapping them
        # to the nearest entry of a different frame's palette.
        indexed = rgb.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    else:
        # Use the same color mapping on every gradient, with no moving dither.
        indexed = rgb.quantize(palette=shared, dither=Image.Dither.NONE)
    # Reserve index 255 for transparent pixels in every frame, even after a resize.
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
    # Build one bounded sample of the animation, including the final frame.
    w, h = frames[0].size
    step = math.ceil(math.sqrt(w * h * len(frames) / 160_000))
    sw, sh = max(1, w // step), max(1, h // step)
    sample = Image.new("RGB", (sw, sh * len(frames)))
    for i, frame in enumerate(frames):
        sample.paste(frame.resize((sw, sh), Image.Resampling.NEAREST), (0, sh * i))
    shared = sample.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    # Write full frames to avoid trails and preserve identical consecutive frames.
    scale = 1
    for attempt in range(4):
        size = scaled(frames[0].size, scale, options["format"])
        with open("result.gif", "wb") as out:
            elapsed = written = 0
            for pos, i in enumerate(order):
                frame = palette(frames[i] if scale == 1 else frames[i].resize(size, LANCZOS), shared)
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
                    # Estimate the next pixel budget from the portion that fit.
                    # Allow a small margin, then keep a final conservative fallback.
                    if scale <= .32:
                        sys.exit(43)
                    scale = .32 if attempt >= 2 else max(.32, scale * .95 * math.sqrt((pos + 1) / len(order)))
                    break
            else:
                out.write(b";")
                return
    sys.exit(43)


def main(mode):
    options = json.loads(Path("options.json").read_text())
    if mode == "assemble":
        frames, times, loop = assemble(options)
    else:
        with Image.open("input.gif", formats=["GIF"]) as source:
            loop = source.info.get("loop")
            times = probe(source)
            if mode == "prepare":
                return prepare(source, times, loop, options)
            frames = read_frames(source, range(len(times)), dimensions(source.size, options["format"], len(times)))
    encode(frames, times, loop, options)


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except (Image.DecompressionBombError, Image.DecompressionBombWarning, MemoryError):
        sys.exit(41)
    except (OSError, ValueError, SyntaxError, IndexError):
        sys.exit(42 if sys.argv[1] == "assemble" else 40)
