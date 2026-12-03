#!/usr/bin/env python3
"""Turn the Director's training data into chat-format files a trainer can read. Standard library only; runs anywhere.

Input  (made by `npm run make:director-data`, no network):
    director-data/train.jsonl        {"prompt": ..., "brief": {...}}   per line
    director-data/heldout.jsonl      the same, for sentence-and-subject combinations the training file never shows
    director-data/brief-guide.txt    the Brief language written out (becomes the system message)
  Optional, your own writing (see training/director/extra/README.md):
    --extra FILE.jsonl               more {"prompt", "brief"} pairs; added to training (repeat the flag for several files)
    --extra-heldout FILE.jsonl       pairs kept OUT of training and used only to measure; put real people's writing here

Output (in --out, default training/director/build/):
    train.jsonl, valid.jsonl         {"messages": [system, user, assistant]} per line, assistant = the Brief as compact JSON
    heldout.jsonl, real-heldout.jsonl   prompts and answers to measure on (same shape as the input)
    stats.json                       counts, what was dropped and why

Rules it enforces (it stops, it does not guess):
  * every brief must be a JSON object; lines that are not valid JSON are dropped and counted
  * a prompt that appears in training must not appear in any held-out file (leak check; it stops if it finds one)
  * duplicate prompts are kept once
Usage: python3 training/director/prepare_data.py [--data director-data] [--out training/director/build] [--extra a.jsonl ...] [--extra-heldout b.jsonl ...] [--valid 0.05] [--seed 1]
"""
import argparse
import json
import os
import random
import sys


def read_jsonl(path, dropped, label):
    rows = []
    with open(path, encoding="utf-8") as fh:
        for n, line in enumerate(fh, 1):
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except json.JSONDecodeError:
                dropped.append(f"{label}:{n} not valid JSON")
                continue
            if not isinstance(row, dict) or not isinstance(row.get("prompt"), str) or not isinstance(row.get("brief"), dict):
                dropped.append(f"{label}:{n} needs a string 'prompt' and an object 'brief'")
                continue
            if row["prompt"].strip() == "":
                dropped.append(f"{label}:{n} empty prompt")
                continue
            rows.append({"prompt": row["prompt"].strip(), "brief": row["brief"]})
    return rows


def dedupe(rows):
    seen, out = set(), []
    for r in rows:
        key = r["prompt"].lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
    return out


def chat(guide, row):
    return {
        "messages": [
            {"role": "system", "content": guide},
            {"role": "user", "content": row["prompt"]},
            {"role": "assistant", "content": json.dumps(row["brief"], ensure_ascii=False, separators=(",", ":"))},
        ]
    }


def write_jsonl(path, rows):
    with open(path, "w", encoding="utf-8") as fh:
        for r in rows:
            fh.write(json.dumps(r, ensure_ascii=False) + "\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", default="director-data")
    ap.add_argument("--out", default="training/director/build")
    ap.add_argument("--extra", action="append", default=[])
    ap.add_argument("--extra-heldout", action="append", default=[])
    ap.add_argument("--valid", type=float, default=0.05, help="share of training kept for validation loss (default 0.05)")
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()

    guide_path = os.path.join(a.data, "brief-guide.txt")
    for need in ("train.jsonl", "heldout.jsonl", "brief-guide.txt"):
        if not os.path.exists(os.path.join(a.data, need)):
            sys.exit(f"missing {os.path.join(a.data, need)}; run: npm run make:director-data")
    with open(guide_path, encoding="utf-8") as fh:
        guide = fh.read().strip()

    dropped = []
    train = read_jsonl(os.path.join(a.data, "train.jsonl"), dropped, "train")
    heldout = read_jsonl(os.path.join(a.data, "heldout.jsonl"), dropped, "heldout")
    for path in a.extra:
        train += read_jsonl(path, dropped, os.path.basename(path))
    real = []
    for path in a.extra_heldout:
        real += read_jsonl(path, dropped, os.path.basename(path))
    n_train_in, n_held_in = len(train), len(heldout)
    train, heldout, real = dedupe(train), dedupe(heldout), dedupe(real)

    keys = {r["prompt"].lower() for r in train}
    leaks = sorted(r["prompt"] for r in heldout + real if r["prompt"].lower() in keys)
    if leaks:
        sys.exit(f"{len(leaks)} held-out prompt(s) also appear in training, which would make the test meaningless. First: {leaks[0]!r}")

    rng = random.Random(a.seed)
    rng.shuffle(train)
    cut = max(1, int(len(train) * a.valid)) if len(train) > 20 else 0
    valid, fit = train[:cut], train[cut:]

    os.makedirs(a.out, exist_ok=True)
    write_jsonl(os.path.join(a.out, "train.jsonl"), [chat(guide, r) for r in fit])
    write_jsonl(os.path.join(a.out, "valid.jsonl"), [chat(guide, r) for r in valid])
    write_jsonl(os.path.join(a.out, "heldout.jsonl"), heldout)
    write_jsonl(os.path.join(a.out, "real-heldout.jsonl"), real)
    stats = {
        "train": len(fit),
        "valid": len(valid),
        "heldout": len(heldout),
        "real_heldout": len(real),
        "extra_files": a.extra,
        "extra_heldout_files": a.extra_heldout,
        "duplicates_removed": (n_train_in - len(train)) + (n_held_in - len(heldout)),
        "dropped_lines": dropped[:50],
        "dropped_count": len(dropped),
        "system_message_chars": len(guide),
        "note": "Generated sentences are tidier than real writing. Judge a model on real-heldout.jsonl and the hand-written set, not on heldout.jsonl alone.",
    }
    with open(os.path.join(a.out, "stats.json"), "w", encoding="utf-8") as fh:
        json.dump(stats, fh, indent=2)
    print(f"train {len(fit)}  valid {len(valid)}  heldout {len(heldout)}  real-heldout {len(real)}  dropped {len(dropped)}  -> {a.out}")


if __name__ == "__main__":
    main()
