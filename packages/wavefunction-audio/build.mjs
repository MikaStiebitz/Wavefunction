// Bundles the runtime (and the formula compiler it shares with the app) into dist/.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

const common = { entryPoints: ["src/index.ts"], bundle: true, platform: "neutral", target: "es2020", sourcemap: true, legalComments: "none" };
await build({ ...common, format: "esm", outfile: "dist/index.js" });
await build({ ...common, format: "cjs", outfile: "dist/index.cjs" });
mkdirSync("dist", { recursive: true });
copyFileSync("src/types.d.ts", "dist/index.d.ts");
console.log("wavefunction-audio built");
