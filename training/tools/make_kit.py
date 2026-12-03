#!/usr/bin/env python3
"""Packs the small "training kit" a GPU machine needs to train and test the Director model, so nothing else from the project (and no
node) has to be uploaded. Standard library only; runs anywhere; the same files always give the same zip, byte for byte.

The kit holds: the three scripts (prepare_data.py, train_lora.py, predict.py), the pre-built training data
(training/director/prebuilt/), your own examples (training/director/extra/, including real-heldout.jsonl once it exists) and the
notebook that runs it all (training/notebooks/train_director.ipynb).

Usage: python3 training/tools/make_kit.py [--out director-training-kit.zip] [--root <project folder>]
"""
import argparse
import glob
import hashlib
import os
import sys
import zipfile

FIXED = [
    "training/director/prepare_data.py",
    "training/director/train_lora.py",
    "training/director/predict.py",
    "training/director/prebuilt/train.jsonl",
    "training/director/prebuilt/heldout.jsonl",
    "training/director/prebuilt/brief-guide.txt",
    "training/director/prebuilt/hand-written.jsonl",
    "training/notebooks/train_director.ipynb",
]
GLOBS = ["training/director/extra/*.jsonl", "training/director/extra/README.md"]

KIT_README = """Director training kit

1. Open training/notebooks/train_director.ipynb on a machine with a GPU and internet (Kaggle or Google Colab).
2. Run all cells. It trains a small model, answers the test sentences and writes <run-name>-results.zip.
3. Give that zip back to the agent, which scores it against the written rules:
   npm run eval:director-predictions -- --hand <hand-predictions> ... --gate
Nothing in this kit is sent anywhere by the scripts except the download of the base model from Hugging Face.
"""


def collect(root):
    names = []
    for rel in FIXED:
        if not os.path.isfile(os.path.join(root, rel)):
            sys.exit(f"Missing {rel}: is --root the project folder (the one that contains training/)?")
        names.append(rel)
    for pattern in GLOBS:
        names += sorted(os.path.relpath(p, root).replace(os.sep, "/") for p in glob.glob(os.path.join(root, pattern)))
    seen, out = set(), []
    for n in names:
        if n not in seen and "__pycache__" not in n:
            seen.add(n)
            out.append(n)
    return out


def build(root, out):
    members = collect(root)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        info = zipfile.ZipInfo("KIT-README.txt", date_time=(2026, 1, 1, 0, 0, 0))
        info.external_attr = 0o644 << 16
        z.writestr(info, KIT_README)
        for rel in sorted(members):
            info = zipfile.ZipInfo(rel, date_time=(2026, 1, 1, 0, 0, 0))  # fixed date: the same files always give the same zip
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            with open(os.path.join(root, rel), "rb") as fh:
                z.writestr(info, fh.read())
    return members


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="director-training-kit.zip")
    ap.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
    a = ap.parse_args()
    members = build(a.root, a.out)
    size = os.path.getsize(a.out)
    with open(a.out, "rb") as fh:
        digest = hashlib.sha256(fh.read()).hexdigest()[:16]
    print(f"Wrote {a.out}: {len(members) + 1} files, {size // 1024} KB, sha256 {digest}...")


if __name__ == "__main__":
    main()
