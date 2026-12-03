#!/usr/bin/env python3
"""Fine-tune a small open model to turn a description into a Brief (LoRA). NOT RUN YET: needs a GPU machine with
`pip install torch transformers peft datasets accelerate`. Nothing here ran in the sandbox that wrote it, so treat the first
run as a smoke test: start with --max-steps 50 and read the loss before spending hours.

Why a small model: the answer is a short JSON object and the Director can check it and ask for a fix (`directSceneWithModel`),
so a 0.5B to 1.5B model that is right most of the time is enough, and it can later run on the device.

Pick the base model with the licence in mind: the training-data rules in training/README.md apply to the model too. Check the
licence on the model card yourself (Apache-2.0 or MIT are the clear ones) and record it in training/runs/<name>/MODEL_CARD.md.
Examples: Qwen/Qwen2.5-0.5B-Instruct, HuggingFaceTB/SmolLM2-360M-Instruct.

Only the assistant's reply (the Brief JSON) is learned; the system and user text are masked out of the loss.
Usage: python3 training/director/train_lora.py --base Qwen/Qwen2.5-0.5B-Instruct --data training/director/build --out training/runs/director-v1
"""
import argparse
import json
import os


def load(path):
    with open(path, encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def encode(tok, messages, max_len):
    """Tokens for the whole chat, with -100 labels everywhere except the assistant reply."""
    prompt_ids = tok.apply_chat_template(messages[:-1], tokenize=True, add_generation_prompt=True)
    full_ids = tok.apply_chat_template(messages, tokenize=True, add_generation_prompt=False)
    if hasattr(prompt_ids, "input_ids"):  # some versions return a BatchEncoding
        prompt_ids, full_ids = prompt_ids["input_ids"], full_ids["input_ids"]
    full_ids = full_ids[:max_len]
    labels = [-100] * min(len(prompt_ids), len(full_ids)) + full_ids[len(prompt_ids):]
    return {"input_ids": full_ids, "attention_mask": [1] * len(full_ids), "labels": labels[: len(full_ids)]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True)
    ap.add_argument("--data", default="training/director/build")
    ap.add_argument("--out", required=True)
    ap.add_argument("--epochs", type=float, default=2.0)
    ap.add_argument("--max-steps", type=int, default=-1, help="stop early (use 50 for a smoke test)")
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--max-len", type=int, default=1024)
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()

    import torch  # imported late so --help works without them
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer, DataCollatorForSeq2Seq, Trainer, TrainingArguments

    tok = AutoTokenizer.from_pretrained(a.base)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    # bf16 only where the GPU does it natively (compute capability 8 = Ampere and newer); a T4 would only emulate it, slowly.
    # predict.py makes the same choice, so training and answering use the same number type.
    dtype = torch.bfloat16 if torch.cuda.is_available() and torch.cuda.get_device_capability()[0] >= 8 else torch.float32
    model = AutoModelForCausalLM.from_pretrained(a.base, torch_dtype=dtype)
    model = get_peft_model(model, LoraConfig(r=a.rank, lora_alpha=2 * a.rank, lora_dropout=0.05, target_modules="all-linear", task_type="CAUSAL_LM"))
    model.print_trainable_parameters()

    from datasets import Dataset

    train = Dataset.from_list([encode(tok, r["messages"], a.max_len) for r in load(os.path.join(a.data, "train.jsonl"))])
    valid_rows = load(os.path.join(a.data, "valid.jsonl"))
    valid = Dataset.from_list([encode(tok, r["messages"], a.max_len) for r in valid_rows]) if valid_rows else None

    args = TrainingArguments(
        output_dir=a.out,
        num_train_epochs=a.epochs,
        max_steps=a.max_steps,
        per_device_train_batch_size=a.batch,
        learning_rate=a.lr,
        lr_scheduler_type="cosine",
        warmup_ratio=0.03,
        logging_steps=10,
        eval_strategy="steps" if valid is not None else "no",
        eval_steps=100,
        save_strategy="steps",
        save_steps=200,
        save_total_limit=2,
        bf16=dtype == torch.bfloat16,
        seed=a.seed,
        report_to=[],  # nothing is sent anywhere
    )
    Trainer(model=model, args=args, train_dataset=train, eval_dataset=valid, data_collator=DataCollatorForSeq2Seq(tok, padding=True, label_pad_token_id=-100)).train()
    model.save_pretrained(os.path.join(a.out, "adapter"))
    tok.save_pretrained(os.path.join(a.out, "adapter"))
    with open(os.path.join(a.out, "run.json"), "w", encoding="utf-8") as fh:
        json.dump({"base": a.base, "data": a.data, "epochs": a.epochs, "lr": a.lr, "rank": a.rank, "seed": a.seed, "max_steps": a.max_steps}, fh, indent=2)
    print("saved", os.path.join(a.out, "adapter"))


if __name__ == "__main__":
    main()
