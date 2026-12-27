/** The page's one source of truth: which unit, does it answer, what the drawn panel shows, and what a hand on the page does. What is sent, and when,
 *  is the driver's (device/unit.ts). */
import { useLive } from "jtx-panel-kit/app/live";
import { Link } from "jtx-panel-kit/core/link";
import { Log } from "jtx-panel-kit/core/log";
import type { MidiAccessLike } from "jtx-panel-kit/core/midi";
import { Refused } from "jtx-panel-kit/core/session";
import { keep, kept } from "jtx-panel-kit/core/store";
import { Topics } from "jtx-panel-kit/core/topics";
import { Asking } from "./asking.js";
import { DemoUnit } from "./demo.js";
import { Dumps } from "./device/files.js";
import { drumAt, FIRST, knobAt, type Positions, sectionOf, SWITCHES } from "./device/face.js";
import type { KeyId } from "./device/keypad.js";
import { shapeOf, DIGITS, getControl, isLevel, type Kit, lampLit, type Lamp, nudged, programName, PROGRAMS, SEGMENT, type SwitchId, VOLUME, WAYS, words } from "./device/map.js";
import { Restore } from "./device/store.js";
import { firmwareName, Unit } from "./device/unit.js";
import { Words } from "./device/words.js";

/** where the two ports are remembered, by name (the kit's own form) */
export const PORTS = "dstatdsp-ports";
/** and where the page before this one did, with their ids. It is only read: that page may still be in use at the same address. */
const OLD_PORTS = "drumstation-ports";
export const NEEDS = "Connect a unit, or the demo unit, first.";
export const HINT = "Drag a knob, move a switch or press a key on the panel.";
/** the volume can't be read from the unit, so the page starts low */
const VOLUME_START = 40;
/** What went wrong, as a sentence. */
export const why = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/([^.!?])$/, "$1.");

/** The ports chosen on the page before this one, once: only while nothing is remembered here. */
export function carryPorts() {
  if (kept(PORTS)) return;
  try {
    const was = JSON.parse(kept(OLD_PORTS) ?? "null") as { out?: { name?: unknown }; inp?: { name?: unknown } } | null, output = was?.out?.name, input = was?.inp?.name;
    if (typeof output === "string" && typeof input === "string" && output && input) keep(PORTS, JSON.stringify({ input, output }));
  } catch {
    // not what that page wrote: chosen by hand
  }
}

export class Model {
  readonly words = new Words();
  readonly log = new Log(this.words.describe);
  /** one for the page: what a unit held before a restore that broke off outlasts the connection */
  readonly restore = new Restore();
  /** one for the page: what a unit's own SAVE sent outlasts the connection */
  readonly dumps = new Dumps();
  readonly link: Link;
  readonly asking = new Asking(() => this.tell());
  /** what was done or turned last, in words */
  readout = HINT;
  /** the drawn Select switches. They follow the unit's own when one of those moves; a click here holds until then */
  at: Positions = { ...FIRST };
  /** which drum each card shows, by kit and title */
  picked: Record<string, string> = {};
  /** the first digit of a program number, typed on a unit whose keys can't be pressed */
  typed = "";
  private made: Unit | null = null;
  /** it is this tab's: only then does anything go out */
  private mine = false;
  private seen: Partial<Positions> = {};
  private seenKit: Kit | null = null;
  private readonly topics = new Topics<"state">();

  constructor(midi?: () => Promise<MidiAccessLike>) {
    carryPorts();
    this.link = new Link({
      name: "dstatdsp-unit", log: this.log, remember: PORTS,
      session: (port) => (this.made = new Unit(port, { words: this.words, restore: this.restore, dumps: this.dumps, demo: this.link.mode === "demo", say: (t) => this.say(t) })).session,
      begin: () => this.begin(this.made as Unit),
      end: () => this.made?.partWith(),
      last: () => this.made?.last(),
    }, midi);
    this.link.on(() => this.tell());
  }
  on(fn: () => void) { return this.topics.on("state", fn); }
  tell() { this.topics.tell("state"); }
  say(text: string) { this.readout = text; this.tell(); }

