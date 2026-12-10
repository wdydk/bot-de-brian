"""Unit checks for confidence gating without Python audio dependencies."""

import unittest

from wake import confirmed_phrase


def hypothesis(text, confidence, *, gap=0.18):
    words = text.split()
    result = []
    for index, word in enumerate(words):
        start = 0.2 if index == 0 else 0.45 + gap + (index - 1) * 0.25
        result.append({'word': word, 'start': start, 'end': start + 0.25})
    return {'text': text, 'confidence': confidence, 'result': result}


class WakeVerificationTest(unittest.TestCase):
    def test_exact_prefix_with_continuation_sets_wake_end(self):
        result = {'alternatives': [hypothesis('oye timmy dime algo', 20)]}
        self.assertEqual(confirmed_phrase(result), 880)

    def test_close_different_second_word_vetoes_wake(self):
        wake = hypothesis('oye timmy', 20)
        decoy = hypothesis('oye jimmy', 19)
        self.assertIsNone(confirmed_phrase({'alternatives': [wake, decoy]}))
        self.assertIsNone(confirmed_phrase({'alternatives': [decoy, wake]}))

    def test_inserted_boundary_in_alternative_does_not_veto(self):
        result = {'alternatives': [hypothesis('oye timmy', 20), hypothesis('oye [unk] timmy', 19)]}
        self.assertEqual(confirmed_phrase(result), 880)

    def test_extra_leading_word_or_long_gap_fails_closed(self):
        for entry in (hypothesis('dijo oye timmy', 20), hypothesis('oye timmy', 20, gap=0.6)):
            with self.subTest(entry=entry['text']):
                self.assertIsNone(confirmed_phrase({'alternatives': [entry]}))


if __name__ == '__main__':
    unittest.main()
