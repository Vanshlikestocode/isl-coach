"""Writes web/src/lib/__fixtures__/parity.{json,bin}: real clips, their Python features, and a small exported
SignNet's probabilities, so the TypeScript ports can be checked number for number."""
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from islcoach.compare import PARTS, compare  # noqa: E402
from islcoach.data import load_cache  # noqa: E402
from islcoach.features import mirror, sign_features  # noqa: E402
from islcoach.model import SignNet, export  # noqa: E402
from islcoach.signers import ASPECT  # noqa: E402

root = Path(__file__).resolve().parents[2]
fx = root / "web/src/lib/__fixtures__"
d = load_cache(root / "data/cache/include.npz")
pick = [0, 700, 1900, 3100]
clips = [d["raws"][i][:40].astype(np.float32) for i in pick]
torch.manual_seed(1)
m = SignNet(7, width=16, wide=24)
with torch.no_grad():
    for p in m.parameters():
        p.normal_(0, 0.2)
    for bn in (m.b1, m.b2, m.b3):
        bn.running_mean.normal_(0, 0.1)
        bn.running_var.uniform_(0.5, 1.5)
    m.mean.normal_(0, 0.1)
    m.std.uniform_(0.5, 2.0)
m.eval()
export(m, [f"w{i}" for i in range(7)], fx / "tiny.bin", fx / "tiny.json")
feats = [sign_features(c, ASPECT) for c in clips]
with torch.no_grad():
    probs = torch.softmax(m(torch.tensor(np.stack(feats))), 1).numpy()
cmp = compare(clips[1], ASPECT, clips[2], ASPECT)
json.dump(
    {
        "aspect": ASPECT,
        "clips": [c.reshape(len(c), -1).tolist() for c in clips],
        "mirror0": mirror(clips[0][:3]).reshape(3, -1).tolist(),
        "features": [f.ravel().tolist() for f in feats],
        "probs": probs.tolist(),
        "compare": {p: cmp[p] for p in PARTS} | {"mirrored": cmp["mirrored"], "hands": cmp["hands"]},
    },
    open(fx / "parity.json", "w"),
)
print("ok", {p: round(cmp[p], 4) for p in PARTS}, cmp["mirrored"], cmp["hands"])
