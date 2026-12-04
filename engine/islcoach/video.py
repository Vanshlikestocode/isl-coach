"""Landmarks from video with the same MediaPipe Holistic model the site runs (1.2.3, holistic_landmarker.task).

Used for the poor-light test and the e2e camera clip. Light is lowered on the real frames: brightness is scaled
down and sensor noise added, as a webcam does when it raises gain in a dim room.
"""
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks.python import BaseOptions, vision

MODEL = Path(__file__).resolve().parents[2] / "web/public/mediapipe/holistic_landmarker.task"
LIGHT = {"normal": (1.0, 0.0), "dim": (0.35, 4.0), "dark": (0.15, 8.0)}  # brightness factor, noise sigma (0-255)


def _points(lms, n):
    if not lms:
        return np.zeros((n, 3), np.float32)
    lms = lms[0] if isinstance(lms[0], list) else lms
    return np.array([[p.x, p.y, p.z] for p in lms], np.float32)


def landmarks(path: Path, light: str = "normal", seed: int = 0) -> tuple[np.ndarray, float]:
    """(frames, 75, 3) raw landmarks in the site's layout, and the video's aspect ratio."""
    gain, sigma = LIGHT[light]
    rng = np.random.default_rng(seed)
    opts = vision.HolisticLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(MODEL)), running_mode=vision.RunningMode.VIDEO)
    cap = cv2.VideoCapture(str(path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    out, aspect = [], 16 / 9
    with vision.HolisticLandmarker.create_from_options(opts) as det:
        i = 0
        while True:
            okf, bgr = cap.read()
            if not okf:
                break
            aspect = bgr.shape[1] / bgr.shape[0]
            if light != "normal":
                f = bgr.astype(np.float32) * gain + rng.normal(0, sigma, bgr.shape)
                bgr = np.clip(f, 0, 255).astype(np.uint8)
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            r = det.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(i * 1000 / fps))
            parts = [_points(r.pose_landmarks, 33), _points(r.left_hand_landmarks, 21), _points(r.right_hand_landmarks, 21)]
            out.append(np.concatenate(parts))
            i += 1
    cap.release()
    return np.stack(out), aspect
