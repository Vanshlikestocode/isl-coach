import test from "node:test";
import assert from "node:assert/strict";
import { activeHands, LIMITS, Recorder } from "./recorder.ts";

const f = new Float32Array(225);

test("records from first hand until hands are gone", () => {
  const r = new Recorder();
  let t = 0;
  for (; t < 500; t += 33) r.push(f, 1.7, 0, t);
  assert.equal(String(r.state), "waiting");
  for (; t < 1500; t += 33) r.push(f, 1.7, 1, t);
  for (; r.state !== "done" && t < 5000; t += 33) r.push(f, 1.7, 0, t);
  assert.equal(r.reason, "ok");
  assert.ok(r.frames.length >= 30 && r.frames.length <= 52, `frames ${r.frames.length}`);
});

test("gives up when no hand appears", () => {
  const r = new Recorder();
  for (let t = 0; t <= LIMITS.waitMs + 100; t += 33) r.push(f, 1.7, 0, t);
  assert.equal(r.reason, "no-hands");
});

test("a flicker of a hand is too short", () => {
  const r = new Recorder();
  let t = 0;
  for (; t < 66; t += 33) r.push(f, 1.7, 1, t);
  for (; r.state !== "done"; t += 33) r.push(f, 1.7, 0, t);
  assert.equal(r.reason, "too-short");
});

test("stops at the time limit while signing", () => {
  const r = new Recorder();
  let t = 0;
  for (; r.state !== "done"; t += 33) r.push(f, 1.7, 2, t);
  assert.equal(r.reason, "ok");
  assert.ok(t >= LIMITS.maxMs && t < LIMITS.maxMs + 100);
});

test("a hand resting at the hip is not signing; a raised one is", () => {
  const g = new Float32Array(225);
  const put = (i: number, x: number, y: number) => { g[i * 3] = x; g[i * 3 + 1] = y; };
  put(11, 0.55, 0.4); put(12, 0.45, 0.4); // shoulders, width 0.1 * aspect
  for (let k = 0; k < 21; k++) put(54 + k, 0.45, 0.4 + 1.6 * 0.1 * 1.6); // right hand at the hip
  assert.equal(activeHands(g, 1.6), 0);
  for (let k = 0; k < 21; k++) put(54 + k, 0.45, 0.42); // raised to the chest
  assert.equal(activeHands(g, 1.6), 1);
  put(11, 0, 0); // shoulders lost: any visible hand counts
  assert.equal(activeHands(g, 1.6), 1);
});