  // ---- the unit
  get unit(): Unit | null { return this.mine ? this.made : null; }
  get demoUnit() { return this.link.demo as DemoUnit | null; }
  get mode() { return this.link.mode; }
  /** It answers as firmware 1.4. One missed answer changes nothing yet: the page asks again. */
  get linked() { const u = this.unit; return !!u?.is14 && !u.gone && u.open; }
  /** It answers, and is something that this page wasn't written for. */
  get strange() { const u = this.unit; return !!u?.firmware && !u.is14; }
  /** A port is there and nothing answers: the original firmware, a cable, or the wrong port. */
  get silent() { return this.link.silent && !this.linked && !this.strange; }
  /** Notes, programs and files can be sent, answered or not. */
  get open() { return !!this.unit?.open && (this.mode === "demo" || this.link.ports?.link === "open"); }
  get status() {
    const u = this.unit, name = this.mode === "demo" ? "Demo unit" : (this.link.ports?.port.name ?? "");
    if (this.linked && u) return `${name} · firmware ${firmwareName(u.firmware as NonNullable<Unit["firmware"]>)}, channel ${u.channel}`;
    if (u?.gone && this.open) return "The unit stopped answering. Trying again…";
    return this.mode === "demo" && this.silent ? "Demo unit · original firmware, no answer" : this.link.words;
  }
  private begin(u: Unit): () => void {
    this.mine = true;
    this.at = { ...FIRST };
    this.seen = {};
    this.seenKit = null;
    this.typed = "";
    this.readout = HINT;
    const off = u.on(() => { this.follow(u); this.tell(); }), end = u.begin();
    return () => {
      this.mine = false;
      off();
      end();
    };
  }
  /** The drawn switches and the cards go with the unit's own switches and kit. */
  private follow(u: Unit) {
    if (!u.switches) this.seen = {};
    if (u.kit !== this.seenKit) {
      this.seenKit = u.kit;
      for (const id of SWITCHES) this.show(id);
    }
    for (const id of SWITCHES) {
      const now = u.switches?.[id] ?? -1;
      if (now < 0 || this.seen[id] === now) continue;
      this.seen[id] = this.at[id] = now;
      this.show(id);
    }
  }
  /** The card of that section shows the drum that its switch points at. */
  private show(id: SwitchId) {
    const kit = this.unit?.kit ?? 909, d = drumAt(kit, sectionOf(id), this.at);
    if (d) this.picked[kit + d.title] = d.drum;
  }

  demo(stock = false): boolean { return this.link.startDemo(new DemoUnit(stock)); }
  /** Only from a click: the browser may ask for permission. */
  async connect(): Promise<boolean> {
    if (!(await this.link.connect())) return false;
    const ports = this.link.ports;
    if (!ports) return false;
    if (!ports.ports("input").length || !ports.ports("output").length) this.link.say("No MIDI ports found. Plug in your MIDI interface: its ports then appear in the two lists.");
    // the unit that is left must let go of its keys first, and a transfer isn't cut off
    const choose = ports.choose.bind(ports);
    ports.choose = async (side, id) => {
      const job = this.link.holds;
      if (job) return this.link.say(`Not now: ${job}. Wait until that has ended.`);
      this.unit?.partWith();
      await choose(side, id);
    };
    return true;
  }
  /** Not while a transfer runs: it would be cut off half-way. */
  async disconnect(): Promise<boolean> {
    const job = this.link.holds;
    if (job) return this.link.say(`Not now: ${job}. Wait until that has ended.`), false;
    await this.link.disconnect();
    return true;
  }
  /** Why nothing can be started just now, said to the owner; false: go on. */
  private wait(): boolean {
    const u = this.unit;
    if (!u || !this.open) return this.say(NEEDS), true;
    if (u.locked) return this.say(`Wait: ${u.locked}.`), true;
    return false;
  }

