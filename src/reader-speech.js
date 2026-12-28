'use strict';

const childProcess = require('node:child_process');

const SECONDS = 40;
const SOURCE_LIMIT = 22050 * 2 * SECONDS * 2;
const PCM_LIMIT = 48000 * 2 * 2 * SECONDS;

function render(program, args, input, signal, timeout, maxBuffer) {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
        // Keep chat out of command lines, error messages and files.
        const child = childProcess.execFile(program, args, {
            signal, timeout, maxBuffer, killSignal: 'SIGKILL', encoding: 'buffer',
            windowsHide: true, shell: false,
            env: { PATH: process.env.PATH, LANG: 'C.UTF-8', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' }
        }, (error, audio) => {
            if (signal?.aborted) return reject(signal.reason);
            if (error || !audio.length) return reject(new Error('READER_AUDIO_FAILED'));
            resolve(audio);
        });
        // Early exits (missing executable, abort) can also close stdin with EPIPE.
        child.stdin?.on('error', () => {});
        child.stdin?.end(input);
    });
}

async function synthesize(text, signal) {
    const line = text.replace(/[\[\]\x00-\x1f]/gu, ' ').trim();
    if (!line) throw new Error('READER_EMPTY_TEXT');
    let audio, format;
    try {
        audio = await render('/opt/reader/bin/python',
            ['-m', 'piper_tts', '-m', '/opt/reader/es_MX-ald-medium.onnx', '--output-raw'],
            line, signal, 12000, SOURCE_LIMIT);
        if (audio.length % 2 || !audible(audio)) throw new Error('READER_INVALID_PCM');
        format = ['-f', 's16le', '-ar', '22050', '-ac', '1'];
    } catch {
        signal?.throwIfAborted();
        audio = await render('espeak-ng', ['-b', '1', '-v', 'es-419', '-s', '165', '--stdin', '--stdout'],
            line, signal, 4000, SOURCE_LIMIT);
        format = ['-f', 'wav'];
    }
    const pcm = await render(process.env.FFMPEG_PATH || 'ffmpeg', [
        '-nostdin', '-loglevel', 'error', ...format, '-i', 'pipe:0', '-t', String(SECONDS),
        '-ar', '48000', '-ac', '2', '-f', 's16le', 'pipe:1'
    ], audio, signal, 4000, PCM_LIMIT);
    if (pcm.length % 4 || !audible(pcm)) throw new Error('READER_INVALID_PCM');
    return pcm;
}

function audible(buffer) {
    for (let i = 0; i + 1 < buffer.length; i += 2) {
        if (Math.abs(buffer.readInt16LE(i)) >= 128) return true;
    }
    return false;
}

module.exports = { synthesize };
