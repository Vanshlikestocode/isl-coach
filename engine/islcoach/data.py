"""Loading AI4Bharat's OpenHands INCLUDE poses (CC BY 4.0) without trusting pickle.

Each .pkl is a dict {keypoints, confidences, vid_shape}. Pickle can run arbitrary code, so loading uses an
allow-list of the three numpy globals these files need and refuses anything else.
"""
import io
import pickle
import re
from pathlib import Path

import numpy as np

ALLOWED = {
    ("numpy.core.multiarray", "_reconstruct"),
    ("numpy._core.multiarray", "_reconstruct"),
    ("numpy", "ndarray"),
    ("numpy", "dtype"),
}


class _SafeUnpickler(pickle.Unpickler):
    def find_class(self, module, name):
        if (module, name) not in ALLOWED:
            raise pickle.UnpicklingError(f"refused global {module}.{name}")
        if module.startswith("numpy.core"):
            module = module.replace("numpy.core", "numpy._core")
        return super().find_class(module, name)


def load_pkl(path: Path) -> dict:
    return _SafeUnpickler(io.BytesIO(Path(path).read_bytes())).load()


def word_of(folder: str) -> str:
    """'12. poor' -> 'poor'"""
    return re.sub(r"^\d+\.\s*", "", folder).strip()


def clip_id(category: str, folder: str, file: str) -> str:
    return f"{category}/{folder}/{Path(file).stem}"


SPLITS = ("train", "val", "test")


def build_cache(pose_root: Path, split_dir: Path, out: Path) -> dict:
    """All clips as normalised raw frames (x, y in 0-1, z as MediaPipe gives it) plus metadata.

    OpenHands stored x multiplied by vid_shape[0] and y by vid_shape[1]; dividing back gives MediaPipe's
    normalised coordinates. The official INCLUDE split comes from AI4Bharat's train_test_paths lists.
    """
    official = {}
    for s in SPLITS:
        for line in (split_dir / f"include_{s}.txt").read_text().splitlines():
            if line.strip():
                parts = line.strip().split("/")  # some clips sit in an extra "Extra/" folder
                official[clip_id(parts[0], parts[1], parts[-1])] = s
    raws, meta = [], []
    for f in sorted(pose_root.rglob("*.pkl")):
        rel = f.relative_to(pose_root).parts
        cat, folder = rel[0], rel[1]
        d = load_pkl(f)
        k = np.asarray(d["keypoints"], dtype=np.float32).copy()
        a, b = np.ravel(d["vid_shape"])[:2]
        miss = np.abs(k).sum(-1) == 0
        k[..., 0] /= a
        k[..., 1] /= b
        k[miss] = 0
        cid = clip_id(cat, folder, f.name)
        num = int(re.search(r"MVI_(\d+)", f.name).group(1))
        raws.append(k)
        meta.append((cid, cat, word_of(folder), num, official.get(cid, "none")))
    lens = np.array([len(r) for r in raws])
    np.savez_compressed(
        out,
        frames=np.concatenate(raws),
        lens=lens,
        clip=np.array([m[0] for m in meta]),
        category=np.array([m[1] for m in meta]),
        word=np.array([m[2] for m in meta]),
        num=np.array([m[3] for m in meta]),
        official=np.array([m[4] for m in meta]),
    )
    return {"clips": len(raws), "words": len({m[2] for m in meta}), "no_split": sum(m[4] == "none" for m in meta)}


def load_cache(path: Path) -> dict:
    z = np.load(path)
    d = {k: z[k] for k in z.files}
    d["raws"] = np.split(d.pop("frames"), np.cumsum(d["lens"])[:-1])
    return d
