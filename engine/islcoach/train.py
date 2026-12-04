"""Training and evaluation of SignNet on INCLUDE poses.

Augmentation and features run batched in torch (on the GPU when there is one); `torch_features` is checked
against the numpy `frame_features` that the browser port matches, so training sees the same inputs.
"""
import os

os.environ.setdefault("OMP_NUM_THREADS", "4")  # shared machine: keep BLAS from taking every core

import numpy as np
import torch
from torch import nn

from .features import LH, POSE_IDX, POSE_SWAP, RH, F, T, frame_features, trim_resample
from .model import SignNet
from .signers import ASPECT

DEV = torch.device("mps" if torch.backends.mps.is_available() else "cpu")


def variants(raws, k: int, rng: np.random.Generator) -> np.ndarray:
    """(N, k, T, 75, 3): variant 0 is the plain clip, the rest trim up to 10% at each end first."""
    out = np.zeros((len(raws), k, T, 75, 3), np.float32)
    for i, r in enumerate(raws):
        for j in range(k):
            n = len(r)
            a = rng.integers(0, max(1, n // 10)) if j else 0
            b = rng.integers(0, max(1, n // 10)) if j else 0
            out[i, j] = trim_resample(r[a:n - b])
    return out


def torch_features(raw: torch.Tensor, aspect: float) -> torch.Tensor:
    """(B, T, 75, 3) -> (B, T, F). Same maths as features.frame_features."""
    B, Tn = raw.shape[:2]
    present = lambda blk: blk.abs().flatten(-2).sum(-1) > 0  # noqa: E731
    p = raw * torch.tensor([aspect, 1.0, aspect], device=raw.device)
    pose_ok = (raw[..., 11, :2].abs().sum(-1) > 0) & (raw[..., 12, :2].abs().sum(-1) > 0)
    c = (p[..., 11, :2] + p[..., 12, :2]) / 2
    s = torch.clamp(torch.linalg.norm(p[..., 11, :2] - p[..., 12, :2], dim=-1), min=1e-3)
    body = (p[..., POSE_IDX, :2] - c[..., None, :]) / s[..., None, None]
    parts = [body.flatten(-2)]
    for start in (LH, RH):
        h = p[..., start:start + 21, :]
        ok = present(raw[..., start:start + 21, :]) & pose_ok
        wrist = (h[..., 0, :2] - c) / s[..., None]
        size = torch.clamp(torch.linalg.norm(h[..., 9, :2] - h[..., 0, :2], dim=-1), min=1e-4)
        shape = (h[..., 1:, :] - h[..., :1, :]) / size[..., None, None]
        blk = torch.cat([wrist, shape.flatten(-2), torch.ones_like(wrist[..., :1])], -1)
        parts.append(blk * ok[..., None])
    out = torch.cat(parts, -1)
    return out * pose_ok[..., None]


_SWAP = torch.tensor(POSE_SWAP + list(range(RH, RH + 21)) + list(range(LH, LH + 21)))


def torch_augment(raw: torch.Tensor, g: torch.Generator) -> torch.Tensor:
    """Batched: dominant-hand swap, framing (tilt, zoom, shift), tracker jitter, briefly lost hands."""
    B = raw.shape[0]
    dev = raw.device
    r = lambda *s: torch.rand(*s, generator=g, device="cpu").to(dev)  # noqa: E731
    n = lambda *s: torch.randn(*s, generator=g, device="cpu").to(dev)  # noqa: E731
    miss = raw.abs().sum(-1, keepdim=True) == 0
    flip = (r(B) < 0.5)[:, None, None, None]
    m = raw[:, :, _SWAP.to(dev)]
    m = torch.cat([1 - m[..., :1], m[..., 1:]], -1)
    m = m * (m[..., :2].abs().sum(-1, keepdim=True) > 0)  # keep missing points at zero after 1 - x
    mmiss = raw[:, :, _SWAP.to(dev)].abs().sum(-1, keepdim=True) == 0
    x = torch.where(flip, torch.where(mmiss, 0.0, m), raw)
    miss = torch.where(flip, mmiss, miss)
    ang = n(B) * np.deg2rad(6)
    sc = torch.exp(n(B) * 0.08)
    R = torch.stack([torch.stack([ang.cos(), -ang.sin()], -1), torch.stack([ang.sin(), ang.cos()], -1)], -2) * sc[:, None, None]
    ctr = torch.tensor([ASPECT / 2, 0.5], device=dev)
    xy = x[..., :2] * torch.tensor([ASPECT, 1.0], device=dev)
    xy = torch.einsum("btpi,bji->btpj", xy - ctr, R) + ctr + (n(B, 2) * 0.03)[:, None, None]
    xy = xy + n(*xy.shape) * 0.002
    xy = xy / torch.tensor([ASPECT, 1.0], device=dev)
    x = torch.cat([xy, x[..., 2:]], -1)
    for start in (LH, RH):  # lose a hand for up to 3 frames
        t0 = (r(B) * T).long()
        ln = (r(B) * 4).long() * (r(B) < 0.3)
        tt = torch.arange(T, device=dev)[None]
        drop = (tt >= t0[:, None]) & (tt < (t0 + ln)[:, None])
        sl = torch.zeros(75, dtype=torch.bool, device=dev)
        sl[start:start + 21] = True
        miss = miss | (drop[:, :, None, None] & sl[None, None, :, None])
    return torch.where(miss, 0.0, x)


def fit(raws, y, n_classes, epochs=60, seed=0, k=6, bs=128, lr=3e-3, log=None):
    rng = np.random.default_rng(seed)
    g = torch.Generator().manual_seed(seed)
    torch.manual_seed(seed)
    V = torch.tensor(variants(raws, k, rng), device=DEV)
    model = SignNet(n_classes).to(DEV)
    base = torch_features(V[:, 0], ASPECT).reshape(-1, F)
    used = base[base.abs().sum(1) > 0]
    model.mean.copy_(used.mean(0))
    model.std.copy_(torch.clamp(used.std(0), min=1e-3))
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.05)
    steps = epochs * int(np.ceil(len(raws) / bs))
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=steps, pct_start=0.1)
    lossf = nn.CrossEntropyLoss(label_smoothing=0.1)
    yt = torch.tensor(y, device=DEV)
    N = len(raws)
    for ep in range(epochs):
        model.train()
        perm = torch.randperm(N, generator=g)
        pick = torch.randint(0, k, (N,), generator=g)
        tot = 0.0
        for i in range(0, N, bs):
            b = perm[i:i + bs]
            xb = torch_features(torch_augment(V[b.to(DEV), pick[b].to(DEV)], g), ASPECT)
            loss = lossf(model(xb), yt[b.to(DEV)])
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            tot += loss.item() * len(b)
        if log and (ep % 10 == 0 or ep == epochs - 1):
            log(f"epoch {ep} loss {tot / N:.3f}")
    return model.cpu().eval()


@torch.no_grad()
def probs(model, raws, aspect=ASPECT):
    X = np.stack([frame_features(trim_resample(r), aspect) for r in raws])
    return torch.softmax(model.eval()(torch.tensor(X)), 1).numpy()


def topk_acc(p, y, k):
    top = np.argsort(-p, 1)[:, :k]
    return float(np.mean([y[i] in top[i] for i in range(len(y))]))
