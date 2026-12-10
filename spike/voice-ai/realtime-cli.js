'use strict';

const { realpathSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { isAbsolute } = require('node:path');
const { VOICES, openProbeBudget } = require('./realtime-budget');
const { PCM_RATE, runRealtimeProbe } = require('./realtime');

function probeDirectory(env) {
    const directory = env.TIMMY_VOICE_PROBE_DATA_DIR;
    if (!directory || !isAbsolute(directory)) throw new Error('VOICE_PROBE_DATA_DIR_REQUIRED');
    const railwayEnvironment = env.RAILWAY_ENVIRONMENT_ID;
    if (railwayEnvironment) {
        const volume = env.RAILWAY_VOLUME_MOUNT_PATH;
        if (env.RAILWAY_ENVIRONMENT_NAME?.toLowerCase() === 'production' ||
            !env.TIMMY_VOICE_PROBE_RAILWAY_ENVIRONMENT_ID || railwayEnvironment !== env.TIMMY_VOICE_PROBE_RAILWAY_ENVIRONMENT_ID ||
            !volume || realpathSync(volume) !== realpathSync(directory)) {
            throw new Error('VOICE_PROBE_ISOLATED_RAILWAY_VOLUME_REQUIRED');
        }
    }
    return directory;
}

function listenToProbe() {
    const player = spawn('ffplay', ['-loglevel', 'quiet', '-nodisp', '-autoexit', '-f', 's16le', '-ar', String(PCM_RATE), '-ac', '1', '-i', 'pipe:0'],
        { stdio: ['pipe', 'ignore', 'ignore'] });
    player.stdin.on('error', () => {});
    const finished = new Promise(resolve => {
        player.once('error', () => resolve(false));
        player.once('close', code => resolve(code === 0));
    });
    return { player, finished };
}

async function main(args = process.argv.slice(2), env = process.env) {
    const [mode] = args;
    if (args.length !== 1 || !['--init-ledger', '--status', '--measure', '--listen'].includes(mode)) {
        throw new Error('VOICE_PROBE_SELECT_INIT_LEDGER_STATUS_MEASURE_OR_LISTEN');
    }
    const ledger = openProbeBudget(probeDirectory(env), { initialize: mode === '--init-ledger' });
    try {
        if (mode === '--init-ledger' || mode === '--status') return console.log(JSON.stringify(ledger.totals()));
        if (env.TIMMY_VOICE_PROBE_ENABLED !== '1') throw new Error('VOICE_PROBE_OPT_IN_REQUIRED');
        if (!env.OPENAI_API_KEY?.trim()) throw new Error('VOICE_PROBE_KEY_REQUIRED');
        for (const voice of VOICES) {
            const playback = mode === '--listen' ? listenToProbe() : null;
            try {
                const metrics = await runRealtimeProbe({ voice, key: env.OPENAI_API_KEY, ledger,
                    onAudio: playback ? pcm => playback.player.stdin.write(pcm) : undefined });
                console.log(JSON.stringify(metrics));
                if (playback) {
                    playback.player.stdin.end();
                    if (!await playback.finished) throw new Error('VOICE_PROBE_PLAYBACK_FAILED');
                }
            } finally {
                if (playback?.player.exitCode === null) playback.player.kill();
            }
        }
        console.log(JSON.stringify(ledger.totals()));
    } finally { ledger.close(); }
}

if (require.main === module) {
    main().catch(error => {
        const code = /^VOICE_PROBE_[A-Z0-9_]+$/.test(error?.message) ? error.message : 'VOICE_PROBE_LOCAL_ERROR';
        console.error(code);
        process.exitCode = 1;
    });
}
