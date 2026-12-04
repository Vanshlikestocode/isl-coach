"""Per-frame features from raw MediaPipe Holistic landmarks.

Raw frame layout (shared with web/src/lib/features.ts, checked by a parity test):
75 points x (x, y, z) in normalised image coordinates: pose 0-32, left hand 33-53, right hand 54-74.
A missing part is all zeros. Left/right are the signer's own hands, as Holistic reports them.
"""
import numpy as np

T = 32  # frames per sign after trimming and resampling
POSE_IDX = [0, 2, 5, 9, 10, 11, 12, 13, 14, 15, 16]  # nose, eyes, mouth corners, shoulders, elbows, wrists
LH, RH = 33, 54
F = len(POSE_IDX) * 2 + 2 * 63  # 148
# mirror pairs for the 33 pose points (left <-> right)
POSE_SWAP = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]


def present(block: np.ndarray) -> np.ndarray:
    """(..., n, 3) -> (...,) whether the part was detected (any non-zero coordinate)."""
    return np.abs(block).reshape(*block.shape[:-2], -1).sum(-1) > 0


def frame_features(raw: np.ndarray, aspect: float) -> np.ndarray:
    """raw (N, 75, 3) -> (N, F). aspect = image width / height, so distances are in true proportions."""
    raw = np.asarray(raw, dtype=np.float64)
    n = raw.shape[0]
    out = np.zeros((n, F))
    p = raw.copy()
    p[..., 0] *= aspect
    p[..., 2] *= aspect
    pose_ok = present(raw[:, 11:13]) & (np.abs(raw[:, 11, :2]).sum(-1) > 0) & (np.abs(raw[:, 12, :2]).sum(-1) > 0)
    c = (p[:, 11, :2] + p[:, 12, :2]) / 2
    s = np.maximum(np.linalg.norm(p[:, 11, :2] - p[:, 12, :2], axis=-1), 1e-3)
    body = (p[:, POSE_IDX, :2] - c[:, None]) / s[:, None, None]
    out[:, :22] = body.reshape(n, -1)
    for k, start in enumerate((LH, RH)):
        h = p[:, start:start + 21]
        ok = present(raw[:, start:start + 21]) & pose_ok
        wrist = (h[:, 0, :2] - c) / s[:, None]
        size = np.maximum(np.linalg.norm(h[:, 9, :2] - h[:, 0, :2], axis=-1), 1e-4)
        shape = (h[:, 1:] - h[:, :1]) / size[:, None, None]
        o = 22 + k * 63
        out[:, o:o + 2] = wrist
        out[:, o + 2:o + 62] = shape.reshape(n, -1)
        out[:, o + 62] = 1.0
        out[~ok, o:o + 63] = 0.0
    out[~pose_ok] = 0.0
    return out.astype(np.float32)


def trim_resample(raw: np.ndarray, t: int = T) -> np.ndarray:
    """Keep the span where a hand is visible, then pick t frames evenly (nearest frame, no blending)."""
    hands = present(raw[:, LH:LH + 21]) | present(raw[:, RH:RH + 21])
    idx = np.flatnonzero(hands)
    if len(idx):
        raw = raw[idx[0]:idx[-1] + 1]
    pick = np.round(np.linspace(0, len(raw) - 1, t)).astype(int)
    return raw[pick]


def mirror(raw: np.ndarray) -> np.ndarray:
    """The same sign made with the other hand: flip x and swap left/right parts."""
    m = raw.copy()
    hasx = np.abs(m).sum(-1) > 0
    m[..., 0] = np.where(hasx, 1.0 - m[..., 0], 0.0)
    m[:, :33] = m[:, POSE_SWAP]
    lh = m[:, LH:LH + 21].copy()
    m[:, LH:LH + 21] = m[:, RH:RH + 21]
    m[:, RH:RH + 21] = lh
    return m


def sign_features(raw: np.ndarray, aspect: float) -> np.ndarray:
    """A whole recorded sign -> (T, F) model input (before standardisation)."""
    return frame_features(trim_resample(raw), aspect)
