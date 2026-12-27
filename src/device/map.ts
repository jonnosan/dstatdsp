/** The Drum Station's controls, and where each one sits in its memory. Facts only: nothing here sends anything.
 *
 *  A sound being played is 140 bytes, the edit buffer at data 0100. Controller numbers are the manual's controller map. ccmap.json holds, for
 *  each: [place in the buffer, bit mask, the field at controller value 0, at 64, at 127], measured. */
import ccmap from "./ccmap.json";

export type Kit = 909 | 808;
/** Every control of one drum: its name and its number. */
export type Controls = Readonly<Record<string, number>>;
export type Card = readonly [title: string, drums: Readonly<Record<string, Controls>>];
type Place = readonly [at: number, mask: number, low: number, middle: number, high: number];

/** How many bytes a sound is, and how many programs there are. */
export const BUFFER = 140, PROGRAMS = 40;
/** The programs from this number on are the owner's; those before are the factory's. */
export const FIRST_USER = 25;
/** Data memory that the page reads. */
export const AT = {
  buffer: 0x100, program: 0x21d, channel: 0x21e, /** bit 0: the 909 is on the General MIDI notes */ kits: 0x18b, /** the drum edited last on the unit */ drum: 0x6f,
  display: 0x237, lamps: 0x8f, /** the Select switches, in two bytes */ switches: 0x9c, switches2: 0xfd,
  /** the running check of sound chip writes */ check: 0x66,
  /** the stored programs and settings: what SAVE, all programs, sends */ store: 0xb000, storeSize: 2048,
  /** in PROGRAM memory: the note of each drum, with the 909 on the General MIDI notes, and with the 808 there */ notes909: 0x857, notes808: 0x7a1,
} as const;

const BARE: Record<Kit, readonly Card[]> = {
  909: [["Bass drum", { BD: { Tune: 76, Attack: 77, Decay: 78, Dist: 107, Pan: 106, "Front cut": 105 } }],
    ["Snare", { SD: { Tune: 79, Tone: 80, Snappy: 81, Dist: 110, Pan: 109, "Front cut": 108 } }],
    ["Toms", { Low: { Tune: 85, Decay: 86, Dist: 84, Pan: 83 }, Mid: { Tune: 90, Decay: 91, Dist: 89, Pan: 88 }, High: { Tune: 95, Decay: 96, Dist: 94, Pan: 93 } }],
    ["Rim / clap", { Rim: { Tune: 98, Pan: 97 }, Clap: { Tune: 100, Pan: 99 } }],
    ["Hi-hat", { Closed: { Tune: 102, Decay: 103, Dist: 101, Pan: 111 }, Open: { Tune: 104, Decay: 113, Pan: 112 } }],
    ["Cymbals", { Crash: { Tune: 115, Decay: 116, Pan: 114 }, Ride: { Tune: 118, Decay: 119, Pan: 117 } }]],
  808: [["Bass drum", { BD: { Tune: 23, Tone: 24, Decay: 25, Dist: 22, Pan: 21, "Front cut": 20 } }],
    ["Snare", { SD: { Tune: 29, Tone: 30, Snappy: 31, Dist: 28, Pan: 27, "Front cut": 26 } }],
    ["Toms", { Low: { Tune: 35, Decay: 36, Dist: 34, Pan: 33 }, Mid: { Tune: 40, Decay: 41, Dist: 39, Pan: 38 }, High: { Tune: 45, Decay: 46, Dist: 44, Pan: 43 } }],
    ["Rim / clap / cowbell", { Rim: { Tune: 48, Pan: 47 }, Clap: { Tune: 50, Pan: 49 }, Cowbell: { Tune: 53, Dist: 52, Pan: 51 } }],
    ["Hi-hat", { Closed: { Tune: 55, Decay: 56, Pan: 54 }, Open: { Tune: 58, Decay: 59, Pan: 57 } }],
    ["Cymbal", { Crash: { Tone: 61, Decay: 62, Pan: 60 } }],
    ["Congas / maracas / claves", { "Low conga": { Tune: 65, Dist: 64, Pan: 63 }, "Mid conga": { Tune: 68, Dist: 67, Pan: 66 }, "High conga": { Tune: 71, Dist: 70, Pan: 69 }, Maracas: { Tune: 73, Pan: 72 }, Claves: { Tune: 75, Pan: 74 } }]],
};

