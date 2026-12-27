/** A Drum Station over the kit's Session: what it last said, and everything the page can do with it. The demo unit is driven the same way.
 *
 *  - A unit with its original firmware never answers. It still takes notes, controllers, program changes and dumps, so those go straight to the
 *    port; everything that needs an answer is a job of the session.
 *  - A transfer has the unit to itself: no poll, no knob, no key and no note gets in between (`ownOnly`). What waits is sent before it, and a note
 *    or speech is ended first.
 *  - Controller values go out 35 ms apart, the newest of each control: sent back to back, the unit drops some. */
import type { Port } from "jtx-panel-kit/core/port";
import { type Exchange, NoAnswer, Refused, Session } from "jtx-panel-kit/core/session";
import { every, later, sleep } from "jtx-panel-kit/core/timer";
import { Topics } from "jtx-panel-kit/core/topics";
import { Pacer, sendPaced } from "../pace.js";
import { ask, Moved, PortBack } from "./ask.js";
import { Dumps, type Table } from "./files.js";
import { Keypad } from "./keypad.js";
import { Loaded } from "./loaded.js";
import {
  ALL, AT, BUFFER, getControl, isControl, isLevel, type Kit, LEVEL, nameOf, noteFor, PROGRAMS, setControl, sayControl, switchesOf, type SwitchId, VOLUME,
} from "./map.js";
import {
  chipAsked, controller, DATA, isOurs, looksLikeDump, noteOff, noteOn, peek, pingRequest, poke, programChange, readProgram, tableParts,
} from "./messages.js";
import { writeChecked } from "./chip.js";
import { Restore, type RestoreHooks, type Restored } from "./store.js";
import { type Purpose, Words } from "./words.js";

export interface Firmware { version: number; patch: number }
/** What the page is written for. */
export const VERSION = 14;
export const firmwareName = (f: Firmware) => (f.version === VERSION ? `1.4${f.patch ? `p${f.patch}` : ""}` : `build ${f.version}`);
export const GAP_MS = 35, POLL_MS = 1500, SOON_MS = 250, PING_MS = 1200;
/** Misses one after another before the unit counts as gone: it may have been switched off, and then nothing of ours is in it. */
const GONE = 3;
/** A unit that never answered is asked again this seldom: it is a stock one, or not there yet. */
const STOCK_MS = 10_000;
/** What was read before a change made on the page had arrived must not undo it on the screen. */
const SETTLE_MS = 600;
/** A controller from the unit this soon after one of ours may be ours coming back. */
const ECHO_MS = 500;
/** How often a sound is read again when the program changed meanwhile. */
const READS = 4;
const DRUM_WORDS: Record<string, string> = { BD: "bass drum", SD: "snare", Low: "low tom", Mid: "mid tom", High: "high tom", Closed: "closed hi-hat", Open: "open hi-hat" };

export interface UnitOptions {
  /** the words of the page's log: the same object that its `Log` was made with */
  words?: Words;
  /** the demo unit */
  demo?: boolean;
  /** one for the page: it remembers what a unit held before a restore that broke off */
  restore?: Restore;
  /** the tab is hidden: no polling */
  hidden?: () => boolean;
  /** one for the page: what the unit sends by its own SAVE menu */
  dumps?: Dumps;
  /** something for the owner to read, not asked for by them just now */
  say?: (text: string) => void;
}

export class Unit {
  readonly session: Session;
  readonly keys: Keypad;
  readonly loaded: Loaded;
  readonly dumps: Dumps;
  readonly demo: boolean;
  /** null until it has answered: a stock unit never does */
  firmware: Firmware | null = null;
  channel = 10;
  program = 0;
  /** the program has the 909 on the General MIDI notes */
  gm909 = true;
  /** the drum edited last on the unit (`DRUMS`), and the kit it belongs to */
  drum: number | null = null;
  /** which kit is shown. It follows the unit; a page may set it where there is no key to press */
  kit: Kit = 909;
  /** the display's two digits as bits (`SEGMENT`), and the lamp byte (`lampLit`) */
  display: readonly number[] | null = null;
  lamps: number | null = null;
  switches: Record<SwitchId, number> | null = null;
  /** the sound being played, 140 bytes (`getControl`), or null: not read */
  buffer: Uint8Array | null = null;
  /** the volume last sent; the unit can't be asked */
  volume: number | null = null;
  /** the control turned last on this page: AUDITION plays its drum */
  touched: number | null = null;
  /** a control is held on the page: no polling */
  held = false;
  /** polls missed one after another */
  misses = 0;

