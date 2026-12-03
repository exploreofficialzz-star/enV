"""Tests for the part of training/director/train_lora.py that can run without torch: how a chat becomes tokens and labels.
Standard library only: python3 -I -m unittest discover -s training/tests

What this does NOT prove: that the real trainer runs. That needs torch, transformers and peft (see training/README.md). It proves the
one piece of logic the trainer depends on and that is easy to get silently wrong: only the assistant's reply is learned, and the
labels line up with the tokens. A fake tokenizer stands in for the real one; like the real chat templates it builds the prompt as an
exact prefix of the full chat.
"""
import importlib.util
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("train_lora", os.path.join(ROOT, "training", "director", "train_lora.py"))
train_lora = importlib.util.module_from_spec(spec)
spec.loader.exec_module(train_lora)  # imports only argparse, json and os, so no torch is needed

ROLE = {"system": 1, "user": 2, "assistant": 3}
END = 4


class Encoded:
    """Looks like transformers' BatchEncoding: the ids are an attribute and an item."""

    def __init__(self, ids):
        self.input_ids = ids

    def __getitem__(self, key):
        assert key == "input_ids"
        return self.input_ids


class FakeTokenizer:
    """role marker, one token per character, END, for each message; the generation prompt adds the assistant marker."""

    def __init__(self, batch_encoding=False):
        self.batch_encoding = batch_encoding

    def apply_chat_template(self, messages, tokenize=True, add_generation_prompt=False):
        ids = []
        for m in messages:
            ids += [ROLE[m["role"]]] + [100 + ord(c) for c in m["content"]] + [END]
        if add_generation_prompt:
            ids.append(ROLE["assistant"])
        return Encoded(ids) if self.batch_encoding else ids


CHAT = [
    {"role": "system", "content": "GUIDE"},
    {"role": "user", "content": "a man waves"},
    {"role": "assistant", "content": '{"a":1}'},
]


def learned(row):
    """The tokens the loss would see."""
    return [i for i, label in zip(row["input_ids"], row["labels"]) if label != -100]


class EncodeChat(unittest.TestCase):
    def test_only_the_reply_is_learned(self):
        row = train_lora.encode(FakeTokenizer(), CHAT, 1024)
        reply = [100 + ord(c) for c in '{"a":1}'] + [END]
        self.assertEqual(learned(row), reply)
        # the labels are the tokens themselves, not shifted
        self.assertEqual([lab for lab in row["labels"] if lab != -100], reply)
        # everything before the reply is masked, including the assistant marker added by the generation prompt
        first = next(i for i, lab in enumerate(row["labels"]) if lab != -100)
        self.assertEqual(row["input_ids"][first - 1], ROLE["assistant"])
        self.assertTrue(all(lab == -100 for lab in row["labels"][:first]))

    def test_lengths_always_agree(self):
        for max_len in (1, 5, 20, 40, 1024):
            row = train_lora.encode(FakeTokenizer(), CHAT, max_len)
            self.assertEqual(len(row["input_ids"]), len(row["labels"]), max_len)
            self.assertEqual(len(row["input_ids"]), len(row["attention_mask"]), max_len)
            self.assertLessEqual(len(row["input_ids"]), max_len)

    def test_cut_inside_the_prompt_learns_nothing(self):
        row = train_lora.encode(FakeTokenizer(), CHAT, 10)
        self.assertEqual(len(row["input_ids"]), 10)
        self.assertEqual(learned(row), [])

    def test_cut_inside_the_reply_keeps_what_is_left(self):
        full = train_lora.encode(FakeTokenizer(), CHAT, 1024)
        cut = train_lora.encode(FakeTokenizer(), CHAT, len(full["input_ids"]) - 3)
        self.assertEqual(learned(cut), learned(full)[:-3])

    def test_batch_encoding_results_are_read_the_same(self):
        self.assertEqual(train_lora.encode(FakeTokenizer(batch_encoding=True), CHAT, 1024), train_lora.encode(FakeTokenizer(), CHAT, 1024))

    def test_a_longer_prompt_does_not_move_the_reply(self):
        longer = [{"role": "system", "content": "A MUCH LONGER GUIDE " * 5}] + CHAT[1:]
        self.assertEqual(learned(train_lora.encode(FakeTokenizer(), longer, 1024)), learned(train_lora.encode(FakeTokenizer(), CHAT, 1024)))


if __name__ == "__main__":
    unittest.main()
