"""Runs every cell of training/notebooks/train_director.ipynb against a stand-in for the GPU parts. Standard library only:
python3 -I -m unittest discover -s training/tests

What this proves: the notebook finds the kit, prepares the data (the real prepare_data.py runs), calls the trainer and predictor with
the right arguments in the right order, retries with a smaller batch when the GPU runs out of memory, stops on a NaN loss or on a
missing GPU, and writes the results zip with the right contents. What it does NOT prove: that train_lora.py and predict.py work with
the real torch, transformers and peft. The stand-in only writes the files the real ones would write.
"""
import contextlib
import importlib.util
import io
import json
import os
import re
import sys
import tempfile
import types
import unittest
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
NOTEBOOK = os.path.join(ROOT, "training", "notebooks", "train_director.ipynb")
spec = importlib.util.spec_from_file_location("make_kit", os.path.join(ROOT, "training", "tools", "make_kit.py"))
make_kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(make_kit)

with open(NOTEBOOK, encoding="utf-8") as fh:
    NB = json.load(fh)
CODE = ["".join(c["source"]) for c in NB["cells"] if c["cell_type"] == "code"]


def argument(cmd, flag):
    return cmd[cmd.index(flag) + 1] if flag in cmd else None


class Standin:
    """Replaces the notebook's `sh`: real prepare_data.py, everything that needs a GPU or the network is faked."""

    def __init__(self, gpu=True, oom_above=None, nan=False):
        self.gpu, self.oom_above, self.nan = gpu, oom_above, nan
        self.trained = []  # (max_steps or None, batch)
        self.predicted = []
        self.order = []

    def __call__(self, cmd, quiet=False):
        import subprocess
        joined = " ".join(cmd)
        if cmd[0] == "nvidia-smi":
            return (0, "GPU 0: Stand-in T4 (UUID: GPU-0000)") if self.gpu else (9, "")
        if "pip" in cmd and "install" in cmd:
            return 0, ""
        if "pip" in cmd and "list" in cmd:
            return 0, "numpy==2.0.0\ntorch==2.9.0\nTransformers==5.1.0\nsomething-else==1.0\nhuggingface_hub==1.0.0"
        if joined.endswith("prepare_data.py") or "prepare_data.py" in joined:
            done = subprocess.run(cmd, capture_output=True, text=True)
            return done.returncode, done.stdout + done.stderr
        if "train_lora.py" in joined:
            batch = int(argument(cmd, "--batch"))
            steps = argument(cmd, "--max-steps")
            self.order.append("smoke" if steps else "full")
            self.trained.append((int(steps) if steps else None, batch))
            if self.oom_above is not None and batch > self.oom_above:
                return 1, "RuntimeError: CUDA out of memory. Tried to allocate 2.00 GiB"
            out = argument(cmd, "--out")
            os.makedirs(os.path.join(out, "adapter"), exist_ok=True)
            os.makedirs(os.path.join(out, "checkpoint-200"), exist_ok=True)
            for name in ("adapter/adapter_model.safetensors", "checkpoint-200/optimizer.pt", "run.json"):
                with open(os.path.join(out, name), "w") as fh:
                    fh.write("x")
            if self.nan:
                return 0, "{'loss': nan, 'epoch': 0.1}"
            return 0, "{'loss': 2.5, 'epoch': 0.1}\n{'loss': '1.25', 'epoch': 0.2}\n{'eval_loss': 1.3}"
        if "predict.py" in joined:
            self.predicted.append(argument(cmd, "--in"))
            with open(argument(cmd, "--in"), encoding="utf-8") as src, open(argument(cmd, "--out"), "w", encoding="utf-8") as out:
                for line in src:
                    if line.strip():
                        out.write(json.dumps({"prompt": json.loads(line)["prompt"], "raw": "{}"}) + "\n")
            return 0, ""
        raise AssertionError(f"the notebook ran a command the stand-in does not know: {joined}")


