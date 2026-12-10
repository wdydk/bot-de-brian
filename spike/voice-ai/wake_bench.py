#!/usr/bin/env python3
"""Exercise the local wake probe against synthetic Spanish PCM in memory."""

import argparse
from contextlib import ExitStack
import json
import os
import statistics
import struct
import subprocess
import sys
from pathlib import Path

os.environ['ORT_DISABLE_TELEMETRY'] = '1'

import numpy as np
from piper import PiperVoice, SynthesisConfig

RATE = 16_000
VOICE_NAMES = ('es_MX-ald-medium', 'es_ES-davefx-medium')
SPEEDS = (0.85, 1.10)
NOISE_LEVELS = ('clean', 'snr20', 'snr10')
POSITIVES = (
    ('Oye, Timmy.', ''),
    ('Oye Timmy', '¿Qué tal?'),
    ('Oye, Timi.', ''),
    ('Oye Timi', 'Dime un dato breve.'),
)
NEGATIVES = (
    'Oye, Jimmy.',
    'Oye, Timothy.',
    'Oye, dime.',
    'Oye, tío, ¿cómo estás?',
    'Hola, Timmy.',
    'Timmy, ven aquí.',
    '¿Qué quieres hacer esta tarde?',
)
HOLDOUT_VOICES = ('es_AR-daniela-high', 'es_MX-claude-high', 'es_ES-sharvard-medium')
HOLDOUT_SPEEDS = (0.92, 1.19)
HOLDOUT_POSITIVES = (
    ('¡Oye Timmy!', ''),
    ('Oye, Timi.', '¿Cuál es tu misión?'),
    ('Oye Timmy.', '¿Entiendes?'),
    ('Oye Timi', 'Vamos a probar el audio.'),
)
HOLDOUT_NEGATIVES = (
    'Oye, Dini.',
    'Oye, Jaime.',
    'Oye, dime qué hora es.',
    'Oye, ti.',
    'Oye, sí.',
    'Oye, Thiago.',
    'Oye, Kimmi.',
    'Oye, Milo.',
    '¿Oye mi voz?',
    'Pásame el audio, Timmy.',
    'Hola, Timmy, qué tal.',
    'Oye, Timber.',
    'Hoy Timmy se queda aquí.',
    '¿Fue Timmy?',
    'Oye, oye.',
    '¿Qué dijo antes? Dijo oye Timmy.',
)
HOLDOUT_CONDITIONS = ('clean', 'snr20', 'snr10', 'phone')


def synthetic(voice, phrase, speed):
    config = SynthesisConfig(length_scale=speed, noise_scale=0, noise_w_scale=0)
    parts = [chunk.audio_int16_bytes for chunk in voice.synthesize(phrase, config)]
    if not parts:
        raise RuntimeError('Synthetic fixture was empty')
    resampled = subprocess.run([
        'ffmpeg', '-nostdin', '-loglevel', 'error', '-f', 's16le', '-ac', '1',
        '-ar', str(voice.config.sample_rate), '-i', 'pipe:0', '-ar', str(RATE),
        '-f', 's16le', 'pipe:1',
    ], input=b''.join(parts), capture_output=True, check=True).stdout
    samples = np.frombuffer(resampled, dtype='<i2').astype(np.float32) / 32768
    active = np.flatnonzero(np.abs(samples) > 0.015)
    if not len(active):
        raise RuntimeError('Synthetic fixture had no speech')
    return samples[active[0]:active[-1] + 1]


