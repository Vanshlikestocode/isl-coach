"""Who is who in the Greetings videos, from clothing colour. Pose landmarks alone cannot tell people apart across the
whole dataset, so this gives one category where the signer is known (checked by eye on contact sheets) for a clean
"new person" test. Usage: python -m islcoach.people <videos dir> [threshold] -> data/cache/greet_people.npy, sheets."""
import collections
import sys
from pathlib import Path

import cv2
import numpy as np
from sklearn.cluster import AgglomerativeClustering

from .data import load_cache

ROOT = Path(__file__).resolve().parents[2]


def clothes(frame: np.ndarray, k: np.ndarray) -> np.ndarray:
    """Lab colour of the shirt (middle of the torso box) and of what is below the hips."""
    H, W = frame.shape[:2]
    xs = [k[j, 0] * W for j in (11, 12, 23, 24)]
    ys = [k[j, 1] * H for j in (11, 12, 23, 24)]
    x0, x1, y0, y1 = int(min(xs)), int(max(xs)), int(min(ys)), int(max(ys))
    top = frame[y0 + (y1 - y0) // 6: y0 + (y1 - y0) // 2, x0 + (x1 - x0) // 4: x1 - (x1 - x0) // 4]
    legs = frame[y1 + 20: min(H, y1 + 200), x0:x1]
    t, b = (cv2.cvtColor(a, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(float) for a in (top, legs))
    return np.r_[np.median(t, 0), t.std(0), np.median(b, 0)]


def main(videos: Path, threshold: float = 12.0):
    d = load_cache(ROOT / "data/cache/include.npz")
    idx, feats, thumbs = [], [], []
    for i, c in enumerate(d["clip"]):
        p = videos / f"{c}.MOV"
        if not p.exists():
            continue
        cap = cv2.VideoCapture(str(p))
        cap.set(cv2.CAP_PROP_POS_MSEC, 300)
        ok, f = cap.read()
        if not ok:
            continue
        r = d["raws"][i]
        feats.append(clothes(f, r[min(5, len(r) - 1)]))
        idx.append(i)
        thumbs.append(cv2.resize(f, (192, 108)))
    X = np.array(feats)
    pid = AgglomerativeClustering(None, linkage="ward", distance_threshold=threshold).fit_predict((X - X.mean(0)) / X.std(0))
    out = ROOT / "data/cache"
    np.save(out / "greet_people.npy", np.c_[idx, pid])
    for p in sorted(set(pid)):
        m = np.flatnonzero(pid == p)
        print("person", p, "clips", len(m), "words", dict(collections.Counter(str(d["word"][idx[j]]) for j in m)))
        fs = [thumbs[j] for j in m[:24]]
        fs += [np.zeros_like(fs[0])] * ((-len(fs)) % 8)
        cv2.imwrite(str(out / f"person{p}.jpg"), np.vstack([np.hstack(fs[a:a + 8]) for a in range(0, len(fs), 8)]))


if __name__ == "__main__":
    main(Path(sys.argv[1]), float(sys.argv[2]) if len(sys.argv) > 2 else 12.0)
