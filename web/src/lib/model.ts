// Inference for engine/islcoach/model.py SignNet (batch norm folded into the convolutions at export).
// About 10 million multiply-adds per sign: plain loops are fast enough, so no ML runtime is shipped.
// Parity with PyTorch is checked by model.test.ts.

export type Manifest = {
  T: number;
  F: number;
  labels: string[];
  tensors: Record<string, { shape: number[]; offset: number }>;
};

export type Model = { manifest: Manifest; get: (name: string) => Float32Array };

export function makeModel(manifest: Manifest, weights: Float32Array): Model {
  return {
    manifest,
    get(name) {
      const t = manifest.tensors[name];
      const n = t.shape.reduce((a, b) => a * b, 1);
      return weights.subarray(t.offset, t.offset + n);
    },
  };
}

export async function loadModel(base = "/model"): Promise<Model> {
  const [manifest, buf] = await Promise.all([
    fetch(`${base}/signnet.json`).then((r) => r.json() as Promise<Manifest>),
    fetch(`${base}/signnet.bin`).then((r) => r.arrayBuffer()),
  ]);
  return makeModel(manifest, new Float32Array(buf));
}

/** x: (T, Cin) row-major; w: (Cout, Cin, K); same padding. Returns relu((T, Cout)). */
function convRelu(x: Float32Array, t: number, cin: number, w: Float32Array, b: Float32Array, k: number): Float32Array {
  const cout = b.length;
  const pad = (k - 1) >> 1;
  const y = new Float32Array(t * cout);
  for (let o = 0; o < cout; o++) {
    for (let ti = 0; ti < t; ti++) {
      let s = b[o];
      for (let kk = 0; kk < k; kk++) {
        const src = ti + kk - pad;
        if (src < 0 || src >= t) continue;
        const xo = src * cin;
        const wo = (o * cin) * k + kk;
        for (let i = 0; i < cin; i++) s += w[wo + i * k] * x[xo + i];
      }
      y[ti * cout + o] = s > 0 ? s : 0;
    }
  }
  return y;
}

/** feats: (T, F) raw features. Returns class probabilities. */
export function predict(m: Model, feats: Float32Array): Float32Array {
  const { T, F } = m.manifest;
  const mean = m.get("mean"), std = m.get("std");
  const x = new Float32Array(T * F);
  for (let t = 0; t < T; t++) for (let f = 0; f < F; f++) x[t * F + f] = (feats[t * F + f] - mean[f]) / std[f];
  const b1 = m.get("c1.b"), b2 = m.get("c2.b"), b3 = m.get("c3.b");
  const k1 = m.manifest.tensors["c1.w"].shape[2], k3 = m.manifest.tensors["c3.w"].shape[2];
  let h = convRelu(x, T, F, m.get("c1.w"), b1, k1);
  h = convRelu(h, T, b1.length, m.get("c2.w"), b2, m.manifest.tensors["c2.w"].shape[2]);
  const c = b2.length, t2 = T >> 1;
  const p = new Float32Array(t2 * c);
  for (let t = 0; t < t2; t++) for (let i = 0; i < c; i++) p[t * c + i] = Math.max(h[2 * t * c + i], h[(2 * t + 1) * c + i]);
  h = convRelu(p, t2, c, m.get("c3.w"), b3, k3);
  const wide = b3.length;
  const pooled = new Float32Array(2 * wide);
  for (let i = 0; i < wide; i++) {
    let s = 0, mx = -Infinity;
    for (let t = 0; t < t2; t++) {
      const v = h[t * wide + i];
      s += v;
      if (v > mx) mx = v;
    }
    pooled[i] = s / t2;
    pooled[wide + i] = mx;
  }
  const hw = m.get("head.w"), hb = m.get("head.b");
  const n = hb.length;
  const logits = new Float32Array(n);
  let top = -Infinity;
  for (let o = 0; o < n; o++) {
    let s = hb[o];
    for (let i = 0; i < 2 * wide; i++) s += hw[o * 2 * wide + i] * pooled[i];
    logits[o] = s;
    if (s > top) top = s;
  }
  let z = 0;
  for (let o = 0; o < n; o++) z += logits[o] = Math.exp(logits[o] - top);
  for (let o = 0; o < n; o++) logits[o] /= z;
  return logits;
}

export function topK(probs: Float32Array, labels: string[], k = 5) {
  return Array.from(probs, (p, i) => ({ i, word: labels[i], p }))
    .sort((a, b) => b.p - a.p)
    .slice(0, k);
}
