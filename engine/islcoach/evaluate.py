"""The honest test. Writes reports/scorecard.json and trained models to data/models/.

Protocols:
  official   INCLUDE's own split. The same signers appear in training and test (how papers report).
  sessions   Whole recording sessions held out; the same person may still appear in other sessions.
  signers    Inferred signer groups held out in 3 folds: every test clip is judged by a model that never saw
             anyone from its group. Closest to "a new person signing" that this data allows.
"""
import json
import time
from pathlib import Path

import numpy as np
import torch

from .compare import PARTS, compare
from .data import load_cache
from .features import frame_features, trim_resample
from .signers import ASPECT, signer_groups
from .train import fit, probs, topk_acc

ROOT = Path(__file__).resolve().parents[2]


def labels(d):
    words = sorted({str(w).lower() for w in d["word"]})
    cat = {}
    for w, c in zip(d["word"], d["category"]):
        cat.setdefault(str(w).lower(), str(c))
    wi = {w: i for i, w in enumerate(words)}
    return words, [cat[w] for w in words], np.array([wi[str(w).lower()] for w in d["word"]])


def summary(p, y):
    return {"n": int(len(y)), "top1": topk_acc(p, y, 1), "top5": topk_acc(p, y, 5)}


def calibration(p, y, bins=10):
    conf, pred = p.max(1), p.argmax(1)
    out, ece = [], 0.0
    for b in range(bins):
        m = (conf > b / bins) & (conf <= (b + 1) / bins)
        if m.sum():
            acc = float((pred[m] == y[m]).mean())
            out.append({"conf": float(conf[m].mean()), "acc": acc, "n": int(m.sum())})
            ece += m.mean() * abs(acc - conf[m].mean())
    return {"ece": float(ece), "bins": out}


def confusions(p, y, words, top=15):
    pred = p.argmax(1)
    pairs = {}
    for t, q in zip(y, pred):
        if t != q:
            pairs[(t, q)] = pairs.get((t, q), 0) + 1
    tot = np.bincount(y, minlength=len(words))
    best = sorted(pairs.items(), key=lambda kv: -kv[1])[:top]
    per = [(words[w], float((pred[y == w] == w).mean())) for w in range(len(words)) if tot[w]]
    return [{"sign": words[a], "read_as": words[b], "times": c, "of": int(tot[a])} for (a, b), c in best], sorted(per, key=lambda x: x[1])


def medoids(raws, y, n_classes, pool):
    """Reference clip per word: the one closest on average to the other clips of that word."""
    X = np.stack([frame_features(trim_resample(r), ASPECT).ravel() for r in raws])
    ref = np.zeros(n_classes, int)
    for c in range(n_classes):
        idx = np.flatnonzero((y == c) & pool)
        if not len(idx):
            idx = np.flatnonzero(y == c)
        D = np.linalg.norm(X[idx, None] - X[None, idx], axis=-1)
        ref[c] = idx[np.argmin(np.median(D, 1))]
    return ref


def part_check(raws, y, groups, ref, rng, n=600):
    """Same word by a different signer group vs a different word: how well does each part's distance separate
    them (AUC), and what distances do real signers reach (the Matches / Close thresholds)."""
    same, diff = {p: [] for p in PARTS}, {p: [] for p in PARTS}
    cand = np.flatnonzero(groups != groups[ref[y]])
    for i in rng.choice(cand, min(n, len(cand)), replace=False):
        r = ref[y[i]]
        a = compare(raws[i], ASPECT, raws[r], ASPECT)
        other = ref[rng.choice([c for c in range(len(ref)) if c != y[i]])]
        b = compare(raws[i], ASPECT, raws[other], ASPECT)
        for p in PARTS:
            if np.isfinite(a[p]):
                same[p].append(a[p])
            if np.isfinite(b[p]):
                diff[p].append(b[p])
    out, th = [], {}
    for p in PARTS:
        s, d = np.array(same[p]), np.array(diff[p])
        auc = float((s[:, None] < d[None]).mean() + 0.5 * (s[:, None] == d[None]).mean())
        th[p] = [float(np.percentile(s, 50)), float(np.percentile(s, 85))]
        out.append({"part": p, "auc": auc, "same_median": float(np.median(s)), "diff_median": float(np.median(d)),
                    "matches_below": th[p][0], "close_below": th[p][1]})
    return out, th


