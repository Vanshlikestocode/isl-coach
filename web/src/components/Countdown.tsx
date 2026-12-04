"use client";

import { useEffect, useState } from "react";

/** 3, 2, 1 over the stage, then calls onDone. Announced to screen readers. */
export function Countdown({ onDone, from = 3 }: { onDone: () => void; from?: number }) {
  const [n, setN] = useState(from);
  useEffect(() => {
    if (n === 0) {
      onDone();
      return;
    }
    const id = setTimeout(() => setN(n - 1), 800);
    return () => clearTimeout(id);
  }, [n, onDone]);
  if (n === 0) return null;
  return (
    <div className="absolute inset-0 grid place-items-center" aria-live="assertive">
      <span key={n} className="countdown num grid h-28 w-28 place-items-center rounded-full bg-haldi text-6xl font-bold text-fg">
        {n}
      </span>
    </div>
  );
}
