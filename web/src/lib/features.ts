// Browser port of engine/islcoach/features.py. Parity is checked by features.test.ts against a
// fixture written by the Python side, so the model sees the same numbers in training and live.
//
// Raw frame: 75 points x (x, y, z) in normalised image coordinates. Pose 0-32, left hand 33-53,
// right hand 54-74 (the signer's own hands). A missing part is all zeros.

export const T = 32;
export const POSE_IDX = [0, 2, 5, 9, 10, 11, 12, 13, 14, 15, 16];
export const LH = 33;
export const RH = 54;
export const F = POSE_IDX.length * 2 + 2 * 63; // 148
const POSE_SWAP = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];

export type Raw = Float32Array; // length 75 * 3

export function partPresent(f: Raw, start: number, n: number): boolean {
  for (let i = start * 3; i < (start + n) * 3; i++) if (f[i] !== 0) return true;
  return false;
}

const nz2 = (f: Raw, i: number) => Math.abs(f[i * 3]) + Math.abs(f[i * 3 + 1]) > 0;

export function frameFeatures(f: Raw, aspect: number, out = new Float32Array(F)): Float32Array {
  out.fill(0);
  if (!(nz2(f, 11) && nz2(f, 12))) return out;
  const X = (i: number) => f[i * 3] * aspect;
  const Y = (i: number) => f[i * 3 + 1];
  const Z = (i: number) => f[i * 3 + 2] * aspect;
  const cx = (X(11) + X(12)) / 2;
  const cy = (Y(11) + Y(12)) / 2;
  const s = Math.max(Math.hypot(X(11) - X(12), Y(11) - Y(12)), 1e-3);
  POSE_IDX.forEach((p, k) => {
    out[k * 2] = (X(p) - cx) / s;
    out[k * 2 + 1] = (Y(p) - cy) / s;
  });
  [LH, RH].forEach((start, k) => {
    if (!partPresent(f, start, 21)) return;
    const o = 22 + k * 63;
    const wx = X(start), wy = Y(start), wz = Z(start);
    out[o] = (wx - cx) / s;
    out[o + 1] = (wy - cy) / s;
    const size = Math.max(Math.hypot(X(start + 9) - wx, Y(start + 9) - wy), 1e-4);
    for (let j = 1; j < 21; j++) {
      const q = o + 2 + (j - 1) * 3;
      out[q] = (X(start + j) - wx) / size;
      out[q + 1] = (Y(start + j) - wy) / size;
      out[q + 2] = (Z(start + j) - wz) / size;
    }
    out[o + 62] = 1;
  });
  return out;
}

export function trimResample(frames: Raw[], t = T): Raw[] {
  if (!frames.length) return [];
  let a = -1, b = -1;
  frames.forEach((f, i) => {
    if (partPresent(f, LH, 21) || partPresent(f, RH, 21)) {
      if (a < 0) a = i;
      b = i;
    }
  });
  const span = a < 0 ? frames : frames.slice(a, b + 1);
  // numpy rounds half to even; match it so the picked frames are identical
  const roundEven = (v: number) => {
    const r = Math.round(v);
    return Math.abs(v - Math.trunc(v)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
  };
  return Array.from({ length: t }, (_, i) => span[roundEven(t === 1 ? 0 : (i * (span.length - 1)) / (t - 1))]);
}

export function mirror(f: Raw): Raw {
  const m = new Float32Array(f.length);
  for (let i = 0; i < 75; i++) {
    const src = i < 33 ? POSE_SWAP[i] : i < RH ? i + 21 : i - 21;
    const has = f[src * 3] !== 0 || f[src * 3 + 1] !== 0 || f[src * 3 + 2] !== 0;
    m[i * 3] = has ? 1 - f[src * 3] : 0;
    m[i * 3 + 1] = f[src * 3 + 1];
    m[i * 3 + 2] = f[src * 3 + 2];
  }
  return m;
}

/** A recorded sign -> (T x F) row-major model input, before standardisation. */
export function signFeatures(frames: Raw[], aspect: number): Float32Array {
  const picked = trimResample(frames);
  const out = new Float32Array(T * F);
  picked.forEach((f, i) => frameFeatures(f, aspect, out.subarray(i * F, (i + 1) * F)));
  return out;
}
