"""Tests für die unsicher erkannten Wörter: python3 -m unittest discover -s stt"""

import math
import unittest

from words import uncertain_words, words_with_confidence

SURE = math.log(0.95)
UNSURE = math.log(0.2)


class WordsTest(unittest.TestCase):
    def test_tokens_werden_zu_woertern(self) -> None:
        tokens = ["▁Zahn", "arzt", "▁am", "▁Frei", "tag", "."]
        got = words_with_confidence(tokens, [SURE] * 6)
        self.assertEqual([w for w, _ in got], ["Zahnarzt", "am", "Freitag."])

    def test_unsicherster_teil_bestimmt_das_wort(self) -> None:
        tokens = [" Termin", " bei", " Hu", "ber", " um", " neun"]
        logprobs = [SURE, SURE, SURE, UNSURE, SURE, UNSURE]
        self.assertEqual(uncertain_words(tokens, logprobs), ["Huber", "neun"])

    def test_satzzeichen_doppelte_und_hoechstens_acht(self) -> None:
        tokens = [f" Wort{i}," for i in range(12)] + [" Wort1,"]
        self.assertEqual(len(uncertain_words(tokens, [UNSURE] * 13)), 8)
        self.assertEqual(uncertain_words([" Meier!", " Meier"], [UNSURE, UNSURE]), ["Meier"])

    def test_ohne_sicherheiten_leer(self) -> None:
        self.assertEqual(uncertain_words(["a"], None), [])
        self.assertEqual(uncertain_words(None, None), [])
        self.assertEqual(uncertain_words(["a", "b"], [SURE]), [])
        self.assertEqual(uncertain_words([" alles", " klar"], [SURE, SURE]), [])


if __name__ == "__main__":
    unittest.main()
