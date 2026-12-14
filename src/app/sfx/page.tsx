import type { Metadata } from "next";
import { SfxLab } from "@/components/sfx/SfxLab";

export const metadata: Metadata = {
  title: "SFX Lab",
  description: "Make sound effects for games and apps from math: coins, jumps, lasers, explosions and UI sounds. Export WAV or generate them from your AI agent over MCP.",
};

export default function SfxPage() {
  return <SfxLab />;
}
