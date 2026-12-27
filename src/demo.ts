/** The demo unit: a model of a Drum Station that answers like one, so the whole page works with nothing connected. It holds no maker's data: its
 *  programs and sounds are made up here. It can also behave as a stock unit, which ignores everything that firmware 1.4 added. */
import { tellAll } from "jtx-panel-kit/core/port";
import { Simulator } from "jtx-panel-kit/core/simulator";
import { later } from "jtx-panel-kit/core/timer";
import { DemoSound } from "./demosound.js";
import { AT, BUFFER, DIGITS, DRUMS, isControl, KEYS, KIT, type Kit, LAMPS, LEVELS, nameOf, noteFor, PROGRAMS, setControl, wave, WAVE_AT } from "./device/map.js";
import { allDump, CMD, controller, DATA, dataOf, ENTRY, isOurs, JUMP, looksLikeDump, LOOP, message, oneDump, programChange } from "./device/messages.js";
import { KIT606, SPEECH } from "./device/programs.js";
import { IMAGE_ANSWERS } from "./firmware.js";

/** The unit's main loop, near enough: a reply comes some milliseconds after its question. */
const LOOP_MS = 4;
const AUDITION = 1, WRITE = 2;
/** The notes of the unit's 22 drums, with the 909 on the General MIDI notes and with the 808 there. */
const NOTES = [true, false].map((gm909) => ([909, 808] as const).flatMap((kit) => DRUMS[kit].map((d) => noteFor(d, kit, gm909)))) as [number[], number[]];

/** What a demo unit's store starts with. */
const made = (i: number) => (i * 7) & 255;
/** A dump of all programs that a demo unit gave: mostly its own made-up bytes. It must never be put into a real unit. */
export const fromDemo = (dump: Uint8Array) => { const d = dataOf(dump); return d.length === AT.storeSize && d.filter((b, i) => b === made(i)).length > AT.storeSize / 2; };

function sounds(): Uint8Array[] {
  const all = (Object.keys(KIT) as unknown as Kit[]).flatMap((k) => KIT[k].flatMap(([, drums]) => Object.values(drums).flatMap((c) => Object.entries(c))));
  return Array.from({ length: PROGRAMS }, (_, p) => {
    const b = new Uint8Array(BUFFER);
    for (const [name, cc] of all) {
      const swing = p ? ((p * 37 + cc * 11) % 41) - 20 : 0;
      setControl(b, cc, name === "Level" ? 100 + swing : name === "Dist" ? (p % 5 === 4 ? 60 : 0) : name === "Front cut" ? 0 : Math.max(0, Math.min(127, 64 + swing)));
    }
    for (const kit of Object.values(LEVELS)) for (const at of Object.values(kit)) b[at] = (b[at] ?? 0) | 0x80; // velocity moves the level
    return b;
  });
}

export class DemoUnit extends Simulator {
  readonly name = "Demo unit";
  readonly ram = new Uint8Array(0x10000);
  /** the sound chip's data memory */
  readonly dsp = new Uint16Array(DATA);
  /** which program of ours runs in the sound chip */
  kind: "606" | "speech" | "other" | null = null;
  /** every note it was sent, or played by AUDITION */
  readonly played: number[] = [];
  /** the last dump it was sent */
  received: Uint8Array | null = null;
  private readonly code = new Uint32Array(DATA);
  private readonly programs = sounds();
  private typed: number | null = null;
  private keyDown = false;
  private auditioning: number | null = null;
  private writeOn = false;
  private readonly hearers = new Set<(m: Uint8Array) => void>();
  private readonly sound = new DemoSound(this);

