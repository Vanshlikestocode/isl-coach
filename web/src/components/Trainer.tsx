"use client";

import Link from "next/link";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { useReducedMotion } from "motion/react";
import { CameraStage, type FrameInfo, type OverlayArgs, type Source, type StageStatus } from "./CameraStage";
import { Countdown } from "./Countdown";
import { DEFAULT_BODY, lerpFrame, placeOn, shoulders, type Reference } from "@/lib/ghost";
import { drawGhost, projector } from "@/lib/draw";
import { trimResample, type Raw } from "@/lib/features";
import { Recorder } from "@/lib/recorder";
import { PART_LABEL } from "@/lib/coach";
import { PARTS } from "@/lib/compare";
import {
  FRAMES, cohortsStore, decodeSign, download, encodeFrames, misses, newCode, parseCohort, parseProgress, slug, store,
  type Cohort, type Progress,
} from "@/lib/cohort";

type Phase = "idle" | "countdown" | "recording" | "review";
const field = "mt-1 min-h-11 w-full rounded-[var(--radius-control)] border border-edge bg-khadi px-3";

export function Trainer() {
  const cohorts = useSyncExternalStore(cohortsStore.subscribe, cohortsStore.get, cohortsStore.server);
  const [picked, setPicked] = useState<string | null>(null);
  const cohort = cohorts.find((c) => c.code === picked) ?? cohorts[0] ?? null;
  const [name, setName] = useState("");
  const [trainer, setTrainer] = useState("");
  const [label, setLabel] = useState("");
  const [source, setSource] = useState<Source | null>(null);
  const [status, setStatus] = useState<StageStatus>("off");
  const [phase, setPhase] = useState<Phase>("idle");
  const [take, setTake] = useState<Reference | null>(null);
  const [playing, setPlaying] = useState<{ word: string; ref: Reference; t0: number } | null>(null);
  const [caption, setCaption] = useState("");
  const [note, setNote] = useState("");
  const [progress, setProgress] = useState<Progress[]>([]);
  const rec = useRef<Recorder | null>(null);
  const lastRaw = useRef<{ raw: Raw; aspect: number } | null>(null);
  const takeT0 = useRef(0);
  const reduce = useReducedMotion();

  const save = (c: Cohort) => {
    if (!store.saveCohort(c)) {
      setNote("This browser would not save it (private mode or storage full). Download the cohort file to keep it.");
      return false;
    }
    return true;
  };

  const create = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !trainer.trim()) return setNote("Give the cohort a name and your name.");
    const c: Cohort = { kind: "isl-coach-cohort", v: 1, code: newCode(), name: name.trim().slice(0, 80), trainer: trainer.trim().slice(0, 80), created: new Date().toISOString(), signs: [] };
    if (save(c)) {
      setPicked(c.code);
      setName("");
      setNote(`Created "${c.name}", cohort code ${c.code}. Now record its signs.`);
    }
  };

  const openFile = async (file: File | undefined, kind: "cohort" | "progress") => {
    if (!file) return;
    try {
      const json = JSON.parse(await file.text());
      if (kind === "cohort") {
        const c = parseCohort(json);
        if (save(c)) {
          setPicked(c.code);
          setNote(`Opened "${c.name}" (${c.signs.length} signs).`);
        }
      } else {
        const p = parseProgress(json);
        if (!cohort || p.code !== cohort.code) throw new Error(`That progress file is for cohort ${p.code}, not ${cohort?.code ?? "this one"}.`);
        setProgress((all) => [...all.filter((x) => x.learner !== p.learner), p]);
        setNote(`Added ${p.learner}: ${p.attempts.length} tries.`);
      }
    } catch (e) {
      setNote(e instanceof SyntaxError ? "That file is not a Sign it back file." : (e as Error).message);
    }
  };

  const onFrame = useCallback((f: FrameInfo) => {
    lastRaw.current = { raw: f.raw, aspect: f.aspect };
    const r = rec.current;
    if (!r || r.push(f.raw, f.aspect, f.hands, f.t) !== "done") return;
    rec.current = null;
    if (r.reason === "ok") {
      setTake({ frames: trimResample(r.frames, FRAMES), aspect: r.aspect });
      takeT0.current = performance.now();
      setPhase("review");
      setCaption("Check the indigo replay of your sign. Keep it, or record it again.");
    } else {
      setPhase("idle");
      setCaption(r.reason === "no-hands" ? "I didn't see your hands. Sit back so your hands and shoulders are in view." : "That was very short. Sign the whole word, then lower your hands.");
    }
  }, []);

  const record = () => {
    if (source?.kind !== "camera") {
      setSource({ kind: "camera" });
      setCaption("Starting your camera. Press Record once you can see yourself.");
      return;
    }
    if (!label.trim()) return setCaption("Type the word or phrase first.");
    setTake(null);
    setPlaying(null);
    setPhase("countdown");
    setCaption("Get ready. Sign after the count, then lower your hands.");
  };

  const afterCountdown = useCallback(() => {
    rec.current = new Recorder();
    setPhase("recording");
    setCaption("Sign now. Lower your hands when you finish.");
  }, []);

  const keep = () => {
    if (!cohort || !take) return;
    const word = label.trim().slice(0, 60);
    const signs = [...cohort.signs.filter((s) => s.word.toLowerCase() !== word.toLowerCase()), { word, aspect: take.aspect, frames: encodeFrames(take.frames) }];
    if (save({ ...cohort, signs })) {
      setTake(null);
      setLabel("");
      setPhase("idle");
      setCaption(`Saved "${word}". ${signs.length} signs in this cohort.`);
    }
  };

  const overlay = useCallback(
    ({ ctx, w, h, aspect, scale, now }: OverlayArgs) => {
      const play = phase === "review" && take ? { ref: take, t0: takeT0.current } : playing;
      if (!play) return;
      const n = play.ref.frames.length;
      const pos = (((now - play.t0) / 2600) * n) % n;
      const g = lerpFrame(play.ref.frames[Math.floor(pos)], play.ref.frames[(Math.floor(pos) + 1) % n], reduce ? 0 : pos % 1);
      const body = (lastRaw.current && shoulders(lastRaw.current.raw, lastRaw.current.aspect)) || DEFAULT_BODY(aspect);
      drawGhost(ctx, projector(placeOn(g, play.ref.aspect, body, aspect), w, h), scale);
    },
    [phase, take, playing, reduce],
  );

  const rows = misses(progress);
  const live = status === "live";
  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <h1 className="text-2xl font-bold sm:text-3xl">Trainer mode</h1>
      <p className="mt-2 max-w-[65ch] text-muted">
        Record your cohort&apos;s own workplace signs as references, share them with learners, and see which part each
        learner misses. Only body and hand points are kept (75 per frame), never video, and they stay in this browser
        until you download them.
      </p>
      <p className="mt-3 max-w-[65ch] rounded-[var(--radius-control)] bg-surface p-3 text-sm">
        <strong>How sharing works in this version:</strong> there is no server, so a cohort code cannot be looked up
        online yet. Download the cohort file and send it to learners (email, WhatsApp or a shared drive). They open it on
        the Practise page and send you back a progress file. The code inside both files ties them together.
      </p>
      {note && <p role="status" className="mt-3 font-semibold">{note}</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section aria-labelledby="cohort-h" className="panel p-4">
          <h2 id="cohort-h" className="text-lg font-bold">Cohort</h2>
          {cohorts.length > 0 && (
            <>
              <label className="mt-3 block text-sm font-semibold text-muted" htmlFor="cohort-pick">Working on</label>
              <select id="cohort-pick" value={cohort?.code ?? ""} onChange={(e) => setPicked(e.target.value)} className={field}>
                {cohorts.map((c) => (
                  <option key={c.code} value={c.code}>{c.name} ({c.code})</option>
                ))}
              </select>
            </>
          )}
          {cohort && (
            <div className="mt-3">
              <p className="text-sm text-muted">
                Code <span className="num font-semibold text-fg">{cohort.code}</span> · trainer {cohort.trainer} · {cohort.signs.length} signs
              </p>
              <ul className="mt-2 max-h-72 divide-y divide-line overflow-y-auto" aria-label="Signs in this cohort">
                {cohort.signs.map((s) => (
                  <li key={s.word} className="flex flex-wrap items-center gap-x-3 py-1.5">
                    <span className="mr-auto font-semibold">{s.word}</span>
                    <button className="min-h-9 text-sm font-semibold text-indigo underline underline-offset-2" onClick={() => { setTake(null); setPhase("idle"); setPlaying({ word: s.word, ref: decodeSign(s), t0: performance.now() }); setCaption(`Replaying "${s.word}".`); }}>
                      Play<span className="sr-only"> {s.word}</span>
                    </button>
                    <Link className="inline-flex min-h-9 items-center text-sm font-semibold text-indigo underline underline-offset-2" href={`/practise?cohort=${cohort.code}&word=${encodeURIComponent(s.word.toLowerCase())}`}>
                      Try<span className="sr-only">&nbsp;{s.word}</span>
                    </Link>
                    <button className="min-h-9 text-sm text-madder underline underline-offset-2" onClick={() => save({ ...cohort, signs: cohort.signs.filter((x) => x.word !== s.word) })}>
                      Remove<span className="sr-only"> {s.word}</span>
                    </button>
                  </li>
                ))}
                {!cohort.signs.length && <li className="py-2 text-muted">No signs yet. Record the first one.</li>}
              </ul>
              <button className="btn btn-primary mt-3 w-full" disabled={!cohort.signs.length} onClick={() => download(`${slug(cohort.name)}-cohort-${cohort.code}.json`, cohort)}>
                Download cohort file for learners
              </button>
              <button className="mt-2 min-h-9 text-sm text-madder underline underline-offset-2" onClick={() => { if (confirm(`Remove "${cohort.name}" from this browser? Download its file first if you need it.`)) { store.removeCohort(cohort.code); setPicked(null); setProgress([]); } }}>
                Remove this cohort from this browser
              </button>
            </div>
          )}
          <form onSubmit={create} className="mt-4 border-t border-line pt-4">
            <h3 className="font-bold">New cohort</h3>
            <label className="mt-2 block text-sm font-semibold text-muted" htmlFor="c-name">Cohort name</label>
            <input id="c-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Warehouse team, March" className={field} />
            <label className="mt-2 block text-sm font-semibold text-muted" htmlFor="c-trainer">Your name</label>
            <input id="c-trainer" value={trainer} onChange={(e) => setTrainer(e.target.value)} maxLength={80} autoComplete="name" className={field} />
            <button className="btn btn-quiet mt-3 w-full">Create cohort</button>
          </form>
          <label className="btn btn-quiet mt-2 w-full cursor-pointer text-sm">
            Open a cohort file
            <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => { void openFile(e.target.files?.[0], "cohort"); e.target.value = ""; }} />
          </label>
        </section>

        <div>
          <label className="block text-sm font-semibold text-muted" htmlFor="sign-label">Word or phrase to record</label>
          <input id="sign-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="e.g. Safety helmet" disabled={!cohort} className={`${field} max-w-md`} />
          <div className="mt-3">
            <CameraStage source={source} onFrame={onFrame} onStatus={setStatus} overlay={overlay} caption={caption} showYou={phase !== "review"}>
              {phase === "countdown" && <Countdown onDone={afterCountdown} />}
              {!cohort && <p className="absolute left-1/2 top-1/2 w-[80%] -translate-x-1/2 -translate-y-1/2 rounded-[var(--radius-control)] bg-fg/90 px-4 py-2 text-center text-lg text-khadi">Create or open a cohort to record its signs.</p>}
            </CameraStage>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {phase === "review" ? (
              <>
                <button className="btn btn-primary" onClick={keep}>Keep &ldquo;{label.trim()}&rdquo;</button>
                <button className="btn btn-quiet" onClick={record}>Record again</button>
              </>
            ) : (
              <button className="btn btn-you" onClick={record} disabled={!cohort || phase !== "idle" || (source?.kind === "camera" && !live)}>
                {source?.kind !== "camera" ? "Start camera" : "Record sign"}
              </button>
            )}
          </div>
          <p className="mt-3 max-w-[65ch] text-sm text-faint">
            Sign it the way you want learners to sign it, facing the camera with your shoulders in view. Learners are scored
            against this one recording, using the same Matches and Close limits as the built-in words.
          </p>
        </div>
      </div>

      {cohort && (
        <section aria-labelledby="miss-h" className="mt-10">
          <h2 id="miss-h" className="text-xl font-bold">Where learners miss</h2>
          <p className="mt-2 max-w-[65ch] text-muted">
            Open the progress files learners sent you. Each cell counts the tries where that part was rated &quot;Try
            again&quot;. Files are read here and not stored.
          </p>
          <label className="btn btn-quiet mt-3 cursor-pointer">
            Open progress files
            <input type="file" multiple accept=".json,application/json" className="sr-only" onChange={(e) => { for (const f of e.target.files ?? []) void openFile(f, "progress"); e.target.value = ""; }} />
          </label>
          {rows.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[36rem] border-collapse text-left">
                <caption className="sr-only">Tries rated Try again, by learner, sign and part</caption>
                <thead>
                  <tr className="border-b border-edge text-sm text-muted">
                    <th scope="col" className="py-2 pr-4 font-semibold">Learner</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Sign</th>
                    <th scope="col" className="py-2 pr-4 font-semibold">Tries</th>
                    {PARTS.map((p) => <th key={p} scope="col" className="py-2 pr-4 font-semibold">{PART_LABEL[p]}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const worst = Math.max(...PARTS.map((p) => r.again[p]));
                    return (
                      <tr key={`${r.learner}-${r.word}`} className="border-b border-line">
                        <th scope="row" className="py-2 pr-4 font-semibold">{r.learner}</th>
                        <td className="py-2 pr-4 capitalize">{r.word}</td>
                        <td className="num py-2 pr-4">{r.attempts}</td>
                        {PARTS.map((p) => (
                          <td key={p} className={`num py-2 pr-4 ${worst > 0 && r.again[p] === worst ? "font-bold text-madder" : ""}`}>{r.again[p]}</td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
