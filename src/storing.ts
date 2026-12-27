/** The Programs tab: the sound now playing as a file, and the unit's own dumps. What it is doing outlasts a change of tab, and a dump that has
 *  arrived outlasts the connection, until another one is asked for. */
import { saveFile, keepFile } from "jtx-panel-kit/files/save";
import { Refused } from "jtx-panel-kit/core/session";
import { fromDemo } from "./demo.js";
import { readDumpFile, readSoundFile, soundFile } from "./device/files.js";
import { Moved } from "./device/ask.js";
import { programName } from "./device/map.js";
import { Broken } from "./device/store.js";
import type { Unit } from "./device/unit.js";
import { type Model, NEEDS, why } from "./model.js";

/** Far more than any file this page takes. */
const FILE_MOST = 1_000_000;
/** A moment for the browser to take the file before its owner is asked about it. */
const GIVE_MS = 400;
export const DUMP_NAME = "drumstation-dump.syx";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const bytesOf = async (f: Blob) => new Uint8Array(await f.arrayBuffer());

export class Storing {
  /** under the sound, and under the dumps */
  soundSaid = "";
  dumpSaid = "";
  /** the dump came from the demo unit */
  demo = false;
  /** what arrived has been given to the browser as a file */
  kept = false;
  constructor(private readonly m: Model) {
    m.on(() => this.follow());
  }
  /** what was listened to last */
  get dumps() { return this.m.dumps; }
  /** Listening is to the unit that is there. The next one may be another, even a demo unit, and its dump must not be taken for this one's. */
  private follow() {
    if (!this.dumps.on || !this.heard || this.m.unit === this.heard) return;
    this.dumps.stop();
    this.dump("Listening has stopped, because the unit was disconnected. Connect it and press “Listen for a dump” again.");
  }
  private heard: Unit | null = null;
  private sound(t: string) { this.soundSaid = t; this.m.tell(); }
  private dump(t: string) { this.dumpSaid = t; this.m.tell(); }
  /** The unit, if something can be started on it now. */
  private ready(say: (t: string) => void): Unit | null {
    const u = this.m.unit;
    if (!u || !this.m.open) return say(NEEDS), null;
    if (u.locked) return say(`Wait: ${u.locked}.`), null;
    return u;
  }

  // ---- one sound
  async saveSound() {
    const say = (t: string) => this.sound(t), u = this.ready(say);
    if (!u) return;
    if (!u.is14) return say("Connect a unit on firmware 1.4, or the demo unit, first.");
    try {
      const { program, buffer } = await u.readSound(), f = soundFile(program, buffer), name = u.demo ? `demo-${f.name}` : f.name;
      saveFile(name, f.text);
      say(`Saved ${programName(program)} as it sounds now, as ${name}.`);
    } catch (e) { say(why(e)); }
  }
  async loadSound(file: File) {
    const say = (t: string) => this.sound(t), sound = file.size > FILE_MOST ? null : readSoundFile(await file.text());
    if (!sound) return say("Not used: not a sound file.");
    const u = this.ready(say);
    if (!u) return;
    try {
      const levels = await u.putSound(sound, (n, of) => { if (n % 10 === 0) say(`Sending: ${n} of ${of}`); });
      say(levels ? "Sent." : "Sent, but not the levels: they need firmware 1.4.");
    } catch (e) {
      say(e instanceof Refused ? `Not sent. Wait: ${e.why}.` : e instanceof Moved ? `${e.message} Send the file again if you want it in the program that is chosen now.` : "Stopped part way: the unit has some of the file’s settings. Connect and send it again.");
    }
  }