def frames(speech, condition, rng):
    padded = np.pad(speech * 0.65, (RATE // 5, RATE * 3 // 2))
    if condition == 'phone':
        spectrum = np.fft.rfft(padded)
        spectrum[(np.fft.rfftfreq(len(padded), 1 / RATE) < 300) |
                 (np.fft.rfftfreq(len(padded), 1 / RATE) > 3_400)] = 0
        padded = np.fft.irfft(spectrum, n=len(padded))
        condition = 'snr20'
    if condition != 'clean':
        speech_rms = np.sqrt(np.mean(np.square(speech * 0.65)))
        noise_rms = speech_rms * 10 ** (-int(condition[3:]) / 20)
        padded += rng.normal(0, noise_rms, len(padded))
    return (np.clip(padded, -1, 1) * 32767).astype('<i2').tobytes()


def percentile(items, quantile):
    return round(float(np.percentile(items, quantile)), 1) if items else None


def summarize(rows, model_info, conditions=NOISE_LEVELS):
    report = {**model_info, 'fixtures': len(rows)}
    report['probe'] = {
        'cpu_p50_ms': percentile([row['cpu_ms'] for row in rows], 50),
        'cpu_p95_ms': percentile([row['cpu_ms'] for row in rows], 95),
        'cpu_total_s': round(sum(row['cpu_ms'] for row in rows) / 1000, 3),
        'wall_p95_ms': percentile([row['wall_ms'] for row in rows], 95),
        'peak_rss_mib': round(max(row['peak_rss_mib'] for row in rows), 1),
    }
    for mode in ('partial_ms', 'final_ms'):
        by_condition = {}
        for group in ('all', *conditions, 'silence'):
            matches = [row for row in rows if group == 'all' or row['condition'] == group]
            positives = [row for row in matches if row['expected']]
            negatives = [row for row in matches if not row['expected']]
            found = [row for row in positives if row[mode] is not None]
            delays = [row[mode] - row['wake_end_ms'] for row in found]
            by_condition[group] = {
                'true_positives': len(found),
                'positives': len(positives),
                'false_positives': sum(row[mode] is not None for row in negatives),
                'negatives': len(negatives),
                'after_wake_end_p50_ms': round(statistics.median(delays), 1) if delays else None,
                'after_wake_end_p95_ms': percentile(delays, 95),
            }
        report[mode] = by_condition
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', required=True, type=Path)
    parser.add_argument('--voices', required=True, type=Path)
    parser.add_argument('--detector', action='append',
                        choices=('restricted', 'contrast', 'free', 'whisper', 'verified'))
    parser.add_argument('--corpus', choices=('original', 'holdout'), default='original')
    args = parser.parse_args()
    detectors = tuple(dict.fromkeys(args.detector or ['restricted']))
    holdout = args.corpus == 'holdout'
    rng = np.random.default_rng(1015 if holdout else 411)
    voices = HOLDOUT_VOICES if holdout else VOICE_NAMES
    speeds = HOLDOUT_SPEEDS if holdout else SPEEDS
    positives = HOLDOUT_POSITIVES if holdout else POSITIVES
    negatives = HOLDOUT_NEGATIVES if holdout else NEGATIVES
    conditions = HOLDOUT_CONDITIONS if holdout else NOISE_LEVELS
    with ExitStack() as stack:
        workers = {}
        for detector in detectors:
            worker_name = 'wake_whisper.py' if detector == 'whisper' else 'wake.py'
            command = [sys.executable, '-B', str(Path(__file__).with_name(worker_name)), str(args.model)]
            if detector != 'whisper':
                command += ['--grammar', detector]
            worker = stack.enter_context(subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE))
            workers[detector] = (worker, json.loads(worker.stdout.readline()), [])

        def run(pcm, condition, wake_end_ms=None):
            for worker, _, _ in workers.values():
                worker.stdin.write(struct.pack('<I', len(pcm)))
                worker.stdin.write(pcm)
                worker.stdin.flush()
            for worker, _, rows in workers.values():
                rows.append({
                    **json.loads(worker.stdout.readline()), 'condition': condition,
                    'expected': wake_end_ms is not None, 'wake_end_ms': wake_end_ms,
                })

        for name in voices:
            voice = PiperVoice.load(args.voices / f'{name}.onnx')
            for speed in speeds:
                for phrase, continuation in positives:
                    keyword = synthetic(voice, phrase, speed)
                    delay_origin_ms = 200 + len(keyword) / RATE * 1000
                    speech = keyword
                    if continuation:
                        speech = np.concatenate([
                            keyword, np.zeros(RATE // 10), synthetic(voice, continuation, speed),
                        ])
                    for condition in conditions:
                        run(frames(speech, condition, rng), condition, delay_origin_ms)
                for phrase in negatives:
                    speech = synthetic(voice, phrase, speed)
                    for condition in conditions:
                        run(frames(speech, condition, rng), condition)
        run(bytes(RATE * 2 * 3), 'silence')
        for worker, _, _ in workers.values():
            worker.stdin.close()
            if worker.wait(timeout=15):
                raise RuntimeError('Wake probe process failed')
    reports = {
        detector: summarize(rows, model_info, conditions)
        for detector, (_, model_info, rows) in workers.items()
    }
    print(json.dumps(next(iter(reports.values())) if len(reports) == 1 else reports, indent=2))


if __name__ == '__main__':
    main()
