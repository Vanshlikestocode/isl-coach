"""Writes everything the site serves: the model, the word list with part thresholds, one reference clip per
word (landmarks only, int16), and the scorecard. Usage: export_web.py [--interim] (interim = untrained model,
for UI work only; the scorecard is then not written)."""
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from islcoach.data import load_cache  # noqa: E402
from islcoach.evaluate import labels, medoids  # noqa: E402
from islcoach.features import trim_resample  # noqa: E402
from islcoach.model import SignNet, export  # noqa: E402
from islcoach.signers import ASPECT  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"


def main(interim: bool):
    d = load_cache(ROOT / "data/cache/include.npz")
    words, cats, y = labels(d)
    if interim:
        meta = {"words": words, "categories": cats, "refs": medoids(d["raws"], y, len(words), np.ones(len(y), bool)).tolist(),
                "thresholds": {"handshape": [12, 20], "location": [0.25, 0.45], "movement": [0.15, 0.3], "palm": [30, 50]}}
        model = SignNet(len(words)).eval()
    else:
        meta = json.load(open(ROOT / "data/models/meta.json"))
        model = SignNet(len(words))
        model.load_state_dict(torch.load(ROOT / "data/models/final.pt"))
        assert meta["words"] == words
    (WEB / "public/model").mkdir(parents=True, exist_ok=True)
    size = export(model, words, WEB / "public/model/signnet.bin", WEB / "public/model/signnet.json")
    refs = WEB / "public/refs"
    shutil.rmtree(refs, ignore_errors=True)
    refs.mkdir(parents=True)
    for i, r in enumerate(meta["refs"]):
        k = trim_resample(d["raws"][r])
        q = np.clip(np.round(k * 10000), -32767, 32767).astype("<i2")
        (refs / f"{i}.bin").write_bytes(q.tobytes())
    (WEB / "public/data").mkdir(parents=True, exist_ok=True)
    json.dump({"words": words, "categories": cats, "thresholds": meta["thresholds"], "refAspect": ASPECT, "interim": interim},
              open(WEB / "public/data/index.json", "w"))
    if not interim:
        card = json.load(open(ROOT / "reports/scorecard.json"))
        light = ROOT / "reports/light.json"
        if light.exists():
            card["light"] = json.load(open(light))
        card["source"] = "engine/islcoach/evaluate.py"
        (WEB / "src/data").mkdir(parents=True, exist_ok=True)
        json.dump(card, open(WEB / "src/data/scorecard.json", "w"), indent=1)
    print(f"model {size / 1e6:.2f} MB, {len(meta['refs'])} references, interim={interim}")


if __name__ == "__main__":
    main("--interim" in sys.argv)