  // ---- what the panel shows
  knob(key: string) { return knobAt(this.unit?.kit ?? 909, key, this.at); }
  value(cc: number | null): number {
    const u = this.unit;
    if (cc === VOLUME) return u?.volume ?? VOLUME_START;
    return u?.buffer && cc !== null ? getControl(u.buffer, cc) : 64;
  }
  lamp(l: Lamp): boolean {
    const u = this.unit;
    if (!this.linked || !u) return false;
    if (u.lamps !== null) return lampLit(u.lamps, l);
    return l === "program" || Number(l) === u.kit;
  }
  /** One of the display's two digits, a segment of it. */
  segment(digit: 0 | 1, s: keyof typeof SEGMENT): boolean {
    const u = this.unit, now = this.linked && u?.display && !this.typed ? u.display : [...(this.typed ? `${this.typed} ` : this.number)].map((c) => (c === " " ? 0 : c === "-" ? 1 : (DIGITS[Number(c)] as number)));
    return !!((now[digit] ?? 0) & (1 << SEGMENT[s]));
  }
  /** "07", or "--": not known. */
  get number() { return this.linked && this.unit ? String(this.unit.program).padStart(2, "0") : "--"; }
  /** What the drawn display shows, in letters: in the unit's menus it isn't the program's number. */
  get shown() { return ([0, 1] as const).map((d) => shapeOf((s) => this.segment(d, s), this.lamp("save"))).join(""); }
  get program() { return this.linked && this.unit ? programName(this.unit.program) : this.open ? "Program unknown" : "No unit"; }
  /** Write may be on Enable by this page. The lamp says what it really is. */
  get write() { return !!this.unit?.keys.write; }
  /** What a drawn knob is and where it stands, in the readout. */
  told(key: string) {
    const k = this.knob(key), u = this.unit;
    if (k.cc === null) return this.say(`${k.where} ${k.name}: not on the ${u?.kit ?? 909} kit.`);
    if (k.cc === VOLUME) return this.say("Volume · CC 7 · the page can’t read it from the unit.");
    this.say(`${k.where} · ${k.name} · ${u?.buffer ? words(k.name, this.value(k.cc)) : "not read"} · ${isLevel(k.cc) ? "no CC: written by firmware 1.4" : `CC ${k.cc}`}`);
  }

