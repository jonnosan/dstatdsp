import type { ComponentChildren } from "preact";
import { Untested } from "jtx-panel-kit/app/Untested";
import type { Report } from "jtx-panel-kit/core/report";
import { CLAIMS } from "../claims.js";
import { firmwareName } from "../device/unit.js";
import type { Model } from "../model.js";

export const REPO = "jonnosan/dstatdsp", GH = `https://github.com/${REPO}`;
export const SOURCES = { firmware: `${GH}/tree/main/patch`, page: GH, notes: "https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/drum-station" };
export const DSP = `${GH}/tree/main/dsp`;
export const pageNow = `Drum Station ${__BUILD__}`;
export const firmwareNow = (m: Model) => {
  const f = m.unit?.firmware;
  return m.mode === "none" ? "no unit connected" : `${f ? firmwareName(f) : "no answer (original firmware?)"}${m.mode === "demo" ? ", demo unit" : ""}`;
};
export const reportOf = (m: Model): Report => ({ repo: REPO, page: pageNow, firmware: firmwareNow(m) });
export const Out = ({ to, children }: { to: string; children: ComponentChildren }) => <a href={to} target="_blank" rel="noopener noreferrer">{children}</a>;
export const Tag = ({ of }: { of: keyof typeof CLAIMS }) => <Untested of={CLAIMS[of]} />;
/** What became of something, right under its buttons. */
export const Said = ({ id, children }: { id: string; children: ComponentChildren }) => <p id={id} class="said" role="status">{children}</p>;
/** A button that takes one file. The same file may be chosen twice. */
export function FilePick({ id, accept, children, take, off, main }: { id: string; accept?: string; children: ComponentChildren; take(f: File): void; off?: boolean; main?: boolean }) {
  return <label class={`btn ${main ? "main" : ""} ${off ? "off" : ""}`}>{children}<input id={id} class="hide" type="file" accept={accept} disabled={off} onChange={(e) => { const t = e.currentTarget, f = t.files?.[0]; if (f) take(f); t.value = ""; }} /></label>;
}
/** Where a view works without a unit but does little. */
export const NoUnit = ({ m, demo, mine }: { m: Model; demo(): void; mine(): void }) => (m.unit ? null : (
  <div class="card" id="no-unit"><p>This part needs a unit, or the demo unit.</p><div class="row"><button class="main" id="play-demo" onClick={demo}>Start the demo unit</button><button onClick={mine}>Connect my Drum Station</button></div></div>
));
/** Dragging up and down, one step for each pixel, until the finger or the mouse lets go: also when it does so outside the page. */
export function drag(e: PointerEvent, from: number, to: (v: number) => void, hold: (on: boolean) => void) {
  const el = e.currentTarget as Element, y = e.clientY;
  const move = (n: Event) => to(from + y - (n as PointerEvent).clientY);
  el.setPointerCapture(e.pointerId);
  hold(true);
  el.addEventListener("pointermove", move);
  el.addEventListener("lostpointercapture", () => { el.removeEventListener("pointermove", move); hold(false); }, { once: true });
}
/** The step that a key makes on a knob, or 0. */
export const stepOf = (key: string) => ({ ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 } as Record<string, number>)[key] ?? 0;
