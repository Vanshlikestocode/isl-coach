# Sign it back: design

Written before any UI code (Gate 1 of the design rulebook). Assumptions are marked (A).

## Brief (10 questions)

1. **What is the product?** "I saw a sign and don't know what it means: let me sign it at my camera and
   find the word. Then let me practise it and tell me which part I got wrong." A reverse ISL dictionary
   and a practice coach, running entirely in the browser.
2. **Who uses it?** Hearing parents of deaf children (beginners, often anxious, mostly on a phone propped
   on a table, short sessions in the evening), school teachers (laptop, a few words before class), and
   adult ISL learners (repeat practice, several times a week). Many are not technical; some have low
   vision; deaf users may share it, so nothing depends on sound.
3. **What industry is it?** Language learning and accessibility in India. People trust the ISLRTC
   dictionary's plain signer-on-a-wall framing, school charts with labelled drawings, and patient
   teachers. They distrust apps that grade them like an exam or look like a surveillance dashboard.
4. **Visual personality.** Warm, patient, clear. It must NOT feel clinical, like a test, or like a
   face-tracking / surveillance tool.
5. **Colour system.** From Indian cloth and dye: khadi paper base, indigo ink for the reference signer
   and for text, haldi (turmeric) for "you, now". Feedback colours are dyes too: leaf for "matches",
   haldi for "close", madder for "try again". Full roles in Tokens. Distinct from every other project
   (Stintcast floodlit yellow-black, Appealwise espresso, Wearline navy/orange, Leafcheck forest/ochre,
   Flowgraph plum/coral, Tracewise teal-ink).
6. **Typography.** Atkinson Hyperlegible Next for everything, Atkinson Hyperlegible Mono for numbers
   and landmark data. It was designed by the Braille Institute for low-vision readers: letterforms that
   cannot be confused (Il1, O0). One family, distinct roles by size and weight, scale 1.25, body 17 px.
   The recognised word is set very large and light, like a word on a flash card.
