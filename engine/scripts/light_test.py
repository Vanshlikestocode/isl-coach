"""Poor-light check on real INCLUDE Greetings videos. Each clip is scored by the people-held-out model that never saw
that person sign these words (evaluate.py, Greetings protocol). Writes reports/light.json. Usage: light_test.py <videos dir>"""
import json
import sys
from pathlib import Path

import numpy as np
import torch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from islcoach.data import clip_id, load_cache
from islcoach.evaluate import labels
from islcoach.features import LH, RH, present
from islcoach.model import SignNet
from islcoach.train import probs
from islcoach.video import landmarks

ROOT = Path(__file__).resolve().parents[2]


def main(videos: Path):
    d = load_cache(ROOT / "data/cache/include.npz")
    words, _, y = labels(d)
    pe = np.load(ROOT / "data/models/people.npz")
    fold_of = dict(zip(pe["clip"].tolist(), pe["fold"].tolist()))
    where = {c: i for i, c in enumerate(d["clip"])}
    models = {}
    for f in range(3):
        m = SignNet(len(words))
        m.load_state_dict(torch.load(ROOT / f"data/models/G{f}.pt"))
        models[f] = m.eval()
    clips = []
    for v in sorted(videos.rglob("*.MOV")):
        rel = v.relative_to(videos).parts
        cid = clip_id(rel[0], rel[1], v.name)
        if cid in where and where[cid] in fold_of:
            clips.append((v, where[cid]))
    rows = []
    for light in ("normal", "dim", "dark"):
        P, Y, tracked = [], [], []
        for v, i in clips:
            raw, aspect = landmarks(v, light)
            hands = present(raw[:, LH:LH + 21]) | present(raw[:, RH:RH + 21])
            tracked.append(hands.mean())
            P.append(probs(models[fold_of[i]], [raw], aspect)[0])
            Y.append(y[i])
        P, Y = np.array(P), np.array(Y)
        top = np.argsort(-P, 1)
        rows.append({"name": light.capitalize(), "clips": len(Y), "top1": float((top[:, 0] == Y).mean()),
                     "top5": float(np.mean([Y[j] in top[j, :5] for j in range(len(Y))])), "tracked": float(np.mean(tracked))})
        print(rows[-1], flush=True)
    note = (f"{len(clips)} real Greetings recordings, landmarks re-found with the same tracker the site runs, each judged by a "
            "model that never saw that person sign these words. Dim = 35% brightness, dark = 15%, with the grain a webcam adds when it "
            "raises gain. 'Hands found' is the share of frames where a hand was detected.")
    json.dump({"conditions": rows, "note": note}, open(ROOT / "reports/light.json", "w"), indent=1)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
