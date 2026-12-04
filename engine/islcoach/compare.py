"""Part-by-part comparison of a sign with a reference signer: handshape, location, movement, palm.

Port: web/src/lib/compare.ts (parity test). Both signs are trimmed to the hands-visible span and resampled to
T frames, then aligned with dynamic time warping on hand location and shape, so a slower or faster attempt
is compared moment by moment.
"""
import numpy as np

from .features import LH, RH, mirror, present, trim_resample

FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]
FINGER_NAMES = ["thumb", "index finger", "middle finger", "ring finger", "little finger"]
PARTS = ["handshape", "location", "movement", "palm"]


def describe(raw: np.ndarray, aspect: float) -> dict:
    """Per-frame descriptors for both hands, in body units (shoulder widths, shoulder midpoint origin)."""
    k = trim_resample(np.asarray(raw, np.float64))
    p = k.copy()
    p[..., 0] *= aspect
    p[..., 2] *= aspect
    pose_ok = present(k[:, 11:12]) & present(k[:, 12:13])
    c = (p[:, 11, :2] + p[:, 12, :2]) / 2
    s = np.maximum(np.linalg.norm(p[:, 11, :2] - p[:, 12, :2], axis=-1), 1e-3)
    out = {"ok": pose_ok, "body": (p[:, :25, :2] - c[:, None]) / s[:, None, None]}
    for name, start in (("L", LH), ("R", RH)):
        h = p[:, start:start + 21]
        ok = present(k[:, start:start + 21]) & pose_ok
        v = h - h[:, :1]
        angles = []
        for f in FINGERS:
            for j in range(1, 4):
                a, b = v[:, f[j - 1]] - v[:, f[j]], v[:, f[j + 1]] - v[:, f[j]]
                cos = (a * b).sum(-1) / np.maximum(np.linalg.norm(a, axis=-1) * np.linalg.norm(b, axis=-1), 1e-9)
                angles.append(180 - np.degrees(np.arccos(np.clip(cos, -1, 1))))  # 0 = straight
        n = np.cross(v[:, 5], v[:, 17])
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)
        dvec = v[:, 9] / np.maximum(np.linalg.norm(v[:, 9], axis=-1, keepdims=True), 1e-9)
        out[name] = {
            "ok": ok,
            "wrist": (h[:, 0, :2] - c) / s[:, None],
            "bend": np.stack(angles, 1),  # (T, 15) degrees of bend per joint
            "normal": n,
            "dir": dvec,
        }
    return out


def active_hands(d: dict) -> list[str]:
    """Hands that take part: seen in at least 40% of frames, the more-moving one first."""
    hs = [h for h in ("R", "L") if d[h]["ok"].mean() >= 0.4]
    if not hs:
        hs = [max(("R", "L"), key=lambda h: d[h]["ok"].mean())]

    def travel(h):
        w = d[h]["wrist"][d[h]["ok"]]
        return np.linalg.norm(np.diff(w, axis=0), axis=-1).sum() if len(w) > 1 else 0.0

    return sorted(hs, key=travel, reverse=True)


def _fill(x: np.ndarray, ok: np.ndarray) -> np.ndarray:
    """Carry the last seen value over frames where the hand was not found (first seen value backwards)."""
    if not ok.any():
        return np.zeros_like(x)
    y = x.copy()
    idx = np.where(ok, np.arange(len(ok)), -1)
    idx = np.maximum.accumulate(idx)
    first = np.argmax(ok)
    idx[idx < 0] = first
    return y[idx]


def dtw_path(a: np.ndarray, b: np.ndarray, band: int = 8) -> list[tuple[int, int]]:
    n, m = len(a), len(b)
    cost = np.linalg.norm(a[:, None] - b[None], axis=-1)
    D = np.full((n + 1, m + 1), np.inf)
    D[0, 0] = 0
    for i in range(1, n + 1):
        for j in range(max(1, i - band), min(m, i + band) + 1):
            D[i, j] = cost[i - 1, j - 1] + min(D[i - 1, j], D[i, j - 1], D[i - 1, j - 1])
    i, j, path = n, m, []
    while i > 0 and j > 0:
        path.append((i - 1, j - 1))
        step = int(np.argmin([D[i - 1, j - 1], D[i - 1, j], D[i, j - 1]]))
        i, j = (i - 1, j - 1) if step == 0 else (i - 1, j) if step == 1 else (i, j - 1)
    return path[::-1]


def _ang(u, v):
    return np.degrees(np.arccos(np.clip((u * v).sum(-1), -1, 1)))


def part_distances(user: dict, ref: dict) -> dict:
    """Distances per part between two described signs (same hands assumed). Lower is closer."""
    hands = active_hands(ref)
    out = {p: [] for p in PARTS}
    detail = {}
    for h in hands:
        U, R = user[h], ref[h]
        if not U["ok"].any():
            return {p: float("inf") for p in PARTS} | {"missing": h}
        uw, rw = _fill(U["wrist"], U["ok"]), _fill(R["wrist"], R["ok"])
        ub, rb = _fill(U["bend"], U["ok"]), _fill(R["bend"], R["ok"])
        path = dtw_path(np.hstack([uw, ub / 90]), np.hstack([rw, rb / 90]))
        iu, ir = np.array(path).T
        both = U["ok"][iu] & R["ok"][ir]
        if not both.any():
            both = np.ones_like(iu, bool)
        iu, ir = iu[both], ir[both]
        out["handshape"].append(np.abs(ub[iu] - rb[ir]).mean())
        out["location"].append(np.linalg.norm(uw[iu] - rw[ir], axis=-1).mean())
        um, rm = uw[iu] - uw[iu].mean(0), rw[ir] - rw[ir].mean(0)
        out["movement"].append(np.linalg.norm(um - rm, axis=-1).mean())
        un, rn = _fill(U["normal"], U["ok"]), _fill(R["normal"], R["ok"])
        ud, rd = _fill(U["dir"], U["ok"]), _fill(R["dir"], R["ok"])
        out["palm"].append((_ang(un[iu], rn[ir]).mean() + _ang(ud[iu], rd[ir]).mean()) / 2)
        if h == hands[0]:
            detail = {
                "offset": (rw[ir] - uw[iu]).mean(0),  # where to move (body units, +y is down)
                "finger_bend": (ub[iu] - rb[ir]).reshape(len(iu), 5, 3).mean((0, 2)),  # + = you bend more
                "travel": (np.linalg.norm(np.diff(uw[iu], axis=0), axis=-1).sum(), np.linalg.norm(np.diff(rw[ir], axis=0), axis=-1).sum()),
                "ref_normal": rn[ir].mean(0),
                "ref_wrist": rw[ir].mean(0),
            }
    res = {p: float(np.mean(v)) for p, v in out.items()}
    res["detail"] = detail
    res["hands"] = hands
    return res


def compare(user_raw, user_aspect, ref_raw, ref_aspect) -> dict:
    """Best of your sign as made and mirrored (a left-handed signer mirrors every sign)."""
    ref = describe(ref_raw, ref_aspect)
    best = None
    for m in (False, True):
        u = describe(mirror(np.asarray(user_raw)) if m else user_raw, user_aspect)
        r = part_distances(u, ref)
        total = sum(r[p] for p in PARTS)
        if best is None or total < best[0]:
            best = (total, r | {"mirrored": m})
    return best[1]
