import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Martian_Mono } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";

const hanken = Hanken_Grotesk({
  variable: "--font-hanken",
  subsets: ["latin"],
  display: "swap",
});

const martian = Martian_Mono({
  variable: "--font-martian",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Wavefunction · Equations that drop",
    template: "%s · Wavefunction",
  },
  description:
    "Wavefunction is a techno studio where every sound is a math function. Layer formulas, mix two decks, and watch the curves move in 3D.",
};

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${hanken.variable} ${martian.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
