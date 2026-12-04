// Browser port of engine/islcoach/compare.py: your sign against a reference signer, part by part.
// Parity with Python is checked in compare.test.ts.
import { LH, RH, T, mirror, partPresent, trimResample, type Raw } from "./features.ts";

export const PARTS = ["handshape", "location", "movement", "palm"] as const;
export type Part = (typeof PARTS)[number];
const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];

type V3 = [number, number, number];
type HandDesc = { ok: boolean[]; wrist: [number, number][]; bend: number[][]; normal: V3[]; dir: V3[] };
export type Desc = { ok: boolean[]; L: HandDesc; R: HandDesc };

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const n = Math.max(norm(a), 1e-9);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angDeg = (u: V3, v: V3) => (Math.acos(Math.min(1, Math.max(-1, dot(u, v)))) * 180) / Math.PI;

export function describe(frames: Raw[], aspect: number): Desc {
  const k = trimResample(frames, T);
  const ok: boolean[] = [];
  const c: [number, number][] = [];
  const s: number[] = [];
  const P = (f: Raw, i: number): V3 => [f[i * 3] * aspect, f[i * 3 + 1], f[i * 3 + 2] * aspect];
  for (const f of k) {
    ok.push(partPresent(f, 11, 1) && partPresent(f, 12, 1));
    const a = P(f, 11), b = P(f, 12);
    c.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    s.push(Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), 1e-3));
  }
  const hand = (start: number): HandDesc => {
    const d: HandDesc = { ok: [], wrist: [], bend: [], normal: [], dir: [] };
    k.forEach((f, t) => {
      d.ok.push(partPresent(f, start, 21) && ok[t]);
      const h0 = P(f, start);
      const v = (j: number) => sub(P(f, start + j), h0);
      d.wrist.push([(h0[0] - c[t][0]) / s[t], (h0[1] - c[t][1]) / s[t]]);
      const bends: number[] = [];
      for (const fg of FINGERS) {
        for (let j = 1; j < 4; j++) {
          const a = sub(v(fg[j - 1]), v(fg[j])), b = sub(v(fg[j + 1]), v(fg[j]));
          const cos = dot(a, b) / Math.max(norm(a) * norm(b), 1e-9);
          bends.push(180 - (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI);
        }
      }
      d.bend.push(bends);
      d.normal.push(unit(cross(v(5), v(17))));
      d.dir.push(unit(v(9)));
    });
    return d;
  };
  return { ok, L: hand(LH), R: hand(RH) };
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function activeHands(d: Desc): ("R" | "L")[] {
  const frac = (h: "R" | "L") => mean(d[h].ok.map(Number));
  let hs = (["R", "L"] as const).filter((h) => frac(h) >= 0.4) as ("R" | "L")[];
  if (!hs.length) hs = [frac("R") >= frac("L") ? "R" : "L"];
  const travel = (h: "R" | "L") => {
    const w = d[h].wrist.filter((_, i) => d[h].ok[i]);
    let t = 0;
    for (let i = 1; i < w.length; i++) t += Math.hypot(w[i][0] - w[i - 1][0], w[i][1] - w[i - 1][1]);
    return t;
  };
  return [...hs].sort((a, b) => travel(b) - travel(a));
}

function fill<X>(xs: X[], ok: boolean[], zero: X): X[] {
  const first = ok.indexOf(true);
  if (first < 0) return xs.map(() => zero);
  let last = first;
  return xs.map((_, i) => {
    if (ok[i]) last = i;
    return xs[i < first ? first : last];
  });
}

export function dtwPath(a: number[][], b: number[][], band = 8): [number, number][] {
  const n = a.length, m = b.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity));
  D[0][0] = 0;
  const dist = (x: number[], y: number[]) => Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0));
  for (let i = 1; i <= n; i++)
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++)
      D[i][j] = dist(a[i - 1], b[j - 1]) + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]);
  const path: [number, number][] = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const opts = [D[i - 1][j - 1], D[i - 1][j], D[i][j - 1]];
    const step = opts.indexOf(Math.min(...opts));
    if (step === 0) { i--; j--; } else if (step === 1) i--; else j--;
  }
  return path.reverse();
}

