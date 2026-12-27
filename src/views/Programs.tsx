/** Choosing a program, the playing sound as a file, and the unit's own dumps. */
import { useState } from "preact/hooks";
import { FIRST_USER, PROGRAMS } from "../device/map.js";
import { type Model, useModel } from "../model.js";
import type { Storing } from "../storing.js";
import { FilePick, Said, Tag } from "./bits.js";

export function Programs({ m, s }: { m: Model; s: Storing }) {
  useModel(m);
  const u = m.unit, busy = !!u?.locked, d = m.demoUnit;
  const [chosen, setChosen] = useState<number | null>(null), now = chosen ?? u?.program ?? 0;
  return (
    <>
      <h1>Programs</h1>
      <section class="card"><h2>Choose</h2>
        <p>00–24 are factory and read-only, 25–39 are yours.</p>
        <div class="row"><select id="plist" aria-label="Program" value={now} onChange={(e) => setChosen(Number(e.currentTarget.value))}>
          {Array.from({ length: PROGRAMS }, (_, p) => <option key={p} value={p}>{String(p).padStart(2, "0")} {p < FIRST_USER ? "(factory)" : "(yours)"}</option>)}</select>
          <button id="pgo" disabled={busy} onClick={() => { m.choose(now); setChosen(null); }}>Select on the unit</button></div>
      </section>
      <section class="card"><h2>The sound now playing, as a file</h2>
        <div class="row"><button id="save" disabled={busy} onClick={() => void s.saveSound()}>Save to a file</button><FilePick id="load" accept=".json" off={busy} take={(f) => void s.loadSound(f)}>Put a file back</FilePick></div>
        <p class="mute">Putting back sends each control’s value (levels only on firmware 1.4). Whether velocity moves a drum’s level stays as it is on the unit. Store it on the unit with WRITE if you want to keep it.</p>
        <Said id="filesaid">{s.soundSaid}</Said>
      </section>
      <section class="card"><h2>The unit’s own dumps</h2>
        <p>Press Listen, then on the unit choose <b>MODE → SAVE</b> (one program or all).</p>
        <div class="row">
          <button id="listen" disabled={busy} onClick={() => s.listen()}>{s.listening ? "Listen from the start" : "Listen for a dump"}</button>
          {s.listening && <button id="listen-stop" onClick={() => s.stopListening()}>Stop listening</button>}
          <button id="keep" class={s.arrived && !s.kept ? "main" : ""} disabled={!s.arrived} onClick={() => void s.keep()}>Save what arrived</button>
          <FilePick id="syx" accept=".syx" off={busy} take={(f) => void s.send(f)}>Send a dump file</FilePick>
        </div>
        {d && s.listening && <div class="row"><span class="mute">On the demo unit, press SAVE:</span><button id="demo-one" class="small" onClick={() => d.saveOnUnit()}>One program</button><button id="demo-all" class="small" onClick={() => d.saveAllOnUnit()}>All programs</button></div>}
        <p id="dump-got" role="status">{s.words}</p>
        <Said id="dumpsaid">{s.dumpSaid}</Said>
        <ul class="mute">
          <li><b>One program</b> <Tag of="one" /> goes back to whichever program is selected. Set the unit’s Write switch to Enable first, and back to Protect after. If sending stops half way, switch the unit off and on before connecting again.</li>
          <li><b>All programs</b> needs firmware 1.4. The page saves what is stored now, writes only what differs and reads it all back, in under two minutes. If it stops, do what the message here says.</li>
        </ul>
      </section>
    </>
  );
}
