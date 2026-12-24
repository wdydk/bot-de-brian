'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { editGif } = require('../src/gif-frames');

function pillow(code, input) {
    return execFileSync(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', '-c',
        'import io,json,sys\nfrom PIL import Image, ImageDraw, ImageSequence, ImageOps\n' + code
    ], { input, maxBuffer: 14 * 1024 * 1024 });
}
function animation(count = 4, delay = 50, loop = 2) {
    return pillow(`
frames = []
for i in range(${count}):
    f = Image.new("RGBA",(160,100))
    ImageDraw.Draw(f).rectangle((10+i*5,30,25+i*5,48),fill="red")
    frames.append(f)
frames[0].save(sys.stdout.buffer, "GIF", save_all=True, append_images=frames[1:], disposal=2,
               duration=[${delay}+10*i for i in range(${count})], **(${loop === null ? '{}' : '{"loop":'+loop+'}'}))`);
}
function inspect(result) {
    assert.equal(result.name,'timmy-editado.gif');
    assert.ok(result.attachment.length <= 7 * 1024**2);
    return JSON.parse(pillow(`
im = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert im.format == "GIF"
frames = []
for frame in ImageSequence.Iterator(im):
    rgba = frame.convert("RGBA")
    frames.append(dict(box=rgba.getbbox(), delay=frame.info["duration"], corner=rgba.getpixel((0,0)),
                       center=rgba.getpixel((im.width//10, im.height*2//5))))
print(json.dumps(dict(size=im.size, loop=im.info.get("loop"), frames=frames)))`, result.attachment));
}

test('preserves GIF transparency, motion, frame timing and finite loops', async () => {
    const gif = animation();
    const out = inspect(await editGif(gif));
    assert.deepEqual(out.size, [160,100]);
    assert.equal(out.loop, 2);
    assert.deepEqual(out.frames.map(f => f.delay), [50,60,70,80]);
    assert.deepEqual(out.frames.map(f => f.box[0]), [10,15,20,25]);
    assert.deepEqual(out.frames[0].center, [255,0,0,255]);
    assert.ok(out.frames.every(f => f.corner[3] === 0));
    const reverse = inspect(await editGif(gif, { effect: 'reverse', speed: .5 }));
    assert.deepEqual(reverse.frames.map(f => f.box[0]), [25,20,15,10]);
    assert.deepEqual(reverse.frames.map(f => f.delay), [160,140,120,100]);
    const pingpong = inspect(await editGif(animation(4,50,null), { effect: 'pingpong', speed: 2 }));
    assert.equal(pingpong.loop, null);
    assert.deepEqual(pingpong.frames.map(f => f.box[0]), [10,15,20,25,20,15]);
    assert.ok(Math.abs(pingpong.frames.reduce((ms, f) => ms+f.delay,0) - 195) <= 5);
});

test('local captions, formats and effects leave the GIF animated', async () => {
    const gif = animation();
    const square = inspect(await editGif(gif, { format: 'avatar', text: '¡Timmy!' }));
    assert.deepEqual(square.size, [100,100]);
    assert.ok(square.frames.every(f => f.box[3] > 85));
    const banner = inspect(await editGif(gif, { format: 'banner', effect: 'mirror' }));
    assert.deepEqual(banner.size, [160,64]);
    assert.equal(banner.frames[0].box[0], 134);
    for (const effect of ['gray','sepia','invert','pixel','rotate','zoom','bounce','shake','flash']) {
        const { frames } = inspect(await editGif(gif, { effect }));
        assert.equal(frames.length,4,effect);
        assert.ok(frames.every(f => f.box),effect);
        if (effect === 'invert') assert.deepEqual(frames[0].center, [0,255,255,255]);
    }
});

test('one edited contact sheet retains all 21 frames, their timing and flattened alpha', async () => {
    const gif = animation(21, 50, 0);
    let calls = 0;
    const result = await editGif(gif,{ format: 'banner' }, async ({bytes, cols, rows, count}) => {
        calls++;
        assert.equal(count,21);
        assert.ok(cols * rows >= count);
        return pillow(`
im = Image.open(io.BytesIO(sys.stdin.buffer.read()))
assert im.format == 'PNG'
assert im.width % ${cols} == im.height % ${rows} == 0
assert max(im.size) <= 1536
ImageOps.invert(im.convert('RGB')).save(sys.stdout.buffer,'JPEG',quality=95)`, bytes);
    });
    const out = inspect(result);
    assert.equal(calls,1);
    assert.equal(out.size[0]*2,out.size[1]*5);
    assert.equal(out.loop,0);
    assert.deepEqual(out.frames.map(f => f.delay), Array.from({length:21}, (_, i) => 50 + 10*i));
    assert.equal(out.frames.reduce((ms, f) => ms+f.delay,0),3150);
    assert.ok(out.frames.every(f => f.corner[3] === 0));
    assert.ok(out.frames[0].center[1] > 220);
    for(let i=1;i<out.frames.length;i++) assert.ok(out.frames[i].box[0]>out.frames[i-1].box[0]);
});

test('a longer creative edit keeps the endpoints and time budget within a single high-resolution sheet', async () => {
    const gif = animation(27);
    const out = inspect(await editGif(gif, {}, async ({bytes, cols, rows, width, height, count}) => {
        assert.equal(count,25);
        assert.equal(width, bytes.readUInt32BE(16));
        assert.equal(height, bytes.readUInt32BE(20));
        assert.equal(width % 16 + height % 16, 0);
        assert.ok(width * height >= 655360 && width * height <= 4_000_000);
        assert.ok(width % cols === 0 && height % rows === 0);
        return bytes;
    }));
    assert.equal(out.frames.length,25);
    assert.equal(out.frames.reduce((ms, f) => ms + f.delay, 0), 4860);
    assert.ok(out.frames[0].box[0] < out.size[0] * .1);
    assert.ok(out.frames.at(-1).box[0] > out.size[0] * .85);
});

test('rejects non-animated or oversized inputs before callback, and invalid sheet outputs', async () => {
    let calls = 0;
    const edit = () => { calls++; return Buffer.from('not an image'); };
    for(const buffer of [Buffer.from('bad'),Buffer.alloc(13*1024**2),animation(1),animation(2,16000)]) {
        await assert.rejects(editGif(buffer,{},edit),/GIF/);
    }
    const gif = animation();
    await assert.rejects(editGif(gif,{effect:'unknown'},edit),/efecto/);
    await assert.rejects(editGif(gif,{speed:0},edit),/velocidad/);
    await assert.rejects(editGif(gif,{text:'x'.repeat(161)},edit),/160/);
    assert.equal(calls,0);
    await assert.rejects(editGif(gif,{},edit),/cuadrícula/);
    assert.equal(calls,1);
    await assert.rejects(editGif(gif,{},async () => gif),/cuadrícula/);
    await assert.rejects(editGif(gif,{},async () => { throw new Error('mock failure'); }),/mock failure/);
});