  private readonly topics = new Topics<"state">();
  private readonly words: Words;
  private readonly restoring: Restore;
  private readonly pacer: Pacer<number>;
  private readonly hidden: () => boolean;
  private readonly say: (text: string) => void;
  private heardAt = -Infinity;
  private owed: { off: Uint8Array; cancel: () => void } | null = null;
  /** counts the changes of program and of unit, so that a reading or a value meant for the old one is dropped */
  private turn = 0;
  /** the connection was broken in the middle of a long job: it goes no further */
  private cut = false;
  private fresh = true;
  private live = false;
  private asking = false;
  private askedAt = -Infinity;
  private soonOff: (() => void) | null = null;

  constructor(port: Port, o: UnitOptions = {}) {
    this.demo = o.demo ?? false;
    this.words = o.words ?? new Words();
    this.dumps = o.dumps ?? new Dumps();
    this.restoring = o.restore ?? new Restore();
    this.hidden = o.hidden ?? (() => typeof document !== "undefined" && document.hidden);
    this.say = o.say ?? (() => undefined);
    const heard = (d: number[] | undefined) => {
      if (d) this.firmware = { version: d[0] as number, patch: d[1] as number };
      return d;
    };
    this.session = new Session(port, { message: pingRequest.message, match: (m) => heard(pingRequest.match(m)) }, PING_MS, undefined, { ownOnly: true });
    this.keys = new Keypad({
      get hasKeys() { return self.hasKeys; }, get locked() { return self.locked; },
      run: (fn) => this.session.run(fn), send: (m) => this.send(m), look: (x) => ((this.heardAt = -Infinity), this.read(x, false)), tell: () => this.tell(),
    });
    const self = this;
    this.loaded = new Loaded(this);
    this.pacer = new Pacer({
      gapMs: GAP_MS,
      send: (cc, v) => (isLevel(cc) ? this.level(cc, v) : this.send(controller(this.channel, cc, v))),
      failed: (e) => this.say(`Not sent: ${e instanceof Error ? e.message : String(e)}`),
    });
  }

  on(fn: () => void) { return this.topics.on("state", fn); }
  tell() { this.topics.tell("state"); }
  /** It answers as firmware 1.4. */
  get is14() { return this.firmware?.version === VERSION; }
  /** 1.4p1 or later: panel keys, and writes to the sound chip that are checked. */
  get hasKeys() { return this.is14 && (this.firmware?.patch ?? 0) >= 1; }
  /** A port is there. It says nothing about an answer. */
  get open() { return this.session.status.phase !== "closed" && this.session.status.phase !== "unplugged"; }
  /** It answered once and has stopped. */
  get gone() { return !!this.firmware && this.misses >= GONE; }
  /** Why nothing can be started just now, or null. */
  get locked() { return this.session.busy.holds("controls"); }
  private get free() { return this.open && !this.locked; }

  /** One message out, now. */
  send(m: Uint8Array) {
    if (!this.open) throw new Error("Not connected.");
    this.session.port.send(m);
  }
  /** Asking under a name for the log (words.ts). */
  as(purpose: Purpose, x: Exchange): Exchange {
    return (m, match, ms, soft) => {
      this.words.purpose = purpose;
      return x(m, match, ms, soft).finally(() => (this.words.purpose = null));
    };
  }
  /** Sound chip writes, under a name for the log. */
  sendAs(purpose: Purpose) {
    return (m: Uint8Array) => {
      if (this.cut) throw new PortBack();
      this.words.purpose = purpose;
      try { this.send(m); } finally { this.words.purpose = null; }
    };
  }