  // ---- dumps
  listen() {
    const u = this.ready((t) => this.dump(t));
    if (!u) return;
    this.heard = u;
    this.demo = u.demo;
    this.kept = false;
    this.dumps.start();
    this.dump("");
  }
  stopListening() { this.dumps.stop(); this.dump(""); }
  get listening() { return this.dumps.on; }
  get arrived() { return this.dumps.got.length; }
  /** What arrived last is all programs, whole. */
  get all() { return this.dumps.last === "all"; }
  /** What has arrived, in words. */
  get words(): string {
    const d = this.dumps;
    if (!d.got.length) return this.listening ? "Listening. On the unit: MODE → SAVE." : "";
    const n = d.got.length, last = d.last === "all" ? "all programs, complete" : d.last === "one" ? "one program, complete" : "NOT a complete dump: do not rely on it";
    return `Received ${n} message${n > 1 ? "s" : ""}, ${d.size} bytes: the last is ${last}.${this.kept ? "" : " Now press “Save what arrived”: until then it is only in this page."}`;
  }
  /** Straight from a click: the browser asks where to put it. A unit is asked again from here on: a dump was the reason not to. */
  async keep() {
    const d = this.dumps;
    if (!d.got.length) return;
    const name = this.demo ? `demo-${DUMP_NAME}` : DUMP_NAME, how = await keepFile(name, d.file());
    if (how === "no") return this.dump("Not saved.");
    if (how === "failed") return this.dump("It could not be written there. What is there may be empty or cut short. Save it again, in another place.");
    this.kept = true;
    d.stop();
    this.dump(how === "saved" ? "Saved." : `Given to the browser as ${name}. Check that it is in your downloads.`);
  }
  async send(file: File) {
    const say = (t: string) => this.dump(t);
    if (file.size > FILE_MOST) return say("Not sent: too big to be a Drum Station dump.");
    const f = readDumpFile(await bytesOf(file));
    if (f.is === "no") return say(`Not sent: ${f.why}`);
    const u = this.ready(say);
    if (!u) return;
    if (f.is === "all") return this.putAllBack(u, f.dump);
    let at = await u.selected().catch(() => null);
    if (u.is14 && at === null) return say("Not sent: the unit did not answer, so the page can’t say which program would be replaced.");
    let sent = 0;
    try {
      for (let again = false; ; again = true) {
        const yes = await this.askOne(at, again);
        if (!yes || this.m.unit !== u || !this.ready(say)) return again ? say("Nothing was sent.") : undefined;
        say("Sending…");
        const other = await u.sendDumps(f.dumps, (n) => (sent = n), at);
        if (other === null) break;
        at = other;
      }
      say(`Sent ${sent} message${sent > 1 ? "s" : ""}. The unit does not confirm: check it there, then set Write back to Protect.`);
    } catch (e) {
      say(e instanceof Refused ? `Not sent. Wait: ${e.why}.` : e instanceof Moved ? `Stopped after ${sent} of ${f.dumps.length}: ${e.message} Set Write back to Protect.` : `Stopped after ${sent} of ${f.dumps.length}: ${why(e)} Switch the unit off and on, set Write to Protect, then connect and send again.`);
    }
  }
  private askOne(at: number | null, again: boolean) {
    return this.m.asking.ask({
      lines: [...(again ? ["Another program was chosen on the unit meanwhile. Nothing was sent yet."] : []), `A one-program dump goes to the program selected on the unit NOW${at === null ? "" : ` (${String(at).padStart(2, "0")})`}: if that is one of 25–39, it is replaced.`, "That happens with the Write switch on Enable. With Protect, nothing stored changes."],
      yes: "Send it", no: "Don't send",
    });
  }
  /** All programs, compared, written byte by byte and read back. What is stored now is saved to a file first. */
  private async putAllBack(u: Unit, dump: Uint8Array) {
    const say = (t: string) => this.dump(t);
    if (!u.is14) return say("Not sent: putting all programs back needs firmware 1.4 on the unit. As one long message, part of a dump can get lost on the way, and the unit then stores garbage.");
    if (!u.demo && fromDemo(dump)) return say("Not sent: this file came from the demo unit. Its programs are made up, and would replace your own.");
    const yes = await this.m.asking.ask({
      lines: ["Put this dump back?", "This replaces ALL your stored programs, and the unit’s settings such as its MIDI channel, whatever the Write switch says.", "What is stored now is saved to a file first. It takes up to two minutes."],
      yes: "Replace all programs", no: "Cancel",
    });
    if (!yes) return say("Nothing was changed.");
    if (this.m.unit !== u || !this.ready(say)) return;
    try {
      const end = await u.putAllBack(dump, {
        told: (p) => say(p.is === "reading" ? `Reading what is stored: ${Math.round((p.done / p.of) * 100)}%` : p.is === "writing" ? `Putting back: ${p.done} of ${p.of} bytes. Leave the unit alone.` : "Written. Reading it all back…"),
        keep: async (file) => {
          const name = u.demo ? `demo-${file.name}` : file.name, give = () => saveFile(name, file.bytes);
          give();
          await wait(GIVE_MS);
          return this.m.asking.ask({
            lines: [`What the unit holds now should be in your downloads as ${name}.`, "Is it there?"],
            yes: "It is there: write to the unit", no: "Stop here", extra: { label: "Save it again", act: give },
          });
        },
      });
      const files = end.is === "done" ? end.files.map((f) => (u.demo ? `demo-${f}` : f)).join(", ") : "";
      say(end.is === "same" ? "Nothing to do: the unit already holds exactly this." : end.is === "no" ? "Nothing was changed."
        : `Put back, and every byte read back right. Now switch the unit off and on, so that it uses them.${files ? ` What was stored before is in ${files}.` : ""}`);
    } catch (e) {
      say(!(e instanceof Broken) ? `Nothing was changed: ${e instanceof Refused ? `wait: ${e.why}.` : why(e)}`
        : `${e.allWritten ? "Everything was written, but it could not all be checked" : "Stopped part way, so the unit may hold a mixture"}: ${why(e)} Leave the unit on, connect again and send the same file again: it carries on from there. What was stored before is in ${e.files.map((f) => (u.demo ? `demo-${f}` : f)).join(", ")}.`);
    }
  }
}