def run(epochs=60, k_groups=6, log=print):
    t0 = time.time()
    d = load_cache(ROOT / "data/cache/include.npz")
    raws = d["raws"]
    words, cats, y = labels(d)
    nc = len(words)
    groups, sess, _ = signer_groups(raws, d["category"], d["word"], d["num"], k=k_groups)
    models = ROOT / "data/models"
    models.mkdir(parents=True, exist_ok=True)
    sub = lambda idx: [raws[i] for i in idx]  # noqa: E731
    say = lambda s: log(f"[{time.time() - t0:6.0f}s] {s}")  # noqa: E731
    rep = {"words": nc, "clips": len(raws), "epochs": epochs, "signer_groups": k_groups}
    # Resumable: on a shared machine a run can be stopped; finished steps are kept in partial.json.
    part = models / "partial.json"
    done = json.loads(part.read_text()) if part.exists() else {}

    def keep(key, val):
        done[key] = val
        part.write_text(json.dumps(done))
        return val

    # official split
    tr, te = np.flatnonzero(d["official"] != "test"), np.flatnonzero(d["official"] == "test")
    if "official" not in done:
        m = fit(sub(tr), y[tr], nc, epochs=epochs, log=say)
        keep("official", summary(probs(m, sub(te)), y[te]))
    rep["official"] = done["official"]
    say(f"official {rep['official']}")

    # held-out sessions (20% of sessions, stratified by nothing: a random draw)
    rng = np.random.default_rng(7)
    us = np.array(sorted(set(sess)))
    held = set(rng.choice(us, len(us) // 5, replace=False))
    te = np.flatnonzero([s in held for s in sess])
    tr = np.setdiff1d(np.arange(len(raws)), te)
    if "sessions" not in done:
        m = fit(sub(tr), y[tr], nc, epochs=epochs, log=say)
        keep("sessions", summary(probs(m, sub(te)), y[te]))
    rep["sessions"] = done["sessions"]
    say(f"sessions {rep['sessions']}")

    # held-out signer groups, 3 folds
    fold_of_group = np.arange(k_groups) % 3
    rng.shuffle(fold_of_group)
    fold = fold_of_group[groups]
    P = np.zeros((len(raws), nc), np.float32)
    for f in range(3):
        te, tr = np.flatnonzero(fold == f), np.flatnonzero(fold != f)
        if f"fold{f}" not in done:
            m = fit(sub(tr), y[tr], nc, epochs=epochs, log=say)
            torch.save(m.state_dict(), models / f"fold{f}.pt")
            np.save(models / f"P{f}.npy", probs(m, sub(te)))
            keep(f"fold{f}", True)
        P[te] = np.load(models / f"P{f}.npy")
        say(f"fold {f}: {summary(P[te], y[te])}")
    rep["signers"] = summary(P, y)
    rep["by_group"] = [{"group": int(g), "fold": int(fold_of_group[g]), **summary(P[groups == g], y[groups == g])} for g in range(k_groups)]
    rep["calibration"] = calibration(P, y)
    rep["confusions"], per = confusions(P, y, words)
    rep["hardest"] = [{"word": w, "acc": a} for w, a in per[:15]]
    rep["easiest_count"] = int(sum(a == 1.0 for _, a in per))
    np.savez_compressed(models / "cv.npz", P=P, y=y, groups=groups, fold=fold, fold_of_group=fold_of_group)

    # Greetings, people held out: the one category where who is who is known (clothing, islcoach.people, checked by
    # eye). Each person's Greetings clips are judged by a model that never saw them sign these words; it did see
    # them sign other words, since their other categories cannot be identified.
    gp = ROOT / "data/cache/greet_people.npy"
    if gp.exists():
        gi, pid = np.load(gp).T
        persons = np.unique(pid)
        pf = np.arange(len(persons)) % 3
        np.random.default_rng(11).shuffle(pf)
        pfold = pf[np.searchsorted(persons, pid)]
        Pg = np.zeros((len(gi), nc), np.float32)
        for f in range(3):
            te = gi[pfold == f]
            if f"people{f}" not in done:
                tr = np.setdiff1d(np.arange(len(raws)), te)
                m = fit(sub(tr), y[tr], nc, epochs=epochs, log=say)
                torch.save(m.state_dict(), models / f"G{f}.pt")
                np.save(models / f"G{f}.npy", probs(m, sub(te)))
                keep(f"people{f}", True)
            Pg[pfold == f] = np.load(models / f"G{f}.npy")
        np.savez(models / "people.npz", clip=gi, person=pid, fold=pfold)
        rep["people"] = {**summary(Pg, y[gi]), "persons": int(len(persons)), "words": int(len(set(y[gi])))}
        rep["signers_on_greetings"] = summary(P[gi], y[gi])
        # How leaky the inferred groups are where it can be checked: share of clips whose person spans two folds.
        spans = {p: len(set(fold[gi[pid == p]])) for p in persons}
        rep["group_leak_greetings"] = float(np.mean([spans[p] > 1 for p in pid]))
        say(f"people {rep['people']} groups-on-greetings {rep['signers_on_greetings']} leak {rep['group_leak_greetings']:.2f}")

    # final model on everything, references, part thresholds
    # The recorded samples on the site: their whole sessions stay out of the site's model, so the demo is not a replay.
    ex = models / "exclude.json"
    out = set(json.loads(ex.read_text())) if ex.exists() else set()
    held = {sess[i] for i, c in enumerate(d["clip"]) if str(c) in out}
    use = np.flatnonzero([s not in held for s in sess])
    rep["final_excluded_clips"] = int(len(raws) - len(use))
    if "final" not in done:
        m = fit(sub(use), y[use], nc, epochs=epochs, log=say)
        torch.save(m.state_dict(), models / "final.pt")
        keep("final", True)
    ref = medoids(raws, y, nc, np.ones(len(raws), bool))
    rep["parts"], th = part_check(raws, y, groups, ref, np.random.default_rng(3))
    say(f"parts {rep['parts']}")
    meta = {"words": words, "categories": cats, "thresholds": th, "refs": ref.tolist()}
    json.dump(meta, open(models / "meta.json", "w"))
    (ROOT / "reports").mkdir(exist_ok=True)
    json.dump(rep, open(ROOT / "reports/scorecard.json", "w"), indent=1)
    say("done")
    return rep


if __name__ == "__main__":
    import sys

    run(epochs=int(sys.argv[1]) if len(sys.argv) > 1 else 60)
