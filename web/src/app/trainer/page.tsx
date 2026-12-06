import type { Metadata } from "next";
import { Trainer } from "@/components/Trainer";

export const metadata: Metadata = {
  title: "Trainer mode: record your cohort's ISL signs: Sign it back",
  description: "Deaf trainers record workplace signs as landmark references, share them as a cohort file, and see which part each learner misses.",
};

export default function Page() {
  return <Trainer />;
}