/** Level has no controller. It is a byte of the edit buffer like the others: 0 silent, 127 full; bit 7 is not level, it says that velocity
 *  moves the level (found in an emulator for all 27 drums). On firmware 1.4 the page writes it there. Here it has a number of its own,
 *  1000 + its place in the buffer. */
export const LEVEL = 1000;
export const isLevel = (cc: number) => cc >= LEVEL;
export const LEVELS: Record<Kit, Readonly<Record<string, number>>> = {
  909: { BD: 0x01, Rim: 0x07, SD: 0x0b, Clap: 0x11, Low: 0x15, Mid: 0x1a, Closed: 0x1f, High: 0x24, Crash: 0x29, Ride: 0x2e, Open: 0x33 },
  808: { BD: 0x38, Rim: 0x3e, Clap: 0x42, SD: 0x46, Closed: 0x4c, Low: 0x51, Open: 0x56, Mid: 0x5b, Crash: 0x5f, High: 0x65, Cowbell: 0x6a, "High conga": 0x6e, "Mid conga": 0x72, "Low conga": 0x76, Maracas: 0x7a, Claves: 0x7e },
};
export const VOLUME = 7;

/** The cards of each kit: title, then each drum with its controls, Level first. */
export const KIT = Object.fromEntries(([909, 808] as const).map((kit) => [kit, BARE[kit].map(([title, drums]) =>
  [title, Object.fromEntries(Object.entries(drums).map(([drum, c]) => [drum, { Level: LEVEL + (LEVELS[kit][drum] as number), ...c }]))] as const)])) as unknown as Record<Kit, readonly Card[]>;

const PLACES: Record<number, Place> = { ...(ccmap as unknown as Record<number, Place>) };
for (const kit of [909, 808] as const) for (const at of Object.values(LEVELS[kit])) PLACES[LEVEL + at] = [at, 127, 0, 64, 127];
/** Every control of the edit buffer, in number order: the controllers, then the levels. */
export const ALL: readonly number[] = Object.keys(PLACES).map(Number);
export const isControl = (cc: number) => cc in PLACES;
const placeOf = (cc: number): Place => {
  const p = PLACES[cc];
  if (!p) throw new RangeError(`no control ${cc}`);
  return p;
};

export interface Named { kit: Kit; title: string; drum: string; control: string; /** its card shows more than one drum */ several: boolean }
const NAMES = new Map<number, Named>();
for (const kit of [909, 808] as const) for (const [title, drums] of KIT[kit]) for (const [drum, controls] of Object.entries(drums)) for (const [control, cc] of Object.entries(controls))
  NAMES.set(cc, { kit, title, drum, control, several: Object.keys(drums).length > 1 });
/** Which drum and which knob a number is. */
export const nameOf = (cc: number): Named | null => NAMES.get(cc) ?? null;

// ---- notes
/** The note that plays each drum. Each program says which kit sits on the General MIDI notes (36 and up); the other kit is on 22 to 34.
 *  Cowbell, congas, maracas and claves keep their notes. Each was checked in an emulator. */
const ON_GM: Record<string, number> = { BD: 36, SD: 38, Low: 41, Mid: 45, High: 48, Rim: 37, Clap: 39, Closed: 42, Open: 46, Crash: 49, Ride: 51 };
const BELOW: Record<string, number> = { BD: 24, SD: 26, Low: 28, Mid: 29, High: 31, Rim: 25, Clap: 27, Closed: 30, Open: 34, Crash: 32, Ride: 33 };
const FIXED: Record<string, number> = { Cowbell: 56, "Low conga": 64, "Mid conga": 63, "High conga": 62, Maracas: 70, Claves: 75 };
/** @param gm909 the program has the 909 on the General MIDI notes */
export const noteFor = (drum: string, kit: Kit, gm909: boolean): number => {
  const n = FIXED[drum] ?? ((kit === 909) === gm909 ? ON_GM : BELOW)[drum];
  if (n === undefined) throw new RangeError(`no drum ${drum}`);
  return n;
};
export const isFixedNote = (n: number) => Object.values(FIXED).includes(n);
/** The unit's own numbers for the drum edited last: 0 to 10 the 909, 11 to 21 the 808. */
export const DRUMS: Record<Kit, readonly string[]> = { 909: Object.keys(ON_GM), 808: ["BD", "SD", "Low", "Mid", "High", "Rim", "Clap", "Cowbell", "Closed", "Open", "Crash"] };