  // ---- a hand on the page
  /** May this control be turned now? If not, it says why. */
  may(cc: number | null): cc is number {
    if (cc === null || this.wait()) return false;
    if (cc === VOLUME || this.unit?.buffer) return true;
    this.say(this.linked ? "The sound is still being read." : "The page can’t read this unit, so it can’t turn its knobs. That needs firmware 1.4.");
    return false;
  }
  turn(cc: number, value: number) { if (this.may(cc)) this.unit?.set(cc, value); }
  /** An arrow key. The first one on the volume only says where the next will start. */
  step(cc: number, by: number): boolean {
    if (!this.may(cc)) return false;
    const u = this.unit as Unit;
    if (cc === VOLUME && u.volume === null) {
      u.volume = VOLUME_START;
      this.say(`The page can’t read the unit’s volume. The next press sets it, starting low, at ${VOLUME_START} of 127.`);
      return false;
    }
    u.set(cc, nudged(u.buffer, cc, this.value(cc), by));
    return true;
  }
  /** A knob is held: what is read meanwhile must not pull it back. */
  hold(on: boolean) { if (this.made) this.made.held = on; }
  pick(title: string, drum: string) { this.picked[(this.unit?.kit ?? 909) + title] = drum; this.tell(); }
  /** A Select switch moves on by one. */
  flip(id: SwitchId) {
    const ways = WAYS[id] as readonly string[], real = this.seen[id];
    this.at[id] = (this.at[id] + 1) % ways.length;
    this.show(id);
    this.say(`Selected: ${ways[this.at[id]]}.${real !== undefined && real !== this.at[id] ? ` The switch on the unit is still on ${ways[real]}: this one chooses what the panel here edits.` : ""}`);
  }
  choose(n: number) {
    if (this.wait()) return;
    this.typed = "";
    this.unit?.choose(n);
    this.say(`${programName(((n % PROGRAMS) + PROGRAMS) % PROGRAMS)} chosen.`);
  }
  hit(drum: string, kit?: Kit) { if (!this.wait()) this.unit?.hit(drum, kit); }
  setKit(kit: Kit): void {
    const u = this.unit;
    if (u?.hasKeys) return this.press(String(kit));
    if (!u) return this.say(NEEDS);
    u.kit = kit;
    this.follow(u);
    this.say(`Showing the ${kit} controls. Which kit a drum plays from depends on its note.`);
  }
  audition() {
    if (this.wait()) return;
    this.unit?.audition().then((t) => this.say(t), (e: unknown) => this.failed(e));
  }
  /** A key of the unit's panel: with 1.4p1 or later the unit's own key is pressed; before that, what the page can do in its place. */
  press(id: string, shift = false): void {
    const u = this.unit;
    if (id === "audition" && !(shift && u?.hasKeys)) return this.audition();
    if (this.wait() || !u) return;
    if (u.hasKeys) return id === "audition" ? this.holdAudition() : this.tap(id);
    if (id === "808" || id === "909") return this.setKit(id === "808" ? 808 : 909);
    if (id === "-" || id === "+") return this.choose(u.program + (id === "+" ? 1 : -1));
    if (!/^[0-9]$/.test(id)) return this.say("The page can press MODE only on a unit with firmware 1.4p1 or later. The Firmware tab shows how to put it in.");
    this.typed += id;
    if (this.typed.length < 2) return this.say(`Program ${this.typed}_`);
    const n = Number(this.typed);
    if (n < PROGRAMS) return this.choose(n);
    this.typed = "";
    this.say(`There is no program ${n}: they run from 00 to 39.`);
  }
  private tap(id: string) {
    const u = this.unit as Unit;
    u.keys.tap(id as KeyId).then((done) => {
      if (!done) return;
      const saving = u.lamps !== null && lampLit(u.lamps, "write") && ["+", "-", "808", "909"].includes(id);
      this.say(`${id === "-" ? "−" : id === "mode" ? "MODE" : id} pressed.${saving ? " The unit’s Write is on Enable, where + − 808 909 are for saving, not choosing." : ""}`);
    }, (e: unknown) => this.failed(e));
  }
  private holdAudition() {
    const u = this.unit as Unit, on = !u.keys.audition;
    u.keys.holdAudition(on).then((done) => done && this.say(on ? "AUDITION is held down: now press 0, + or −. Shift-click again to let go." : "AUDITION let go."), (e: unknown) => this.failed(e));
  }
  /** WRITE on the drawn panel: Enable is asked about first, since saving then overwrites programs. */
  async writeSwitch() {
    if (this.wait()) return;
    const u = this.unit as Unit;
    if (!u.hasKeys) return this.say("The page can move the Write switch only on a unit with firmware 1.4p1 or later. The Firmware tab shows how to put it in.");
    const on = !u.keys.write, here = u.keys.here;
    if (on && !(await this.asking.ask({ lines: ["Set Write to Enable?", "Until you set it back, saving from the MODE menu overwrites your stored programs."], yes: "Set to Enable", no: "Leave it" }))) return;
    if (this.unit !== u || u.keys.here !== here || this.wait()) return; // it went while the question stood, or another one is on its port
    try {
      if (!(await u.keys.setWrite(on))) return;
      this.say(on ? "Write: Enable. Set it back to Protect when you have saved." : "Write: as the switch on the unit is set.");
      u.soon();
    } catch (e) { this.failed(e); }
  }
  private failed(e: unknown) {
    if (this.unit?.keys.stuck) return this.say("The unit has not confirmed: a key may be held, and Write may be on Enable. Still trying. Switching the unit off and on also clears it.");
    this.say(e instanceof Refused ? `Wait: ${e.why}.` : why(e));
  }
  /** Stop talking. Not into a transfer: that has ended the voice already. */
  hush() {
    const u = this.unit;
    if (u && !(u.locked && u.loaded.running === "speech")) u.loaded.hush();
    this.tell();
  }
  /** The window lost the focus or the tab was hidden. */
  blur() { this.unit?.blur(); }
  /** The page goes: everything held is let go at once. */
  stop() { this.link.stop(); }
}
/** Draw again when the model changes. */
export const useModel = (m: Model) => useLive((again) => m.on(again), [m]);
