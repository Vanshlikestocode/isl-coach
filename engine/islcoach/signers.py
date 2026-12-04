"""Recovering who signed what. INCLUDE publishes no signer IDs.

1. Recording sessions: within a category, camera file numbers run in order while a signer works through
   the word list (3-4 takes per word). A new session starts when the numbers jump or a word repeats.
2. Signers: sessions are grouped by body proportions (face and shoulder ratios, stable for a person and
   independent of camera distance), clustered with Ward linkage. Checked by eye on the Greetings videos.
"""
from collections import defaultdict

import numpy as np

ASPECT = 16 / 9  # INCLUDE videos are 1920x1080 landscape


def sessions(category: np.ndarray, word: np.ndarray, num: np.ndarray, gap: int = 8) -> np.ndarray:
    """Session label per clip, e.g. 'Animals#2'."""
    out = np.empty(len(num), dtype=object)
    by = defaultdict(list)
    for i, c in enumerate(category):
        by[c].append(i)
    for c, idx in by.items():
        idx.sort(key=lambda i: num[i])
        s, seen, prev = 0, set(), None
        for i in idx:
            if prev is not None and (num[i] - num[prev] > gap or (word[i] != word[prev] and word[i] in seen)):
                s, seen = s + 1, set()
            seen.add(word[i])
            out[i] = f"{c}#{s}"
            prev = i
    return out


def fingerprint(k: np.ndarray) -> np.ndarray:
    """Body proportions of one clip, in shoulder widths: eyes, ears, mouth, nose height, eye-mouth, hips."""
    p = k[..., :2].astype(np.float64).copy()
    p[..., 0] *= ASPECT
    ok = (np.abs(k[:, 11]).sum(-1) > 0) & (np.abs(k[:, 12]).sum(-1) > 0)
    p = p[ok]
    sw = np.linalg.norm(p[:, 11] - p[:, 12], axis=-1)
    c = (p[:, 11] + p[:, 12]) / 2
    f = [
        np.linalg.norm(p[:, 2] - p[:, 5], axis=-1) / sw,
        np.linalg.norm(p[:, 7] - p[:, 8], axis=-1) / sw,
        np.linalg.norm(p[:, 9] - p[:, 10], axis=-1) / sw,
        (c[:, 1] - p[:, 0, 1]) / sw,
        ((p[:, 9, 1] + p[:, 10, 1]) - (p[:, 2, 1] + p[:, 5, 1])) / 2 / sw,
        np.linalg.norm(p[:, 23] - p[:, 24], axis=-1) / sw,
    ]
    return np.array([np.median(x) for x in f])


def signer_groups(raws, category, word, num, k: int = 6, min_session: int = 8, seed: int = 0):
    """Group label per clip. Sessions with enough clips are clustered on their median fingerprint; clips from
    tiny sessions (interleaved camera numbering in Greetings/Pronouns) join the nearest group centroid."""
    from sklearn.cluster import AgglomerativeClustering

    fp = np.array([fingerprint(r) for r in raws])
    S = sessions(category, word, num)
    big = [s for s in sorted(set(S)) if (S == s).sum() >= min_session]
    X = np.array([np.median(fp[S == s], 0) for s in big])
    mu, sd = X.mean(0), X.std(0)
    lab = AgglomerativeClustering(k, linkage="ward").fit_predict((X - mu) / sd)
    cent = np.array([((X - mu) / sd)[lab == g].mean(0) for g in range(k)])
    g = np.empty(len(raws), int)
    sess_lab = dict(zip(big, lab))
    for i, s in enumerate(S):
        g[i] = sess_lab[s] if s in sess_lab else int(np.argmin(np.linalg.norm(cent - (fp[i] - mu) / sd, axis=1)))
    return g, S, fp
