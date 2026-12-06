# Sign it back

**Practise Indian Sign Language one part at a time. Copy a deaf signer's version drawn on your own body and see which
part to change: handshape, location, movement or palm.**

Workplace ISL workshops are short, and learners forget signs between sessions with no one to check them. Sign it back
is a practice coach for that gap. It covers 262 INCLUDE words, and a **trainer mode** lets a deaf trainer record the
cohort's own workplace signs as references, share them, and see which part each learner misses. A reverse dictionary
(sign at the camera, get the closest words) is still there at `/lookup`. Everything runs in the browser: the camera feed
never leaves the device. It is a practice aid, not an interpreter or a teacher.

Live: https://isl-coach.vercel.app (no sign-up; watch a recorded sample if you have no camera). Accuracy:
https://isl-coach.vercel.app/scorecard.

## Trainer mode (`/trainer`)

- The trainer names a cohort (it gets a 6-character code) and records each sign at the camera. Only landmarks are kept:
  32 frames of 75 points, about 19 KB per sign. No video is stored or sent.
- **v1 has no server.** A cohort code cannot be looked up online yet. The trainer downloads a cohort file and sends it to
  learners. Learners open it on `/practise`, practise its signs, and download a progress file (per-part ratings only) to
  send back. The trainer opens the progress files on `/trainer` and gets a table of "Try again" counts by learner, sign
  and part. Cohorts and attempts live in the browser's localStorage. Files are validated on open (`web/src/lib/cohort.ts`).
- Learners are scored against the trainer's single recording, using the same Matches and Close limits as the INCLUDE
  words. Those limits were measured on INCLUDE signers, not on trainer recordings.

## How accurate it is

Scorecard: `/scorecard` on the site, `reports/scorecard.json`. Top-1 and top-5 over all 262 words. INCLUDE publishes no
signer IDs, so each test is named for what it really measures:

| Test | Top-1 | Top-5 | Clips | What it measures |
|---|---|---|---|---|
| New person, Greetings only | 81.1% | 96.8% | 190 | 6 people told apart by clothing (checked by eye); each judged by a model that never saw them sign these 9 words |
| New signers (estimated) | 52.8% | 79.8% | 4,284 | 3-fold CV over 6 inferred signer groups; groups leak (53% of Greetings clips had their person in training) |
| Held-out recording sessions | 47.3% | 62.4% | 922 | Whole sessions unseen; the same person may appear in other sessions |
| Dataset's own split | 96.0% | 99.5% | 816 | Same signers in training and test (how papers usually report) |

The main finding: on this dataset, most of the published-style accuracy comes from recognising people the model has
already seen. Signer IDs had to be inferred, and checking the inference against video showed it is imperfect; on the
Greetings clips the leak changed accuracy little (80.0% estimated vs 81.1% clean), but that is 9 easy words, not proof
for all 262. Part-by-part feedback: location, movement and palm separate same-word from different-word attempts well
(AUC 0.82, 0.86, 0.80); handshape only weakly (0.66). In poor light (the same 190 Greetings clips, darkened, landmarks re-found with the site's tracker): normal 76.8% / 96.3%,
dim 64.2% / 91.1%, dark 17.4% / 36.3% top-1 / top-5; hands are found in 96%, 92% and 55% of frames. The confusion list
is on the scorecard.

## How it works

`engine/islcoach/` (Python, numpy, torch):

| Module | What it does |
|---|---|
| `data.py` | Loads AI4Bharat's OpenHands INCLUDE pose files through a pickle allow-list (only three numpy globals) |
| `features.py` | 148 numbers per frame from MediaPipe Holistic: upper body relative to the shoulders, each hand's position and shape |
| `model.py` | SignNet: a 3-layer temporal CNN over 32 frames, 0.6 M weights, exported as raw float32 for a hand-written browser port |
| `train.py` | Augmentation (dominant-hand swap, tilt, zoom, jitter, lost-hand frames) and features batched in torch on the GPU |
| `signers.py` | Recovers recording sessions from camera file numbers, then groups them into likely signers by face and shoulder proportions |
| `people.py` | Tells the people in the Greetings videos apart by clothing colour (checked by eye), for one clean new-person test |
| `compare.py` | Part-by-part comparison with a reference signer after dynamic time warping: finger bend angles, wrist position, path, palm normal |
| `evaluate.py` | The three tests, calibration, confusions, and a check that each part's distance separates same-word from different-word pairs |
| `video.py` | Landmarks from video with the same MediaPipe model the site runs, at normal, dim and dark light |

`web/` (Next.js 16, Tailwind 4, Apache ECharts): `src/lib/features.ts`, `model.ts` and `compare.ts` are browser ports
checked number for number against Python by parity tests. MediaPipe's model and wasm are served from the site itself.

## Run it

```bash
python3.14 -m venv .venv && .venv/bin/pip install numpy torch mediapipe opencv-python-headless scikit-learn pytest ruff playwright
.venv/bin/python -I -c "import sys; sys.path.insert(0,'engine'); from pathlib import Path; from islcoach.data import build_cache; build_cache(Path('data/openhands/x/Pose_Signs'), Path('data/splits'), Path('data/cache/include.npz'))"
.venv/bin/python -I -c "import sys; sys.path.insert(0,'engine'); from islcoach.evaluate import run; run(60)"
.venv/bin/python -I -c "import sys; sys.path.insert(0,'engine'); from pathlib import Path; from islcoach.people import main; main(Path('data/videos/g'))"
.venv/bin/python -I -c "import sys; sys.path.insert(0,'engine'); from islcoach.evaluate import run; run(60)"  # again, adds the Greetings people test
.venv/bin/python -I engine/scripts/light_test.py data/videos/g
.venv/bin/python -I engine/scripts/export_web.py
cd web && npm install && npm run dev
```

Deploys: every push to `main` builds `web/` on Vercel (project root directory `web`).

Checks: `pytest`, `ruff check engine tests`, `cd web && npm test && npx tsc --noEmit && npm run lint && npm run build`,
and `tests/e2e/journey.py` against `next start -p 3601` with a held-out signer video as the fake webcam.

## Data and credit

- INCLUDE: Sridhar, Ganesan, Kumar and Khapra, "INCLUDE: A Large Scale Dataset for Indian Sign Language Recognition",
  ACM Multimedia 2020. Videos by deaf students of St. Louis School for the Deaf, Adyar, Chennai. CC BY 4.0
  (zenodo.org/records/4010759).
- OpenHands pose files: AI4Bharat, CC BY 4.0 (zenodo.org/records/6674324).
- MediaPipe Holistic Landmarker: Google, Apache 2.0.

The dataset itself is not in this repository. The reference clips the site serves are landmark coordinates only. The
three recorded samples in `web/public/sample/` are INCLUDE Greetings clips (CC BY 4.0), re-encoded to 640x360 without
sound; their recording sessions were left out of the site's model. `web/public/mediapipe/holistic_landmarker.task` is
Google's model file, redistributed under Apache 2.0.

## Limits

All signers come from one school in Chennai, filmed indoors on one camera; regional variants exist. 262 isolated words,
no sentences, fingerspelling or facial grammar. No left-handed signers or phone recordings in the test. Not yet reviewed or endorsed by any deaf-led organisation
or ISL teacher.

## Licence

Code: MIT. Model weights and reference landmarks derive from CC BY 4.0 data; credit as above.
