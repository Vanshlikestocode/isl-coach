"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/practise", label: "Practise" },
  { href: "/trainer", label: "Trainer" },
  { href: "/lookup", label: "Look up" },
  { href: "/scorecard", label: "Scorecard" },
];

export function SiteNav() {
  const path = usePathname();
  return (
    <header className="border-b border-line">
      <nav aria-label="Main" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="mr-auto text-lg font-bold tracking-tight text-fg">
          Sign it back
        </Link>
        <ul className="flex flex-wrap gap-1">
          {LINKS.map((l) => {
            const active = path.startsWith(l.href);
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap rounded-[var(--radius-control)] px-3 font-semibold ${
                    active ? "bg-fg text-khadi" : "text-muted hover:bg-surface hover:text-fg"
                  }`}
                >
                  {l.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
