'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { UserError } = require('./core');
const { magic, MAX_INPUT, MAX_OUTPUT } = require('./media-center');

const effects = new Set(['normal', 'reverse', 'bounce', 'zoom', 'shake', 'rotate', 'pingpong',
    'mirror', 'gray', 'sepia', 'invert', 'pixel', 'flash']);
const failures = {
    40: 'Adjunta un GIF animado válido con al menos dos fotogramas.',
    41: 'Este GIF supera el límite de 30 segundos, 300 fotogramas o resolución. Prueba con un GIF más corto o pequeño.',
    42: 'La IA no devolvió una cuadrícula de imágenes válida para el GIF.',
    43: 'No pude ajustar el GIF a 7 MiB. Prueba con un GIF más corto o pequeño.',
    44: 'El texto no cabe en el GIF. Prueba con una frase más corta.',
    45: 'No pude aislar el pelo con suficiente precisión. Prueba con un GIF donde se distinga mejor.'
};

async function runWorker(cwd, mode) {
    try {
        await execFile(process.env.SCORE_PYTHON || '/usr/bin/python3', ['-I', path.join(__dirname, 'gif-frames.py'), mode], {
            cwd, timeout: 25000, killSignal: 'SIGKILL', maxBuffer: 8192, env: { LANG: 'C.UTF-8' }
        });
    } catch (error) {
        throw new UserError(failures[error.code] || 'No pude procesar el GIF. Revisa el motor multimedia o intenta con un GIF más pequeño.');
    }
}

async function editGif(buffer, { effect = 'normal', speed = 1, text = '', format = 'image', tint } = {}, transformSheet) {
    if (!Buffer.isBuffer(buffer) || buffer.length > MAX_INPUT || magic(buffer)?.ext !== 'gif') {
        throw new UserError('Adjunta un GIF animado de hasta 12 MiB.');
    }
    if (!effects.has(effect) || ![0.5, 1, 2].includes(speed) || !['image', 'avatar', 'banner'].includes(format)) {
        throw new UserError('El efecto, velocidad o formato del GIF no es válido.');
    }
    if (typeof text !== 'string' || text.length > 160) throw new UserError('Usa un texto de hasta 160 caracteres para el GIF.');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'timmy-gif-'));
    const file = name => path.join(dir, name);
    try {
        await fs.writeFile(file('input.gif'), buffer);
        await fs.writeFile(file('options.json'), JSON.stringify({ effect, speed, text, format, tint }));
        if (transformSheet) {
            await runWorker(dir, 'prepare');
            const { cols, rows, count, sheetWidth, sheetHeight } = JSON.parse(await fs.readFile(file('grid.json'), 'utf8'));
            const bytes = await fs.readFile(file('sheet.png'));
            let timer;
            try {
                const edited = await Promise.race([
                    transformSheet({ bytes, cols, rows, count, width: sheetWidth, height: sheetHeight, hairMask: Boolean(tint) }),
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(new UserError('La IA tardó demasiado en editar el GIF.')), 255000);
                    })
                ]);
                if (!Buffer.isBuffer(edited) || edited.length > 16 * 1024 * 1024 || !magic(edited)?.still) {
                    throw new UserError(failures[42]);
                }
                await fs.writeFile(file('edited'), edited);
            } finally { clearTimeout(timer); }
        }
        await runWorker(dir, transformSheet ? 'assemble' : 'local');
        const attachment = await fs.readFile(file('result.gif'));
        if (attachment.length > MAX_OUTPUT || magic(attachment)?.ext !== 'gif') throw new UserError(failures[43]);
        return { attachment, name: 'timmy-editado.gif' };
    } finally { await fs.rm(dir, { recursive: true, force: true }); }
}

module.exports = { editGif };
