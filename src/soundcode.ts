/** The Sound code tab: waves, the 606 kit, speech and files for the sound chip. Kept outside the view, so that a change of tab loses nothing. */
import { saveFile } from "jtx-panel-kit/files/save";
import { Refused } from "jtx-panel-kit/core/session";
import { Moved } from "./device/ask.js";
import { type ChipFile, CHIP_FILE_MOST, readChipFile } from "./device/files.js";
import { type Shape, wave, WAVE_AT } from "./device/map.js";
import { programFile, tableFile } from "./device/messages.js";
import { KIT606, SPEECH } from "./device/programs.js";
import type { Told } from "./device/loaded.js";
import { type Model, NEEDS, why } from "./model.js";
import { speechEvents, toPhonemes } from "./speech.js";
import { bytesOf } from "./storing.js";

type Part = "wave" | "606" | "speech" | "file";
export class SoundCode {
  shape: Shape = "drive";
  drive = 3;
  text = "Hello, I am a drum station.";
  phonemes = "";
  readonly said: Record<Part, string> = { wave: "", 606: "", speech: "", file: "" };
  /** a checked file, waiting to be sent */
  file: Exclude<ChipFile, { is: "no" }> | null = null;
  private turn = 0;
  constructor(private readonly m: Model) {}
  say(part: Part, text: string) { this.said[part] = text; this.m.tell(); }

  // ---- waves
  get wave() { return wave(this.shape, this.drive); }
  set(shape: Shape, drive = this.drive) { this.shape = shape; this.drive = drive; this.say("wave", ""); }
  sendWave() { return this.tables("wave", [{ at: WAVE_AT, words: this.wave }]); }
  saveWave() { saveFile(`kick-${this.shape}.syx`, tableFile(WAVE_AT, this.wave)); }
  private async tables(part: Part, tables: { at: number; words: number[] }[]) {
    const u = this.m.unit;
    if (!u) return this.say(part, NEEDS);
    try {
      this.say(part, "Sending…");
      await u.writeTables(tables, (n, of) => { if (of > 1) this.say(part, `Sending: ${n} of ${of}`); });
      this.say(part, "Sent. It lasts until the unit is switched off.");
    } catch (e) { this.say(part, e instanceof Refused ? `Wait: ${e.why}.` : u.is14 ? `${why(e)} If the unit sounds wrong, switch it off and on.` : why(e)); }
  }

  // ---- programs of ours
  /** Returns whether it runs. */
  private async run(part: Part, go: (told: Told) => Promise<void>, done: string): Promise<boolean> {
    const u = this.m.unit;
    if (!u) return this.say(part, NEEDS), false;
    if (u.loaded.cannot) return this.say(part, u.loaded.cannot), false;
    try {
      this.say(part, "Sending…");
      await go((n, of) => { if (n % 4 === 0) this.say(part, `Sending: ${n} of ${of}`); });
      this.say(part, done);
      return true;
    } catch (e) {
      if (e instanceof Moved) return this.say(part, e.message), true; // it was loaded, but not all of the knobs
      this.say(part, e instanceof Refused ? `Wait: ${e.why}.` : `${why(e)} Switch the unit off and on, then connect and try again.`);
      return false;
    }
  }
  load606() { return this.run("606", (t) => (this.m.unit as NonNullable<Model["unit"]>).loaded.load606(t), "The 606 kit is running, with its knobs in the middle. The unit can’t be asked about this: it stays until you go back or switch it off."); }
  /** From any of the cards: whichever program runs, it ends. */
  stock(part: Part = "606") {
    this.turn++;
    if (part === "speech") this.m.hush();
    return this.run(part, () => (this.m.unit as NonNullable<Model["unit"]>).loaded.stock(), "The stock sounds are back.");
  }
  loadSpeech() { return this.run("speech", (t) => (this.m.unit as NonNullable<Model["unit"]>).loaded.loadSpeech(t), "Speech is loaded. The unit can’t be asked about this: it stays until you go back or switch it off."); }
  save606() { saveFile("drumstation-606-kit.syx", programFile(KIT606)); }
  saveSpeech() { saveFile("drumstation-speech.syx", programFile(SPEECH)); }

  // ---- speech
  async sayText() {
    if (!this.m.unit) return this.say("speech", NEEDS);
    try {
      const { phonemes, guessed, skipped } = await toPhonemes(this.text);
      this.phonemes = phonemes;
      await this.sayPhonemes(`${guessed.length ? ` Not in the dictionary, so guessed: ${guessed.join(", ")}.` : ""}${skipped.length ? ` Can’t say: ${skipped.join(" ")}` : ""}`);
    } catch (e) { this.say("speech", why(e)); }
  }
  async sayPhonemes(note = "") {
    const u = this.m.unit;
    if (!u) return this.say("speech", NEEDS);
    const { events, unknown } = speechEvents(this.phonemes);
    if (unknown.length) return this.say("speech", `No such sound: ${unknown.join(" ")}. The list is below.`);
    if (!events.length) return this.say("speech", `Nothing to say.${note}`);
    if (u.locked) return this.say("speech", `Wait: ${u.locked}.`);
    const mine = ++this.turn, say = (t: string) => { if (mine === this.turn) this.say("speech", t); };
    // the whole program goes over first: a press of Stop meanwhile counts
    if (u.loaded.running !== "speech" && !(await this.loadSpeech())) return;
    if (mine !== this.turn) return this.say("speech", "Stopped.");
    try {
      const over = u.loaded.say(events);
      say(`Saying it… ${u.demo ? "(the demo unit’s voice is a rough imitation)" : "(if you hear drums instead, press Load speech)"}${note}`);
      say((await over) === "said" ? `Said.${note}` : "Stopped.");
    } catch (e) { say(e instanceof Refused ? `Wait: ${e.why}.` : `Stopped: ${why(e)}`); }
  }
  stop() {
    this.turn++;
    this.m.hush();
    this.say("speech", "Stopped.");
  }

  // ---- files
  async choose(file: File) {
    this.file = null;
    if (file.size > CHIP_FILE_MOST) return this.say("file", "Not used: too big to be a sound data file.");
    const f = readChipFile(await bytesOf(file));
    if (f.is === "no") return this.say("file", `Not used: ${f.why}`);
    this.file = f;
    this.say("file", f.is === "program" ? `${file.name}: a sound chip program, ${f.parts.length} messages.` : `${file.name}: ${f.words} words in ${f.tables.length} messages, at ${f.tables[0]?.at.toString(16)} onwards.`);
  }
  async sendFile() {
    const f = this.file, u = this.m.unit;
    if (!f) return;
    if (f.is === "tables") return this.tables("file", f.tables);
    await this.run("file", (t) => (u as NonNullable<Model["unit"]>).loaded.loadFile(f.parts, t), `${u?.demo ? "Sent. The demo unit can’t run it, so it plays a plain tone for each note. On a real unit it is started." : "The program was sent and started."} “Back to the stock sounds” works if the program watches data word 2002; if not, switch off and on.`);
  }
}
