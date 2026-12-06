"""Browser journey through the production build, with a real signer fed in as the webcam.

  cd web && npm run build && npx next start -p 3601 &
  .venv/bin/python tests/e2e/journey.py --web http://localhost:3601 --camera data/e2e/thank-you.y4m --word "thank you"

Chrome plays the --camera video (a held-out INCLUDE clip, converted to y4m) as a fake webcam, so the whole
path runs: permission, MediaPipe in the page, sign capture, model, guesses, practice feedback.
Fails on any console error, failed request or horizontal overflow.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

errors: list[str] = []
# Timeouts are generous: headless Chrome runs MediaPipe on the CPU, and this machine is shared.


def ok(name: str, t0: float) -> None:
    print(f"  ok  {name} ({time.time() - t0:.1f}s)", flush=True)


def no_overflow(page, width: int) -> None:
    sw = page.evaluate("document.documentElement.scrollWidth")
    assert sw <= width + 1, f"horizontal overflow at {width}px: scrollWidth {sw}"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--web", default="http://localhost:3601")
    ap.add_argument("--camera", required=True, help="y4m video used as the webcam")
    ap.add_argument("--word", required=True, help="the word signed in that video")
    a = ap.parse_args()
    cam = str(Path(a.camera).resolve())
    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            channel="chrome",
            args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={cam}"],
        )
        def new_page():
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, permissions=["camera"], accept_downloads=True)
            pg = ctx.new_page()
            pg.on("console", lambda m: m.type == "error" and errors.append(m.text[:200]))
            pg.on("pageerror", lambda e: errors.append(str(e)[:200]))
            pg.on("requestfailed", lambda r: r.failure != "net::ERR_ABORTED" and errors.append(f"request failed: {r.url} {r.failure}"))
            return pg

        page = new_page()
        t = time.time()
        page.goto(a.web, wait_until="load")
        expect(page.get_by_role("heading", level=1)).to_contain_text("Practise Indian Sign Language")
        expect(page.get_by_role("link", name="Try it now")).to_be_visible()
        expect(page.get_by_role("link", name="Open trainer mode")).to_be_visible()
        expect(page.get_by_text("not an interpreter")).to_be_visible()
        no_overflow(page, 1440)
        ok("home: leads with the coach, trainer mode and limits", t)

        t = time.time()
        page.goto(f"{a.web}/lookup", wait_until="load")
        expect(page.get_by_role("heading", level=1)).to_contain_text("Sign it back")
        expect(page.get_by_text("traced from a deaf signer")).to_be_visible(timeout=15_000)  # idle reference loop
        expect(page.get_by_text("nothing is recorded or uploaded")).to_be_visible()
        no_overflow(page, 1440)
        ok("look up: first view, privacy and limits stated", t)

        t = time.time()
        page.get_by_role("button", name="Start camera").click()
        sign = page.get_by_role("button", name="Sign a word")
        expect(sign).to_be_enabled(timeout=90_000)  # tracker loaded, camera live
        page.wait_for_timeout(500)  # a person takes longer than one render to reach for Space
        page.keyboard.press("Space")  # keyboard path
        guesses = page.locator("#guesses-h + ol > li")
        expect(guesses).to_have_count(5, timeout=90_000)
        top = [guesses.nth(i).locator("span").first.inner_text().lower() for i in range(5)]
        print(f"      camera sign '{a.word}': guesses {top}")
        ok("look up: webcam sign -> five guesses", t)

        t = time.time()
        page.get_by_role("button", name=f"Show me {top[0]}").click()
        expect(page.get_by_text("on your body")).to_be_visible(timeout=10_000)
        ok("look up: show me plays the reference", t)

        t = time.time()
        page.goto(f"{a.web}/lookup", wait_until="load")
        page.get_by_role("button", name="Watch a sample: Hello").click()  # the no-camera path
        expect(guesses).to_have_count(5, timeout=90_000)
        print(f"      sample 'hello': guesses {[guesses.nth(i).locator('span').first.inner_text().lower() for i in range(5)]}")
        expect(page.get_by_text("frames a second")).not_to_contain_text("NaN")
        ok("look up: recorded sample -> five guesses", t)

        t = time.time()
        page.goto(f"{a.web}/practise?word={a.word}", wait_until="load")
        expect(page.get_by_role("heading", level=1)).to_contain_text("Practise")
        page.get_by_role("button", name="Start camera").click()
        try_it = page.get_by_role("button", name="Try it")
        expect(try_it).to_be_enabled(timeout=90_000)
        try_it.click()
        expect(page.get_by_role("heading", name="How your sign compares")).to_be_visible(timeout=90_000)
        expect(page.get_by_role("meter")).to_have_count(4)
        ratings = [m.get_attribute("aria-label") for m in page.get_by_role("meter").all()]
        print(f"      practise '{a.word}': {ratings}")
        no_overflow(page, 1440)
        ok("practise: attempt -> four part ratings and a hint", t)

        t = time.time()
        page.get_by_label("Search").fill("tha")
        expect(page.get_by_role("button", name="Thank you")).to_be_visible()
        ok("practise: word search", t)

        # Trainer records a cohort sign; a learner on another device practises it and sends progress back.
        out = Path(__file__).resolve().parent / "out"
        out.mkdir(exist_ok=True)
        t = time.time()
        page.goto(f"{a.web}/trainer", wait_until="load")
        page.get_by_label("Cohort name").fill("E2E cohort")
        page.get_by_label("Your name").fill("Trainer")
        page.get_by_role("button", name="Create cohort").click()
        page.get_by_label("Word or phrase to record").fill(a.word.capitalize())
        page.get_by_role("button", name="Start camera").click()
        rec = page.get_by_role("button", name="Record sign")
        expect(rec).to_be_enabled(timeout=90_000)
        rec.click()
        page.get_by_role("button", name="Keep").click(timeout=90_000)
        expect(page.get_by_role("list", name="Signs in this cohort")).to_contain_text(a.word.capitalize())
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download cohort file for learners").click()
        cohort_file = out / "cohort.json"
        dl.value.save_as(cohort_file)
        no_overflow(page, 1440)
        ok("trainer: create cohort, record a sign as landmarks, download cohort file", t)

        t = time.time()
        learner = new_page()  # fresh browser storage: another person's device
        learner.goto(f"{a.web}/practise", wait_until="load")
        learner.get_by_label("Open a cohort file from your trainer").set_input_files(cohort_file)
        learner.get_by_role("button", name=a.word, exact=True).click()
        learner.get_by_role("button", name="Start camera").click()
        try_it = learner.get_by_role("button", name="Try it")
        expect(try_it).to_be_enabled(timeout=90_000)
        try_it.click()
        expect(learner.get_by_role("heading", name="How your sign compares")).to_be_visible(timeout=90_000)
        print(f"      cohort sign '{a.word}': {[m.get_attribute('aria-label') for m in learner.get_by_role('meter').all()]}")
        learner.get_by_label("Your name").fill("Learner One")
        with learner.expect_download() as dl:
            learner.get_by_role("button", name="Download progress file").click()
        progress_file = out / "progress.json"
        dl.value.save_as(progress_file)
        learner.context.close()
        ok("learner: open cohort file, practise its sign, download progress", t)

        t = time.time()
        page.get_by_label("Open progress files").set_input_files(progress_file)
        expect(page.get_by_role("table")).to_contain_text("Learner One")
        ok("trainer: misses by part from the learner's progress file", t)

        t = time.time()
        page.goto(f"{a.web}/scorecard", wait_until="load")
        expect(page.get_by_role("heading", name="How accurate it is")).to_be_visible()
        expect(page.get_by_text("New signers").first).to_be_visible()
        expect(page.get_by_text("Signs it mixes up")).to_be_visible()
        assert "INTERIM" not in page.content(), "scorecard still has placeholder numbers"
        ok("scorecard: real numbers, confusions, limits", t)

        t = time.time()
        page.set_viewport_size({"width": 375, "height": 812})
        for path in ("/", "/lookup", "/practise?word=hello", "/trainer", "/scorecard"):
            page.goto(a.web + path, wait_until="load")
            page.wait_for_timeout(800)
            no_overflow(page, 375)
        ok("mobile 375px: no overflow on any page", t)

        t = time.time()
        page.emulate_media(reduced_motion="reduce")
        page.goto(a.web, wait_until="load")
        page.keyboard.press("Tab")
        expect(page.get_by_role("link", name="Skip to content")).to_be_focused()
        ok("keyboard: skip link first; reduced motion loads", t)

        browser.close()
    assert not errors, f"browser errors: {errors}"
    print("journey passed")


if __name__ == "__main__":
    main()
