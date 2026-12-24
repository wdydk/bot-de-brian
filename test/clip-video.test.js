'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { UserError } = require('../src/core');
const { renderClip } = require('../src/clip-video');

const silence = require('./fixtures/clip-silence');

function picture(format, repeat = false) {
    return execFileSync(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', '-c', `
import sys
from PIL import Image
im = Image.new("RGB", (96, 128), "red")
if "${format}" == "GIF":
    im.save(sys.stdout.buffer, "GIF", save_all=True, append_images=[Image.new("RGB", im.size, "blue")], duration=200${repeat ? ", loop=1" : ""})
else:
    im.save(sys.stdout.buffer, "${format}")`]);
}

function check({ attachment, name }, seconds) {
    assert.equal(name, 'timmy-clip.mp4');
    assert.ok(attachment.length < 7 * 1024 ** 2);
    assert.ok(attachment.indexOf('moov') > 0 && attachment.indexOf('moov') < attachment.indexOf('mdat'));
    const info = JSON.parse(execFileSync(process.env.FFPROBE_PATH || 'ffprobe', [
        '-v', 'error', '-i', 'pipe:0', '-show_entries', 'stream=codec_name,width,height,pix_fmt,duration:format=duration',
        '-of', 'json'
    ], { input: attachment }));
    const [video, audio] = info.streams;
    assert.deepEqual([video.codec_name, video.pix_fmt, video.width, video.height], ['h264', 'yuv420p', 96, 128]);
    assert.equal(audio.codec_name, 'aac');
    for (const { duration } of [video, audio, info.format]) {
        assert.ok(Number(duration) <= 30 && Math.abs(Number(duration) - seconds) < 0.025, duration);
    }
}

test('el clip dura como máximo 30 segundos y se acorta al final del audio', async () => {
    const wav = silence(32345);
    check(await renderClip(picture('PNG'), wav, 'wav', 2), 30);
    check(await renderClip(picture('JPEG'), wav, 'wav', 31), 1.345);
    check(await renderClip(picture('WEBP'), wav, 'wav', 32), 0.345);
});

test('un audio de 16 segundos admite el inicio 0:00 y recortes con final explícito', async () => {
    const wav = silence(16000);
    const image = picture('PNG');
    check(await renderClip(image, wav, 'wav', 0), 16);
    check(await renderClip(image, wav, 'wav', 0, 16), 16);
    check(await renderClip(picture('GIF'), wav, 'wav', 4, 7), 7);
    check(await renderClip(image, wav, 'wav', 15, 5), 1);
});

test('rechaza duraciones que no sean segundos enteros de 1 a 30', async () => {
    const image = picture('PNG');
    const wav = silence(16000);
    for (const limit of [-1, 0, 1.5, 31, Infinity, NaN, null, '16']) {
        await assert.rejects(renderClip(image, wav, 'wav', 0, limit), e => e instanceof UserError && /duración/.test(e.message));
    }
});

for (const repeat of [false, true]) test('GIF con repetición ' + (repeat ? 'limitada' : 'desactivada') + ' conserva el ritmo hasta el final del clip', async () => {
    const result = await renderClip(picture('GIF', repeat), silence(1200), 'wav', 0);
    check(result, 1.2);
    const pixels = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-v', 'error', '-threads', '1', '-filter_threads', '1', '-i', 'pipe:0',
        '-an', '-vf', 'fps=5,scale=1:1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'
    ], { input: result.attachment });
    assert.equal(pixels.length, 18);
    for (let i = 0; i < 6; i++) assert.ok(pixels[3 * i + (i % 2) * 2] > 200, 'fotograma ' + i);
});

test('rechaza inicios fuera de la canción con un error recuperable y descarta archivos ajenos', async () => {
    const image = picture('PNG');
    const wav = silence(1000);
    for (const start of [-1, NaN, 1, 12]) {
        await assert.rejects(renderClip(image, wav, 'wav', start), e => e instanceof UserError && e.code === 'CLIP_START');
    }
    const playlist = Buffer.from('#EXTM3U\n#EXTINF:5\nfake.wav');
    await assert.rejects(renderClip(image, playlist, 'm3u8', 0), UserError);
    await assert.rejects(renderClip(image, playlist, 'wav', 0), UserError);
    await assert.rejects(renderClip(playlist, wav, 'wav', 0), UserError);
});
