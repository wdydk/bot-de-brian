'use strict';

const test = require('node:test');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function checkEncoder(script) {
    execFileSync(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', '-B', '-c', `
import importlib.util, os, sys, tempfile
from PIL import Image, ImageDraw, ImageOps, ImageChops, ImageStat
spec = importlib.util.spec_from_file_location("worker", sys.argv[1])
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)
def encode(frames):
    worker.encode(frames, [50]*len(frames), 0, dict(effect="normal", text="", format="image", speed=1))
${script}`, path.join(__dirname, '../src/gif-frames.py')]);
}

test('un degradado conserva los matices y los colores del fondo permanecen estables al moverse el sujeto', () => {
    checkEncoder(`
gradient = Image.linear_gradient("L")
color = ImageOps.colorize(gradient, "#3e040b", "#f5ceb4")
other = ImageOps.colorize(gradient.transpose(Image.Transpose.ROTATE_90), "#8d1c13", "#fff4e3")
color.paste(other, mask=Image.radial_gradient("L"))
frames = [color.convert("RGBA") for _ in range(3)]
for i, frame in enumerate(frames):
    ImageDraw.Draw(frame).rectangle((160+24*i, 20, 183+24*i, 43), fill=(10,180,90))
    frame.putpixel((3, 4), (0,0,0,0))
with tempfile.TemporaryDirectory() as directory:
    os.chdir(directory)
    encode(frames)
    with Image.open("result.gif") as gif:
        assert gif.n_frames == 3
        region = (0,64,256,256)
        first = gif.convert("RGB").crop(region)
        delta = ImageChops.difference(color.crop(region), first)
        assert sum(ImageStat.Stat(delta).mean) / 3 < 2
        assert len(first.getcolors(256)) > 200
        for i in range(3):
            gif.seek(i)
            assert gif.convert("RGBA").getpixel((3,4))[3] == 0
            assert ImageChops.difference(first, gif.convert("RGB").crop(region)).getbbox() is None
`);
});

test('si el GIF supera por poco el límite, el ajuste conserva más del 90 % de la resolución lineal', () => {
    checkEncoder(`
import random
rng = random.Random(33)
frames = [Image.frombytes("RGB", (128,128), rng.randbytes(128*128*3)).convert("RGBA") for _ in range(6)]
with tempfile.TemporaryDirectory() as directory:
    os.chdir(directory)
    encode(frames)
    worker.LIMIT = os.path.getsize("result.gif")*99//100
    encode(frames)
    assert os.path.getsize("result.gif") <= worker.LIMIT
    with Image.open("result.gif") as gif:
        assert gif.width > 128 * .9 and gif.width == gif.height
        assert gif.n_frames == len(frames)
`);
});
