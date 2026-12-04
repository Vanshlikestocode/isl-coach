// Drawing landmarks on the camera stage. "You" is haldi, solid, filled joints; the reference signer
// (the ghost) is indigo with a khadi halo and hollow joints, so the two differ by shape, not only colour.
import type { Raw } from "./features.ts";

const HAND = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
const BODY = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [15, 33], [16, 54]]; // upper body; wrists join the hands

export const INK = { you: "#e3a21a", youEdge: "#1b2148", ghost: "#26357a", halo: "#f5efe3", thread: "#e3a21a" };

type Pt = [number, number];
/** Maps a raw point index to canvas pixels, or null if missing. */
export type Project = (i: number) => Pt | null;

export function projector(f: Raw, w: number, h: number): Project {
  return (i) => {
    const x = f[i * 3], y = f[i * 3 + 1];
    return x === 0 && y === 0 ? null : [x * w, y * h];
  };
}

function lines(ctx: CanvasRenderingContext2D, P: Project, pairs: number[][], off: number) {
  ctx.beginPath();
  for (const [a, b] of pairs) {
    const pa = P(a + off), pb = P(b + off);
    if (!pa || !pb) continue;
    ctx.moveTo(pa[0], pa[1]);
    ctx.lineTo(pb[0], pb[1]);
  }
  ctx.stroke();
}

function skeleton(ctx: CanvasRenderingContext2D, P: Project) {
  // A head outline around the nose, sized from the shoulders, so the figure reads as a person and not a stick.
  const n = P(0), a = P(11), b = P(12);
  if (n && a && b) {
    ctx.beginPath();
    ctx.arc(n[0], n[1], Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.3, 0, Math.PI * 2);
    ctx.stroke();
  }
  lines(ctx, P, BODY, 0);
  lines(ctx, P, HAND, 33);
  lines(ctx, P, HAND, 54);
}

function joints(ctx: CanvasRenderingContext2D, P: Project, r: number, fill: boolean) {
  for (let i = 0; i < 75; i++) {
    if (i < 33 && ![11, 12, 13, 14, 15, 16].includes(i)) continue;
    const p = P(i);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p[0], p[1], i < 33 ? r * 1.4 : r * 0.6, 0, Math.PI * 2);
    if (fill) ctx.fill();
    ctx.stroke();
  }
}

export function drawYou(ctx: CanvasRenderingContext2D, P: Project, scale: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK.youEdge;
  ctx.lineWidth = 5 * scale;
  skeleton(ctx, P);
  ctx.strokeStyle = INK.you;
  ctx.lineWidth = 3 * scale;
  skeleton(ctx, P);
  ctx.fillStyle = INK.you;
  ctx.strokeStyle = INK.youEdge;
  ctx.lineWidth = 1.5 * scale;
  joints(ctx, P, 3.2 * scale, true);
}

export function drawGhost(ctx: CanvasRenderingContext2D, P: Project, scale: number) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.setLineDash([]);
  ctx.strokeStyle = INK.halo;
  ctx.lineWidth = 7 * scale;
  skeleton(ctx, P);
  ctx.strokeStyle = INK.ghost;
  ctx.lineWidth = 3 * scale;
  ctx.setLineDash([9 * scale, 6 * scale]);
  skeleton(ctx, P);
  ctx.setLineDash([]);
  ctx.fillStyle = INK.halo;
  ctx.strokeStyle = INK.ghost;
  ctx.lineWidth = 2 * scale;
  joints(ctx, P, 3.6 * scale, true);
}

/** Correction threads: from your joint to where the reference signer's joint is. */
export function drawThreads(ctx: CanvasRenderingContext2D, you: Project, ghost: Project, idx: number[], scale: number) {
  for (const i of idx) {
    const a = you(i), b = ghost(i);
    if (!a || !b) continue;
    ctx.strokeStyle = INK.youEdge;
    ctx.lineWidth = 5 * scale;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
    ctx.strokeStyle = INK.thread;
    ctx.lineWidth = 3 * scale;
    ctx.stroke();
  }
}
