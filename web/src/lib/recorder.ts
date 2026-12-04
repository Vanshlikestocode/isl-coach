// Captures one sign from the live feed: starts when a hand is raised, ends when the hands have been lowered or gone
// for a moment, or after a time limit. Pure logic, so it is unit-tested without a camera.
import { LH, RH, partPresent, type Raw } from "./features.ts";

/** Wrist lower than this many shoulder widths below the shoulder line = hand at rest. In INCLUDE, 99.4% of resting
 * wrists sit below it and every sign lifts at least one wrist above it. */
export const REST_LINE = 1.2;

/** Hands that are signing: visible and raised above the rest line. Without both shoulders, any visible hand counts. */
export function activeHands(f: Raw, aspect: number): number {
  const hands = [LH, RH].filter((h) => partPresent(f, h, 21));
  const lx = f[33] * aspect, ly = f[34], rx = f[36] * aspect, ry = f[37]; // pose 11 and 12
  if ((lx === 0 && ly === 0) || (rx === 0 && ry === 0)) return hands.length;
  const sw = Math.hypot(lx - rx, ly - ry);
  const line = (ly + ry) / 2 + REST_LINE * sw;
  return hands.filter((h) => f[h * 3 + 1] < line).length;
}

export type RecState = "waiting" | "recording" | "done";
export const LIMITS = { maxMs: 4500, goneMs: 600, waitMs: 6000, minFrames: 6 };

export class Recorder {
  state: RecState = "waiting";
  frames: Raw[] = [];
  aspect = 16 / 9;
  private start = -1;
  private began = -1;
  private lastHand = -1;
  private handFrames = 0;
  reason: "ok" | "no-hands" | "too-short" | null = null;

  push(raw: Raw, aspect: number, hands: number, t: number): RecState {
    if (this.state === "done") return this.state;
    if (this.start < 0) this.start = t;
    this.aspect = aspect;
    if (this.state === "waiting") {
      if (hands > 0) {
        this.state = "recording";
        this.began = t;
      } else if (t - this.start > LIMITS.waitMs) return this.finish("no-hands");
      else return this.state;
    }
    this.frames.push(raw);
    if (hands > 0) {
      this.lastHand = t;
      this.handFrames++;
    }
    if (t - this.lastHand > LIMITS.goneMs || t - this.began > LIMITS.maxMs) {
      return this.finish(this.handFrames >= LIMITS.minFrames ? "ok" : "too-short");
    }
    return this.state;
  }

  private finish(reason: "ok" | "no-hands" | "too-short"): RecState {
    this.reason = reason;
    this.state = "done";
    return this.state;
  }
}
