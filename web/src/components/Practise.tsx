"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { CameraStage, type FrameInfo, type OverlayArgs, type Source, type StageStatus } from "./CameraStage";
import { Countdown } from "./Countdown";
import { PartMeters } from "./PartMeters";
import { getIndex, type Index } from "@/lib/coachData";
import { compare, type Result } from "@/lib/compare";
import { hint, rate, summary, type Rating } from "@/lib/coach";
import { DEFAULT_BODY, lerpFrame, loadReference, placeOn, shoulders, type Reference } from "@/lib/ghost";
import { drawGhost, drawThreads, drawYou, projector } from "@/lib/draw";
import { mirror, trimResample, type Raw } from "@/lib/features";
import { Recorder } from "@/lib/recorder";
import type { Part } from "@/lib/compare";
import { cohortsStore, decodeSign, download, parseCohort, slug, store } from "@/lib/cohort";

type Phase = "watch" | "countdown" | "recording" | "feedback";
type Attempt = { result: Result; ratings: Record<Part, Rating>; frames: Raw[]; aspect: number };

// Which of your joints get a correction thread, per part (raw point indices for the right hand; +-21 for left).
const THREAD_POINTS: Record<Part, number[]> = { location: [54], handshape: [58, 62, 66, 70, 74], movement: [54], palm: [59, 71] };

