import type { Metadata } from "next";
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from "next/font/google";
import { Toaster } from "sonner";
import { SiteNav } from "@/components/SiteNav";
import "./globals.css";

const atkinson = Atkinson_Hyperlegible_Next({ variable: "--font-atkinson", subsets: ["latin"] });
const atkinsonMono = Atkinson_Hyperlegible_Mono({ variable: "--font-atkinson-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Sign it back: practise Indian Sign Language with part-by-part feedback",
  description:
    "Practise Indian Sign Language with feedback on handshape, location, movement and palm. Trainers can record their own workplace signs for a cohort. Runs on your device.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${atkinson.variable} ${atkinsonMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 btn btn-primary">
          Skip to content
        </a>
        <SiteNav />
        <main id="main">{children}</main>
        <Toaster position="bottom-center" toastOptions={{ style: { background: "#fbf8f1", border: "1px solid #8e8371", color: "#1b2148", borderRadius: 10 } }} />
      </body>
    </html>
  );
}
