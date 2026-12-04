"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CameraStage, type FrameInfo, type OverlayArgs, type Source, type StageStatus } from "./CameraStage";
import { Countdown } from "./Countdown";
import { SAMPLES } from "@/lib/samples";
import { signFeatures } from "@/lib/features";
import { predict, topK } from "@/lib/model";
import { Recorder } from "@/lib/recorder";
import { getIndex, getModel, type Index } from "@/lib/coachData";
import { DEFAULT_BODY, lerpFrame, loadReference, placeOn, shoulders, type Reference } from "@/lib/ghost";
import { drawGhost, projector } from "@/lib/draw";
import type { Raw } from "@/lib/features";

const DEMO_WORD = "thank you";

type Guess = { i: number; word: string; p: number };
type Phase = "idle" | "countdown" | "recording" | "thinking";

export function LookUp() {
  const [source, setSource] = useState<Source | null>(null);
  const [status, setStatus] = useState<StageStatus>("off");
  const [phase, setPhase] = useState<Phase>("idle");
  const [guesses, setGuesses] = useState<Guess[] | null>(null);
  const [caption, setCaption] = useState("");
  const [stats, setStats] = useState({ points: 0, fps: 0, frames: 0, ms: 0 });
  const [index, setIndex] = useState<Index | null>(null);
  const [showing, setShowing] = useState<{ word: string; ref: Reference; t0: number } | null>(null);
  const [demo, setDemo] = useState<Reference | null>(null);
  const rec = useRef<Recorder | null>(null);
  const sampleBuf = useRef<{ frames: Raw[]; aspect: number; lastT: number; startT: number }>({ frames: [], aspect: 16 / 9, lastT: -1, startT: -1 });
  const lastRaw = useRef<{ raw: Raw; aspect: number } | null>(null);
  const fpsRef = useRef({ n: 0, t: 0 });
  const reduce = useReducedMotion();

  useEffect(() => {
    getIndex()
      .then((idx) => {
        setIndex(idx);
        const i = idx.words.indexOf(DEMO_WORD);
        if (i >= 0) loadReference(i).then(setDemo).catch(() => {});
      })
      .catch(() => setCaption("The word list did not load. Check your connection and reload."));
  }, []);

  const classify = useCallback(async (frames: Raw[], aspect: number) => {
    setPhase("thinking");
    try {
      const [m, idx] = await Promise.all([getModel(), getIndex()]);
      const t = performance.now();
      const probs = predict(m, signFeatures(frames, aspect));
      const ms = performance.now() - t;
      const top = topK(probs, idx.words, 5);
      setGuesses(top);
      setStats((s) => ({ ...s, ms, frames: frames.length }));
      setCaption(`Best guess: ${top[0].word} (${Math.round(top[0].p * 100)}%). Four more below.`);
    } catch {
      setCaption("The recognition model did not load. Check your connection and try again.");
    }
    setPhase("idle");
  }, []);

  const onFrame = useCallback(
    (f: FrameInfo) => {
      lastRaw.current = { raw: f.raw, aspect: f.aspect };
      const fp = fpsRef.current;
      fp.n++;
      const now = performance.now();
      if (now - fp.t > 1000) {
        let points = 0;
        for (let i = 0; i < 75; i++) if (f.raw[i * 3] !== 0 || f.raw[i * 3 + 1] !== 0) points++;
        const fps = Math.round((fp.n * 1000) / (now - fp.t)); // read before the counters reset below
        setStats((s) => ({ ...s, points, fps }));
        fp.n = 0;
        fp.t = now;
        if (f.dark && phase === "idle" && !f.sample) setCaption("It's quite dark. Turn on a light or face a window so your hands are easy to see.");
      }
      if (f.sample) {
        // A recorded sample loops: each pass through the clip is one sign.
        const b = sampleBuf.current;
        if (f.t < b.lastT) {
          // Only a whole pass counts: the first one usually starts mid-clip, while the tracker was loading.
          // 6 = the recorder's minimum, so slow devices still get guesses.
          if (b.startT < 500 && b.frames.length >= 6) void classify(b.frames, f.aspect);
          b.frames = [];
        }
        if (!b.frames.length) b.startT = f.t;
        b.lastT = f.t;
        b.aspect = f.aspect;
        b.frames.push(f.raw);
        return;
      }
      const r = rec.current;
      if (!r) return;
      const st = r.push(f.raw, f.aspect, f.hands, f.t);
      if (st === "recording" && phase !== "recording") {
        setPhase("recording");
        setCaption("Signing… lower your hands when you finish.");
      }
      if (st === "done") {
        rec.current = null;
        if (r.reason === "ok") void classify(r.frames, r.aspect);
        else {
          setPhase("idle");
          setCaption(r.reason === "no-hands" ? "I didn't see your hands. Sit back so your hands and shoulders are in view, then try again." : "That was very short. Sign the whole word, then lower your hands.");
        }
      }
    },
    [classify, phase],
  );

  const startSigning = useCallback(() => {
    if (status !== "live" || source?.kind !== "camera" || phase !== "idle") return;
    setShowing(null);
    setPhase("countdown");
    setCaption("Get ready. Start signing after the count.");
  }, [status, source, phase]);

  const afterCountdown = useCallback(() => {
    rec.current = new Recorder();
    setPhase("recording");
    setCaption("Sign now. Lower your hands when you finish.");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "A" || tag === "SELECT") return;
      e.preventDefault();
      startSigning();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startSigning]);

  const showMe = useCallback(async (g: Guess) => {
    try {
      const ref = await loadReference(g.i);
      setShowing({ word: g.word, ref, t0: performance.now() });
      setCaption(`The indigo outline shows how a deaf signer from the dataset signs "${g.word}".`);
    } catch {
      setCaption("That reference did not load. Try again.");
    }
  }, []);

  const overlay = useCallback(
    ({ ctx, w, h, aspect, scale, now }: OverlayArgs) => {
      // Before any camera or sample, the stage loops a real reference sign so the first view is the product.
      const play = showing ?? (!source && demo ? { ref: demo, t0: 0 } : null);
      if (!play) return;
      const { ref, t0 } = play;
      const n = ref.frames.length;
      const pos = (((now - t0) / 2400) * n) % n; // one pass in 2.4 s
      const a = ref.frames[Math.floor(pos)], b = ref.frames[(Math.floor(pos) + 1) % n];
      const g = lerpFrame(a, b, reduce ? 0 : pos % 1);
      const body = (lastRaw.current && shoulders(lastRaw.current.raw, lastRaw.current.aspect)) || DEFAULT_BODY(aspect);
      drawGhost(ctx, projector(placeOn(g, ref.aspect, body, aspect), w, h), scale);
    },
    [showing, source, demo, reduce],
  );

  const live = status === "live";
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="text-2xl font-bold sm:text-3xl">Saw a sign you don&apos;t know? Sign it back.</h1>
      <p className="mt-2 max-w-[62ch] text-muted">
        Make the sign at your camera and see the closest of 262 Indian Sign Language words. Your camera stays on this
        device: nothing is recorded or uploaded.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <CameraStage
            source={source}
            onFrame={onFrame}
            onStatus={setStatus}
            overlay={overlay}
            caption={caption || (!source && demo ? `This is "${DEMO_WORD}" in ISL, traced from a deaf signer. Start your camera and sign a word you saw.` : "")}
          >
            {phase === "countdown" && <Countdown onDone={afterCountdown} />}
            {phase === "recording" && (
              <span className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full bg-madder px-3 py-1 text-sm font-semibold text-khadi">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-khadi" /> Capturing landmarks
              </span>
            )}
          </CameraStage>
          <div className="mt-4 flex flex-wrap gap-3">
            {source?.kind !== "camera" ? (
              <button className="btn btn-primary" onClick={() => { setSource({ kind: "camera" }); setGuesses(null); setCaption(""); }}>
                Start camera
              </button>
            ) : (
              <button className="btn btn-you" onClick={startSigning} disabled={!live || phase !== "idle"} aria-keyshortcuts="Space">
                {phase === "idle" ? "Sign a word" : phase === "thinking" ? "Finding the word…" : "Signing…"}
                <kbd className="num rounded border border-haldi-ink px-1.5 text-xs">Space</kbd>
              </button>
            )}
            {SAMPLES.map((s) => (
              <button
                key={s.src}
                className="btn btn-quiet"
                onClick={() => {
                  setSource({ kind: "sample", src: s.src, label: s.label });
                  sampleBuf.current = { frames: [], aspect: 16 / 9, lastT: -1, startT: -1 };
                  setGuesses(null);
                  setShowing(null);
                  setCaption(`Playing a recorded signer (${s.label}), kept out of the model's training. Guesses appear after each pass.`);
                }}
              >
                Watch a sample: {s.label}
              </button>
            ))}
          </div>
          <p className="mt-3 text-sm text-faint">
            A practice aid, not an interpreter. It knows 262 words from one dataset and makes mistakes, more often in poor
            light. <Link className="underline underline-offset-2 hover:text-fg" href="/scorecard">See how accurate it is</Link>.
          </p>
        </div>

        <section aria-labelledby="guesses-h" className="panel p-5">
          <h2 id="guesses-h" className="text-lg font-bold">Closest words</h2>
          {!guesses ? (
            <p className="mt-3 text-muted">
              {source?.kind === "camera"
                ? "Press Sign a word (or Space), wait for the count, make the sign, then lower your hands."
                : "Start your camera, or watch a sample to see how it works."}
            </p>
          ) : (
            <ol className="mt-4 space-y-3">
              {guesses.map((g, k) => (
                <motion.li key={g.word} layout={!reduce} transition={{ duration: 0.18, ease: [0.2, 0.7, 0.2, 1] }}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className={k === 0 ? "text-2xl font-bold capitalize" : "text-lg capitalize"}>{g.word}</span>
                    <span className="num text-sm text-muted">{Math.round(g.p * 100)}%</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-surface" aria-hidden="true">
                    <div className="h-2 rounded-full bg-indigo transition-[width] duration-200" style={{ width: `${Math.max(2, g.p * 100)}%` }} />
                  </div>
                  <div className="mt-1.5 flex gap-4 text-sm">
                    <button className="min-h-9 font-semibold text-indigo underline underline-offset-2" onClick={() => showMe(g)}>
                      Show me <span className="sr-only">{g.word}</span>
                    </button>
                    <Link className="inline-flex min-h-9 items-center font-semibold text-indigo underline underline-offset-2" href={`/practise?word=${encodeURIComponent(g.word)}`}>
                      Practise <span className="sr-only">&nbsp;{g.word}</span>
                    </Link>
                  </div>
                </motion.li>
              ))}
            </ol>
          )}
          {showing && (
            <p className="mt-4 rounded-[var(--radius-control)] bg-surface p-3 text-sm">
              Showing <strong className="capitalize">{showing.word}</strong> on your body.{" "}
              <button className="font-semibold text-indigo underline underline-offset-2" onClick={() => setShowing(null)}>
                Hide
              </button>
            </p>
          )}
        </section>
      </div>

      <section aria-labelledby="how-h" className="mt-10">
        <h2 id="how-h" className="text-xl font-bold">What it is doing right now</h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Step n="Find the body" value={live ? `${stats.points} of 75 points` : "waiting"} note={live ? `${stats.fps} frames a second, on this device` : "33 body points and 21 per hand, from MediaPipe"} />
          <Step n="Cut out the sign" value={stats.frames ? `${stats.frames} frames` : "none yet"} note="From when a hand appears until your hands drop, squeezed to 32 steps" />
          <Step n="Read the movement" value={stats.ms ? `${stats.ms.toFixed(0)} ms` : "ready"} note="A small network that reads the 32 steps (0.6 million numbers, 2.4 MB)" />
          <Step n="Rank the words" value={guesses ? guesses[0].word : index ? `${index.words.length} words` : "…"} note="The five closest words, with how sure it is" />
        </ol>
      </section>
    </div>
  );
}

function Step({ n, value, note }: { n: string; value: string; note: string }) {
  return (
    <li className="panel p-4">
      <p className="text-sm font-semibold text-muted">{n}</p>
      <p className="num mt-1 text-xl capitalize">{value}</p>
      <p className="mt-1 text-sm text-faint">{note}</p>
    </li>
  );
}