  /** @param stock with its original firmware: it plays and changes, and answers nothing */
  constructor(readonly stock = false) {
    super(LOOP_MS, { queue: 64 });
    this.dsp.set(wave("sine"), WAVE_AT);
    this.load(0);
    this.ram[AT.channel] = 10;
    this.ram[AT.switches] = 0x15; // low, rim, low conga
    for (let i = 0; i < AT.storeSize; i++) this.ram[AT.store + i] = made(i);
    this.show();
  }
  get channel() { return this.ram[AT.channel] ?? 10; }
  get program() { return this.ram[AT.program] ?? 0; }
  get gm909() { return !!((this.ram[AT.kits] ?? 0) & 1); }
  /** the sound being played */
  get buffer() { return this.ram.subarray(AT.buffer, AT.buffer + BUFFER); }
  get sounding() { return this.sound.sounding; }

  override listen(fn: (m: Uint8Array) => void) {
    this.hearers.add(fn);
    const off = super.listen(fn);
    return () => (this.hearers.delete(fn), off());
  }
  override close() {
    super.close();
    this.hearers.clear();
    this.sound.close();
  }
  /** Sent by itself, not as an answer. */
  private emit(m: Uint8Array, ms = LOOP_MS) {
    later(() => { if (!this.faults.silent) tellAll(this.hearers, m); }, ms);
  }

  // ---- what a person at the unit would do
  /** The Select switches, as the unit keeps them (`switchesOf`). */
  moveSwitches(a: number, b: number) { this.ram[AT.switches] = a; this.ram[AT.switches2] = b; }
  turnKnob(cc: number, value: number) {
    const n = nameOf(cc);
    if (!n) return;
    setControl(this.buffer, cc, value);
    this.ram[AT.drum] = (n.kit === 909 ? 0 : 11) + DRUMS[n.kit].indexOf(n.drum);
    this.show();
    this.emit(controller(this.channel, cc, value));
  }
  pickProgram(p: number) { this.load(p); this.show(); this.emit(programChange(this.channel, p)); }
  /** MODE, SAVE, one program. */
  saveOnUnit() { this.emit(oneDump(this.buffer), 50); }
  /** MODE, SAVE, SA: all programs and settings. */
  saveAllOnUnit() { this.emit(allDump(this.ram.subarray(AT.store, AT.store + AT.storeSize)), 50); }

