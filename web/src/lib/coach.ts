// Turns part distances into a rating per part and one plain-language hint.
// Thresholds come from the data (engine/islcoach/evaluate.py): how far apart two deaf signers' versions
// of the same word usually are. "Matches" = as close as most native pairs; "Close" = within the range
// native pairs still reach.
import { PARTS, type Part, type Result } from "./compare.ts";

export type Rating = "matches" | "close" | "again";
export type Thresholds = Record<Part, [number, number]>;

export const PART_LABEL: Record<Part, string> = {
  handshape: "Handshape",
  location: "Location",
  movement: "Movement",
  palm: "Palm",
};
export const RATING_LABEL: Record<Rating, string> = { matches: "Matches", close: "Close", again: "Try again" };

export function rate(r: Result, t: Thresholds): Record<Part, Rating> {
  return Object.fromEntries(
    PARTS.map((p) => [p, r[p] <= t[p][0] ? "matches" : r[p] <= t[p][1] ? "close" : "again"]),
  ) as Record<Part, Rating>;
}

/** How full each meter is: 1 at a perfect match, 0 at twice the "close" limit. */
export function meter(r: Result, t: Thresholds, p: Part): number {
  return Math.max(0, Math.min(1, 1 - r[p] / (2 * t[p][1])));
}

const FINGERS = ["thumb", "index finger", "middle finger", "ring finger", "little finger"];
// Body landmarks in shoulder widths from the middle of the shoulders (y grows downwards).
const ANCHORS: [string, number, number][] = [
  ["your forehead", 0, -1.0],
  ["your eyes", 0, -0.8],
  ["your nose", 0, -0.6],
  ["your mouth", 0, -0.45],
  ["your chin", 0, -0.32],
  ["your left shoulder", 0.5, 0],
  ["your right shoulder", -0.5, 0],
  ["your chest", 0, 0.45],
  ["your waist", 0, 1.3],
];

function nearestAnchor([x, y]: [number, number]): string {
  let best = ANCHORS[0], d = Infinity;
  for (const a of ANCHORS) {
    const dd = Math.hypot(a[1] - x, a[2] - y);
    if (dd < d) [best, d] = [a, dd];
  }
  return d < 0.45 ? `near ${best[0]}` : x > 0.6 ? "out to your left side" : x < -0.6 ? "out to your right side" : "in front of your body";
}

export function hint(r: Result, ratings: Record<Part, Rating>): string {
  if (r.missing) return "I couldn't see the hand this sign uses. Keep both hands inside the frame and try again.";
  const order: Part[] = ["location", "handshape", "movement", "palm"]; // fix the biggest, most visible part first
  const worst = order.find((p) => ratings[p] === "again") ?? order.find((p) => ratings[p] === "close");
  const d = r.detail;
  if (!worst || !d) return "That's it. Handshape, location, movement and palm all match the reference signer.";
  if (worst === "location") {
    const [dx, dy] = d.offset;
    const parts: string[] = [];
    if (Math.abs(dy) > 0.12) parts.push(dy < 0 ? "higher" : "lower");
    if (Math.abs(dx) > 0.12) parts.push(dx > 0 ? "toward your left" : "toward your right");
    const where = nearestAnchor(d.refWrist);
    return parts.length ? `Move your hand ${parts.join(" and ")}: this sign happens ${where}.` : `This sign happens ${where}. Bring your hand there.`;
  }
  if (worst === "handshape") {
    let f = 0;
    d.fingerBend.forEach((v, i) => {
      if (Math.abs(v) > Math.abs(d.fingerBend[f])) f = i;
    });
    return d.fingerBend[f] > 0 ? `Straighten your ${FINGERS[f]} a little more.` : `Bend your ${FINGERS[f]} more.`;
  }
  if (worst === "movement") {
    const [you, ref] = d.travel;
    if (you < 0.6 * ref) return "Make the movement bigger: your hand should travel further.";
    if (you > 1.7 * ref) return "Make the movement smaller and calmer.";
    return "Follow the guide's path: watch which way the indigo hand moves, then copy that direction.";
  }
  return "Turn your hand so your palm faces the same way as the guide's.";
}

export function summary(ratings: Record<Part, Rating>): string {
  const good = PARTS.filter((p) => ratings[p] === "matches").map((p) => PART_LABEL[p].toLowerCase());
  if (good.length === 4) return "Well signed.";
  if (good.length === 0) return "Good start. One thing to change:";
  return `Your ${good.join(" and ")} ${good.length === 1 ? "is" : "are"} right. One thing to change:`;
}