7. **References** (from the subject's world).
   - ISLRTC ISL dictionary videos: one signer, plain wall, centred, the English word underneath. Take
     the framing and the word as the main label.
   - Sign-language phonology charts (Stokoe parameters: handshape, location, movement, orientation).
     Take the four-part structure as the spine of all feedback.
   - Bharatanatyam hasta mudra charts: named line drawings of hands. Take the handshape glyph drawn as
     line art from the 21 hand landmarks.
   - A dance-practice mirror: you watch yourself beside the teacher. Take mirror view with a ghost.
   - Indigo dabu block prints on khadi: take the palette (resist-dyed indigo, undyed cloth, turmeric).
8. **Components.** Camera stage (states: off, asking permission, denied, no camera, loading model,
   live, sample playing, no hands seen, too dark), word search with categories, guess list (top 5 with
   bars), four-part match meter, handshape glyph, ghost skeleton layer, recording/countdown control,
   privacy note, disclaimer, scorecard tables and ECharts confusion view, caption line (live text of
   what the app is doing), toasts (Sonner), skip link.
9. **Information architecture.** Three pages, no sign-up: **Look up** (home: the camera is the first
   thing you see), **Practise** (pick a word, watch, copy, feedback), **Scorecard** (how accurate it
   really is, including where it fails). Top nav, three items. Mobile: camera full width, panels stack
   underneath; the guess list sits directly below the camera.
10. **Signature.** *The ghost on your mirror.* The reference signer's skeleton, in indigo, moves over
    your own mirrored camera feed. Where one of your joints is off, a short haldi thread connects your
    joint to where the ghost's joint is, so the correction is drawn on your own body. It lives on the
    camera stage in Practise, and in Look up when you open a guessed word.

## Mode per surface
- Look up (home): Experience. The camera stage leads; chrome recedes.
- Practise: Operate. Clear steps, fast repeat.
- Scorecard: Read. Tables, plain sentences, honest limits.

## Direction
- **Chosen: khadi and indigo.** Light warm paper, indigo ink, haldi accent. Warm and daylight-like,
  reads well on phones in bright rooms, and the indigo ghost stays visible over most camera feeds
  with a light halo. It feels like a school notebook, not a lab.
- Rejected: night classroom (slate board, chalk-line skeletons). Dark UIs feel clinical here and
  chalk is a cliché.
- Rejected: terracotta and sandstone. Warm, but terracotta reads as an error colour, which clashes with
  feedback where "try again" must stay gentle.

## Signature details
- Ghost: indigo lines 3 px with a 2 px khadi halo so it shows on dark and light video; joints as
  hollow circles. Your own skeleton: haldi, solid, filled joints. The two always differ by line style
  as well as colour (colour-blind safe).
- Correction thread: drawn only for the part that is "try again" and only for the 3 worst joints, so
  the picture stays readable.

## Tokens
Source of truth: `web/src/app/globals.css` (`@theme`). Checked with `contrast.py`.

| Role | Hex | Contrast |
|---|---|---|
| bg (khadi) | #F5EFE3 | |
| surface | #EEE6D6 | |
| raised | #FBF8F1 | |
| line (decorative) | #DCD1BC | |
| edge (controls) | #8E8371 | 3.25 on bg |
| fg (indigo ink) | #1B2148 | 13.5 on bg, 12.5 on surface |
| muted | #474B66 | 7.4 / 6.9 |
| faint | #5F6176 | 5.3 / 4.9 |
| indigo (ghost, primary action, focus) | #26357A | 9.8 both ways with khadi |
| haldi (you, now: fills only) | #E3A21A | 7.0 with fg text on it; 1.9 on bg, so never a bare fill on paper |
| haldi-ink (text, bars on paper) | #8A5A00 | 5.2 / 4.8 |
| leaf (matches) | #2E6B3F | 5.6 / 5.1 |
| madder (try again) | #A63A2A | 5.6 / 5.2 |

Chart set, in order: indigo #26357A, haldi-ink #8A5A00, leaf #2E6B3F, madder #A63A2A, faded indigo #6A7BB8,
clay #8C6A4F. Type scale 1.25 from 17 px: 13.6, 17, 21.25, 26.6, 33.2, 41.5, 64 (the recognised word).
Spacing 4/8 scale. Radii: 10 px controls, 18 px panels and the camera stage. Motion: 180 ms / 400 ms,
ease-out `cubic-bezier(.2,.7,.2,1)`.

## Components
Every interactive control has default, hover, focus-visible (3 px indigo ring with khadi gap),
active, disabled and loading states. Camera stage states listed in brief 8.

## Screens

**Look up (home)**: "Sign a word you saw; see what it means."
```
[ Sign it back        Look up  Practise  Scorecard ]
+------------------------------+  +---------------------+
|  your mirrored camera        |  | Best guesses        |
|  (landmarks drawn live)      |  |  1 thank you  ████  |
|                              |  |  2 good       ██    |
|  [ caption: "Hands seen..." ]|  |  ...                |
+------------------------------+  | Open in Practise    |
[ Start camera ] [ Watch a sample ]   +---------------------+
Your camera stays on this device. A practice aid, not an interpreter.
How it works: landmarks -> 60-frame window -> model -> guesses (live numbers)
```
First: the camera stage. Second: the guesses. Third: how it works, live.

**Practise**: pick a word (search + 15 categories), the ghost plays once, 3-2-1, you sign, four-part
meter fills (Handshape, Location, Movement, Palm), one sentence of feedback ("Handshape matches. Move
your hand higher, near your chin."), Try again.

**Scorecard**: top-1/top-5 on signers never seen in training vs the dataset's own split, poor-light
result, most-confused pairs, what was not tested, data licence.

## Motion
- Landmarks and ghost: real data, drawn every frame (no easing; that is the subject's own motion).
- Guess bars: width transitions 180 ms ease-out when values change; reorder with Motion layout.
- Meter fills on result: 400 ms, staggered 60 ms per part, once per attempt.
- Countdown 3-2-1: number scale-in 200 ms.
- `prefers-reduced-motion`: bars and meters jump to value, countdown shows numbers without scaling,
  sample video does not autoplay. Camera drawing continues (it is the content, and user-initiated).
