import type { Metadata } from "next";
import { Studio } from "@/components/studio/Studio";

export const metadata: Metadata = {
  title: "Studio",
  description: "Layer math functions into techno. Two decks, a crossfader, and every sound written as a formula.",
};

export default function StudioPage() {
  return <Studio />;
}