def run_notebook(standin, settings=None):
    ns = {"__name__": "__main__"}
    with contextlib.redirect_stdout(io.StringIO()):  # the notebook prints a lot; a failing test still shows its own message
        for number, source in enumerate(CODE):
            exec(compile(source, f"notebook-cell-{number}", "exec"), ns)
            if "# ---- settings" in source:
                ns.update(settings or {})
            if "def sh(" in source:
                ns["sh"] = standin
    return ns


class Notebook(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.here = os.getcwd()
        self.addCleanup(os.chdir, self.here)
        self.work = os.path.join(self.tmp.name, "machine")
        os.makedirs(self.work)
        self.kit = os.path.join(self.tmp.name, "director-training-kit.zip")
        make_kit.build(ROOT, self.kit)
        # a stand-in for the Hugging Face library, so the licence line is exercised
        self.hub = types.ModuleType("huggingface_hub")
        self.hub.model_info = lambda base: types.SimpleNamespace(tags=["transformers", "license:apache-2.0", "region:us"])
        sys.modules["huggingface_hub"] = self.hub
        self.addCleanup(sys.modules.pop, "huggingface_hub", None)

    def put_kit_in_cwd_as_zip(self):
        with open(self.kit, "rb") as src, open(os.path.join(self.work, "director-training-kit.zip"), "wb") as dst:
            dst.write(src.read())
        os.chdir(self.work)

    def test_the_notebook_file_is_well_formed(self):
        self.assertEqual(NB["nbformat"], 4)
        ids = [c["id"] for c in NB["cells"]]
        self.assertEqual(len(ids), len(set(ids)))
        for cell in NB["cells"]:
            self.assertIn(cell["cell_type"], ("code", "markdown"))
            self.assertTrue(all(isinstance(line, str) for line in cell["source"]))
            if cell["cell_type"] == "code":
                self.assertEqual(cell["outputs"], [])  # no stale output is committed
        for number, source in enumerate(CODE):
            compile(source, f"notebook-cell-{number}", "exec")
            self.assertIsNone(re.search(r"^\s*[!%]", source, re.M), f"cell {number} uses a notebook magic; Kaggle and Colab differ on those")

    def test_a_full_run_writes_a_complete_results_zip(self):
        self.put_kit_in_cwd_as_zip()
        standin = Standin()
        ns = run_notebook(standin)
        self.assertEqual(standin.order, ["smoke", "full"])
        self.assertEqual(standin.trained, [(50, 4), (None, 4)])
        self.assertTrue(os.path.isfile(ns["OUT_ZIP"]))
        self.assertTrue(ns["OUT_ZIP"].endswith("director-v1-results.zip"))
        with zipfile.ZipFile(ns["OUT_ZIP"]) as z:
            names = z.namelist()
            for needed in ("adapter/adapter_model.safetensors", "MODEL_CARD.md", "hand-predictions.jsonl", "heldout-predictions.jsonl", "heldout-subset.jsonl",
                           "versions.txt", "run-info.json", "train-log.txt", "hand-written.jsonl"):
                self.assertIn(f"director-v1/{needed}", names)
            self.assertFalse([n for n in names if "checkpoint-" in n or "smoke" in n])
            self.assertEqual(len([l for l in z.read("director-v1/hand-predictions.jsonl").decode().splitlines() if l.strip()]), 12)
            self.assertEqual(len([l for l in z.read("director-v1/heldout-predictions.jsonl").decode().splitlines() if l.strip()]), 300)
            card = z.read("director-v1/MODEL_CARD.md").decode()
            self.assertIn("apache-2.0", card)
            self.assertIn("NOT APPROVED FOR SHIPPING", card)
            self.assertIn("real-heldout: none yet", card)
            versions = z.read("director-v1/versions.txt").decode()
            self.assertIn("torch==2.9.0", versions)
            self.assertIn("Transformers==5.1.0", versions)
            self.assertNotIn("something-else", versions)
            info = json.loads(z.read("director-v1/run-info.json"))
            self.assertEqual((info["base"], info["batchUsed"], info["hasRealHeldout"]), ("Qwen/Qwen2.5-0.5B-Instruct", 4, False))

    def test_the_smoke_run_halves_the_batch_when_the_gpu_is_full_and_the_full_run_keeps_it(self):
        self.put_kit_in_cwd_as_zip()
        standin = Standin(oom_above=2)
        ns = run_notebook(standin)
        self.assertEqual(standin.trained, [(50, 4), (50, 2), (None, 2)])
        with zipfile.ZipFile(ns["OUT_ZIP"]) as z:
            self.assertEqual(json.loads(z.read("director-v1/run-info.json"))["batchUsed"], 2)
            self.assertIn("batch size 2", z.read("director-v1/MODEL_CARD.md").decode())

    def test_it_gives_up_when_even_a_batch_of_one_does_not_fit(self):
        self.put_kit_in_cwd_as_zip()
        with self.assertRaises(RuntimeError):
            run_notebook(Standin(oom_above=0))

    def test_a_nan_loss_stops_before_the_full_run(self):
        self.put_kit_in_cwd_as_zip()
        standin = Standin(nan=True)
        with self.assertRaises(RuntimeError) as stop:
            run_notebook(standin)
        self.assertIn("NaN", str(stop.exception))
        self.assertEqual(standin.order, ["smoke"])

    def test_no_gpu_stops_early_unless_forced(self):
        self.put_kit_in_cwd_as_zip()
        with self.assertRaises(SystemExit):
            run_notebook(Standin(gpu=False))
        os.chdir(self.work)
        standin = Standin(gpu=False)
        ns = run_notebook(standin, settings={"FORCE_CPU": True})
        self.assertEqual(ns["GPU_NAME"], "none")

    def test_no_kit_stops_with_a_plain_message(self):
        os.chdir(self.work)
        with self.assertRaises(SystemExit) as stop:
            run_notebook(Standin())
        self.assertIn("director-training-kit.zip", str(stop.exception))

    def test_an_unpacked_kit_is_found_too_and_real_writing_is_answered_when_present(self):
        import zipfile as zf
        with zf.ZipFile(self.kit) as z:
            z.extractall(os.path.join(self.work, "unpacked"))
        rows = [{"prompt": f"someone writes sentence number {i}", "brief": {"look": "plain", "format": "landscape", "sky": "day", "weather": [], "subjects": [], "speech": [], "generators": [], "camera": "auto", "captions": False, "notes": []}} for i in range(5)]
        with open(os.path.join(self.work, "unpacked", "training", "director", "extra", "real-heldout.jsonl"), "w") as fh:
            fh.write("\n".join(json.dumps(r) for r in rows) + "\n")
        os.chdir(self.work)
        standin = Standin()
        ns = run_notebook(standin, settings={"HELDOUT_LIMIT": 20})
        self.assertTrue(ns["HAS_REAL"])
        with zf.ZipFile(ns["OUT_ZIP"]) as z:
            self.assertEqual(len([l for l in z.read("director-v1/real-predictions.jsonl").decode().splitlines() if l.strip()]), 5)
            self.assertEqual(len([l for l in z.read("director-v1/heldout-predictions.jsonl").decode().splitlines() if l.strip()]), 20)
            self.assertIn("real-heldout: yes", z.read("director-v1/MODEL_CARD.md").decode())

    def test_the_licence_line_survives_a_missing_hub(self):
        self.put_kit_in_cwd_as_zip()
        sys.modules["huggingface_hub"] = types.ModuleType("huggingface_hub")  # no model_info in it
        ns = run_notebook(Standin())
        self.assertTrue(ns["LICENCE"].startswith("not checked"))


if __name__ == "__main__":
    unittest.main()
