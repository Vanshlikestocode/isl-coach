import Link from "next/link";
import card from "@/data/scorecard.json";

const PART_NOTE: Record<string, string> = {
  handshape: "the shape your fingers make",
  location: "where the hand is, against your body",
  movement: "the path the hand travels",
  palm: "which way the palm faces",
};

export default function Home() {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <h1 className="max-w-[20ch] text-3xl font-bold leading-tight sm:text-5xl">Practise Indian Sign Language, one part at a time.</h1>
      <p className="mt-4 max-w-[62ch] text-lg text-muted">
        Copy a deaf signer&apos;s version drawn on your own body. Sign it back shows which part to change: handshape,
        location, movement or palm. It runs on this device; your camera is never recorded or uploaded.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="btn btn-you" href="/practise?word=thank%20you">Try it now: practise &ldquo;thank you&rdquo;</Link>
        <Link className="btn btn-quiet" href="/practise">Choose from 262 words</Link>
      </div>
      <p className="mt-3 text-sm text-faint">No sign-up. A practice aid, not an interpreter or a teacher.</p>

      <section aria-labelledby="who-h" className="mt-14">
        <h2 id="who-h" className="sr-only">Ways to use it</h2>
        <ul className="grid gap-4 md:grid-cols-3">
          <li className="panel flex flex-col p-5">
            <h3 className="text-lg font-bold">Learning for work</h3>
            <p className="mt-2 flex-1 text-muted">Practise between workshops. Each try is rated part by part against a deaf signer, with one plain hint for what to fix first.</p>
            <Link className="mt-4 font-semibold text-indigo underline underline-offset-2" href="/practise">Practise a sign</Link>
          </li>
          <li className="panel flex flex-col p-5">
            <h3 className="text-lg font-bold">Training a cohort</h3>
            <p className="mt-2 flex-1 text-muted">Record your team&apos;s own workplace signs as references, share them as a cohort file, and see which part each learner misses.</p>
            <Link className="mt-4 font-semibold text-indigo underline underline-offset-2" href="/trainer">Open trainer mode</Link>
          </li>
          <li className="panel flex flex-col p-5">
            <h3 className="text-lg font-bold">Saw a sign you don&apos;t know?</h3>
            <p className="mt-2 flex-1 text-muted">Sign it at your camera and see the five closest of 262 words, or watch a recorded signer without a camera.</p>
            <Link className="mt-4 font-semibold text-indigo underline underline-offset-2" href="/lookup">Look up a sign</Link>
          </li>
        </ul>
      </section>

      <section aria-labelledby="parts-h" className="mt-14">
        <h2 id="parts-h" className="text-xl font-bold">What the feedback checks, and how well</h2>
        <p className="mt-2 max-w-[65ch] text-muted">
          How often each part tells a real signer&apos;s version of a word apart from a different word (100% always, 50% a
          coin toss). Handshape is the least reliable, so treat its hints lightly.
        </p>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {card.parts.map((p) => (
            <li key={p.part} className="panel px-4 py-3">
              <p className="flex items-baseline justify-between">
                <span className="font-semibold capitalize">{p.part}</span>
                <span className="num">{Math.round(p.auc * 100)}%</span>
              </p>
              <p className="mt-1 text-sm text-faint">{PART_NOTE[p.part]}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-faint">
          References come from deaf students in the INCLUDE dataset (one school, Chennai). Not yet reviewed or endorsed by
          any deaf-led organisation. <Link className="underline underline-offset-2 hover:text-fg" href="/scorecard">Full scorecard</Link>.
        </p>
      </section>
    </div>
  );
}
