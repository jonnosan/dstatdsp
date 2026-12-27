/** Our own programs in the sound chip: the 606 kit, the voice, or one from a file. The unit can't be asked what runs, so this holds what was
 *  loaded last on this connection, and forgets it as soon as the unit may have been switched off. They stay until the stock sounds are called
 *  back or the unit is switched off. */
import type { Exchange } from "jtx-panel-kit/core/session";
import { Refused } from "jtx-panel-kit/core/session";
import { sleep } from "jtx-panel-kit/core/timer";
import { Moved } from "./ask.js";
import { sendPaced } from "../pace.js";
import type { SpeechEvent } from "../speech.js";
import { startProgram, stopProgram } from "./chip.js";
import { getControl, KNOBS_606 } from "./map.js";
import { controller, noteOff, noteOn, programParts } from "./messages.js";
import { KIT606, SPEECH } from "./programs.js";
import type { Unit } from "./unit.js";

export type Running = "606" | "speech" | "file";
const GROUP = "sound chip program", ALL_OFF = 123, VOICE_GAP = 35;
/** The voice's controllers, in the order they are sent after loading, with where they start. */
export const VOICE = { pitch: 14, speed: 15, size: 16, intonation: 1 } as const;
const VOICE_START: readonly (readonly [number, number])[] = [[VOICE.pitch, 32], [VOICE.speed, 64], [VOICE.size, 64], [VOICE.intonation, 64]];
const LEFT_606 = "The 606 kit is running, but the program was changed on the unit, so not all of its knobs are in the middle. Load the kit again to put them there.";
const LEFT_STOCK = "The stock sounds are back. The program was changed on the unit, so the rest of the old knob positions was not sent.";
export type Told = (sent: number, of: number) => void;
type Host = Pick<Unit, "session" | "demo" | "is14" | "hasKeys" | "channel" | "program" | "buffer" | "open" | "locked" | "transfer" | "send" | "as" | "sendAs" | "readWhole" | "setAll" | "voice" | "tell">;

export class Loaded {
  /** what was loaded last, as far as the page knows; null: the stock sounds */
  running: Running | null = null;
  readonly voice = new Map<number, number>(VOICE_START);
  /** it is saying something */
  talking = false;
  /** the utterance now; another number ends it */
  private talk = 0;
  /** presses of Stop */
  private stops = 0;
  /** the knobs as they were before the 606 kit moved them, and on which program */
  private before: { program: number; values: (readonly [number, number])[] } | null = null;
  constructor(private readonly unit: Host) {}

  /** Why no program can be loaded, or null. */
  get cannot(): string | null {
    return this.unit.is14 && (this.unit.demo || this.unit.hasKeys) ? null : "A sound chip program needs a unit on firmware 1.4p1 or later, or the demo unit. The Firmware tab shows how to put it in.";
  }
  forget() {
    this.talk++;
    this.talking = false;
    this.running = null;
    this.before = null;
  }
  private load(why: string, fn: (x: Exchange) => Promise<void>): Promise<void> {
    const no = this.cannot;
    if (no) return Promise.reject(new Refused(no));
    return this.unit.transfer(why, async (x) => {
      this.talk++;
      this.running = null; // whatever runs now is about to be replaced, and half a program is none
      await fn(x);
    });
  }
  private start(x: Exchange, parts: readonly (readonly number[])[], told?: Told) {
    return startProgram(this.unit.as(GROUP, x), this.unit.sendAs(GROUP), parts, told && ((n) => told(n, parts.length)));
  }
  /** The ten 606 style voices, with the knobs they follow put in the middle, where they sound as they were made. */
  load606(told?: Told): Promise<void> {
    return this.load("loading the 606 kit", async (x) => {
      await this.start(x, programParts(KIT606), told);
      this.running = "606";
      // where the knobs are now, on the program chosen now. With nothing to put back, they are left alone
      const whole = await this.unit.readWhole(x), { buffer, program } = this.unit;
      if (!whole || !buffer) throw new Moved(LEFT_606);
      if (this.before?.program !== program) this.before = { program, values: KNOBS_606.map((cc) => [cc, getControl(buffer, cc)] as const) };
      await this.unit.setAll(x, KNOBS_606.map((cc) => [cc, 64] as const)).catch((e: unknown) => {
        if (!(e instanceof Moved)) throw e;
        this.before = null; // the unit loaded another program's knobs, and these are gone
        throw new Moved(LEFT_606);
      });
    });
  }
  /** The voice, with its four settings. */
  loadSpeech(told?: Told): Promise<void> {
    return this.load("loading speech", async (x) => {
      await this.start(x, programParts(SPEECH), told);
      await sleep(100);
      this.running = "speech";
      await sendPaced(this.voice, VOICE_GAP, (cc, v) => this.unit.send(controller(this.unit.channel, cc, v)));
    });
  }
  /** A program from a file (`readChipFile`). */
  loadFile(parts: readonly (readonly number[])[], told?: Told): Promise<void> {
    return this.load("loading a sound program", async (x) => {
      await this.start(x, parts, told);
      this.running = "file";
    });
  }
  /** Back to the stock sounds. The knobs go back to where they were before the 606 kit, if the same program is still chosen. */
  stock(): Promise<void> {
    return this.load("going back to the stock sounds", async (x) => {
      await stopProgram(this.unit.as(GROUP, x), this.unit.sendAs(GROUP));
      const before = this.before;
      this.before = null;
      if (!(await this.unit.readWhole(x)) || before?.program !== this.unit.program) return;
      await this.unit.setAll(x, before.values).catch((e: unknown) => { throw e instanceof Moved ? new Moved(LEFT_STOCK) : e; });
    });
  }

  // ---- the voice
  setVoice(cc: number, value: number) {
    this.voice.set(cc, value);
    if (this.running === "speech") this.unit.voice(cc, value);
    this.unit.tell();
  }
  /** Say it, loading the voice first where it isn't. "stopped": Stop was pressed, or something else began. */
  async say(events: readonly SpeechEvent[], told?: Told): Promise<"said" | "stopped"> {
    const locked = this.unit.locked, before = this.stops;
    if (locked) throw new Refused(locked);
    if (this.running !== "speech") await this.loadSpeech(told);
    if (before !== this.stops) return "stopped";
    this.quiet();
    const mine = this.talk, start = performance.now();
    this.talking = true;
    this.unit.tell();
    try {
      for (const [at, note, velocity] of events) {
        const wait = start + at - performance.now();
        if (wait > 0) await sleep(wait);
        if (mine !== this.talk || !this.unit.open) return "stopped";
        this.unit.send(velocity ? noteOn(this.unit.channel, note, velocity) : noteOff(this.unit.channel, note));
      }
      return "said";
    } finally {
      if (mine === this.talk) this.talking = false;
      this.unit.tell();
    }
  }
  /** Stop: also before the first word, while it still loads. */
  hush() {
    this.stops++;
    this.quiet();
  }
  /** End what is being said, before something else begins. */
  quiet() {
    this.talk++;
    this.talking = false;
    if (this.running === "speech" && this.unit.open) this.unit.send(controller(this.unit.channel, ALL_OFF, 0));
  }
}
