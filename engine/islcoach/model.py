"""A small temporal CNN over landmark features. Kept to ops that web/src/lib/model.ts reimplements."""
import json
import struct

import numpy as np
import torch
from torch import nn

from .features import F, T


class SignNet(nn.Module):
    def __init__(self, n_classes: int, width: int = 160, wide: int = 224, dropout: float = 0.4):
        super().__init__()
        self.register_buffer("mean", torch.zeros(F))
        self.register_buffer("std", torch.ones(F))
        self.c1 = nn.Conv1d(F, width, 5, padding=2)
        self.b1 = nn.BatchNorm1d(width)
        self.c2 = nn.Conv1d(width, width, 5, padding=2)
        self.b2 = nn.BatchNorm1d(width)
        self.c3 = nn.Conv1d(width, wide, 3, padding=1)
        self.b3 = nn.BatchNorm1d(wide)
        self.drop = nn.Dropout(dropout)
        self.head = nn.Linear(2 * wide, n_classes)

    def forward(self, x):  # x (B, T, F) raw features
        x = ((x - self.mean) / self.std).transpose(1, 2)
        x = torch.relu(self.b1(self.c1(x)))
        x = torch.relu(self.b2(self.c2(x)))
        x = nn.functional.max_pool1d(x, 2)
        x = torch.relu(self.b3(self.c3(x)))
        x = torch.cat([x.mean(-1), x.amax(-1)], 1)
        return self.head(self.drop(x))


def _fold(conv: nn.Conv1d, bn: nn.BatchNorm1d):
    scale = (bn.weight / torch.sqrt(bn.running_var + bn.eps)).detach()
    w = conv.weight.detach() * scale[:, None, None]
    b = (conv.bias.detach() - bn.running_mean) * scale + bn.bias.detach()
    return w.numpy(), b.numpy()


def export(model: SignNet, labels: list[str], path_bin: str, path_json: str):
    """Float32 little-endian tensors in one file plus a JSON manifest (shapes and offsets)."""
    model.eval()
    tensors = {"mean": model.mean.numpy(), "std": model.std.numpy()}
    for i, (c, b) in enumerate([(model.c1, model.b1), (model.c2, model.b2), (model.c3, model.b3)], 1):
        tensors[f"c{i}.w"], tensors[f"c{i}.b"] = _fold(c, b)
    tensors["head.w"] = model.head.weight.detach().numpy()
    tensors["head.b"] = model.head.bias.detach().numpy()
    manifest, off = {"T": T, "F": F, "labels": labels, "tensors": {}}, 0
    with open(path_bin, "wb") as fh:
        for k, v in tensors.items():
            v = np.ascontiguousarray(v, dtype="<f4")
            fh.write(v.tobytes())
            manifest["tensors"][k] = {"shape": list(v.shape), "offset": off}
            off += v.size
    json.dump(manifest, open(path_json, "w"))
    return struct.calcsize("f") * off
