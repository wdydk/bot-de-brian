'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { UserError } = require('./core');
const { magic, MAX_INPUT, MAX_OUTPUT } = require('./media-center');
const { AUDIO_MAX: MAX_AUDIO } = require('./music-library');

const formats = new Set(['mp3', 'wav', 'flac', 'ogg']);
const pcmBytesPerMs = 48 * 2 * 2; // 48 kHz stereo, signed 16-bit samples.
const limits = ['-v', 'error', '-max_alloc', '67108864'];

function input(format, file) {
    return ['-protocol_whitelist', 'file', '-format_whitelist', format, '-max_streams', '8',
        '-max_pixels', '16000000', '-threads', '1', '-f', format, '-i', file];
}

function encode(args, timeout) {
    return execFile(process.env.FFMPEG_PATH || 'ffmpeg', [
        ...limits, '-nostdin', '-xerror', '-filter_threads', '1', ...args
    ], { timeout, killSignal: 'SIGKILL', maxBuffer: 65536, windowsHide: true });
}

async function probe(format, file) {
    const { stdout } = await execFile(process.env.FFPROBE_PATH || 'ffprobe', [
        ...limits, ...input(format, file), '-show_entries', 'format=duration:stream=codec_type,width,height,duration', '-of', 'json'
    ], { timeout: 6000, killSignal: 'SIGKILL', maxBuffer: 65536, windowsHide: true });
    return JSON.parse(stdout);
}

// FFmpeg 5 can drop the final frame delay with -stream_loop on GIFs.
// Use the GIF demuxer's native looping and preserve all compressed frames.
function loopingGif(bytes) {
    const table = bytes[10] & 128 ? 3 * (2 << (bytes[10] & 7)) : 0;
    const start = 13 + table;
    const extension = Buffer.from('21ff0b4e45545343415045322e300301000000', 'hex');
    let offset = start;
    while (bytes[offset] === 0x21) {
        if (bytes.subarray(offset, offset + 16).equals(extension.subarray(0, 16))) {
            const copy = Buffer.from(bytes);
            copy.writeUInt16LE(0, offset + 16);
            return copy;
        }
        offset += 2;
        while (bytes[offset]) offset += 1 + bytes[offset];
        offset++;
    }
    return Buffer.concat([Buffer.from('GIF89a'), bytes.subarray(6, start), extension, bytes.subarray(start)]);
}

function invalidStart() {
    return Object.assign(new UserError('El inicio debe estar dentro de la canción. Elige un segundo anterior.'), { code: 'CLIP_START' });
}

async function renderClip(imageBuffer, audioBuffer, format, startSeconds = 0, limitSeconds = 30) {
    const image = Buffer.isBuffer(imageBuffer) && magic(imageBuffer);
    if ((!image?.still && image?.ext !== 'gif') || imageBuffer.length > MAX_INPUT) {
        throw new UserError('Elige una imagen JPG, PNG, WebP o un GIF de hasta 12 MiB.');
    }
    if (!formats.has(format) || !Buffer.isBuffer(audioBuffer) || !audioBuffer.length || audioBuffer.length > MAX_AUDIO) {
        throw new UserError('Elige un audio MP3, WAV, FLAC u OGG de hasta 25 MiB.');
    }
    if (!Number.isFinite(startSeconds) || startSeconds < 0 || startSeconds >= 1800) throw invalidStart();
    if (!Number.isInteger(limitSeconds) || limitSeconds < 1 || limitSeconds > 30) {
        throw new UserError('Elige una duración de 1 a 30 segundos enteros.');
    }
    const limitMs = limitSeconds * 1000;

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timmy-clip-'));
    const photo = path.join(dir, 'image'), song = path.join(dir, 'audio');
    const excerpt = path.join(dir, 'excerpt.pcm'), output = path.join(dir, 'clip.mp4');
    try {
        const gif = image.ext === 'gif';
        await fs.writeFile(photo, gif ? loopingGif(imageBuffer) : imageBuffer);
        await fs.writeFile(song, audioBuffer);
        const frame = (await probe(image.demux, photo)).streams?.[0];
        if (!frame?.width || !frame.height || frame.width > 8192 || frame.height > 8192 ||
            frame.width * frame.height > 16000000) throw new UserError('Elige una imagen de hasta 16 megapíxeles.');
        const audio = await probe(format, song);
        const duration = Number(audio.format?.duration);
        if (!audio.streams?.some(s => s.codec_type === 'audio') || !(duration > 0 && duration <= 1800)) {
            throw new UserError('Elige un audio válido de hasta 30 minutos.');
        }
        if (startSeconds >= duration) throw invalidStart();

        // Decode the selected interval first. MP3 duration estimates and encoder
        // padding cannot tell us exactly how much audio remains at the end.
        await encode([...input(format, song), '-map', '0:a:0', '-ss', startSeconds.toFixed(6), '-t', String(limitSeconds),
            '-ac', '2', '-ar', '48000', '-c:a', 'pcm_s16le', '-f', 's16le',
            '-fs', String(limitMs * pcmBytesPerMs), excerpt], 15000);
        const ms = Math.min(limitMs, Math.floor((await fs.stat(excerpt)).size / pcmBytesPerMs));
        if (ms < 1) throw invalidStart();

        // Choose a whole frame count for the actual excerpt. Loop the GIF at its
        // original speed, or scale a still once and hold it for the entire clip.
        const frames = Math.max(1, Math.round(ms * (gif ? 25 : 3) / 1000));
        const fps = `${frames * 1000}/${ms}`;
        const side = gif ? 1080 : 1920;
        const scale = `scale='min(iw,${side})':'min(ih,${side})':force_original_aspect_ratio=decrease` +
            ':force_divisible_by=2:flags=lanczos:out_range=tv,setsar=1';
        const filter = gif ? 'fps=' + fps + ',' + scale : scale + ',tpad=stop_mode=clone:stop=-1,fps=' + fps;
        await encode([
            ...(gif ? ['-ignore_loop', '0'] : []), ...input(image.demux, photo),
            '-ar', '48000', '-ac', '2', ...input('s16le', excerpt),
            '-map', '0:v:0', '-map', '1:a:0', '-map_metadata', '-1', '-map_chapters', '-1',
            '-t', (ms / 1000).toFixed(3), '-vf', filter, '-c:v', 'libx264', '-preset', 'veryfast',
            '-threads', '2', '-crf', gif ? '19' : '15', '-pix_fmt', 'yuv420p', '-color_range', 'tv',
            ...(gif ? ['-maxrate', '1500k', '-bufsize', '3000k'] : ['-tune', 'stillimage']),
            '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-fs', String(MAX_OUTPUT + 1), output
        ], 40000);
        if ((await fs.stat(output)).size > MAX_OUTPUT) throw new UserError('El video supera 7 MiB. Prueba con otra imagen o GIF.');
        const result = await probe('mov,mp4,m4a,3gp,3g2,mj2', output);
        if (!(Number(result.format?.duration) <= limitSeconds) || !['video', 'audio'].every(type => {
            const length = Number(result.streams?.find(s => s.codec_type === type)?.duration);
            return length > 0 && length <= limitSeconds && Math.abs(length - ms / 1000) < 0.05;
        })) throw new UserError('No pude sincronizar el clip. Prueba con otro archivo.');
        return { attachment: await fs.readFile(output), name: 'timmy-clip.mp4' };
    } catch (error) {
        if (error instanceof UserError) throw error;
        throw new UserError('No pude preparar el video. Revisa la imagen y el audio o inténtalo de nuevo.');
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
}

module.exports = { renderClip, MAX_AUDIO };
