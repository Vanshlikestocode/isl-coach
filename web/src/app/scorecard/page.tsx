import type { Metadata } from "next";
import Link from "next/link";
import card from "@/data/scorecard.json";
import { CalibrationChart } from "@/components/CalibrationChart";

export const metadata: Metadata = {
  title: "Scorecard: how accurate Sign it back is",
  description: "Accuracy on signers the model never saw, in poor light, and the signs it confuses. Published as measured.",
};

const pct = (x: number) => (x > 0.99 && x < 1 ? `${(Math.floor(x * 1000) / 10).toFixed(1)}%` : `${Math.round(x * 100)}%`); // never round 99.5 up to 100
type Proto = { n: number; top1: number; top5: number };
type Light = { name: string; clips: number; top1: number; top5: number; tracked: number };
type Card = typeof card & {
  light?: { conditions: Light[]; note: string };
  people?: Proto & { persons: number; words: number };
  signers_on_greetings?: Proto;
  group_leak_greetings?: number;
};
const c = card as Card;

const PROTOCOLS: { key: "people" | "official" | "sessions" | "signers"; name: string; what: string }[] = [
  {
    key: "people",
    name: "New person, greetings only",
    what: `The one topic where we could tell who is who (${c.people?.persons} people, by their clothes). Each person's greetings judged by a model that never saw them sign those words. Cleanest test, but only ${c.people?.words} words.`,
  },
  { key: "signers", name: "New signers (estimated)", what: "Each clip judged by a model that never saw that signer's likely group. Groups are inferred, so some people leak across (see below)." },
  { key: "sessions", name: "New recording sessions", what: "Whole sessions held out. The same person may appear in other sessions." },
  { key: "official", name: "Dataset's own split", what: "INCLUDE's published split. The same signers are in training and test, so this flatters the model." },
];

