'use strict';

function silence(ms) {
    const size = ms * 16; // Zero-filled mono PCM at 8 kHz, 16 bits.
    const wav = Buffer.alloc(44 + size);
    wav.write('RIFF');
    wav.writeUInt32LE(size + 36, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(size, 40);
    return wav;
}

module.exports = silence;
