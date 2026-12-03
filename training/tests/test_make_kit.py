"""Tests for training/tools/make_kit.py. Standard library only: python3 -I -m unittest discover -s training/tests"""
import importlib.util
import os
import tempfile
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
spec = importlib.util.spec_from_file_location("make_kit", os.path.join(ROOT, "training", "tools", "make_kit.py"))
make_kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_kit)


class MakeKit(unittest.TestCase):
    def build(self, root, name="kit.zip"):
        out = os.path.join(self.tmp.name, name)
        make_kit.build(root, out)
        with zipfile.ZipFile(out) as z:
            return out, z.namelist()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def test_the_real_project_makes_a_complete_kit(self):
        _, names = self.build(ROOT)
        for needed in make_kit.FIXED + ["KIT-README.txt"]:
            self.assertIn(needed, names)
        self.assertFalse([n for n in names if "__pycache__" in n or "/build/" in n or n.endswith(".pyc")])

    def test_the_same_files_give_the_same_bytes(self):
        a, _ = self.build(ROOT, "a.zip")
        b, _ = self.build(ROOT, "b.zip")
        with open(a, "rb") as x, open(b, "rb") as y:
            self.assertEqual(x.read(), y.read())

    def test_the_kit_is_small(self):
        out, _ = self.build(ROOT)
        self.assertLess(os.path.getsize(out), 5 * 1024 * 1024)

    def test_the_owners_own_examples_ride_along_and_caches_do_not(self):
        root = os.path.join(self.tmp.name, "project")
        for rel in make_kit.FIXED:
            path = os.path.join(root, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w") as fh:
                fh.write("x")
        extra = os.path.join(root, "training", "director", "extra")
        os.makedirs(extra, exist_ok=True)
        for name in ("train-mine.jsonl", "real-heldout.jsonl", "notes.txt"):
            with open(os.path.join(extra, name), "w") as fh:
                fh.write("{}\n")
        os.makedirs(os.path.join(extra, "__pycache__"), exist_ok=True)
        with open(os.path.join(extra, "__pycache__", "x.jsonl"), "w") as fh:
            fh.write("{}\n")
        _, names = self.build(root)
        self.assertIn("training/director/extra/train-mine.jsonl", names)
        self.assertIn("training/director/extra/real-heldout.jsonl", names)
        self.assertNotIn("training/director/extra/notes.txt", names)
        self.assertFalse([n for n in names if "__pycache__" in n])

    def test_a_wrong_folder_is_refused_in_plain_words(self):
        with self.assertRaises(SystemExit) as stop:
            make_kit.build(self.tmp.name, os.path.join(self.tmp.name, "x.zip"))
        self.assertIn("Missing", str(stop.exception))


if __name__ == "__main__":
    unittest.main()