  // ---- while it is connected
  /** The unit is this tab's: read it now and go on doing so. Returns what ends it. Nothing is sent before this but what a caller asks for. */
  begin(): () => void {
    this.live = true;
    let phase = this.session.status.phase;
    const offs = [
      this.session.port.listen((m) => this.hear(m)),
      every(() => this.poll(), POLL_MS),
      this.session.subscribe((s) => {
        const was = phase;
        phase = s.phase;
        if (s.phase === was) return;
        if (s.phase === "checking" || s.phase === "unplugged" || s.phase === "closed") this.forget();
        if (s.phase === "checking") this.soon(0);
        this.tell();
      }),
    ];
    this.poll();
    return () => {
      this.live = false;
      for (const off of offs) off();
      this.soonOff?.();
      this.pacer.clear();
    };
  }
  /** Before the page turns away from this unit, or goes: stop the voice, end the note, let go of every key and of Write. At once, in single messages. */
  partWith() {
    this.turn++;
    this.pacer.clear();
    if (!this.open) return;
    this.loaded.hush();
    this.lastOff();
    this.keys.releaseAtOnce();
  }
  /** The very last message: a press that was under way as the page let go may have ended after that. */
  last() { if (this.open) this.keys.releaseAtOnce(); }
  /** The window lost the focus, or the tab was hidden: no key stays down. */
  blur() { this.keys.blur(); }
  /** Another unit, or this one after a break: nothing is known of it. */
  private forget() {
    this.turn++;
    this.cut = true;
    this.firmware = null;
    this.buffer = this.display = this.lamps = this.switches = this.volume = this.touched = this.drum = null;
    this.misses = 0;
    this.askedAt = -Infinity;
    this.fresh = true;
    this.pacer.clear();
    this.keys.forget();
    this.loaded.forget();
  }
  private poll() {
    const now = performance.now();
    if (!this.live || this.asking || !this.open || this.hidden() || this.held || this.session.busy.holds("polls")) return;
    if (this.firmware && !this.is14) return; // something this page wasn't written for
    // a stock unit: asked seldom, and never into a dump that it may be sending
    if (!this.firmware && (this.dumps.on || now - this.askedAt < STOCK_MS)) return;
    this.askedAt = now;
    this.asking = true;
    void this.session.run((x) => this.look(x), { low: true }).then(
      () => (this.misses = 0),
      () => {
        if (!this.open) return;
        this.keys.missed();
        if (++this.misses !== GONE) return;
        this.loaded.forget(); // it may have been switched off since
        this.fresh = true;
      },
    ).then(() => ((this.asking = false), this.tell()));
  }
  /** Read the unit again in a moment: something has just changed. */
  soon(ms = SOON_MS) {
    this.soonOff?.();
    this.soonOff = later(() => this.poll(), ms);
  }
  private async look(x: Exchange) {
    if (!this.is14) return;
    // a key or Write may still be held by an earlier visit, or by one that lost its cable
    if (this.fresh ? this.hasKeys : this.keys.stuck) await this.keys.letGo(x);
    const all = this.fresh;
    await this.read(x, all);
    if (all) this.fresh = false;
  }

  /** What the panel shows, and the sound being played. @param all also just after a change made here. Returns whether the sound was read, whole and of
   *  the program that is shown. */
  async read(x: Exchange, all: boolean): Promise<boolean> {
    if (!this.is14) return false;
    const poll = this.as("poll", x), get = (at: number, n = 1) => ask(poll, peek(at, n)), byte = async (at: number) => (await get(at))[0] as number;
    const before = this.program;
    let turn = this.turn;
    const program = await byte(AT.program);
    if (turn !== this.turn) return false; // the owner chose another one meanwhile
    // changed by a key, or on the unit: what still waits was meant for the one before
    if (program !== before) turn = ++this.turn, this.pacer.clear(isControl);
    this.program = program;
    this.channel = (await byte(AT.channel)) || this.channel;
    this.gm909 = !!((await byte(AT.kits)) & 1);
    const drum = await byte(AT.drum), was = this.drum;
    // the unit's own drum says which kit it is on
    if (all || drum !== was) this.kit = drum >= 11 ? 808 : 909;
    if (was !== null && drum !== was) this.touched = null; // chosen on the unit since
    this.drum = drum;
    this.display = await get(AT.display, 2);
    this.lamps = await byte(AT.lamps);
    this.switches = switchesOf(await byte(AT.switches), await byte(AT.switches2));
    const settled = () => performance.now() - this.heardAt > SETTLE_MS && !this.pacer.busy;
    if (!all && before === program && !settled()) return false;
    const asked = this.heardAt, buffer = await get(AT.buffer, BUFFER);
    // a change made here while it was on its way isn't in it
    if (turn !== this.turn || asked !== this.heardAt) return false;
    this.buffer = Uint8Array.from(buffer);
    return true;
  }
  /** `read`, again until all of it is of one program. False: the program goes on changing. @param sure the number is read once more at the end:
   *  the unit tells of a change a moment after it */
  async readWhole(x: Exchange, sure = false): Promise<boolean> {
    for (let i = 0; i < READS; i++) {
      if (!(await this.read(x, true))) continue;
      const turn = this.turn;
      if (!sure || ((await ask(this.as("poll", x), peek(AT.program, 1)))[0] === this.program && turn === this.turn)) return true;
    }
    return false;
  }
  private hear(m: Uint8Array) {
    const kind = (m[0] ?? 0) & 0xf0, n = m[1] ?? 0;
    if (kind === 0xb0) {
      if (performance.now() - this.heardAt > ECHO_MS) this.touched = null; // a hand on the unit
      if (this.buffer && isControl(n)) {
        setControl(this.buffer, n, m[2] ?? 0);
        this.say(`Turned on the unit: ${sayControl(n, this.buffer)}.`);
      }
      this.soon();
    } else if (kind === 0xc0) {
      if (n !== this.program) this.turn++, this.pacer.clear(isControl);
      this.program = n;
      this.say(`Program ${n} chosen on the unit.`);
      this.soon();
    } else if (m[0] === 0xf0 && !isOurs(m) && looksLikeDump(m)) this.dumps.hear(m);
    else return;
    this.tell();
  }