export default function Scorecard() {
  const s = c.signers as Proto;
  const b = c.calibration.bins;
  const under = b.reduce((t, x) => t + x.n * (x.acc - x.conf), 0) > 0;
  return (
    <div className="mx-auto max-w-4xl px-4 pb-20 pt-8 sm:px-6">
      <h1 className="text-2xl font-bold sm:text-3xl">How accurate it is</h1>
      <p className="mt-3 max-w-[65ch] text-muted">
        Measured on {c.clips.toLocaleString("en-IN")} recordings of {c.words} words by deaf students from St. Louis School
        for the Deaf, Chennai (the INCLUDE dataset). The rows that matter for you are the first ones: people the model
        never saw. They are lower than what papers usually report, because papers test on people the model already knows.
      </p>

      <p className="mt-6 text-lg">
        On new signers (estimated, all {c.words} words), the right word is the top guess <strong className="num">{pct(s.top1)}</strong> of the time and
        among the five guesses <strong className="num">{pct(s.top5)}</strong> of the time.
      </p>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-left">
          <caption className="sr-only">Accuracy under four ways of testing</caption>
          <thead>
            <tr className="border-b border-edge text-sm text-muted">
              <th scope="col" className="py-2 pr-4 font-semibold">Test</th>
              <th scope="col" className="py-2 pr-4 font-semibold">Top guess right</th>
              <th scope="col" className="py-2 pr-4 font-semibold">In top five</th>
              <th scope="col" className="py-2 font-semibold">Clips</th>
            </tr>
          </thead>
          <tbody>
            {PROTOCOLS.filter((p) => c[p.key]).map((p) => {
              const r = c[p.key] as Proto;
              return (
                <tr key={p.key} className="border-b border-line align-top">
                  <th scope="row" className="py-3 pr-4 font-normal">
                    <span className="font-semibold">{p.name}</span>
                    <span className="mt-0.5 block text-sm text-faint">{p.what}</span>
                  </th>
                  <td className="num py-3 pr-4 text-lg">{pct(r.top1)}</td>
                  <td className="num py-3 pr-4 text-lg">{pct(r.top5)}</td>
                  <td className="num py-3 text-muted">{r.n.toLocaleString("en-IN")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 className="mt-12 text-xl font-bold">Signer by signer</h2>
      <p className="mt-2 max-w-[65ch] text-muted">
        INCLUDE does not say who signed each clip. Recording sessions were found from the camera&apos;s file numbers and
        grouped into {c.signer_groups} likely signers by face and shoulder proportions. We checked this against the
        greetings videos, where people can be told apart by their clothes: the groups are not clean.
        {c.group_leak_greetings !== undefined && (
          <>
            {" "}
            For <span className="num">{pct(c.group_leak_greetings)}</span> of greetings clips, the same person also sat in
            a training group, so the estimated new-signer row is optimistic.
            {c.signers_on_greetings && c.people && (
              <>
                {" "}On the same greetings clips, the estimated test scores <span className="num">{pct(c.signers_on_greetings.top1)}</span> and
                the clean one <span className="num">{pct(c.people.top1)}</span>.
              </>
            )}
          </>
        )}
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-3">
        {c.by_group.map((g) => (
          <li key={g.group} className="panel flex items-baseline justify-between px-4 py-3">
            <span>Group {g.group + 1}</span>
            <span className="num">{pct(g.top1)} <span className="text-sm text-faint">/ {pct(g.top5)} · {g.n}</span></span>
          </li>
        ))}
      </ul>

      {c.light && (
        <>
          <h2 className="mt-12 text-xl font-bold">In poor light</h2>
          <p className="mt-2 max-w-[65ch] text-muted">{c.light.note}</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[30rem] border-collapse text-left">
              <thead>
                <tr className="border-b border-edge text-sm text-muted">
                  <th scope="col" className="py-2 pr-4 font-semibold">Light</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Hands found</th>
                  <th scope="col" className="py-2 pr-4 font-semibold">Top guess right</th>
                  <th scope="col" className="py-2 font-semibold">In top five</th>
                </tr>
              </thead>
              <tbody>
                {c.light.conditions.map((l) => (
                  <tr key={l.name} className="border-b border-line">
                    <th scope="row" className="py-3 pr-4 font-semibold">{l.name}</th>
                    <td className="num py-3 pr-4">{pct(l.tracked)}</td>
                    <td className="num py-3 pr-4">{pct(l.top1)}</td>
                    <td className="num py-3">{pct(l.top5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="mt-12 text-xl font-bold">Signs it mixes up</h2>
      <p className="mt-2 max-w-[65ch] text-muted">The most frequent mistakes on new signers. Many pairs share a handshape or a place on the body.</p>
      <ul className="mt-4 divide-y divide-line">
        {c.confusions.slice(0, 12).map((x) => (
          <li key={`${x.sign}-${x.read_as}`} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
            <span>
              <span className="font-semibold capitalize">{x.sign}</span> read as <span className="font-semibold capitalize">{x.read_as}</span>
            </span>
            <span className="num text-sm text-muted">{x.times} of {x.of}</span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-faint">
        Hardest words: {c.hardest.slice(0, 8).map((h) => `${h.word} (${pct(h.acc)})`).join(", ")}. {c.easiest_count} words were
        always recognised.
      </p>

      <h2 className="mt-12 text-xl font-bold">When it says it is sure, is it?</h2>
      <p className="mt-2 max-w-[65ch] text-muted">
        Each dot groups guesses by the confidence shown; on the diagonal, a 70% guess is right 70% of the time. Average gap:{" "}
        <span className="num">{(c.calibration.ece * 100).toFixed(1)}</span> points.
        {under ? " It undersells itself: its guesses are right more often than the percentage it shows." : " It oversells itself: treat high percentages with care."}
      </p>
      <CalibrationChart bins={c.calibration.bins} />

      <h2 className="mt-12 text-xl font-bold">Does the part-by-part feedback mean anything?</h2>
      <p className="mt-2 max-w-[65ch] text-muted">
        For each part, we compared a signer&apos;s version of a word with the reference from another signer group (same
        word), and with a different word&apos;s reference. A score of 100% means the part always tells them apart; 50% is
        a coin toss. &quot;Matches&quot; is set where half of real signers land; &quot;Close&quot; where 85% do.
      </p>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">
        {c.parts.map((p) => (
          <li key={p.part} className="panel flex items-baseline justify-between px-4 py-3">
            <span className="font-semibold capitalize">{p.part}</span>
            <span className="num">{pct(p.auc)}</span>
          </li>
        ))}
      </ul>

      <h2 className="mt-12 text-xl font-bold">Not tested, and limits</h2>
      <ul className="mt-3 max-w-[65ch] list-disc space-y-2 pl-5 text-muted">
        <li>All signers are young deaf students from one school in Chennai, filmed indoors on one camera. Other regions sign some words differently.</li>
        <li>No phone-camera recordings and no left-handed signers were in the test (mirrored signing is handled, but not measured).</li>
        <li>262 single words only. It cannot read sentences, fingerspelling or facial grammar.</li>
        <li>Not yet reviewed or endorsed by any deaf-led organisation or ISL teacher.</li>
        <li>A practice aid, not an interpreter or a teacher. Learn with deaf people where you can.</li>
      </ul>
      <p className="mt-6 text-sm text-faint">
        Data: INCLUDE (Sridhar et al., ACM Multimedia 2020, CC BY 4.0) and AI4Bharat OpenHands pose files (CC BY 4.0).
        Method and code: <Link className="underline underline-offset-2" href="https://github.com/Vanshlikestocode/isl-coach">source on GitHub</Link>.
      </p>
    </div>
  );
}
