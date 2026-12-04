// The reference signer, re-drawn on your own body: each reference frame is expressed relative to the
// reference signer's shoulders, then placed on your shoulders. Reference clips are stored as int16.
import type { Raw } from "./features.ts";

export type Reference = { frames: Raw[]; aspect: number };

export async function loadReference(i: number): Promise<Reference> {
  const buf = await fetch(`/refs/${i}.bin`).then((r) => {
    if (!r.ok) throw new Error(`reference ${i} missing`);
    return r.arrayBuffer();
  });
  return decodeReference(new Int16Array(buf));
}

export function decodeReference(q: Int16Array, aspect = 16 / 9): Reference {
  const per = 75 * 3;
  const frames: Raw[] = [];
  for (let t = 0; t < q.length / per; t++) frames.push(Float32Array.from(q.subarray(t * per, (t + 1) * per), (v) => v / 10000));
  return { frames, aspect };
}

const has = (f: Raw, i: number) => f[i * 3] !== 0 || f[i * 3 + 1] !== 0;

/** Shoulder centre and width in true proportions (x scaled by aspect). */
export function shoulders(f: Raw, aspect: number) {
  if (!has(f, 11) || !has(f, 12)) return null;
  const ax = f[33] * aspect, ay = f[34], bx = f[36] * aspect, by = f[37];
  return { cx: (ax + bx) / 2, cy: (ay + by) / 2, s: Math.max(Math.hypot(ax - bx, ay - by), 1e-3) };
}

/** Reference frame `g` placed on a body with shoulders `you` in an image of aspect `aspect`. */
export function placeOn(g: Raw, gAspect: number, you: { cx: number; cy: number; s: number }, aspect: number): Raw {
  const ref = shoulders(g, gAspect);
  const out = new Float32Array(g.length);
  if (!ref) return out;
  for (let i = 0; i < 75; i++) {
    if (!has(g, i)) continue;
    const bx = (g[i * 3] * gAspect - ref.cx) / ref.s, by = (g[i * 3 + 1] - ref.cy) / ref.s;
    out[i * 3] = (bx * you.s + you.cx) / aspect;
    out[i * 3 + 1] = by * you.s + you.cy;
    out[i * 3 + 2] = g[i * 3 + 2];
  }
  return out;
}

/** Blend between two reference frames so playback is smooth (points missing in either are taken as is). */
export function lerpFrame(a: Raw, b: Raw, u: number): Raw {
  const out = new Float32Array(a.length);
  for (let i = 0; i < 75; i++) {
    const ha = has(a, i), hb = has(b, i);
    for (let c = 0; c < 3; c++) {
      const k = i * 3 + c;
      out[k] = ha && hb ? a[k] + (b[k] - a[k]) * u : ha ? a[k] : hb ? b[k] : 0;
    }
  }
  return out;
}

export const DEFAULT_BODY = (aspect: number) => ({ cx: aspect / 2, cy: 0.62, s: 0.52 });
