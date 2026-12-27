import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vitest/config";
import { panel } from "jtx-panel-kit/build/vite.mjs";

const base = panel(import.meta.url);
const dsp = new URL("./dsp/", import.meta.url);
/** The sound chip programs keep their public addresses, dsp/NAME.syx, and stay in the repo beside their sources (once). */
const syx = {
  name: "sound-chip-files",
  apply: "build" as const,
  generateBundle(this: { emitFile(f: { type: "asset"; fileName: string; source: Uint8Array }): string }) {
    for (const f of readdirSync(dsp)) if (f.endsWith(".syx")) this.emitFile({ type: "asset", fileName: `dsp/${f}`, source: readFileSync(new URL(f, dsp)) });
  },
};
export default defineConfig({ ...base, plugins: [...base.plugins, syx] });
