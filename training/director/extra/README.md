# Your own examples for the Director

Put `{"prompt": "...", "brief": {...}}` lines here (one per line). The `brief` is the short plan the Director's composer reads; `director-data/brief-guide.txt` (made by `npm run make:director-data`) describes its fields.

- `train-*.jsonl`  added to training (`prepare_data.py --extra`).
- `real-heldout.jsonl`  **never trained on**; used only to measure (`--extra-heldout`). Put real people's own words here. This file is what decides whether a trained model is better than the written rules.

The easy way to get the `brief` right: type the sentence into Scene Studio's "Or just describe it" box, fix whatever the Director got wrong in the scene editor or by hand, and copy the corrected plan. Do not paste text you do not have the right to use as training data; real-heldout sentences from other people need their permission.
