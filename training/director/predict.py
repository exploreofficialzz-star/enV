#!/usr/bin/env python3
"""Run a trained adapter on prompts and write predictions.jsonl for `scripts/eval-director-predictions.mjs`. NOT RUN YET (needs a GPU
machine with torch, transformers, peft). Greedy decoding, so the same prompt always gives the same answer.

Inputs: any jsonl with a "prompt" field (heldout.jsonl, real-heldout.jsonl, hand-written.jsonl).
Output: one {"prompt": ..., "raw": "<what the model said>"} per line.
Usage: python3 training/director/predict.py --base Qwen/Qwen2.5-0.5B-Instruct --adapter training/runs/director-v1/adapter --guide director-data/brief-guide.txt --in training/director/build/heldout.jsonl --out training/runs/director-v1/heldout-predictions.jsonl
"""
import argparse
import json


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True)
    ap.add_argument("--adapter", required=True)
    ap.add_argument("--guide", required=True, help="director-data/brief-guide.txt, the same system message used in training")
    ap.add_argument("--in", dest="src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--max-new", type=int, default=512)
    a = ap.parse_args()

    import torch
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer

    tok = AutoTokenizer.from_pretrained(a.adapter)
    # the same choice train_lora.py makes: bf16 only on GPUs that do it natively (compute capability 8 and up)
    dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8 else torch.float32
    model = AutoModelForCausalLM.from_pretrained(a.base, torch_dtype=dtype)
    model = PeftModel.from_pretrained(model, a.adapter).eval()
    if torch.cuda.is_available():
        model.to("cuda")
    with open(a.guide, encoding="utf-8") as fh:
        guide = fh.read().strip()
    with open(a.src, encoding="utf-8") as fh:
        prompts = [json.loads(line)["prompt"] for line in fh if line.strip()]
    with open(a.out, "w", encoding="utf-8") as out:
        for p in prompts:
            ids = tok.apply_chat_template([{"role": "system", "content": guide}, {"role": "user", "content": p}], add_generation_prompt=True, return_tensors="pt")
            if hasattr(ids, "input_ids"):
                ids = ids["input_ids"]
            ids = ids.to(model.device)
            with torch.no_grad():
                gen = model.generate(ids, max_new_tokens=a.max_new, do_sample=False, pad_token_id=tok.pad_token_id or tok.eos_token_id)
            raw = tok.decode(gen[0][ids.shape[1]:], skip_special_tokens=True)
            out.write(json.dumps({"prompt": p, "raw": raw}, ensure_ascii=False) + "\n")
    print("wrote", a.out)


if __name__ == "__main__":
    main()
