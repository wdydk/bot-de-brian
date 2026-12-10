#!/usr/bin/env python3
"""Independent stage 1 keyword check with locally hosted multilingual Whisper."""

import argparse
import os
import re
import time

os.environ['ORT_DISABLE_TELEMETRY'] = '1'

import numpy as np
from faster_whisper import WhisperModel

from wake import RATE, serve

WINDOWS_MS = (1400, 1800)


def probe(model, pcm):
    samples = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768
    detections = {}
    for label, horizon_ms in zip(('partial_ms', 'final_ms'), WINDOWS_MS):
        length = min(len(samples), horizon_ms * RATE // 1000)
        segments, _ = model.transcribe(
            samples[:length], language='es', beam_size=1, temperature=0,
            condition_on_previous_text=False, without_timestamps=True,
        )
        words = re.findall(r'\w+', ' '.join(segment.text for segment in segments).casefold())
        detected = len(words) > 1 and words[0] == 'oye' and words[1] in {'timmy', 'timi'}
        detections[label] = length * 1_000 / RATE if detected else None
    return detections


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', help='Path to the local multilingual Whisper model')
    args = parser.parse_args()
    started = time.monotonic()
    model = WhisperModel(args.model, device='cpu', compute_type='int8', cpu_threads=2, local_files_only=True)
    serve(
        lambda pcm: probe(model, pcm),
        {'model_load_ms': (time.monotonic() - started) * 1_000, 'windows_ms': WINDOWS_MS},
    )


if __name__ == '__main__':
    main()
