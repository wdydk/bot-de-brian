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
VERIFICATION_GRAMMAR = [
    'oye timmy', '[unk]', 'oye [unk]', 'hola [unk]', '[unk] timmy', 'timmy [unk]',
    'oye jimmy', 'oye timothy', 'oye timoteo', 'oye dime', 'oye ti', 'oye tío',
    'oye tito', 'oye tin', 'oye mini', 'oye mimi', 'oye nini', 'oye sí', 'oye mira',
    'hola timmy', 'timmy ven aquí',
]
MIN_ALTERNATIVE_MARGIN = 1.5


def confirmed_phrase(result):
    """Return a wake end time only if the exact phrase wins the decoder's alternatives."""
    alternatives = result.get('alternatives', [])
    if not alternatives:
        return None
    best = alternatives[0]
    words = best.get('result', [])
    if tuple(word['word'] for word in words[:2]) != WAKE_PHRASE:
        return None
    first, second = words[:2]
    if not (0.12 <= first['end'] - first['start'] <= 0.65 and
            0.19 <= second['end'] - second['start'] <= 0.8 and
            0 <= second['start'] - first['end'] <= 0.48):
        return None
    for candidate in alternatives[1:]:
        # An inserted unknown token can be a boundary between otherwise equal words.
        tokens = tuple(word for word in candidate['text'].split() if word != '[unk]')
        if tokens[:2] != WAKE_PHRASE and best['confidence'] - candidate['confidence'] < MIN_ALTERNATIVE_MARGIN:
            return None
    return round(second['end'] * 1_000)


class WakeStream:
    """A single persistent recognizer for an authorized user's live microphone."""

    def __init__(self, model):
        from vosk import KaldiRecognizer

        self.recognizer = KaldiRecognizer(model, RATE, json.dumps(VERIFICATION_GRAMMAR, ensure_ascii=False))
        self.recognizer.SetWords(True)
        self.recognizer.SetMaxAlternatives(5)
        self.elapsed_ms = 0

    def accept(self, frame):
        self.elapsed_ms += len(frame) * 1_000 / (2 * RATE)
        if not self.recognizer.AcceptWaveform(frame):
            return None
        return confirmed_phrase(json.loads(self.recognizer.Result()))


def probe_verified(model, pcm):
    stream = WakeStream(model)
    for offset in range(0, len(pcm), FRAME_BYTES):
        if stream.accept(pcm[offset:offset + FRAME_BYTES]) is not None:
            return {'partial_ms': None, 'final_ms': stream.elapsed_ms}
    return {'partial_ms': None, 'final_ms': None}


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


def serve_stream(model):
    stream = WakeStream(model)
    print(json.dumps({'event': 'ready'}), flush=True)
    source = sys.stdin.buffer
    while frame := source.read(FRAME_BYTES):
        if len(frame) != FRAME_BYTES:
            raise ValueError('Incomplete wake stream frame')
        wake_end_ms = stream.accept(frame)
        if wake_end_ms is not None:
            print(json.dumps({
                'event': 'wake', 'elapsedMs': round(stream.elapsed_ms), 'wakeEndMs': wake_end_ms,
            }), flush=True)


def main():
    from vosk import Model, SetLogLevel

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', help='Path to the extracted Vosk Spanish model')
    parser.add_argument('--grammar', choices=(*GRAMMARS, 'verified'), default='restricted')
    parser.add_argument('--stream', action='store_true', help='Read raw 16 kHz mono PCM16LE frames')
    args = parser.parse_args()
    SetLogLevel(-1)
    started = time.monotonic()
    model = Model(args.model)
    if args.stream:
        serve_stream(model)
        return
    probe_pcm = (lambda pcm: probe_verified(model, pcm)) if args.grammar == 'verified' else (
        lambda pcm: probe(model, pcm, GRAMMARS[args.grammar]))
    serve(
        probe_pcm,
        {'model_load_ms': (time.monotonic() - started) * 1_000},
    )


if __name__ == '__main__':
    main()
