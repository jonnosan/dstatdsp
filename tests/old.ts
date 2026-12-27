/** The page as it was before the rebuild, run as it is in a sandbox with a pretend document. Its bytes were tried on the real unit, so they are
 *  what the new code is held to. The files are not in this repo: OLD_PAGE names their folder. */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import vm from "node:vm";
import { KIT606, SPEECH } from "../src/device/programs.js";
import type { Peer } from "./peer.js";

export const OLD = process.env.OLD_PAGE ?? "";
type Any = any;

/** Enough of an element for ui.js: anything can be set on it, and what it asks for is there. */
class El {
  [k: string]: Any;
  style = { setProperty() {} };
  dataset: Record<string, string> = {};
  children: El[] = [];
  textContent = ""; value = ""; files: Any[] = []; hidden = false; disabled = false; checked = false;
  classList = { toggle() {}, contains: () => false, add() {}, remove() {} };
  constructor(readonly tagName = "DIV") {}
  set innerHTML(_: string) { this.children = [new El(), new El(), new El()]; }
  get firstChild() { return (this.children[0] ??= new El()); }
  get parentNode() { return new El(); }
  append(...e: El[]) { this.children.push(...e); }
  add(e: El) { this.children.push(e); }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return new El(); }
  getContext() { return new Proxy({}, { get: () => () => undefined, set: () => true }); }
  getAttribute() { return ""; }
  setAttribute() {} insertAdjacentHTML() {} remove() {} focus() {} click() {} removeAttribute() {} addEventListener() {}
}
export function oldPage() {
  const read = (f: string) => readFileSync(`${OLD}/${f}`, "utf8"), els = new Map<string, El>(), files: Blob[] = [];
  const el = (id: string) => { let e = els.get(id); if (!e) els.set(id, (e = new El())); return e; };
  el("drive").value = "3";
  const sliders = [["14", "32"], ["15", "64"], ["16", "64"], ["1", "64"]].map(([voice, value]) => Object.assign(new El("INPUT"), { dataset: { voice }, value }));
  const document = { hidden: false, title: "", getElementById: el, createElement: (t: string) => new El(t), activeElement: null, querySelectorAll: (q: string) => (q === "[data-voice]" ? sliders : []) };
  const g: Any = {
    document, console, Uint8Array, Uint16Array, Uint32Array, Blob, Response, DecompressionStream, crypto, TextDecoder, atob, encodeURIComponent,
    Option: class extends El {}, navigator: { userAgent: "test" }, location: { hash: "" }, scrollTo() {}, addEventListener() {}, confirm: () => true,
    URL: { createObjectURL: (b: Blob) => (files.push(b), "blob:x"), revokeObjectURL() {} },
    setTimeout: (f: () => void, ms: number) => globalThis.setTimeout(f, ms), clearTimeout: (t: Any) => globalThis.clearTimeout(t), setInterval: (f: () => void, ms: number) => globalThis.setInterval(f, ms),
    performance: { now: () => performance.now() }, Date: globalThis.Date,
  };
  g.window = g;
  const exports = "S unit hello setValue program play tap audition writeSwitch holdAudition partWith hush lastPorts sendTables runSoundProgram loadSpeech sayPhonemes sayText putBackAll make refresh poll knobs606 letGo $ KIT CCMAP LEVELS LEVEL noteFor fieldFor getControl setControl words wave nudged followSwitches at drumOf named meaningOf toPhonemes speechEvents makeDemo PATCH DIGITS SEGMENT dspMessage dspProgram dspStop dspData dspJump LOOP tableSyx messages isDump numberWords isOpenPumping";
  const names = exports.split(" ").filter((n) => n !== "isOpenPumping");
  // the maker's files play no part: kit606 and speech are our own programs
  const source = [read("patch.js"), `const CCMAP=${read("ccmap.json")};`, `const KIT606=${JSON.stringify(KIT606)},SPEECH=${JSON.stringify(SPEECH)};`,
    `const DICT="${readFileSync(`${OLD}/dict.txt.gz`).toString("base64")}";`, ...["speech.js", "map.js", "unit.js", "demo.js", "ui.js"].map(read)].join("\n");
  vm.runInContext(`"use strict";\n${source}\n;globalThis.old={${names.join(",")},isPumping:()=>pumping,getPressing:()=>pressing,control,setLexicon:m=>lexicon=m,setDemo:d=>demo=d};`, vm.createContext(g), { filename: "old-page.js" });
  return { ...(g.old as Any), document, files, el, gunzip: () => gunzipSync(readFileSync(`${OLD}/dict.txt.gz`)).toString() } as Any;
}
/** A peer as the old page's pair of Web MIDI ports. */
export function oldPorts(peer: Peer) {
  const inp: Any = { onmidimessage: null, open: async () => {} };
  peer.ears.add((m) => inp.onmidimessage?.({ data: m }));
  return { inp, out: { open: async () => {}, send: (b: ArrayLike<number>) => peer.receive(b) } };
}
