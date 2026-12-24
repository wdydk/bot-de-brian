'use strict';

const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { MAX_OUTPUT } = require('./media-center');

async function run(program, args, input, signal, maxBuffer) {
    const job = execFile(program, args, {
        encoding: 'buffer', maxBuffer, signal, timeout: 2500, killSignal: 'SIGKILL',
        env: { LANG: 'C.UTF-8', OMP_THREAD_LIMIT: '1' }
    });
    // Early rejection or cancellation can close stdin during a write.
    job.child.stdin.on('error', () => {}).end(input);
    return (await job).stdout;
}

async function cleanPortrait(buffer, signal) {
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_OUTPUT || signal?.aborted) return false;
    try {
        const preview = await run(process.env.SCORE_PYTHON || '/usr/bin/python3',
            ['-I', path.join(__dirname, 'mse-inspect.py')], buffer, signal, 2 * 1024 ** 2);
        const tsv = await run('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '11', 'tsv'],
            preview, signal, 128 * 1024);
        const rows = tsv.toString().split('\n');
        if (!rows[0].startsWith('level\tpage_num\t') || !rows[1]?.startsWith('1\t')) return false;
        // Hair and line art often produce short fragments. Require higher
        // confidence for those than for full words or account handles.
        for (const row of rows) {
            const fields = row.split('\t');
            if (fields[0] !== '5') continue;
            const length = fields[11].replace(/[^\p{L}\p{N}]/gu, '').length;
            const confidence = Number(fields[10]);
            if ((length >= 3 && confidence >= 85) || (length >= 4 && confidence >= 50) ||
                (length >= 5 && fields[11].startsWith('@'))) return false;
        }
        return !signal?.aborted;
    } catch { return false; }
}

module.exports = { cleanPortrait };