// ---- values and fields
const shiftOf = (mask: number) => (mask === 0xf0 ? 4 : 0);
/** The field a controller value gives, from the three measured points. */
export function fieldFor(cc: number, value: number): number {
  const [, mask, a, b, c] = placeOf(cc), s = shiftOf(mask), lo = a >> s, mid = b >> s, hi = c >> s;
  return Math.round(value <= 64 ? lo + ((mid - lo) * value) / 64 : mid + ((hi - mid) * (value - 64)) / 63);
}
export function setControl(buffer: Uint8Array, cc: number, value: number) {
  const [at, mask] = placeOf(cc);
  buffer[at] = ((buffer[at] ?? 0) & ~mask) | ((fieldFor(cc, value) << shiftOf(mask)) & mask);
}
/** The controller value to show for what the buffer holds: the middle of the values that give that field. */
export function getControl(buffer: Uint8Array, cc: number): number {
  const [at, mask] = placeOf(cc), field = ((buffer[at] ?? 0) & mask) >> shiftOf(mask);
  let best: number[] = [], gap = Infinity;
  for (let v = 0; v < 128; v++) {
    const d = Math.abs(fieldFor(cc, v) - field);
    if (d < gap) (gap = d), (best = [v]);
    else if (d === gap) best.push(v);
  }
  for (const v of [64, 0, 127]) if (best.includes(v)) return v;
  return best[best.length >> 1] as number;
}
/** One arrow press: the next value that the control can hold (some have fewer than 128). */
export function nudged(buffer: Uint8Array | null, cc: number, value: number, step: number): number {
  if (!buffer || !isControl(cc)) return value + step;
  const copy = buffer.slice();
  for (let v = value + step; v >= 0 && v <= 127; v += step) {
    setControl(copy, cc, v);
    if (getControl(copy, cc) !== value) return v;
  }
  return value + step;
}
/** A knob's position in words. */
export function words(control: string, v: number): string {
  if (control === "Pan") return v === 64 ? "centre" : (v < 64 ? "L " : "R ") + Math.round(Math.abs(v - 64) / 0.63);
  if (control === "Dist") return String(Math.round((v * 15) / 127) || "off");
  if (control === "Level") return v ? `${(v / 12.7).toFixed(1)} of 10` : "silent";
  if (control === "Front cut") { const ms = Math.round((v * 99) / 127); return ms ? `${ms} ms` : "off"; }
  const h = (7 + (v / 127) * 10) % 12, half = Math.round(h * 2) / 2, w = Math.floor(half) || 12;
  return w + (half % 1 ? ":30" : " o’clock");
}
/** "909 Toms, Low, Tune 12 o’clock": a control, and its value if the buffer is known. */
export function sayControl(cc: number, buffer: Uint8Array | null): string {
  const n = nameOf(cc);
  return n ? `${n.kit} ${n.title}${n.several ? `, ${n.drum}` : ""}, ${n.control} ${words(n.control, buffer ? getControl(buffer, cc) : 64)}` : `controller ${cc}`;
}
export const programName = (p: number) => `${p < FIRST_USER ? "Factory" : "User"} program ${String(p).padStart(2, "0")}`;

