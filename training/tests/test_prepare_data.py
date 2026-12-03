"""Tests for training/director/prepare_data.py. Standard library only: python3 -I -m unittest discover -s training/tests"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCRIPT = os.path.join(ROOT, "training", "director", "prepare_data.py")


def write(path, rows):
    with open(path, "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write((r if isinstance(r, str) else json.dumps(r)) + "\n")


def run(*args):
    return subprocess.run([sys.executable, "-I", SCRIPT, *args], capture_output=True, text=True)


class PrepareData(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = self.tmp.name
        self.data = os.path.join(self.d, "data")
        os.makedirs(self.data)
        with open(os.path.join(self.data, "brief-guide.txt"), "w") as fh:
            fh.write("GUIDE")
        write(os.path.join(self.data, "train.jsonl"), [{"prompt": f"a girl number {i} walks", "brief": {"subjects": [{"noun": "girl"}]}} for i in range(40)])
        write(os.path.join(self.data, "heldout.jsonl"), [{"prompt": "a dog sleeps", "brief": {"subjects": [{"noun": "dog"}]}}])
        self.out = os.path.join(self.d, "out")

    def tearDown(self):
        self.tmp.cleanup()

    def test_builds_chat_files_with_the_guide_as_system_message(self):
        r = run("--data", self.data, "--out", self.out)
        self.assertEqual(r.returncode, 0, r.stderr)
        first = json.loads(open(os.path.join(self.out, "train.jsonl")).readline())
        self.assertEqual([m["role"] for m in first["messages"]], ["system", "user", "assistant"])
        self.assertEqual(first["messages"][0]["content"], "GUIDE")
        json.loads(first["messages"][2]["content"])  # the answer is the Brief as JSON text
        stats = json.load(open(os.path.join(self.out, "stats.json")))
        self.assertEqual(stats["train"] + stats["valid"], 40)
        self.assertEqual(stats["heldout"], 1)

    def test_bad_lines_are_dropped_and_counted_not_guessed(self):
        write(os.path.join(self.data, "train.jsonl"), ["not json", {"prompt": "ok one", "brief": {}}, {"prompt": "", "brief": {}}, {"prompt": "no brief"}])
        r = run("--data", self.data, "--out", self.out)
        self.assertEqual(r.returncode, 0, r.stderr)
        stats = json.load(open(os.path.join(self.out, "stats.json")))
        self.assertEqual(stats["dropped_count"], 3)
        self.assertEqual(stats["train"] + stats["valid"], 1)

    def test_a_heldout_prompt_that_is_also_in_training_stops_everything(self):
        write(os.path.join(self.data, "heldout.jsonl"), [{"prompt": "A GIRL NUMBER 3 WALKS", "brief": {}}])
        r = run("--data", self.data, "--out", self.out)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("also appear in training", r.stderr)

    def test_extra_files_join_training_and_real_heldout_stays_out(self):
        extra, real = os.path.join(self.d, "extra.jsonl"), os.path.join(self.d, "real.jsonl")
        write(extra, [{"prompt": "my own sentence", "brief": {"subjects": []}}])
        write(real, [{"prompt": "someone else's words", "brief": {"subjects": []}}])
        r = run("--data", self.data, "--out", self.out, "--extra", extra, "--extra-heldout", real)
        self.assertEqual(r.returncode, 0, r.stderr)
        stats = json.load(open(os.path.join(self.out, "stats.json")))
        self.assertEqual(stats["train"] + stats["valid"], 41)
        self.assertEqual(stats["real_heldout"], 1)
        training_text = open(os.path.join(self.out, "train.jsonl")).read() + open(os.path.join(self.out, "valid.jsonl")).read()
        self.assertNotIn("someone else's words", training_text)

    def test_missing_inputs_give_a_plain_message(self):
        os.remove(os.path.join(self.data, "brief-guide.txt"))
        r = run("--data", self.data, "--out", self.out)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("make:director-data", r.stderr)


if __name__ == "__main__":
    unittest.main()
