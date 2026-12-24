'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function python(args, input, status = 0) {
    const run = spawnSync(process.env.PYTHON_PATH || 'python3', args,
        { input, maxBuffer: 11 * 1024 * 1024, timeout: 12000 });
    assert.equal(run.status, status, run.error?.message || run.stderr?.toString());
    return run.stdout;
}

function gif(code) {
    return python(['-c', `
import sys, random
from PIL import Image, ImageDraw
${code}
frames[0].save(sys.stdout.buffer, 'GIF', save_all=True, append_images=frames[1:],
               duration=duration, disposal=2, loop=0, optimize=False)
`]);
}

function convert(data, status = 0, kind = 'sticker') {
    const output = python([path.resolve(__dirname, '../scripts/expression-convert.py'), kind], data, status);
    if (status) return assert.equal(output.length, 0);
    assert.ok(output.length <= 512 * 1024);
    return JSON.parse(python(['-c', `
import io, json, sys
from PIL import Image, ImageSequence
im = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert im.format == 'PNG' and im.size == (320, 320) and im.is_animated
delays, boxes = [], []
for f in ImageSequence.Iterator(im):
    delays.append(f.info['duration'])
    boxes.append(f.convert('RGBA').getbbox())
print(json.dumps(dict(delays=delays, boxes=boxes)))
`], output));
}

test('short stickers retain source timing up to exactly five seconds and fit without cropping', () => {
    const input = gif(`
frames = [Image.new('RGB', (500, 250), c) for c in ('red', 'green', 'blue')]
duration = [10, 990, 4000]`);
    const { delays, boxes } = convert(input);
    assert.deepEqual(delays, [10, 990, 4000]);
    assert.deepEqual(boxes, Array(3).fill([0, 80, 320, 240]));
});

test('a compressible 150-frame animation keeps every frame at full resolution', () => {
    const input = gif(`
frames = []
for i in range(150):
    img = Image.new('RGBA', (500, 500))
    ImageDraw.Draw(img).rectangle((2*i, 10, 2*i+90, 80), fill='red')
    frames.append(img)
duration = 30`);
    const { delays, boxes } = convert(input);
    assert.deepEqual(delays, Array(150).fill(30));
    assert.ok(boxes[0][0] === 0 && boxes.at(-1)[0] > 180);
});

test('large alternating GIFs fit 512 KiB without sampling away the motion or shortening playback', () => {
    const input = gif(`
rng = random.Random(12)
palette = rng.randbytes(768)
poses = [Image.frombytes('P', (320,320), rng.randbytes(320*320)) for _ in range(2)]
for pose in poses:
    pose.putpalette(palette)
frames = poses * 30
duration = 50`);
    assert.ok(input.length < 10 * 1024 * 1024);
    const { delays } = convert(input);
    assert.ok(delays.length >= 2 && delays.length < 60);
    assert.equal(delays.reduce((a, b) => a+b), 3000);
});

test('duration, frame and pixel limits are distinct, emoji and input byte limits remain in place', () => {
    const simple = (count, delay) => gif(`
frames = [Image.new('RGB', (8,8), (i, 50, 100)) for i in range(${count})]
duration = ${delay}`);
    convert(simple(2, 2510), 42);
    convert(simple(151, 20), 43);
    const oversized = simple(11, 100);
    oversized.writeUInt16LE(1950, 6);
    oversized.writeUInt16LE(1950, 8);
    convert(oversized, 43);
    convert(simple(61, 20), 1, 'emoji');
    convert(Buffer.concat([simple(2, 200), Buffer.alloc(10 * 1024 * 1024)]), 1);
});
