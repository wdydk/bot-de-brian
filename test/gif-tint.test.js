'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { editGif } = require('../src/gif-frames');
const { gifIntent, hairTint } = require('../src/visual-intent');

function pillow(code, input) {
    return execFileSync(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', '-c',
        'import io, sys\nfrom PIL import Image, ImageDraw, ImageSequence, ImageChops\n' + code
    ], { input, maxBuffer: 8 * 1024 ** 2 });
}

// A 2.58 s clip with a moving two-tone lock, a flat face and a blue background.
function clip(count = 31) {
    return pillow(`
frames = []
for i in range(${count}):
    x = 8 + 2*i
    frame = Image.new('RGB', (128, 96), (28, 81, 162))
    draw = ImageDraw.Draw(frame)
    draw.rectangle((x, 12, x+39, 80), fill=(239, 171, 137))
    draw.rectangle((x, 12, x+39, 37), fill=(110, 110, 110))
    draw.rectangle((x+24, 12, x+39, 37), fill=(182, 182, 182))
    frames.append(frame)
frames[0].save(sys.stdout.buffer, 'GIF', save_all=True, append_images=frames[1:], disposal=2,
               duration=[90 if i%3 == 2 else 80 for i in range(${count})], loop=2)`);
}

function mask(bytes, width, height) {
    // Only the hair is gray. Emulate a model returning its mask in every cell.
    return pillow(`
sheet = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert sheet.size == (${width}, ${height})
r, g, b, a = sheet.convert('RGBA').split()
gray = ImageChops.difference(r, b).point(lambda v: 255 if v < 15 else 0)
ImageChops.multiply(gray, a).save(sys.stdout.buffer, 'PNG')`, bytes);
}

test('un tinte sencillo activa la edición localizada, incluso si se pide gris', () => {
    for (const text of ['Cámbiale el pelo a rojo', 'Tíñele el cabello de rojo', 'Píntale el pelo de rojo']) {
        assert.equal(hairTint(text), '#ce1831');
        assert.equal(gifIntent(text).ai, true);
    }
    assert.deepEqual(gifIntent('Cámbiale el pelo a gris'), { ai: true, effect: 'normal', speed: 1, format: 'image' });
    for (const text of ['No le cambies el pelo a rojo', '¿Cómo le cambio el pelo a rojo?',
        'Ponle el texto «Cámbiale el pelo a rojo»', 'Cambia el pelo a rojo y agrega una corona']) {
        assert.ok(!hairTint(text), text);
    }
});

test('una sola máscara conserva los 31 fotogramas, los reflejos y el color fuera del pelo', async () => {
    let calls = 0;
    const result = await editGif(clip(), { tint: '#ce1831' }, async ({ bytes, cols, rows, count, width, height, hairMask }) => {
        calls++;
        assert.equal(hairMask, true);
        assert.ok(cols * rows >= count && count > 1 && count <= 31);
        return mask(bytes, width, height);
    });
    assert.equal(calls, 1);
    assert.equal(result.name, 'timmy-editado.gif');
    pillow(`
gif = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert gif.size == (128, 96) and gif.n_frames == 31 and gif.info['loop'] == 2
for i, frame in enumerate(ImageSequence.Iterator(gif)):
    assert frame.info['duration'] == (90 if i%3 == 2 else 80)
    x = 8 + 2*i
    pixel = frame.convert('RGB').getpixel
    dark, light = pixel((x+8, 22)), pixel((x+32, 22))
    assert all(r > max(g, b) + 40 for r, g, b in (dark, light)), (i, dark, light)
    assert sum(light) > sum(dark) + 30
    assert pixel((x+20, 58)) == (239, 171, 137)
    assert pixel((x-6, 22)) == pixel((x+45, 22)) == (28, 81, 162)`, result.attachment);
});

test('los fotogramas entre dos máscaras conservan su movimiento y tiempo originales', async () => {
    const result = await editGif(clip(39), { tint: '#ce1831' }, ({ bytes, count, width, height }) => {
        assert.equal(count, 36);
        return mask(bytes, width, height);
    });
    pillow(`
gif = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert gif.n_frames == 39
for i, frame in enumerate(ImageSequence.Iterator(gif)):
    assert frame.info['duration'] == (90 if i%3 == 2 else 80)
    x = 8 + 2*i
    pixel = frame.convert('RGB').getpixel
    r, g, b = pixel((x+8, 22))
    assert r > max(g, b) + 40
    assert pixel((x, 58)) == (239, 171, 137)
    assert pixel((x-1, 58)) == (28, 81, 162)`, result.attachment);
});

test('rechaza la foto original o una máscara completamente blanca para no teñir todo el GIF', async () => {
    const gif = clip();
    await assert.rejects(editGif(gif, { tint: '#ce1831' }, async ({ bytes }) => bytes), /pelo/i);
    await assert.rejects(editGif(gif, { tint: '#ce1831' }, async ({ width, height }) =>
        pillow(`Image.new('L', (${width}, ${height}), 255).save(sys.stdout.buffer, 'PNG')`)), /pelo/i);
});
