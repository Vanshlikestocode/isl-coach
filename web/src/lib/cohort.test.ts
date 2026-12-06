import test from "node:test";
import assert from "node:assert/strict";
import { decodeSign, encodeFrames, FRAMES, misses, newCode, parseCohort, parseProgress, type Cohort } from "./cohort.ts";

const frames = Array.from({ length: FRAMES }, (_, t) => Float32Array.from({ length: 225 }, (_, k) => ((t * 225 + k) % 997) / 1000 - 0.3));

test("sign frames survive the file round trip to 1e-4", () => {
  const ref = decodeSign({ word: "meeting", aspect: 16 / 9, frames: encodeFrames(frames) });
  assert.equal(ref.frames.length, FRAMES);
  for (let t = 0; t < FRAMES; t++) for (let k = 0; k < 225; k++) assert.ok(Math.abs(ref.frames[t][k] - frames[t][k]) <= 0.5e-4 + 1e-7);
});

test("cohort codes are 6 easy-to-read characters", () => {
  for (let i = 0; i < 50; i++) assert.match(newCode(), /^[A-HJ-NP-Z2-9]{6}$/);
});

const cohort = (): Cohort => ({ kind: "isl-coach-cohort", v: 1, code: "AB23CD", name: "Ops team", trainer: "Asha", created: "", signs: [{ word: "Shift", aspect: 1.78, frames: encodeFrames(frames) }] });

test("a good cohort file parses; damaged ones are refused", () => {
  assert.equal(parseCohort(JSON.parse(JSON.stringify(cohort()))).signs[0].word, "Shift");
  assert.throws(() => parseCohort({ ...cohort(), kind: "x" }), /not a Sign it back cohort/);
  assert.throws(() => parseCohort({ ...cohort(), code: "ab" }), /damaged/);
  assert.throws(() => parseCohort({ ...cohort(), signs: [{ word: "x", aspect: 1.7, frames: btoa("short") }] }), /damaged/);
  assert.throws(() => parseCohort({ ...cohort(), signs: [{ word: "", aspect: 1.7, frames: encodeFrames(frames) }] }), /damaged/);
});

test("progress files keep only well-formed attempts, and misses count Try again per part", () => {
  const r = (h: string, l: string) => ({ handshape: h, location: l, movement: "matches", palm: "close" });
  const p = parseProgress({
    kind: "isl-coach-progress", v: 1, code: "AB23CD", learner: "Ravi",
    attempts: [
      { word: "Shift", at: "", ratings: r("again", "again") },
      { word: "Shift", at: "", ratings: r("again", "close") },
      { word: "Shift", at: "", ratings: { handshape: "bogus" } },
    ],
  });
  assert.equal(p.attempts.length, 2);
  const [m] = misses([p]);
  assert.deepEqual({ ...m }, { learner: "Ravi", word: "Shift", attempts: 2, again: { handshape: 2, location: 1, movement: 0, palm: 0 } });
  assert.throws(() => parseProgress({ kind: "isl-coach-progress", v: 1, code: "AB23CD", learner: "", attempts: [] }), /damaged/);
});
