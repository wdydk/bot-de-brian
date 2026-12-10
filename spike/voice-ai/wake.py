#!/usr/bin/env python3
"""Stage 1 Vosk probe. Input PCM and recognizer hypotheses remain in memory."""

import argparse
import json
import resource
import struct
import sys
import time

RATE = 16_000
FRAME_BYTES = RATE * 2 // 50  # 20 ms, PCM16LE mono.
WAKE_PHRASE = ('oye', 'timmy')
GRAMMARS = {
    'restricted': [' '.join(WAKE_PHRASE), '[unk]'],
    'contrast': [
        ' '.join(WAKE_PHRASE), '[unk]', 'oye [unk]', 'hola [unk]',
        '[unk] timmy', 'timmy [unk]', 'oye timothy',
    ],
    'free': None,
}


def probe(model, pcm, grammar):
    """Measure first finalized match and first stable prefix, in stream time."""
    from vosk import KaldiRecognizer

    if grammar is None:
        recognizer = KaldiRecognizer(model, RATE)
    else:
        recognizer = KaldiRecognizer(model, RATE, json.dumps(grammar))
    partial_ms = final_ms = None
    matching_frames = 0
    for offset in range(0, len(pcm), FRAME_BYTES):
        chunk = pcm[offset:offset + FRAME_BYTES]
        elapsed_ms = (offset + len(chunk)) * 1_000 / (2 * RATE)
        if recognizer.AcceptWaveform(chunk):
            result = json.loads(recognizer.Result()).get('text', '').split()
            if final_ms is None and tuple(result[:2]) == WAKE_PHRASE:
                final_ms = elapsed_ms
            matching_frames = 0
        elif partial_ms is None:
            result = json.loads(recognizer.PartialResult()).get('partial', '').split()
            matching_frames = matching_frames + 1 if tuple(result[:2]) == WAKE_PHRASE else 0
            if matching_frames == 6:
                partial_ms = elapsed_ms
        if partial_ms is not None and final_ms is not None:
            break
    return {'partial_ms': partial_ms, 'final_ms': final_ms}


def serve(probe_pcm, metadata):
    print(json.dumps(metadata), flush=True)
    source = sys.stdin.buffer
    while header := source.read(4):
        if len(header) != 4:
            raise ValueError('Incomplete probe length')
        size, = struct.unpack('<I', header)
        if size == 0 or size % 2 or size > RATE * 2 * 20:
            raise ValueError('Invalid probe PCM16 length')
        pcm = source.read(size)
        if len(pcm) != size:
            raise ValueError('Incomplete probe PCM16')
        started = time.monotonic()
        cpu_started = time.process_time()
        result = probe_pcm(pcm)
        result['wall_ms'] = (time.monotonic() - started) * 1_000
        result['cpu_ms'] = (time.process_time() - cpu_started) * 1_000
        result['peak_rss_mib'] = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
        print(json.dumps(result), flush=True)
        del pcm


def main():
    from vosk import Model, SetLogLevel

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', help='Path to the extracted Vosk Spanish model')
    parser.add_argument('--grammar', choices=GRAMMARS, default='restricted')
    args = parser.parse_args()
    SetLogLevel(-1)
    started = time.monotonic()
    model = Model(args.model)
    serve(
        lambda pcm: probe(model, pcm, GRAMMARS[args.grammar]),
        {'model_load_ms': (time.monotonic() - started) * 1_000},
    )


if __name__ == '__main__':
    main()
