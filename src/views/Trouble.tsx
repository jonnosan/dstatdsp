/** A real unit that doesn't answer, or no ports yet. The kit's own view of this says that the page asks once a second; this unit is asked seldom,
 *  since one with its original firmware never answers and may be sending a dump. */
import { PortPicker } from "jtx-panel-kit/view/PortPicker";
import type { Model } from "../model.js";

export function Ports({ m }: { m: Model }) {
  const ports = m.link.ports, job = m.link.holds;
  return ports && <PortPicker ports={ports} locked={job ? `Not now: ${job}.` : ""} />;
}
export function Trouble({ m, firmware }: { m: Model; firmware(): void }) {
  const { link } = m;
  if (link.elsewhere)
    return <section id="unit-elsewhere" class="card"><h2>Another tab of this page is using the unit</h2><p>One tab drives a unit at a time.</p><div class="row"><button class="main" id="take-over" onClick={() => link.takeOver()}>Take over</button></div></section>;
  if (!m.silent) return null;
  return (
    <section id="trouble" class="card">
      {link.ports && <><h2>Which ports</h2><Ports m={m} /></>}
      {(!link.ports || link.ports.link === "open") && <>
        <h2>The unit does not answer</h2>
        <ul>
          <li><b>Original firmware?</b> A unit without 1.4 ignores the page’s questions. It still plays the drums below, and changes program. <button class="link" onClick={firmware}>Firmware</button> says how to put 1.4 in.</li>
          <li><b>Cables:</b> both are needed. Your interface’s OUT goes to the unit’s IN, and the unit’s OUT to your interface’s IN.</li>
          <li><b>Ports:</b> choose the two ports that your cables are on.</li>
          <li><b>Another program:</b> close anything else that uses the MIDI port, then choose the port again.</li>
        </ul>
        <p class="mute">The page sends nothing by itself but a question every ten seconds, and goes on when the unit answers.</p>
      </>}
    </section>
  );
}
