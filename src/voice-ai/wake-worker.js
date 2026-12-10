'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const { createInterface } = require('node:readline');

function startWakeWorker({model, python = 'python3', script = path.join(__dirname, '../../spike/voice-ai/wake.py')} = {},
    onWake, log = () => {}) {
    if (!model) return null;
    const worker = spawn(python, ['-B', script, model, '--stream'], {
        env: { PATH: process.env.PATH, PYTHONUNBUFFERED: '1' }, stdio: ['pipe', 'pipe', 'ignore']
    });
    const lines = createInterface({ input: worker.stdout });
    let ready = false;
    let closed = false;
    let silenceTimer;
    const timeout = setTimeout(() => finish('WAKE_WORKER_TIMEOUT'), 10_000);
    function finish(code) {
        if (closed) return;
        closed = true;
        clearTimeout(timeout);
        clearInterval(silenceTimer);
        lines.close();
        worker.stdin.destroy();
        worker.kill();
        if (code) log({ phase: 'WAKE', code });
    }
    worker.on('error', () => finish('WAKE_WORKER_ERROR'));
    worker.on('exit', () => finish('WAKE_WORKER_EXIT'));
    worker.stdin.on('error', () => finish('WAKE_WORKER_ERROR'));
    lines.on('line', line => {
        try {
            const event = JSON.parse(line);
            if (event.event === 'ready') {
                ready = true;
                clearTimeout(timeout);
                log({ phase: 'WAKE', code: 'READY' });
            }
            if (ready && event.event === 'wake') onWake(event);
        } catch { finish('WAKE_WORKER_OUTPUT_INVALID'); }
    });
    function write(pcm) {
        if (!ready || closed) return;
        if (worker.stdin.writableLength > 64_000) return finish('WAKE_WORKER_SLOW');
        worker.stdin.write(pcm);
    }
    return {
        input(pcm) {
            clearInterval(silenceTimer);
            write(pcm);
        },
        endUtterance() {
            clearInterval(silenceTimer);
            if (!ready || closed) return;
            const silence = Buffer.alloc(640);
            let frames = 0;
            silenceTimer = setInterval(() => {
                write(silence);
                if (++frames >= 75) clearInterval(silenceTimer);
            }, 20);
            silenceTimer.unref();
        },
        close: () => finish()
    };
}

module.exports = { startWakeWorker };
