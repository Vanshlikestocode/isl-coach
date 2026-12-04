// Parity: the browser ports must give the Python engine's numbers on the same real clips.
// Fixture: engine/scripts/parity_fixture.py. Run: npm test
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { mirror, signFeatures } from "./features.ts";
import { makeModel, predict, type Manifest } from "./model.ts";
import { compare, PARTS } from "./compare.ts";

const fx = (f: string) => new URL(`./__fixtures__/${f}`, import.meta.url);
const P = JSON.parse(readFileSync(fx("parity.json"), "utf8"));
const clips = (P.clips as number[][][]).map((c) => c.map((f) => Float32Array.from(f)));

const close = (a: ArrayLike<number>, b: ArrayLike<number>, tol: number, what: string) => {
  assert.equal(a.length, b.length, `${what}: length`);
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst <= tol, `${what}: max diff ${worst} > ${tol}`);
};

test("features match Python", () => {
  clips.forEach((c, i) => close(signFeatures(c, P.aspect), P.features[i], 1e-3, `clip ${i}`));
});

test("mirror matches Python", () => {
  clips[0].slice(0, 3).forEach((f, i) => close(mirror(f), P.mirror0[i], 1e-6, `frame ${i}`));
});

test("model matches PyTorch", () => {
  const manifest = JSON.parse(readFileSync(fx("tiny.json"), "utf8")) as Manifest;
  const buf = readFileSync(fx("tiny.bin"));
  const m = makeModel(manifest, new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4));
  clips.forEach((c, i) => close(predict(m, signFeatures(c, P.aspect)), P.probs[i], 1e-4, `clip ${i}`));
});

test("part comparison matches Python", () => {
  const r = compare(clips[1], P.aspect, clips[2], P.aspect);
  for (const p of PARTS) assert.ok(Math.abs(r[p] - P.compare[p]) < 1e-3 * Math.max(1, P.compare[p]), `${p}: ${r[p]} vs ${P.compare[p]}`);
  assert.equal(r.mirrored, P.compare.mirrored);
  assert.deepEqual(r.hands, P.compare.hands);
});
