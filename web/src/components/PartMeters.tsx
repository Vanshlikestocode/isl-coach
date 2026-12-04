"use client";

import { PARTS, type Part, type Result } from "@/lib/compare";
import { meter, PART_LABEL, RATING_LABEL, type Rating, type Thresholds } from "@/lib/coach";

const TONE: Record<Rating, { bar: string; text: string }> = {
  matches: { bar: "bg-leaf", text: "text-leaf" },
  close: { bar: "bg-haldi-ink", text: "text-haldi-ink" },
  again: { bar: "bg-madder", text: "text-madder" },
};

/** Four meters, one per part of the sign. The rating is always written out, never colour alone. */
export function PartMeters({ result, ratings, thresholds, attempts }: { result: Result; ratings: Record<Part, Rating>; thresholds: Thresholds; attempts: number }) {
  return (
    <section aria-labelledby="parts-h" className="panel mt-5 p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="parts-h" className="text-lg font-bold">How your sign compares</h2>
        <span className="num text-sm text-faint">attempt {attempts}</span>
      </div>
      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {PARTS.map((p, k) => {
          const r = ratings[p];
          const fill = meter(result, thresholds, p);
          return (
            <li key={`${p}-${attempts}`}>
              <div className="flex items-baseline justify-between">
                <span className="font-semibold">{PART_LABEL[p]}</span>
                <span className={`font-semibold ${TONE[r].text}`}>{RATING_LABEL[r]}</span>
              </div>
              <div
                className="mt-1.5 h-3 rounded-full border border-edge bg-surface"
                role="meter"
                aria-label={`${PART_LABEL[p]}: ${RATING_LABEL[r]}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(fill * 100)}
              >
                <div className={`meter-fill h-full rounded-full ${TONE[r].bar}`} style={{ width: `${Math.max(4, fill * 100)}%`, animationDelay: `${k * 60}ms` }} />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-faint">
        Handshape is the least reliable of the four: in our tests it told the right word from a wrong one only about two
        times in three. Location, movement and palm do better.
      </p>
    </section>
  );
}