  // ---- playing and changing
  /** A control's new value, sent in its turn. False: not now (`locked`), or no port. */
  set(cc: number, value: number): boolean {
    if (!this.free) return false;
    const v = Math.max(0, Math.min(127, Math.round(value)));
    this.changed(cc, v);
    if (nameOf(cc)) this.touched = cc;
    if (!isLevel(cc) || this.is14) this.pacer.set(cc, v);
    this.tell();
    return true;
  }
  /** A controller of the voice program, in the same line. */
  voice(cc: number, value: number) { if (this.free) this.pacer.set(cc, value); }
  /** Resolves once every value set has gone out. */
  settled() { return this.pacer.idle(); }
  private changed(cc: number, v: number) {
    if (this.buffer && isControl(cc)) setControl(this.buffer, cc, v);
    if (cc === VOLUME) this.volume = v;
    this.heardAt = performance.now();
  }
  private level(cc: number, value: number) {
    const turn = this.turn;
    return this.session.run((x) => this.setLevel(x, cc, value, () => turn === this.turn));
  }
  /** A drum's level, in the sound being played and not in what is stored. Bit 7 of that byte is not level: it says that velocity moves the
   *  level, so the unit's own is kept. `still`: the program it was meant for is still there. Tried twice: writing the same byte again does no harm. */
  private async setLevel(x: Exchange, cc: number, value: number, still: () => boolean): Promise<void> {
    const at = AT.buffer + cc - LEVEL, quiet = this.as("level", x);
    const once = async (soft: boolean) => {
      if (!still()) return;
      const [now] = await ask(quiet, peek(at, 1), soft);
      if (!still()) return;
      await ask(quiet, poke(at, [((now as number) & 0x80) | (value & 0x7f)]), soft);
    };
    await once(true).catch((e: unknown) => {
      if (!(e instanceof NoAnswer)) throw e;
      return once(false);
    });
  }
  /** A list of values inside a transfer, each in its order. Rejects with `Moved` when another program is chosen on the unit: the rest wasn't meant
   *  for that one. */
  async setAll(x: Exchange | null, list: Iterable<readonly [number, number]>, told: (sent: number) => void = () => undefined): Promise<void> {
    const turn = this.turn, still = () => turn === this.turn, check = () => { if (this.cut) throw new PortBack(); if (!still()) throw new Moved(); };
    try {
      await sendPaced(list, GAP_MS, async (cc, v) => {
        check();
        this.changed(cc, v);
        if (!isLevel(cc)) return this.send(controller(this.channel, cc, v));
        if (x) await this.setLevel(x, cc, v, still);
        check();
      }, (sent) => (told(sent), true));
    } finally {
      this.heardAt = -Infinity;
    }
  }
  /** Choose a program, 0 to 39 (it goes round). Values that still wait were meant for the old one and are dropped. */
  choose(program: number): boolean {
    if (!this.free) return false;
    this.turn++;
    this.pacer.clear(isControl);
    this.program = ((program % PROGRAMS) + PROGRAMS) % PROGRAMS;
    this.display = null; // until it is read
    this.send(programChange(this.channel, this.program));
    this.heardAt = -Infinity;
    this.soon();
    this.tell();
    return true;
  }
  /** Play a note, and let go of it by itself. The one before is let go of first. */
  play(note: number, velocity = 100, ms = 200): boolean {
    if (!this.free) return false;
    this.lastOff();
    this.send(noteOn(this.channel, note, velocity));
    const off = noteOff(this.channel, note);
    this.owed = { off, cancel: later(() => this.owed?.off === off && this.lastOff(), ms) };
    return true;
  }
  /** Play a drum of a kit, as the present program has it. */
  hit(drum: string, kit: Kit = this.kit) { return this.play(noteFor(drum, kit, this.gm909)); }
  /** The note-off still owed for the last note, now. */
  lastOff() {
    const o = this.owed;
    this.owed = null;
    o?.cancel();
    if (o && this.open) this.send(o.off);
  }
  /** AUDITION: the drum edited last, hard. The unit counts only its own knobs for that, not a controller that came over MIDI, so a knob turned on
   *  this page is remembered here and its note is sent. Returns what it did, in words. */
  async audition(): Promise<string> {
    if (!this.free) return this.locked ?? "Not connected.";
    const last = this.touched === null ? null : nameOf(this.touched);
    if (last) {
      this.play(noteFor(last.drum, last.kit, this.gm909), 127);
      return `Audition: the ${last.kit}’s ${DRUM_WORDS[last.drum] ?? last.drum.toLowerCase()}, the last knob turned here.`;
    }
    if (this.hasKeys) return (await this.keys.tap("audition")) ? "AUDITION pressed." : "AUDITION was not pressed.";
    if (!this.is14) return this.hit("BD"), "Played the bass drum: with the original firmware the page can’t know which drum was edited last.";
    const note = await this.session.run(async (x) => {
      const drum = (await ask(x, peek(AT.drum, 1)))[0] as number, gm909 = ((await ask(x, peek(AT.kits, 1)))[0] as number) & 1;
      return (await ask(x, readProgram((gm909 ? AT.notes909 : AT.notes808) + drum, 1)))[0] as number;
    });
    if (note === undefined || !this.play(note, 127)) return "Not now.";
    return `Audition: note ${note}, the drum last edited.`;
  }