  // ---- inside
  private load(p: number) {
    this.ram[AT.program] = p;
    this.buffer.set(this.programs[p] as Uint8Array);
    this.ram[AT.kits] = p % 2 ? 0 : 1;
    this.ram[AT.drum] = 0;
  }
  private show() {
    const two = String(this.program).padStart(2, "0");
    this.ram[AT.display] = DIGITS[this.typed ?? Number(two[0])] as number;
    this.ram[AT.display + 1] = this.typed === null ? (DIGITS[Number(two[1])] as number) : 0;
    this.ram[AT.lamps] = 0xff & ~(LAMPS.program | ((this.ram[AT.drum] ?? 0) < 11 ? LAMPS[909] : LAMPS[808]) | (this.writeOn ? LAMPS.write : 0));
  }
  private keys(row: number, mask: number, flags: number) {
    this.writeOn = !!(flags & WRITE);
    const id = Object.entries(KEYS).find(([, [r, c]]) => r === row && mask === 1 << c)?.[0];
    if (id && !this.keyDown) {
      if (/^[0-9]$/.test(id)) {
        if (this.typed !== null) { this.load(this.typed * 10 + Number(id)); this.typed = null; }
        else if (Number(id) < 4) this.typed = Number(id);
      } else if (id === "+" || id === "-") { this.load((this.program + (id === "+" ? 1 : PROGRAMS - 1)) % PROGRAMS); this.typed = null; }
      else if (id !== "mode") this.ram[AT.drum] = id === "808" ? 11 : 0;
    }
    this.keyDown = !!id;
    if (flags & AUDITION && this.auditioning === null) {
      const note = NOTES[this.gm909 ? 0 : 1][this.ram[AT.drum] ?? 0] as number;
      this.auditioning = note;
      this.played.push(note);
      this.sound.play(note, 127);
    }
    if (!(flags & AUDITION) && this.auditioning !== null) { this.sound.release(this.auditioning); this.auditioning = null; }
    this.show();
  }
  protected loop() { /* nothing goes on by itself */ }
  protected short(m: Uint8Array) {
    const kind = (m[0] ?? 0) & 0xf0, n = m[1] ?? 0, v = m[2] ?? 0;
    if (((m[0] ?? 0) & 15) + 1 !== this.channel) return;
    if (kind === 0x80 || (kind === 0x90 && !v)) this.sound.release(n);
    else if (kind === 0x90) { this.played.push(n); this.sound.play(n, v); }
    else if (kind === 0xb0) {
      this.sound.controller(n, v);
      if (isControl(n)) setControl(this.buffer, n, v);
    } else if (kind === 0xc0 && n < PROGRAMS) { this.load(n); this.typed = null; this.show(); }
  }
  protected answer(m: Uint8Array): Uint8Array | null {
    if (!isOurs(m)) { if (looksLikeDump(m)) this.received = m; return null; }
    if (this.stock) return null;
    const cmd = m[6] ?? 0, d = dataOf(m), hi = d[0] ?? 0, lo = d[1] ?? 0, at = hi * 256 + lo, reply = (data: Iterable<number>) => message(cmd + 0x10, data);
    if (cmd === CMD.ping) return reply([IMAGE_ANSWERS.version, IMAGE_ANSWERS.patch]);
    if (d.length < (cmd === CMD.keys ? 3 : 2)) return null;
    if (cmd === CMD.keys) { this.keys(hi, lo, d[2] ?? 0); return reply([hi, lo]); }
    if (cmd === CMD.peek || cmd === CMD.program) {
      if (d.length < 3) return null;
      // of the program chip only the two note tables, in the demo's own numbers
      const byte = (i: number) => (cmd === CMD.peek ? this.ram[(at + i) & 0xffff] : at >= AT.notes909 ? NOTES[0][at - AT.notes909 + i] : NOTES[1][at - AT.notes808 + i]) ?? 0;
      return reply([hi, lo, ...Array.from({ length: d[2] || 256 }, (_, i) => byte(i))]);
    }
    if (cmd === CMD.poke) {
      for (let i = 2; i < d.length; i++) this.ram[(at + i - 2) & 0xffff] = d[i] as number;
      const end = (at + d.length - 2) & 0xffff;
      return reply([end >> 8, end & 255]);
    }
    if (cmd !== CMD.chip && cmd !== CMD.chipAsked) return null;
    const end = this.toChip(at, d);
    return cmd === CMD.chipAsked ? reply([end >> 8, end & 255]) : null;
  }
  /** A write to the sound chip. Returns the address after it. */
  private toChip(at: number, d: number[]): number {
    const [one, two] = [AT.check, AT.check + 1];
    for (const b of d) {
      this.ram[one] = (this.ram[one] ?? 0) + b;
      this.ram[two] = (this.ram[two] ?? 0) + (this.ram[one] ?? 0);
    }
    let a = at;
    if (at & DATA) for (let i = 2; i + 1 < d.length; i += 2) this.dsp[a++ & (DATA - 1)] = (d[i] as number) * 256 + (d[i + 1] as number);
    else for (let i = 2; i + 2 < d.length; i += 3) this.code[a++ & (DATA - 1)] = (d[i] as number) * 65536 + (d[i + 1] as number) * 256 + (d[i + 2] as number);
    // it only notes which program it is, and whether the stock loop has been changed to jump to it
    if (at === LOOP && d.length === 5) {
      const is = (words: readonly number[]) => words.every((w, i) => this.code[ENTRY + i] === w);
      this.sound.release();
      this.kind = this.code[LOOP] !== JUMP ? null : is(KIT606) ? "606" : is(SPEECH) ? "speech" : "other";
    }
    return a;
  }
}
