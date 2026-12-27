/** The Drum Station's front panel, laid out by eye from photos of a unit: places are near enough, not measured; the printed labels are as on the
 *  panel. The unit is 4400 wide and 440 high here, so it is drawn in parts, side by side: two rows on a wide window, one row that slides in its own
 *  box on a narrow one (style.css). */
import type { ComponentChildren } from "preact";
import { useMemo } from "preact/hooks";
import type { Section } from "../device/face.js";
import { type Lamp, SEGMENT, type SwitchId, WAYS, words } from "../device/map.js";
import { type Model, useModel } from "../model.js";
import { drag, stepOf } from "./bits.js";

const INK = "#f2f2ee", BLACK = "#141418", LIT = "#ff3b30";
const T = ({ x, y, s = 17, fill = INK, weight = 700, start, children }: { x: number; y: number; s?: number; fill?: string; weight?: number; start?: boolean; children: ComponentChildren }) => <text x={x} y={y} font-size={s} fill={fill} font-weight={weight} text-anchor={start ? "start" : "middle"}>{children}</text>;
/** the grey strip under a row of controls */
const Bar = ({ x, w, y, names }: { x: number; w: number; y: number; names: readonly (readonly [number, string])[] }) => <><rect x={x} y={y} width={w} height={34} fill="#7d7f84" />{names.map(([at, s]) => <T key={s} x={at} y={y + 25} s={22}>{s}</T>)}</>;
const Head = ({ x, w, s = 27, children }: { x: number; w: number; s?: number; children: ComponentChildren }) => <><rect x={x} y={20} width={w} height={46} fill="#e8721c" /><T x={x + w / 2} y={53} s={s}>{children}</T></>;

const PRESS = (go: (shift: boolean) => void) => ({
  onClick: (e: MouseEvent) => go(e.shiftKey),
  onKeyDown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!e.repeat) go(e.shiftKey); } },
});

function Knob({ m, k, x, y, r = 40, low = "0", high = "10" }: { m: Model; k: string; x: number; y: number; r?: number; low?: string; high?: string }) {
  const now = m.knob(k), v = m.value(now.cc), known = now.cc === 7 ? m.unit?.volume !== null : !!m.unit?.buffer;
  const dots = useMemo(() => Array.from({ length: 11 }, (_, i) => { const a = ((-145 + 29 * i) * Math.PI) / 180; return <circle key={i} cx={x + (r + 17) * Math.sin(a)} cy={y - (r + 17) * Math.cos(a)} r={i === 5 || i === 10 ? 4 : 3} fill={INK} />; }), [x, y, r]);
  const down = (e: PointerEvent) => {
    m.told(k);
    const cc = now.cc;
    if (!m.may(cc)) return;
    drag(e, v, (to) => { m.turn(cc, to); m.told(k); }, (on) => m.hold(on));
  };
  const keys = (e: KeyboardEvent) => {
    const by = stepOf(e.key);
    if (!by) return;
    e.preventDefault();
    if (now.cc === null || m.step(now.cc, by)) m.told(k);
  };
  return (
    <g>
      {dots}
      <g class={`control knob ${now.cc === null ? "off" : ""}`} data-k={k} tabindex={0} role="slider" aria-label={`Panel: ${now.cc === 7 ? "Volume" : `${now.where} ${now.name}`}`} aria-valuemin={0} aria-valuemax={127} aria-valuenow={v}
        aria-valuetext={now.cc === null ? "not on this kit" : !known ? "not read" : now.cc === 7 ? String(v) : words(now.name, v)} aria-disabled={now.cc === null} onPointerDown={down} onKeyDown={keys}>
        <circle class="cap" cx={x} cy={y} r={r + 5} fill="#050506" />
        <circle cx={x} cy={y} r={r - 2} fill="#b4b5b8" />
        <line x1={x} y1={y - 2} x2={x} y2={y - r + 6} stroke="#111" stroke-width={7} transform={`rotate(${((v / 127) * 290 - 145).toFixed(1)} ${x} ${y})`} />
      </g>
      <T x={x - r - 12} y={y + r + 24}>{low}</T><T x={x + r + 14} y={y + r + 24}>{high}</T>
    </g>
  );
}
function Key({ m, id, x, y, label = "", under = [], boxed, wide }: { m: Model; id: string; x: number; y: number; label?: string; under?: readonly string[]; boxed?: string; wide?: string }) {
  const held = id === "audition" && !!m.unit?.keys.audition, top = y + 27 + 17 * under.length;
  return (
    <g class={`control key ${held ? "held" : ""}`} data-b={id} tabindex={0} role="button" aria-label={`Panel: Key ${id === "-" ? "minus" : id === "+" ? "plus" : id === "audition" ? "AUDITION" : id === "mode" ? "MODE" : id}`} {...(id === "audition" ? { "aria-pressed": held } : {})} {...PRESS((shift) => m.press(id, shift))}>
      <rect class="cap" x={x - 48} y={y - 22} width={96} height={44} rx={9} fill="#a9a89f" stroke="#000" stroke-width={3} />
      {wide ? <T x={x} y={y + 8} s={21}>{wide}</T> : <T x={x} y={y + 10} s={30}>{label}</T>}
      {under.map((s, i) => <T key={s} x={x} y={y + 39 + 17 * i} s={16}>{s}</T>)}
      {boxed && <><rect x={x - 46} y={top} width={92} height={18} fill={INK} /><T x={x} y={top + 15} s={16} fill={BLACK}>{boxed}</T></>}
    </g>
  );
}
function Switch({ m, id, x, y }: { m: Model; id: SwitchId | "write"; x: number; y: number }) {
  const ways: readonly string[] = id === "write" ? ["as on the unit", "Enable"] : WAYS[id], at = id === "write" ? Number(m.write) : m.at[id];
  const name = { write: "Write", conga: "Conga", tom: "Toms", rs: "Rim / clap", hh: "Hi-hat", cy: "Cymbals", cg: "Congas / maracas / claves" }[id];
  return (
    <g class="control switch" data-s={id} tabindex={0} role="button" aria-label={`Panel: ${name} switch, ${ways[at]}`} {...PRESS(() => (id === "write" ? void m.writeSwitch() : m.flip(id)))}>
      <rect class="cap" x={x - 55} y={y - 20} width={110} height={40} rx={5} fill="#000" />
      <g class="thumb" style={{ transform: `translateX(${(at * 56) / (ways.length - 1)}px)` }}>
        <rect x={x - 51} y={y - 17} width={46} height={34} rx={3} fill="#3a3a40" />
        {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={x - 44 + 8 * i} y={y - 15} width={3} height={30} fill="#0c0c0e" />)}
      </g>
    </g>
  );
}
const Light = ({ m, id, x, y, r = 13 }: { m: Model; id: Lamp; x: number; y: number; r?: number }) => <circle data-l={id} cx={x} cy={y} r={r} fill={m.lamp(id) ? LIT : "#5a1016"} />;