// ---- the front panel
/** The panel's keys as [row, column], for command 66. */
export const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  909: [224, 0], 808: [208, 0], mode: [112, 0], 9: [224, 1], "-": [208, 1], 0: [176, 1], "+": [112, 1], 1: [224, 2], 2: [208, 2], 3: [176, 2], 4: [112, 2], 5: [224, 3], 6: [208, 3], 7: [176, 3], 8: [112, 3],
};
/** The bits of a display digit, by segment, and the digits 0 to 9. */
export const SEGMENT = { a: 2, b: 3, c: 4, d: 7, e: 5, f: 1, g: 0 } as const;
/** What a digit's lit segments look like, for those who can't see them. A 5 and an S are the same: `text` says that letters are expected. */
const SHAPES: Readonly<Record<string, string>> = {
  "": " ", abcdef: "0", bc: "1", abdeg: "2", abcdg: "3", bcfg: "4", acdfg: "5", acdefg: "6", abc: "7", abcf: "7", abcdefg: "8", abcdfg: "9", abcfg: "9", cdefg: "b", abcefg: "A", adef: "C", bcdeg: "d", adefg: "E", aefg: "F",
  bcefg: "H", cefg: "h", def: "L", ceg: "n", cdeg: "o", abefg: "P", eg: "r", defg: "t", bcdef: "U", g: "-",
};
export function shapeOf(lit: (segment: keyof typeof SEGMENT) => boolean, text = false): string {
  const c = SHAPES[(["a", "b", "c", "d", "e", "f", "g"] as const).filter(lit).join("")] ?? "?";
  return text && c === "5" ? "S" : c;
}
export const DIGITS: readonly number[] = [0xbe, 0x18, 0xad, 0x9d, 0x1b, 0x97, 0xb7, 0x1e, 0xbf, 0x9f];
/** The lamp byte's bits: a lamp is lit when its bit is LOW. */
export const LAMPS = { 909: 0x01, write: 0x02, save: 0x04, utility: 0x08, txChannel: 0x10, rxChannel: 0x20, program: 0x40, 808: 0x80 } as const;
export type Lamp = keyof typeof LAMPS;
export const lampLit = (lamps: number, l: Lamp) => !(lamps & LAMPS[l]);

/** Where the unit's own Select switches are: a position from 0, or -1 where the switches don't say. */
export const WAYS = { tom: ["Low", "Mid", "High"], rs: ["Rim", "Clap", "Cowbell"], hh: ["Closed", "Open"], cy: ["Crash", "Ride"], conga: ["Low", "Mid", "High"], cg: ["Congas", "Maracas", "Claves"] } as const;
export type SwitchId = keyof typeof WAYS;
export function switchesOf(a: number, b: number): Record<SwitchId, number> {
  const right = a >> 4, all = { tom: (a & 3) - 1, rs: ((a >> 2) & 3) - 1, cg: right ? Math.max(0, right - 3) : -1, conga: right > 3 ? -1 : right - 1, hh: (b >> 4) & 1, cy: (b >> 2) & 1 };
  for (const id of Object.keys(all) as SwitchId[]) if (all[id] >= WAYS[id].length) all[id] = -1;
  return all;
}

// ---- the bass drum's wave
/** The first kit's bass drum plays one cycle of 256 words from here in the sound chip's data memory. */
export const WAVE_AT = 0x500;
export type Shape = "sine" | "drive" | "triangle";
export function wave(shape: Shape, drive = 3): number[] {
  return Array.from({ length: 256 }, (_, k) => {
    const s = Math.sin((2 * Math.PI * k) / 256);
    const v = shape === "triangle" ? -(2 / Math.PI) * Math.asin(s) : shape === "drive" ? -Math.tanh(drive * s) / Math.tanh(drive) : -s;
    return Math.round(32000 * v) & 0xffff;
  });
}

/** The knobs that the 606 kit follows, in the order they are sent. In the middle it sounds as it was made. */
export const KNOBS_606: readonly number[] = [...new Set((["808", "909"] as const).flatMap((k) => KIT[k].flatMap(([, drums]) => Object.entries(drums)
  .filter(([drum]) => !(drum in FIXED)).flatMap(([, c]) => Object.entries(c).filter(([name]) => ["Tune", "Decay", "Snappy"].includes(name)).map(([, cc]) => cc))))), 61];