  // ---- transfers
  /** Whatever still waits goes out first, no key stays down, and nothing sounds on. */
  private async settle() {
    const no = () => { const why = this.session.busy.why; if (why) throw new Refused(why); if (!this.open) throw new NoAnswer(); };
    no();
    while (this.pacer.busy || this.keys.held) await (this.pacer.busy ? this.pacer.idle() : this.keys.rest());
    no();
    this.keys.drop();
    this.loaded.quiet();
    this.lastOff();
  }
  /** A long job that needs answers, with the unit to itself. Rejects with `Refused` while another runs. */
  async transfer<T>(why: string, fn: (x: Exchange) => Promise<T>): Promise<T> {
    await this.settle();
    try {
      return await this.session.job(why, (x) => ((this.cut = false), fn(this.unbroken(x))));
    } finally {
      this.soon();
      this.tell();
    }
  }
  /** The session lets a running job go on when the port comes back. Here it ends then, except that a ping that is answered lets it tidy up. */
  private unbroken(x: Exchange): Exchange {
    return (m, match, ms, soft) => {
      const ping = m === pingRequest.message;
      if (this.cut && !ping) return Promise.reject(new PortBack());
      return x(m, match, ms, soft).then((v) => { if (ping) this.cut = false; return v; });
    };
  }
  /** A long job that only sends: a stock unit answers nothing, so the session could not even begin. */
  private async only<T>(why: string, fn: () => Promise<T>): Promise<T> {
    await this.settle();
    const end = this.session.busy.begin(why, { job: true });
    try {
      await this.session.idle(); // a ping may be out
      this.cut = false;
      return await fn();
    } finally {
      end();
      this.soon();
      this.tell();
    }
  }
  /** The sound as it is now, for a file. */
  async readSound(): Promise<{ program: number; buffer: Uint8Array }> {
    if (!this.is14) throw new Error("This needs a unit on firmware 1.4, or the demo unit.");
    await this.settled();
    const whole = await this.session.run((x) => this.readWhole(x, true));
    this.tell();
    if (!whole || !this.buffer) throw new Error("The sound was changed while it was read. Try again.");
    return { program: this.program, buffer: this.buffer.slice() };
  }
  /** Every control of a saved sound, one after another. Without firmware 1.4 the levels stay as they are (returns false). */
  async putSound(sound: Uint8Array, told: (sent: number, of: number) => void = () => undefined): Promise<boolean> {
    const levels = this.is14, list = ALL.filter((cc) => levels || !isLevel(cc)).map((cc) => [cc, getControl(sound, cc)] as const), why = "sending a sound";
    const job = (x: Exchange | null) => this.setAll(x, list, (n) => told(n, list.length));
    await (levels ? this.transfer(why, job) : this.only(why, () => job(null)));
    return levels;
  }
  /** The program selected on the unit now, where one-program dumps go, or null: it can't be asked. */
  async selected(): Promise<number | null> {
    if (!this.is14) return null;
    return (await this.session.run((x) => ask(x, peek(AT.program, 1))))?.[0] ?? null;
  }
  /** One-program dumps, to whatever program is selected: ask the owner first (`selected`). The unit doesn't confirm. @param at the program the owner
   *  said yes to: if another one is selected by now, nothing is sent and its number is returned. Null: sent. */
  async sendDumps(dumps: readonly Uint8Array[], told: (sent: number) => void = () => undefined, at: number | null = null): Promise<number | null> {
    const why = "sending a dump", go = async () => {
      const turn = this.turn;
      for (const [i, m] of dumps.entries()) {
        if (this.cut) throw new PortBack();
        if (turn !== this.turn) throw new Moved();
        this.send(m);
        await sleep(m.length / 3 + 300);
        told(i + 1);
      }
      return null;
    };
    if (at === null) return this.only(why, go);
    return this.transfer(why, async (x) => {
      const now = (await ask(x, peek(AT.program, 1)))[0] as number;
      return now === at ? go() : now;
    });
  }
  /** Put all programs and settings back, byte by byte (store.ts). Never as one message. */
  async putAllBack(dump: Uint8Array, hooks: RestoreHooks): Promise<Restored> {
    if (!this.is14) throw new Error("Putting all programs back needs firmware 1.4 on the unit. As one long message, part of a dump can get lost on the way, and the unit then stores garbage.");
    return this.transfer("putting programs back", (x) => this.restoring.run(this.as("stored programs", x), dump, hooks));
  }
  /** Tables into the sound chip's data memory: waves. They last until the unit is switched off. */
  async writeTables(tables: readonly Table[], told: (done: number, of: number) => void = () => undefined): Promise<void> {
    if (!this.is14) throw new Error("Loading sound data needs a unit on firmware 1.4, or the demo unit.");
    const name = "sound chip write";
    await this.transfer("sending sound data", async (x0) => {
      const x = this.as(name, x0);
      for (const [i, t] of tables.entries()) {
        if (this.hasKeys) await writeChecked(x, this.sendAs(name), tableParts(t.at, t.words));
        else for (let k = 0; k < t.words.length; k += 64) await ask(x, chipAsked(DATA + t.at + k, t.words.slice(k, k + 64)));
        told(i + 1, tables.length);
      }
    });
  }
  /** The whole 32 KB program chip, read in blocks of 256, after a ping that says what runs. `go`: asked with that answer before the long read. */
  async readChip(go: (f: Firmware) => boolean, told: (done: number, of: number) => void = () => undefined): Promise<Uint8Array | null> {
    return this.transfer("reading the chip", async (x0) => {
      const [version, patch] = (await ask(x0, pingRequest)) as [number, number];
      this.firmware = { version, patch };
      if (!go(this.firmware)) return null;
      const x = this.as("chip read", x0), chip = new Uint8Array(0x8000);
      for (let at = 0; at < chip.length; at += 256) {
        chip.set(await ask(x, readProgram(at, 256)), at);
        told(at + 256, chip.length);
      }
      return chip;
    });
  }
}
