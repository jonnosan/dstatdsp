/** The sound being played: a card for each group of drums, with every control that has a place in the unit's memory. */
import { useEffect } from "preact/hooks";
import { type Controls, isLevel, KIT, noteFor, programName, words } from "../device/map.js";
import { type Model, useModel } from "../model.js";
import type { SoundCode } from "../soundcode.js";
import { drag, stepOf } from "./bits.js";
import { Ports } from "./Trouble.js";

/** The pads, and the computer's keys that play them. */
export const PADS: readonly (readonly [name: string, drum: string])[] = [["Bass", "BD"], ["Snare", "SD"], ["Rim", "Rim"], ["Clap", "Clap"], ["Closed hat", "Closed"], ["Open hat", "Open"], ["Tom", "Mid"], ["Crash", "Crash"]];
export const PAD_KEYS = "zxcvbnm,";

function Dial({ m, name, cc, of }: { m: Model; name: string; cc: number; of: string }) {
  const v = m.value(cc), text = m.unit?.buffer ? words(name, v) : "–";
  const down = (e: PointerEvent) => { if (m.may(cc)) drag(e, v, (to) => m.turn(cc, to), (on) => m.hold(on)); };
  const keys = (e: KeyboardEvent) => { const by = stepOf(e.key); if (by) e.preventDefault(), m.step(cc, by); };
  // an arc from 7 o'clock, as far as the value
  const at = (a: number) => `${(26 + 21 * Math.sin(a)).toFixed(2)} ${(26 - 21 * Math.cos(a)).toFixed(2)}`, from = (-150 * Math.PI) / 180, to = ((v / 127) * 300 - 150) * (Math.PI / 180);
  return (
    <div class="dial" tabIndex={0} role="slider" aria-label={`${of} ${name}`} aria-valuemin={0} aria-valuemax={127} aria-valuenow={v} aria-valuetext={text} onPointerDown={down} onKeyDown={keys}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <path d={`M${at(from)} A21 21 0 1 1 ${at(-from)}`} class="track" />
        {v > 0 && <path d={`M${at(from)} A21 21 0 ${v > 76 ? 1 : 0} 1 ${at(to)}`} class="now" />}
        <circle cx={26} cy={26} r={15} /><line x1={26} y1={23} x2={26} y2={13} transform={`rotate(${((v / 127) * 300 - 150).toFixed(1)} 26 26)`} />
      </svg>
      <b>{name}</b><span>{text}</span><small>{isLevel(cc) ? "no CC" : `CC ${cc}`}</small>
    </div>
  );
}
function DrumCard({ m, title, drums }: { m: Model; title: string; drums: Readonly<Record<string, Controls>> }) {
  const u = m.unit, kit = u?.kit ?? 909, names = Object.keys(drums), was = m.picked[kit + title], now = was && was in drums ? was : (names[0] as string), several = names.length > 1;
  return (
    <section class="card drum">
      <header><h2>{title}</h2><button class="small hear" aria-label={`Play ${title}${several ? ` ${now}` : ""}`} onClick={() => m.hit(now)}>▶ {several ? now : "Play"}</button></header>
      {several && <div class="which">{names.map((n) => <button key={n} class="small" aria-label={`Show ${title} ${n}`} aria-pressed={n === now} onClick={() => m.pick(title, n)}>{n}</button>)}</div>}
      <div class="dials">{Object.entries(drums[now] as Controls).map(([name, cc]) => <Dial key={cc} m={m} name={name} cc={cc} of={`${title} ${now}`} />)}</div>
    </section>
  );
}
const RUNS = { 606: "The 606 kit is running. Tune and Decay work, and Snappy on the snare; Tone (except on the 808 cymbal), Attack, Dist and Front cut do nothing. Cowbell, maracas and claves are silent.", speech: "Speech is running: the drums are replaced by speech.", file: "A sound chip program from a file is running, and the drums may not sound." } as const;

export function Play({ m, code }: { m: Model; code: SoundCode }) {
  useModel(m);
  useEffect(() => () => m.hold(false), [m]); // a knob held while the tab is changed is let go of
  const u = m.unit;
  if (!u) return null;
  const kit = u.kit, runs = u.loaded.running;
  return (
    <>
      <div class="card bar">
        <span class="bar"><span class="lcd" id="lcd">{m.number}</span><b id="pname">{m.program}</b></span>
        <span class="bar"><button id="pdown" aria-label="Program down" onClick={() => m.choose(u.program - 1)}>−</button><button id="pup" aria-label="Program up" onClick={() => m.choose(u.program + 1)}>+</button></span>
        <span class="grow" />
        <span class="bar">{([808, 909] as const).map((k) => <button key={k} id={`k${k}`} aria-pressed={kit === k} onClick={() => m.setKit(k)}>{k} kit</button>)}
          <button id="audition" onClick={() => m.audition()}>Audition</button></span>
      </div>
      {runs && <p class="unknown" id="runs">{RUNS[runs]} <button class="small" onClick={() => void code.stock()}>Back to the stock sounds</button></p>}
      <section class="card">
        <h2>Play</h2>
        <div class="pads" id="pads">{PADS.map(([name, drum], i) => <button key={drum} title={`note ${noteFor(drum, kit, u.gm909)}`} onClick={() => m.hit(drum)}>{name}<small class="mute">{PAD_KEYS[i]?.toUpperCase()}</small></button>)}</div>
        <p class="mute">On the computer’s keyboard: the keys under the names.</p>
      </section>
      {u.buffer ? <>
        <p id="source">These are the settings in the unit now ({programName(u.program).toLowerCase()}). Changes are to the sound being played. To keep them, store the program with WRITE on the unit.</p>
        <div class="drums" id="sounds">{KIT[kit].map(([title, drums]) => <DrumCard key={title} m={m} title={title} drums={drums} />)}</div>
        <p class="mute">Drag a knob up or down, or use the arrow keys. Positions are shown as on a clock face. Level has no CC on this unit: the page sets it through firmware 1.4, so a sequencer can’t.</p>
      </> : <p id="source">{m.linked ? "Reading the sound…" : "To see and change the sound’s settings, the page needs an answer from firmware 1.4."}</p>}
      {m.mode === "unit" && m.linked && <details id="ports"><summary>MIDI ports</summary><Ports m={m} /></details>}
    </>
  );
}

/** On the demo unit: what somebody standing at it could do. */
export function DemoHands({ m, save }: { m: Model; save(): void }) {
  const d = m.demoUnit, u = m.unit;
  if (!d || !u) return null;
  return (
    <div class="card demo bar" id="demobar" role="group" aria-label="The demo unit">
      <b>Demo unit</b><span class="mute">A made-up unit in your browser. Pretend to be at it:</span>
      <button id="demo-knob" class="small" onClick={() => d.turnKnob((KIT[u.kit][0]?.[1].BD?.Tune) as number, Math.floor(Math.random() * 128))}>Turn a knob</button>
      <button id="demo-program" class="small" onClick={() => d.pickProgram(12)}>Choose program 12</button>
      <button id="demo-save" class="small" onClick={save}>Save one program</button>
      <button id="demo-stock" class="small" onClick={() => void m.demo(!d.stock)}>{d.stock ? "Fit the 1.4 chip" : "Use the original firmware"}</button>
    </div>
  );
}
