import io
import os
import pickle

import numpy as np
import pytest
from islcoach.compare import PARTS, compare
from islcoach.data import _SafeUnpickler
from islcoach.features import F, T, frame_features, mirror, sign_features, trim_resample
from islcoach.signers import sessions


def clip(n=40, seed=0):
    """A synthetic signer: pose and both hands present, right hand moving."""
    rng = np.random.default_rng(seed)
    k = np.zeros((n, 75, 3), np.float32)
    k[:, :33, :2] = 0.5 + rng.normal(0, 0.05, (33, 2))
    k[:, 11, :2], k[:, 12, :2] = (0.55, 0.6), (0.45, 0.6)
    for h, x in ((33, 0.58), (54, 0.42)):
        k[:, h:h + 21, :2] = np.array([x, 0.5]) + rng.normal(0, 0.02, (21, 2))
        k[:, h:h + 21, 2] = rng.normal(0, 0.01, 21)
    k[:, 54:75, 1] -= np.linspace(0, 0.1, n)[:, None]
    return k


def test_unpickler_refuses_code():
    evil = pickle.dumps(os.system)
    with pytest.raises(pickle.UnpicklingError):
        _SafeUnpickler(io.BytesIO(evil)).load()


def test_unpickler_loads_numpy():
    d = {"keypoints": np.ones((2, 75, 3)), "vid_shape": (1080, 1920)}
    assert _SafeUnpickler(io.BytesIO(pickle.dumps(d, protocol=4))).load()  # OpenHands files use protocol 4["keypoints"].shape == (2, 75, 3)


def test_mirror_twice_is_identity():
    k = clip()
    assert np.allclose(mirror(mirror(k)), k)


def test_missing_hand_gives_zero_block():
    k = clip()
    k[:, 33:54] = 0
    f = frame_features(k, 16 / 9)
    assert f.shape == (40, F) and np.all(f[:, 22:85] == 0) and np.all(f[:, 85 + 62] == 1)


def test_trim_keeps_hand_span():
    k = clip(50)
    k[:10, 33:75] = 0
    k[45:, 33:75] = 0
    out = trim_resample(k)
    assert len(out) == T and np.abs(out[:, 54:75]).sum(-1).all()
    assert sign_features(k, 16 / 9).shape == (T, F)


def test_sign_matches_itself_and_its_mirror():
    k = clip()
    same = compare(k, 16 / 9, k, 16 / 9)
    assert all(same[p] < 1e-3 for p in PARTS) and not same["mirrored"]
    left = compare(mirror(k), 16 / 9, k, 16 / 9)  # a left-handed signer: same sign, other hand
    assert left["mirrored"] and all(left[p] < 1e-3 for p in PARTS)


def test_moved_hand_flags_location():
    k = clip()
    low = k.copy()
    low[:, 54:75, 1] += 0.15
    r = compare(low, 16 / 9, k, 16 / 9)
    # location is averaged over both active hands; only the right one moved (0.84 shoulder widths)
    assert r["location"] > 0.3 and r["handshape"] < 1e-3 and r["detail"]["offset"][1] < 0  # move up


def test_sessions_split_on_repeat_and_gap():
    cat = np.array(["A"] * 7)
    word = np.array(["x", "x", "y", "y", "x", "y", "x"])
    num = np.array([1, 2, 3, 4, 5, 6, 40])
    s = sessions(cat, word, num)
    assert list(s) == ["A#0", "A#0", "A#0", "A#0", "A#1", "A#1", "A#2"]