const LINES = { a: [9, 0, 47, 0], b: [56, 9, 56, 43], c: [56, 61, 56, 95], d: [9, 104, 47, 104], e: [0, 61, 0, 95], f: [0, 9, 0, 43], g: [9, 52, 47, 52] } as const;
const Display = ({ m }: { m: Model }) => (
  <g id="seg" role="img" aria-label={`The unit's display: ${m.number}`} transform="skewX(-6)" stroke-width={13} stroke-linecap="round">
    {([0, 1] as const).map((d) => (Object.keys(LINES) as (keyof typeof SEGMENT)[]).map((s) => {
      const [x1, y1, x2, y2] = LINES[s], x = d ? 1350 : 1260;
      return <line key={d + s} data-seg={d + s} x1={x + x1} y1={138 + y1} x2={x + x2} y2={138 + y2} stroke={m.segment(d, s) ? LIT : "#5c171a"} />;
    }))}
  </g>
);

const KEYPAD: readonly (readonly [string, string, number, number])[] = [
  ["1", "DRUM SELECT", 815, 92], ["2", "FRONT CUT", 960, 92], ["3", "CONT / VELOCITY", 1108, 92], ["4", "NOTE-OFF REC", 815, 168], ["5", "GEN MIDI SET", 960, 168], ["6", "OUTPUT SET", 1108, 168],
  ["7", "ASSIGN BANK", 815, 244], ["8", "DISTORTION", 960, 244], ["9", "DEMO", 1108, 244],
];
const MODES: readonly (readonly [Lamp, string])[] = [["program", "PROGRAM"], ["rxChannel", "MIDI RX CH"], ["txChannel", "MIDI TX CH"], ["utility", "UTILITY"], ["save", "SAVE"]];
/** Volume, kit, keypad, display. */
const Master = ({ m }: { m: Model }) => (
  <Part name="Volume, drum kit, data entry and display" x={172} w={1416}>
    <rect x={175} y={20} width={1405} height={46} fill="#e8721c" />
    <T x={420} y={58} s={50} weight={900}>novation</T>
    <text x={960} y={58} font-size={46} fill={BLACK} text-anchor="middle" font-weight={300} letter-spacing={5}>DRUM STATION</text>
    <Knob m={m} k="vol" x={340} y={150} r={52} />
    <Key m={m} id="808" label="808" x={590} y={108} /><Key m={m} id="909" label="909" x={590} y={200} />
    <Light m={m} id={808} x={695} y={100} /><Light m={m} id={909} x={695} y={195} /><Light m={m} id="write" x={695} y={292} />
    <Bar x={195} w={535} y={244} names={[[345, "VOLUME"], [592, "DRUM KIT"]]} />
    <circle cx={380} cy={340} r={38} fill="#c9c9c9" /><circle cx={380} cy={340} r={26} fill="#000" />
    <Switch m={m} id="write" x={590} y={340} />
    <line x1={695} y1={312} x2={695} y2={365} stroke={INK} stroke-width={3} />
    <T x={550} y={385} s={18}>PROTECT</T><T x={672} y={385} s={18}>ENABLE</T>
    {KEYPAD.map(([id, under, x, y]) => <Key key={id} m={m} id={id} label={id} under={[under]} x={x} y={y} />)}
    <Key m={m} id="-" label="−" under={["SAVE TYPE"]} boxed="COMPARE" x={815} y={322} /><Key m={m} id="0" label="0" under={["TRIGGER", "START STOP"]} x={960} y={322} /><Key m={m} id="+" label="+" under={["SAVE"]} boxed="WRITE" x={1108} y={322} />
    <rect x={1182} y={80} width={385} height={225} rx={8} fill="#09090b" /><rect x={1205} y={122} width={210} height={135} fill="#4d0f12" />
    <Display m={m} />
    {MODES.map(([id, name], i) => <g key={id}><T x={1430} y={136 + 36 * i} start>{name}</T><Light m={m} id={id} x={1542} y={130 + 36 * i} r={10} /></g>)}
    <T x={1240} y={292}>EDIT ┘</T><T x={1340} y={292}>WRITE ┘</T>
    <Key m={m} id="audition" label="♪" under={["AUDITION"]} x={1275} y={322} /><Key m={m} id="mode" wide="SELECT" x={1458} y={322} />
    <path d="M1458 297 v-10 h70" fill="none" stroke={INK} stroke-width={3} />
    <Bar x={195} w={1385} y={400} names={[[380, "HEADPHONES"], [590, "WRITE"], [955, "DATA ENTRY"], [1270, "AUTO TRIGGER"], [1455, "MODE"]]} />
  </Part>
);

