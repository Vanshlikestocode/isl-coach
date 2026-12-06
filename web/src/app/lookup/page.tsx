import type { Metadata } from "next";
import { LookUp } from "@/components/LookUp";

export const metadata: Metadata = {
  title: "Look up an ISL sign by signing it: Sign it back",
  description: "Sign a word you saw at your camera and see the five closest of 262 ISL words. Runs on your device.",
};

export default function Page() {
  return <LookUp />;
}
