'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { PassThrough } = require('node:stream');
const { synthesize } = require('../src/reader-speech');

function mockAudio(t, ...results) {
    const calls = [];
    t.mock.method(childProcess, 'execFile', (program, args, options, done) => {
        const stdin = new PassThrough();
        stdin.once('data', input => {
            calls.push({ program, args, options, input });
            const result = results.shift();
            if (result instanceof Error) done(result);
            else done(null, result);
        });
        return { stdin };
    });
    return calls;
}

test('reader passes text only on stdin and converts mono Piper samples to Discord PCM', async t => {
    const raw = Buffer.alloc(80, 8), pcm = Buffer.alloc(3840, 8);
    const calls = mockAudio(t, raw, pcm);
    const message = '¡Hola! $(echo /tmp) --help';
    assert.equal(await synthesize(message), pcm);
    const [piper, ffmpeg] = calls;
    assert.equal(piper.program, '/opt/reader/bin/python');
    assert.ok(piper.args.includes('/opt/reader/es_MX-claude-high.onnx'));
    assert.equal(piper.args[piper.args.indexOf('--length-scale') + 1], '1.18');
    assert.ok(piper.args.includes('--output-raw'));
    assert.equal(piper.input.toString(), message);
    assert.equal(ffmpeg.program, process.env.FFMPEG_PATH || 'ffmpeg');
    assert.deepEqual(ffmpeg.input, raw);
    assert.match(ffmpeg.args.join(' '), /-f s16le -ar 22050 -ac 1 -i pipe:0 .* -ar 48000 -ac 2 -f s16le pipe:1/);
    for (const { args, options } of calls) {
        assert.ok(!args.join(' ').includes(message));
        assert.equal(options.shell, false);
        assert.ok(options.timeout > 0 && options.timeout <= 12000);
        assert.ok(options.maxBuffer > 0 && options.maxBuffer <= 48000 * 4 * 40);
    }
});

test('slower synthesis lengthens phonemes without changing pitch or the output rate', async t => {
    const calls = mockAudio(t, Buffer.alloc(160, 7), Buffer.alloc(3840, 6));
    await synthesize('Soy Timmy.', undefined, 'lento');
    const [piper, ffmpeg] = calls;
    assert.equal(piper.input.toString(), 'Soy Timi.');
    assert.equal(piper.args[piper.args.indexOf('--length-scale') + 1], '1.42');
    assert.match(ffmpeg.args.join(' '), /-ar 22050 .* -ar 48000 /);
});

test('reader falls back to Latin American eSpeak WAV on Piper failure', async t => {
    const wav = Buffer.from('RIFF'), pcm = Buffer.alloc(3840, 8);
    const calls = mockAudio(t, new Error('ENOENT'), wav, pcm);
    assert.equal(await synthesize('¡Hola!'), pcm);
    const [, espeak, ffmpeg] = calls;
    assert.equal(espeak.program, 'espeak-ng');
    assert.ok(espeak.args.includes('es-419'));
    assert.equal(espeak.input.toString(), '¡Hola!');
    assert.deepEqual(ffmpeg.input, wav);
    assert.match(ffmpeg.args.join(' '), /-f wav -i pipe:0/);
});

test('silent Piper output triggers the fallback and silence never reaches Discord', async t => {
    const calls = mockAudio(t, Buffer.alloc(4000), Buffer.from('RIFF'), Buffer.alloc(8000));
    await assert.rejects(synthesize('Ehh'), /READER_INVALID_PCM/);
    assert.equal(calls[1].program, 'espeak-ng');
});

test('empty audio and process errors do not expose the message', async t => {
    mockAudio(t, Buffer.alloc(0), new Error('secret text'));
    await assert.rejects(synthesize('secret text'), { message: 'READER_AUDIO_FAILED' });
});

test('abort kills a running synthesizer and does not start the fallback', async t => {
    const exec = childProcess.execFile;
    const controller = new AbortController();
    const mock = t.mock.method(childProcess, 'execFile', (program, args, options, done) => {
        const child = exec(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], options, done);
        child.once('spawn', () => controller.abort());
        return child;
    });
    await assert.rejects(synthesize('prueba', controller.signal), { name: 'AbortError' });
    await assert.rejects(synthesize('prueba', controller.signal), { name: 'AbortError' });
    assert.equal(mock.mock.callCount(), 1);
    assert.equal(mock.mock.calls[0].result.killed, true);
});
