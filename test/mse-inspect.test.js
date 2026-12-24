'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { cleanPortrait } = require('../src/mse-inspect');

const python = process.env.SCORE_PYTHON || '/usr/bin/python3';
const noOCR = spawnSync('tesseract', ['--version']).status !== 0;

function portrait(width = 900, height = 1200, caption = '', format = 'PNG') {
    return execFileSync(python, ['-I', '-c', `
import sys
from PIL import Image, ImageDraw, ImageFont
im = Image.new("RGB", (${width}, ${height}), "#3b3159")
draw = ImageDraw.Draw(im)
draw.ellipse((80, 40, 810, 900), fill="#e6cfd4")
draw.multiline_text((450, 680), ${JSON.stringify(caption)}, align="center", anchor="mm",
    font=ImageFont.truetype("DejaVuSans-Bold.ttf", 74), fill="white", stroke_width=5, stroke_fill="black")
if "${format}" == "APNG":
    im.save(sys.stdout.buffer, "PNG", save_all=True, append_images=[Image.new("RGB", im.size)])
else:
    im.save(sys.stdout.buffer, "${format}")`]);
}

test('MSE acepta retratos limpios y descarta frases blancas con contorno oscuro', { skip: noOCR }, async () => {
    for (const format of ['PNG', 'JPEG']) {
        assert.equal(await cleanPortrait(portrait(900, 1200, '', format)), true, format);
        assert.equal(await cleanPortrait(portrait(900, 1200, 'Cuando me\nempieza a\nbesar y de\nrepente siento', format)), false, format);
    }
});

test('MSE rechaza miniaturas, paisajes, formatos inesperados, archivos dañados y cancelaciones', async () => {
    for (const image of [portrait(899, 1200), portrait(900, 1199), portrait(1800, 1200), portrait(900, 2000),
        portrait(900, 1200, '', 'GIF'), portrait(900, 1200, '', 'APNG'), portrait().subarray(0, 200),
        Buffer.alloc(7 * 1024 ** 2 + 1)]) {
        assert.equal(await cleanPortrait(image), false);
    }
    assert.equal(await cleanPortrait(portrait(), AbortSignal.abort()), false);
});

test('MSE no acepta una imagen si falla el proceso de inspección', async t => {
    const previous = process.env.SCORE_PYTHON;
    t.after(() => {
        if (previous === undefined) delete process.env.SCORE_PYTHON;
        else process.env.SCORE_PYTHON = previous;
    });
    process.env.SCORE_PYTHON = '/nonexistent/timmy-python';
    assert.equal(await cleanPortrait(portrait()), false);
});
