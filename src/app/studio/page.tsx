import type { Metadata } from "next";
import { Studio } from "@/components/studio/Studio";

export const metadata: Metadata = {
  title: "Studio",
  description: "Make music from math: layer formulas on two decks, arrange full songs, and hear every curve you write.",
};

export default function StudioPage() {
  return <Studio />;
}
