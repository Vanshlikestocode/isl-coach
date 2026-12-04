// MediaPipe Holistic in the browser. The model and wasm are served from this site (public/mediapipe),
// so no camera frame and no request leaves the device.
import type { HolisticLandmarker, HolisticLandmarkerResult, NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { Raw } from "./features.ts";

let loading: Promise<HolisticLandmarker> | null = null;

export function loadHolistic(): Promise<HolisticLandmarker> {
  loading ??= (async () => {
    const { FilesetResolver, HolisticLandmarker } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks("/mediapipe/wasm");
    const make = (delegate: "GPU" | "CPU") =>
      HolisticLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/mediapipe/holistic_landmarker.task", delegate },
        runningMode: "VIDEO",
      });
    try {
      return await make("GPU");
    } catch {
      return await make("CPU");
    }
  })();
  loading.catch(() => (loading = null)); // allow a retry after a failed load
  return loading;
}

function put(out: Raw, start: number, pts: NormalizedLandmark[] | undefined) {
  if (!pts) return;
  pts.forEach((p, i) => {
    out[(start + i) * 3] = p.x;
    out[(start + i) * 3 + 1] = p.y;
    out[(start + i) * 3 + 2] = p.z;
  });
}

/** One Holistic result -> the raw 75-point frame used everywhere else (zeros where nothing was found). */
export function toRaw(r: HolisticLandmarkerResult): Raw {
  const out = new Float32Array(75 * 3);
  put(out, 0, r.poseLandmarks[0]);
  put(out, 33, r.leftHandLandmarks[0]);
  put(out, 54, r.rightHandLandmarks[0]);
  return out;
}