export function Practise() {
  const params = useSearchParams();
  const router = useRouter();
  const [index, setIndex] = useState<Index | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const word = params.get("word")?.toLowerCase() ?? null;
  // A trainer's cohort replaces the INCLUDE word list with the cohort's own signs (?cohort=CODE).
  const code = params.get("cohort");
  const cohorts = useSyncExternalStore(cohortsStore.subscribe, cohortsStore.get, cohortsStore.server);
  const cohort = code ? cohorts.find((c) => c.code === code) ?? null : null;
  const pool = useMemo(
    () => (cohort ? { words: cohort.signs.map((s) => s.word.toLowerCase()), categories: cohort.signs.map(() => "All") } : index),
    [cohort, index],
  );
  const wordIdx = pool && word ? pool.words.indexOf(word) : -1;
  const key = `${cohort?.code ?? ""}:${wordIdx}`;
  const [loaded, setLoaded] = useState<{ key: string; ref: Reference } | null>(null);
  const ref = loaded && loaded.key === key ? loaded.ref : null;
  const [learner, setLearner] = useState("");
  const [saved, setSaved] = useState(0);
  const [source, setSource] = useState<Source | null>(null);
  const [status, setStatus] = useState<StageStatus>("off");
  const [phase, setPhase] = useState<Phase>("watch");
  const [caption, setCaption] = useState("");
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [attempts, setAttempts] = useState(0);
  const rec = useRef<Recorder | null>(null);
  const lastRaw = useRef<{ raw: Raw; aspect: number } | null>(null);
  const watchStart = useRef(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    getIndex().then(setIndex).catch(() => setCaption("The word list did not load. Check your connection and reload."));
  }, []);

  useEffect(() => {
    if (wordIdx < 0) return;
    let off = false;
    (cohort ? Promise.resolve().then(() => decodeSign(cohort.signs[wordIdx])) : loadReference(wordIdx))
      .then((r) => {
        if (off) return;
        setLoaded({ key, ref: r });
        watchStart.current = performance.now();
        setCaption(`Watch the indigo outline sign "${word}". When you're ready, press Try it.`);
      })
      .catch(() => setCaption("That reference did not load. Try again."));
    return () => {
      off = true;
    };
  }, [wordIdx, word, cohort, key]);

  const categories = useMemo(() => [...new Set(["All", ...(pool?.categories ?? [])])], [pool]);
  const list = useMemo(() => {
    if (!pool) return [];
    const q = query.trim().toLowerCase();
    return pool.words
      .map((w, i) => ({ w, i, c: pool.categories[i] }))
      .filter((x) => (category === "All" || x.c === category) && (!q || x.w.includes(q)));
  }, [pool, query, category]);

  const go = (w: string | null, c: string | null) => {
    rec.current = null;
    setAttempt(null);
    setPhase("watch");
    const q = new URLSearchParams();
    if (c) q.set("cohort", c);
    if (w) q.set("word", w);
    router.push(`/practise${q.size ? `?${q}` : ""}`, { scroll: false });
  };
  const choose = (w: string) => go(w, cohort?.code ?? null);

  const openCohort = async (file: File | undefined) => {
    if (!file) return;
    try {
      const c = parseCohort(JSON.parse(await file.text()));
      if (!store.saveCohort(c)) throw new Error("This browser would not save it (private mode or storage full).");
      setCategory("All");
      go(null, c.code);
      setCaption(`Opened "${c.name}" from ${c.trainer}: ${c.signs.length} signs. Choose one to practise.`);
    } catch (e) {
      setCaption(e instanceof SyntaxError ? "That file is not a cohort file." : (e as Error).message);
    }
  };

  const exportProgress = () => {
    if (!cohort) return;
    const name = learner.trim();
    if (!name) return setCaption("Type your name first, so your trainer knows whose progress this is.");
    download(`${slug(cohort.name)}-${slug(name)}-progress.json`, { kind: "isl-coach-progress", v: 1, code: cohort.code, learner: name.slice(0, 80), attempts: store.attempts(cohort.code) });
  };

  const finish = useCallback(
    (frames: Raw[], aspect: number) => {
      if (!ref || !index) return;
      const result = compare(frames, aspect, ref.frames, ref.aspect);
      const ratings = rate(result, index.thresholds);
      setAttempt({ result, ratings, frames: result.mirrored ? frames.map(mirror) : frames, aspect });
      setAttempts((n) => n + 1);
      if (cohort && word && !result.missing) {
        if (store.addAttempt(cohort.code, { word, at: new Date().toISOString(), ratings })) setSaved((n) => n + 1);
      }
      setPhase("feedback");
      setCaption(`${summary(ratings)} ${hint(result, ratings)}`);
    },
    [ref, index, cohort, word],
  );

  const onFrame = useCallback(
    (f: FrameInfo) => {
      lastRaw.current = { raw: f.raw, aspect: f.aspect };
      const r = rec.current;
      if (!r) return;
      const st = r.push(f.raw, f.aspect, f.hands, f.t);
      if (st === "done") {
        rec.current = null;
        if (r.reason === "ok") finish(r.frames, r.aspect);
        else {
          setPhase("watch");
          setCaption(r.reason === "no-hands" ? "I didn't see your hands. Sit back so your hands and shoulders are in view." : "That was very short. Sign the whole word, then lower your hands.");
        }
      }
    },
    [finish],
  );

  const tryIt = () => {
    if (source?.kind !== "camera") {
      setSource({ kind: "camera" });
      setCaption("Starting your camera. Press Try it again once you can see yourself.");
      return;
    }
    if (status !== "live") return;
    setAttempt(null);
    setPhase("countdown");
    setCaption("Get ready. Sign after the count, then lower your hands.");
  };

  const afterCountdown = useCallback(() => {
    rec.current = new Recorder();
    setPhase("recording");
    setCaption("Your turn: sign now.");
  }, []);

  const overlay = useCallback(
    ({ ctx, w, h, aspect, scale, now }: OverlayArgs) => {
      if (!ref) return;
      const body = (lastRaw.current && shoulders(lastRaw.current.raw, lastRaw.current.aspect)) || DEFAULT_BODY(aspect);
      const n = ref.frames.length;
      if (phase === "watch") {
        const pos = ((now - watchStart.current) / 2600) * n;
        const loop = pos % (n + 12); // short pause between passes
        const i = Math.min(n - 1, Math.floor(loop));
        const g = lerpFrame(ref.frames[i], ref.frames[Math.min(n - 1, i + 1)], reduce || loop >= n - 1 ? 0 : loop % 1);
        drawGhost(ctx, projector(placeOn(g, ref.aspect, body, aspect), w, h), scale);
      } else if (phase === "feedback" && attempt) {
        // Replay your attempt beside the reference, frame by frame, with threads on the part to fix.
        const yours = trimResample(attempt.frames, n);
        const i = Math.floor(((now / 2600) * n) % n);
        const youBody = shoulders(yours[i], attempt.aspect) ?? body;
        const ghostFrame = placeOn(ref.frames[i], ref.aspect, youBody, attempt.aspect);
        const youP = projector(yours[i], w, h), gP = projector(ghostFrame, w, h);
        drawGhost(ctx, gP, scale);
        drawYou(ctx, youP, scale);
        const worst = (["location", "handshape", "movement", "palm"] as Part[]).find((p) => attempt.ratings[p] === "again");
        if (worst) {
          const leftHand = attempt.result.hands[0] === "L";
          drawThreads(ctx, youP, gP, THREAD_POINTS[worst].map((k) => (leftHand ? k - 21 : k)), scale);
        }
      }
    },
    [ref, phase, attempt, reduce],
  );

  const live = status === "live";
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="text-2xl font-bold sm:text-3xl">{word && wordIdx >= 0 ? <>Practise <span className="capitalize">{word}</span></> : "Practise a sign"}</h1>
      <p className="mt-2 max-w-[62ch] text-muted">
        Watch a deaf signer&apos;s version drawn on your own body, copy it, and see which part to change: handshape,
        location, movement or palm.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <section aria-labelledby="pick-h" className="panel order-2 p-4 lg:order-1">
          <h2 id="pick-h" className="text-lg font-bold">Choose a word</h2>
          <label className="mt-3 block text-sm font-semibold text-muted" htmlFor="word-from">Words from</label>
          <select
            id="word-from"
            value={cohort?.code ?? ""}
            onChange={(e) => { setCategory("All"); go(null, e.target.value || null); }}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-control)] border border-edge bg-khadi px-3"
          >
            <option value="">All 262 ISL words</option>
            {cohorts.map((c) => (
              <option key={c.code} value={c.code}>{c.name} (cohort {c.code})</option>
            ))}
          </select>
          <label className="btn btn-quiet mt-2 w-full cursor-pointer text-sm">
            Open a cohort file from your trainer
            <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { void openCohort(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {code && !cohort && <p className="mt-2 text-sm text-madder">Cohort {code} is not on this device. Open the file your trainer sent.</p>}
          <label className="mt-3 block text-sm font-semibold text-muted" htmlFor="word-search">Search</label>
          <input
            id="word-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. thank you"
            className="mt-1 min-h-11 w-full rounded-[var(--radius-control)] border border-edge bg-khadi px-3"
          />
          {!cohort && <>
          <label className="mt-3 block text-sm font-semibold text-muted" htmlFor="word-cat">Topic</label>
          <select
            id="word-cat"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-[var(--radius-control)] border border-edge bg-khadi px-3"
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c.replaceAll("_", " ")}</option>
            ))}
          </select>
          </>}
          <ul className="mt-3 max-h-80 overflow-y-auto pr-1 lg:max-h-[28rem]" aria-label={`${list.length} words`}>
            {list.map((x) => (
              <li key={x.w}>
                <button
                  onClick={() => choose(x.w)}
                  aria-current={x.w === word ? "true" : undefined}
                  className={`min-h-10 w-full rounded-[var(--radius-control)] px-2 text-left capitalize ${x.w === word ? "bg-fg text-khadi" : "hover:bg-surface"}`}
                >
                  {x.w}
                </button>
              </li>
            ))}
            {pool && !list.length && <li className="p-2 text-muted">No word matches. Try another spelling.</li>}
          </ul>
          {cohort && (
            <div className="mt-4 border-t border-line pt-4">
              <h3 className="font-bold">Send your progress</h3>
              <p className="mt-1 text-sm text-muted">
                {/* reads `saved` so the count re-renders after each try */}
                <span className="num">{saved >= 0 && store.attempts(cohort.code).length}</span> tries saved on this device (ratings only, no video).
                Download the file and send it to {cohort.trainer}.
              </p>
              <label className="mt-2 block text-sm font-semibold text-muted" htmlFor="learner-name">Your name</label>
              <input id="learner-name" value={learner} onChange={(e) => setLearner(e.target.value)} maxLength={80} autoComplete="name"
                className="mt-1 min-h-11 w-full rounded-[var(--radius-control)] border border-edge bg-khadi px-3" />
              <button className="btn btn-quiet mt-2 w-full" onClick={exportProgress}>Download progress file</button>
            </div>
          )}
        </section>

        <div className="order-1 lg:order-2">
          <CameraStage source={source} onFrame={onFrame} onStatus={setStatus} overlay={overlay} caption={caption} showYou={phase !== "feedback"} dim={phase === "feedback"}>
            {phase === "countdown" && <Countdown onDone={afterCountdown} />}
            {!word && <p className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-control)] bg-fg/90 px-4 py-2 text-center text-lg text-khadi">Choose a word to see it signed here.</p>}
          </CameraStage>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button className="btn btn-you" onClick={tryIt} disabled={!ref || phase === "countdown" || phase === "recording" || (source?.kind === "camera" && !live)}>
              {source?.kind !== "camera" ? "Start camera" : attempt ? "Try again" : "Try it"}
            </button>
            {phase === "feedback" && (
              <button className="btn btn-quiet" onClick={() => { setPhase("watch"); watchStart.current = performance.now(); setCaption(`Watch "${word}" again.`); }}>
                Watch again
              </button>
            )}
            <span className="text-sm text-faint">Legend: <span className="font-semibold text-indigo">indigo dashed</span> = reference signer, <span className="font-semibold text-haldi-ink">turmeric solid</span> = you.</span>
          </div>
          {attempt && index && <PartMeters result={attempt.result} ratings={attempt.ratings} thresholds={index.thresholds} attempts={attempts} />}
          <p className="mt-4 text-sm text-faint">
            Feedback compares you with one deaf signer&apos;s version. Real signers vary, and regional ISL variants exist, so
            treat a &quot;Try again&quot; as a hint, not a verdict. A practice aid, not a certified teacher or interpreter.
          </p>
        </div>
      </div>
    </div>
  );
}