export type Detail = {
  offset: [number, number];
  fingerBend: number[];
  travel: [number, number];
  refNormal: V3;
  refWrist: [number, number];
};
export type Result = Record<Part, number> & { detail: Detail | null; hands: ("R" | "L")[]; mirrored: boolean; missing?: string };

export function partDistances(user: Desc, ref: Desc): Omit<Result, "mirrored"> {
  const hands = activeHands(ref);
  const acc: Record<Part, number[]> = { handshape: [], location: [], movement: [], palm: [] };
  let detail: Detail | null = null;
  for (const h of hands) {
    const U = user[h], R = ref[h];
    if (!U.ok.some(Boolean)) return { handshape: Infinity, location: Infinity, movement: Infinity, palm: Infinity, detail: null, hands, missing: h };
    const uw = fill(U.wrist, U.ok, [0, 0] as [number, number]), rw = fill(R.wrist, R.ok, [0, 0] as [number, number]);
    const zeros = new Array(15).fill(0);
    const ub = fill(U.bend, U.ok, zeros), rb = fill(R.bend, R.ok, zeros);
    let path = dtwPath(
      uw.map((w, i) => [...w, ...ub[i].map((x) => x / 90)]),
      rw.map((w, i) => [...w, ...rb[i].map((x) => x / 90)]),
    );
    const both = path.filter(([a, b]) => U.ok[a] && R.ok[b]);
    if (both.length) path = both;
    const iu = path.map((p) => p[0]), ir = path.map((p) => p[1]);
    acc.handshape.push(mean(path.map(([a, b]) => mean(ub[a].map((x, q) => Math.abs(x - rb[b][q]))))));
    acc.location.push(mean(path.map(([a, b]) => Math.hypot(uw[a][0] - rw[b][0], uw[a][1] - rw[b][1]))));
    const um = [mean(iu.map((a) => uw[a][0])), mean(iu.map((a) => uw[a][1]))];
    const rm = [mean(ir.map((b) => rw[b][0])), mean(ir.map((b) => rw[b][1]))];
    acc.movement.push(mean(path.map(([a, b]) => Math.hypot(uw[a][0] - um[0] - (rw[b][0] - rm[0]), uw[a][1] - um[1] - (rw[b][1] - rm[1])))));
    const z3: V3 = [0, 0, 0];
    const un = fill(U.normal, U.ok, z3), rn = fill(R.normal, R.ok, z3);
    const ud = fill(U.dir, U.ok, z3), rd = fill(R.dir, R.ok, z3);
    acc.palm.push((mean(path.map(([a, b]) => angDeg(un[a], rn[b]))) + mean(path.map(([a, b]) => angDeg(ud[a], rd[b])))) / 2);
    if (h === hands[0]) {
      const travel = (w: [number, number][], idx: number[]) => {
        let t = 0;
        for (let i = 1; i < idx.length; i++) t += Math.hypot(w[idx[i]][0] - w[idx[i - 1]][0], w[idx[i]][1] - w[idx[i - 1]][1]);
        return t;
      };
      detail = {
        offset: [rm[0] - um[0], rm[1] - um[1]],
        fingerBend: [0, 1, 2, 3, 4].map((f) => mean(path.map(([a, b]) => mean([0, 1, 2].map((j) => ub[a][f * 3 + j] - rb[b][f * 3 + j]))))),
        travel: [travel(uw, iu), travel(rw, ir)],
        refNormal: [0, 1, 2].map((q) => mean(ir.map((b) => rn[b][q]))) as V3,
        refWrist: [rm[0], rm[1]],
      };
    }
  }
  return {
    handshape: mean(acc.handshape),
    location: mean(acc.location),
    movement: mean(acc.movement),
    palm: mean(acc.palm),
    detail,
    hands,
  };
}

export function compare(user: Raw[], userAspect: number, ref: Raw[], refAspect: number): Result {
  const r = describe(ref, refAspect);
  let best: Result | null = null;
  for (const m of [false, true]) {
    const u = describe(m ? user.map(mirror) : user, userAspect);
    const res = { ...partDistances(u, r), mirrored: m };
    const total = PARTS.reduce((s, p) => s + res[p], 0);
    if (!best || total < PARTS.reduce((s, p) => s + best![p], 0)) best = res;
  }
  return best!;
}