/** One part of the panel, its own piece of the drawing. */
const Part = ({ name, x, w, children }: { name: string; x: number; w: number; children: ComponentChildren }) => <svg class="part" viewBox={`${x} 0 ${w} 440`} style={{ flexGrow: w }} role="group" aria-label={name}><rect x={x} width={w} height={440} fill={BLACK} />{children}</svg>;
type Mark = readonly [x: number, y: number, s: number, text: string];
interface Block {
  s: Section; part: readonly [x: number, w: number]; head: readonly [x: number, w: number, name: string, size?: number];
  /** Tune and Level at the top, then what is below, by its printed knob */
  tune: number; level: number; low?: readonly (readonly [string, number])[]; select?: readonly (readonly [SwitchId, number])[]; marks?: readonly Mark[];
  top: readonly (readonly [number, string])[]; under: readonly (readonly [number, string])[];
}
const TOP = 140, LOW = 312, SELECT = 310;
const BLOCKS: readonly Block[] = [
  { s: "bd", part: [1588, 383], head: [1592, 375, "BASS DRUM"], tune: 1690, level: 1862, low: [["Attack", 1690], ["Decay", 1862]], top: [[1690, "TUNE"], [1862, "LEVEL"]], under: [[1690, "ATTACK / TONE"], [1862, "DECAY"]] },
  { s: "sd", part: [1971, 373], head: [1975, 365, "SNARE DRUM"], tune: 2070, level: 2245, low: [["Tone", 2070], ["Snappy", 2245]], top: [[2070, "TUNE"], [2245, "LEVEL"]], under: [[2070, "TONE"], [2245, "SNAPPY"]] },
  { s: "tom", part: [2344, 348], head: [2348, 340, "TOM TOMS"], tune: 2430, level: 2605, low: [["Decay", 2430]], select: [["tom", 2605]], marks: [[2560, 355, 17, "LOW"], [2560, 377, 17, "1"], [2605, 355, 17, "MID"], [2605, 377, 17, "2"], [2655, 355, 17, "HIGH"], [2655, 377, 17, "3"]], top: [[2430, "TUNE"], [2605, "LEVEL"]], under: [[2430, "DECAY"], [2605, "SELECT"]] },
  { s: "rs", part: [2692, 348], head: [2696, 340, "R’SHOT  H’CLAP  C’BELL", 24], tune: 2775, level: 2950, select: [["rs", 2935]], marks: [[2868, 358, 17, "R’SHT"], [2935, 358, 17, "H’CLP"], [3002, 358, 17, "C’BLL"]], top: [[2775, "TUNE"], [2950, "LEVEL"]], under: [[2935, "SELECT"]] },
  { s: "hh", part: [3040, 333], head: [3044, 325, "HI HAT"], tune: 3120, level: 3290, low: [["Decay", 3120]], select: [["hh", 3290]], marks: [[3245, 358, 17, "CLOSED"], [3340, 358, 17, "OPEN"]], top: [[3120, "TUNE"], [3290, "LEVEL"]], under: [[3120, "DECAY"], [3290, "SELECT"]] },
  { s: "cy", part: [3373, 308], head: [3377, 300, "CYMBALS"], tune: 3450, level: 3605, low: [["Decay", 3450]], select: [["cy", 3605]], marks: [[3570, 358, 17, "CRASH"], [3645, 358, 17, "RIDE"]], top: [[3466, "TUNE / TONE"], [3605, "LEVEL"]], under: [[3450, "DECAY"], [3605, "SELECT"]] },
  { s: "cg", part: [3681, 303], head: [3685, 295, "C’NGAS M’CAS CLAVES", 23], tune: 3755, level: 3905, select: [["conga", 3755], ["cg", 3905]], marks: [[3718, 352, 15, "LOW"], [3718, 373, 15, "1"], [3760, 352, 15, "MID"], [3760, 373, 15, "2"], [3805, 352, 15, "HIGH"], [3805, 373, 15, "3"], [3908, 352, 13, "C’NGAS M’CAS CL’VES"]], top: [[3755, "TUNE"], [3905, "LEVEL"]], under: [[3772, "CONGA SEL"], [3922, "SELECT"]] },
];
const Drum = ({ m, b }: { m: Model; b: Block }) => (
  <Part name={b.head[2]} x={b.part[0]} w={b.part[1]}>
    <Head x={b.head[0]} w={b.head[1]} s={b.head[3] ?? 27}>{b.head[2]}</Head>
    <Knob m={m} k={`${b.s}.Tune`} x={b.tune} y={TOP} low="−5" high="+5" /><Knob m={m} k={`${b.s}.Level`} x={b.level} y={TOP} />
    <Bar x={b.head[0]} w={b.head[1]} y={212} names={b.top} />
    {b.low?.map(([name, x]) => <Knob key={name} m={m} k={`${b.s}.${name}`} x={x} y={LOW} />)}
    {b.select?.map(([id, x]) => <Switch key={id} m={m} id={id} x={x} y={SELECT} />)}
    {b.marks?.map(([x, y, s, t]) => <T key={`${x}${t}`} x={x} y={y} s={s}>{t}</T>)}
    <Bar x={b.head[0]} w={b.head[1]} y={400} names={b.under} />
  </Part>
);
/** The end of the unit, with nothing to press. It is as wide as it takes for both rows to come out at the same size. */
const End = () => (
  <Part name="The end of the panel" x={3856} w={532}>
    <rect x={3862} y={20} width={520} height={46} fill="#e8721c" />
    <text x={4122} y={215} font-size={100} fill="#9ea1a8" text-anchor="middle" font-weight={700} font-style="italic" textLength={220} lengthAdjust="spacingAndGlyphs">ASM</text>
    <path d="M4050 190 C4080 95 4130 95 4140 185 S4200 275 4225 185" fill="none" stroke="#e8721c" stroke-width={9} />
    <T x={4122} y={300} s={17}>ANALOGUE SOUND MODELLING</T>
    <rect x={3862} y={400} width={520} height={34} fill="#7d7f84" />
  </Part>
);
export function Front({ m }: { m: Model }) {
  useModel(m);
  return (
    <div class={`front ${m.unit ? "" : "nobody"}`} id="front" role="group" aria-label="The Drum Station's front panel">
      <div class="parts"><Master m={m} />{BLOCKS.slice(0, 2).map((b) => <Drum key={b.s} m={m} b={b} />)}</div>
      <div class="parts">{BLOCKS.slice(2).map((b) => <Drum key={b.s} m={m} b={b} />)}<End /></div>
    </div>
  );
}
