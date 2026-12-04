import { Suspense } from "react";
import type { Metadata } from "next";
import { Practise } from "@/components/Practise";

export const metadata: Metadata = {
  title: "Practise an ISL sign: Sign it back",
  description: "Copy a deaf signer's version drawn on your own body and see which part of your sign to change.",
};

export default function Page() {
  return (
    <Suspense>
      <Practise />
    </Suspense>
  );
}
