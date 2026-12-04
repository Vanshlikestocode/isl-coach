"use client";

// The camera stage: your mirrored camera feed (or a recorded sample), landmarks found on every frame,
// and an overlay hook for the reference signer. Everything runs here; frames are never uploaded.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Raw } from "@/lib/features";
import { activeHands } from "@/lib/recorder";
import { loadHolistic, toRaw } from "@/lib/holistic";
import { drawYou, projector, type Project } from "@/lib/draw";
import type { HolisticLandmarker } from "@mediapipe/tasks-vision";

export type Source = { kind: "camera" } | { kind: "sample"; src: string; label: string };
export type StageStatus = "off" | "asking" | "loading" | "live" | "denied" | "nocamera" | "error";
export type FrameInfo = { raw: Raw; aspect: number; t: number; hands: number; dark: boolean; sample: boolean };
export type OverlayArgs = { ctx: CanvasRenderingContext2D; you: Project | null; raw: Raw | null; w: number; h: number; aspect: number; scale: number; now: number };

type Props = {
  source: Source | null;
  onFrame?: (f: FrameInfo) => void;
  /** Extra layers (the reference signer, correction threads), drawn every animation frame. */
  overlay?: (a: OverlayArgs) => void;
  onStatus?: (s: StageStatus) => void;
  showYou?: boolean;
  dim?: boolean;
  caption?: string;
  children?: React.ReactNode;
};

const IDLE_W = 1280, IDLE_H = 800;

export function CameraStage({ source, onFrame, overlay, onStatus, showYou = true, dim = false, caption, children }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<StageStatus>("off");
  const live = useRef<{ holistic: HolisticLandmarker | null; sample: boolean }>({ holistic: null, sample: false });
  const props = useRef({ onFrame, overlay, showYou });
  useEffect(() => {
    props.current = { onFrame, overlay, showYou };
  });

  const set = useCallback(
    (s: StageStatus) => {
      setStatus(s);
      onStatus?.(s);
    },
    [onStatus],
  );

  // Source: camera permission, sample video, tracker loading.
  useEffect(() => {
    const v = video.current;
    live.current.holistic = null;
    if (!v || !source) {
      set("off");
      return;
    }
    let stop = false;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        if (source.kind === "camera") {
          if (!navigator.mediaDevices?.getUserMedia) return set("nocamera");
          set("asking");
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
          if (stop) return stream.getTracks().forEach((t) => t.stop());
          v.srcObject = stream;
          v.loop = false;
        } else {
          v.srcObject = null;
          v.src = source.src;
          v.loop = true;
        }
        set("loading");
        const [holistic] = await Promise.all([loadHolistic(), v.play()]);
        if (stop) return;
        live.current = { holistic, sample: source.kind === "sample" };
        set("live");
      } catch (e) {
        if (stop) return;
        const name = (e as Error)?.name;
        set(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "nocamera" : "error");
      }
    })();
    return () => {
      stop = true;
      live.current.holistic = null;
      stream?.getTracks().forEach((t) => t.stop());
      v.pause();
      v.removeAttribute("src");
      v.srcObject = null;
      v.load();
    };
  }, [source, set]);

  // One draw loop for the life of the stage: track when live, always draw overlays.
  useEffect(() => {
    let raf = 0;
    let lastT = -1;
    let lastProbe = 0;
    let dark = false;
    const probe = document.createElement("canvas");
    probe.width = 32;
    probe.height = 18;
    const pctx = probe.getContext("2d", { willReadFrequently: true });
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = video.current, c = canvas.current;
      if (!v || !c) return;
      const now = performance.now();
      const { holistic, sample } = live.current;
      const tracking = holistic && v.readyState >= 2 && v.videoWidth > 0;
      const w = tracking ? v.videoWidth : IDLE_W, h = tracking ? v.videoHeight : IDLE_H;
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext("2d")!;
      ctx.clearRect(0, 0, w, h);
      const scale = w / Math.max(1, c.clientWidth); // line widths in CSS pixels, whatever size the stage is shown at
      let raw: Raw | null = null;
      let you: Project | null = null;
      if (tracking && now > lastT) {
        lastT = now;
        try {
          raw = toRaw(holistic.detectForVideo(v, now));
        } catch {
          raw = null;
        }
        if (raw) {
          you = projector(raw, w, h);
          if (pctx && now - lastProbe > 800) {
            lastProbe = now;
            pctx.drawImage(v, 0, 0, 32, 18);
            const d = pctx.getImageData(0, 0, 32, 18).data;
            let lum = 0;
            for (let i = 0; i < d.length; i += 4) lum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
            dark = lum / (d.length / 4) < 45;
          }
          if (props.current.showYou) drawYou(ctx, you, scale);
        }
      }
      props.current.overlay?.({ ctx, you, raw, w, h, aspect: w / h, scale, now });
      if (raw) {
        const hands = activeHands(raw, w / h);
        props.current.onFrame?.({ raw, aspect: w / h, t: sample ? v.currentTime * 1000 : now, hands, dark, sample });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const mirrored = source?.kind === "camera";
  const message: Record<StageStatus, string> = {
    off: "",
    asking: "Waiting for camera permission. Your browser will ask you.",
    loading: "Loading the hand and body tracker (about 30 MB, only the first time).",
    live: "",
    denied: "Camera permission was turned down. You can allow it in your browser's site settings, or watch a recorded sample.",
    nocamera: "No camera found on this device. Watch a recorded sample instead.",
    error: "Something stopped the camera or the tracker. Try again, or watch a recorded sample.",
  };
  const flip = mirrored ? { transform: "scaleX(-1)" } : undefined;

  return (
    <figure className="relative">
      <div className={`relative overflow-hidden rounded-[var(--radius-panel)] border border-line ${source ? "bg-stage" : "bg-surface"}`} style={{ aspectRatio: "16 / 10" }}>
      <video
        ref={video}
        playsInline
        muted
        aria-label={source?.kind === "sample" ? `Recorded sample: ${source.label}` : "Your camera"}
        className="absolute inset-0 h-full w-full object-contain"
        style={flip}
      />
      {dim && <div className="absolute inset-0 bg-stage/60" aria-hidden="true" />}
      <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-contain" style={flip} />
      {message[status] && (
        <p className="absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-lg text-khadi" role="status">
          {message[status]}
        </p>
      )}
      {children}
      </div>
      {caption ? (
        <figcaption aria-live="polite" className="mt-2 rounded-[var(--radius-control)] bg-fg px-3 py-2 text-base text-khadi sm:absolute sm:inset-x-3 sm:bottom-3 sm:mt-0 sm:bg-fg/90">
          {caption}
        </figcaption>
      ) : (
        <figcaption aria-live="polite" className="sr-only" />
      )}
    </figure>
  );
}
