// Trainer cohorts. A trainer records the cohort's own signs as landmark references (never video), and learners'
// per-part results come back as progress files. v1 has no server: cohorts and progress travel as JSON files and
// live in this browser's localStorage. shortcut: file sharing, not a cohort code lookup; upgrade when there is a
// database that deaf trainers trust with learner data.
import type { Raw } from "./features.ts";
import type { Part } from "./compare.ts";
import type { Rating } from "./coach.ts";
import type { Reference } from "./ghost.ts";

export const FRAMES = 32;
const PER = 75 * 3;
const MAX_SIGNS = 200;
const MAX_ATTEMPTS = 5000;
const PARTS: Part[] = ["handshape", "location", "movement", "palm"];
const RATINGS: Rating[] = ["matches", "close", "again"];

export type CohortSign = { word: string; aspect: number; frames: string }; // frames: base64 int16, FRAMES x 225, x10000
export type Cohort = { kind: "isl-coach-cohort"; v: 1; code: string; name: string; trainer: string; created: string; signs: CohortSign[] };
export type Attempt = { word: string; at: string; ratings: Record<Part, Rating> };
export type Progress = { kind: "isl-coach-progress"; v: 1; code: string; learner: string; attempts: Attempt[] };

export function newCode(): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I: read aloud in a workshop
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => a[b % a.length]).join("");
}

export function encodeFrames(frames: Raw[]): string {
  if (frames.length !== FRAMES) throw new Error(`need ${FRAMES} frames`);
  const q = new Int16Array(FRAMES * PER);
  frames.forEach((f, t) => f.forEach((v, k) => (q[t * PER + k] = Math.max(-32767, Math.min(32767, Math.round(v * 10000))))));
  const bytes = new Uint8Array(q.buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function decodeSign(s: CohortSign): Reference {
  const bin = atob(s.frames);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const q = new Int16Array(bytes.buffer);
  const frames: Raw[] = [];
  for (let t = 0; t < FRAMES; t++) frames.push(Float32Array.from(q.subarray(t * PER, (t + 1) * PER), (v) => v / 10000));
  return { frames, aspect: s.aspect };
}

const text = (v: unknown, max: number) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

/** Files come from other people: check every field before anything is stored or drawn. */
export function parseCohort(json: unknown): Cohort {
  const c = json as Cohort;
  if (!c || c.kind !== "isl-coach-cohort" || c.v !== 1) throw new Error("This is not a Sign it back cohort file.");
  if (!/^[A-Z0-9]{6}$/.test(c.code) || !text(c.name, 80) || !text(c.trainer, 80)) throw new Error("The cohort file is damaged.");
  if (!Array.isArray(c.signs) || c.signs.length > MAX_SIGNS) throw new Error("The cohort file has no usable sign list.");
  for (const s of c.signs) {
    if (!text(s?.word, 60) || !(s.aspect > 0.3 && s.aspect < 4) || typeof s.frames !== "string") throw new Error("A sign in the cohort file is damaged.");
    if (atob(s.frames).length !== FRAMES * PER * 2) throw new Error(`The sign "${s.word.slice(0, 60)}" is damaged.`);
  }
  return { kind: c.kind, v: 1, code: c.code, name: c.name.trim(), trainer: c.trainer.trim(), created: String(c.created ?? ""), signs: c.signs.map((s) => ({ word: s.word.trim(), aspect: s.aspect, frames: s.frames })) };
}

export function parseProgress(json: unknown): Progress {
  const p = json as Progress;
  if (!p || p.kind !== "isl-coach-progress" || p.v !== 1) throw new Error("This is not a Sign it back progress file.");
  if (!/^[A-Z0-9]{6}$/.test(p.code) || !text(p.learner, 80) || !Array.isArray(p.attempts) || p.attempts.length > MAX_ATTEMPTS) {
    throw new Error("The progress file is damaged.");
  }
  const attempts = p.attempts.filter((a) => text(a?.word, 60) && a.ratings && PARTS.every((k) => RATINGS.includes(a.ratings[k])));
  return { kind: p.kind, v: 1, code: p.code, learner: p.learner.trim(), attempts: attempts.map((a) => ({ word: a.word.trim(), at: String(a.at ?? ""), ratings: a.ratings })) };
}

export type Misses = { learner: string; word: string; attempts: number; again: Record<Part, number> };

/** Per learner and sign: how many attempts, and how often each part was rated "Try again". */
export function misses(progress: Progress[]): Misses[] {
  const rows = new Map<string, Misses>();
  for (const p of progress) {
    for (const a of p.attempts) {
      const key = `${p.learner}\u0000${a.word}`;
      const r = rows.get(key) ?? { learner: p.learner, word: a.word, attempts: 0, again: { handshape: 0, location: 0, movement: 0, palm: 0 } };
      r.attempts++;
      for (const k of PARTS) if (a.ratings[k] === "again") r.again[k]++;
      rows.set(key, r);
    }
  }
  return [...rows.values()].sort((x, y) => x.learner.localeCompare(y.learner) || x.word.localeCompare(y.word));
}

// --- this browser's copy -------------------------------------------------------------------------------------
const KEY = { cohorts: "islcoach.cohorts", progress: "islcoach.progress" };
const listeners = new Set<() => void>();

function raw(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function read<T>(k: string, fallback: T): T {
  try {
    const v = raw(k);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(k: string, v: unknown): boolean {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    return false; // private mode or full: the caller says so and offers the file instead
  }
  listeners.forEach((f) => f());
  return true;
}

const NONE: Cohort[] = [];
let snap: { raw: string | null; val: Cohort[] } = { raw: null, val: NONE };

/** For useSyncExternalStore: the same array until storage changes. */
export const cohortsStore = {
  subscribe(f: () => void) {
    listeners.add(f);
    window.addEventListener("storage", f);
    return () => {
      listeners.delete(f);
      window.removeEventListener("storage", f);
    };
  },
  get(): Cohort[] {
    const r = raw(KEY.cohorts);
    if (r !== snap.raw) snap = { raw: r, val: read<Cohort[]>(KEY.cohorts, NONE) };
    return snap.val;
  },
  server: (): Cohort[] => NONE,
};

export const store = {
  saveCohort(c: Cohort): boolean {
    return write(KEY.cohorts, [c, ...cohortsStore.get().filter((x) => x.code !== c.code)]);
  },
  removeCohort(code: string): boolean {
    return write(KEY.cohorts, cohortsStore.get().filter((x) => x.code !== code));
  },
  attempts: (code: string): Attempt[] => read<Record<string, Attempt[]>>(KEY.progress, {})[code] ?? [],
  addAttempt(code: string, a: Attempt): boolean {
    const all = read<Record<string, Attempt[]>>(KEY.progress, {});
    all[code] = [...(all[code] ?? []), a].slice(-MAX_ATTEMPTS);
    return write(KEY.progress, all);
  },
};

export function download(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "cohort";
