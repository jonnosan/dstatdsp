/** The files the page takes and gives: a sound, dumps, and sound chip data. Each is checked whole before anything is sent. */
import { BUFFER } from "./map.js";
import { DATA, dataOf, dumpKind, ENTRY, isOurs, JUMP, LOOP, split, STOCK_WORD, CMD } from "./messages.js";

// ---- one sound
const WHAT = "Drum Station sound";
export const soundFile = (program: number, buffer: Uint8Array) => ({ name: `drumstation-program-${String(program).padStart(2, "0")}.json`, text: JSON.stringify({ what: WHAT, program, buffer: [...buffer] }) });
/** The sound's edit buffer, or null: not a sound file. */
export function readSoundFile(text: string): Uint8Array | null {
  let d: { what?: unknown; buffer?: unknown } | null;
  try { d = JSON.parse(text) as typeof d; } catch { return null; }
  const b = d?.what === WHAT ? d.buffer : null;
  return Array.isArray(b) && b.length === BUFFER && b.every((v) => Number.isInteger(v) && v >= 0 && v <= 255) ? Uint8Array.from(b as number[]) : null;
}

// ---- dumps
export type DumpFile = { is: "all"; dump: Uint8Array } | { is: "one"; dumps: Uint8Array[] } | { is: "no"; why: string };
export function readDumpFile(bytes: Uint8Array): DumpFile {
  const list = split(bytes);
  if (!list?.every(dumpKind)) return { is: "no", why: "not a complete Drum Station dump (cut short, too long, or something else)." };
  if (!list.some((m) => dumpKind(m) === "all")) return { is: "one", dumps: list };
  return list.length === 1 ? { is: "all", dump: list[0] as Uint8Array } : { is: "no", why: "a dump of all programs must be alone in its file." };
}

/** Collects what the unit sends by its own SAVE menu. */
export class Dumps {
  on = false;
  got: Uint8Array[] = [];
  start() { this.on = true; this.got = []; }
  stop() { this.on = false; }
  /** Returns whether it was wanted. */
  hear(m: Uint8Array) { if (this.on) this.got.push(m.slice()); return this.on; }
  get size() { return this.got.reduce((n, m) => n + m.length, 0); }
  /** what the last one is; null: NOT a complete dump, so not to be relied on */
  get last() { const m = this.got[this.got.length - 1]; return m ? dumpKind(m) : null; }
  file(): Uint8Array { const out = new Uint8Array(this.size); let at = 0; for (const m of this.got) out.set(m, at), (at += m.length); return out; }
}

// ---- sound chip data
export interface Table { at: number; words: number[] }
/** "program": its writes, without the stop and the switch-over, which the page adds itself. */
export type ChipFile = { is: "program"; parts: number[][] } | { is: "tables"; tables: Table[]; words: number } | { is: "no"; why: string };
export const CHIP_FILE_MOST = 200_000;
const OTHER = "the file has something other than sound chip writes in it, or writes where it may not.";
export function readChipFile(bytes: Uint8Array): ChipFile {
  const no = (why: string) => ({ is: "no", why }) as const;
  if (bytes.length > CHIP_FILE_MOST) return no("too big to be a sound data file.");
  const tables: Table[] = [], parts: number[][] = [];
  let start = false, stops = false, entry = false, program = false;
  for (const m of split(bytes) ?? []) {
    const raw = m.subarray(7, -1), d = dataOf(m), at = (d[0] ?? 0) * 256 + (d[1] ?? 0);
    if (!isOurs(m) || (m[6] !== CMD.chipAsked && m[6] !== CMD.chip) || raw.length % 2 || !raw.every((n) => n < 16) || d.length < 4) return no(OTHER);
    if (at >= DATA) {
      if (d.length % 2 || at >= 0x8000 || (at & 0x3fff) + (d.length - 2) / 2 > 0x3fe0) return no(OTHER);
      const words: number[] = [];
      for (let i = 2; i < d.length; i += 2) words.push((d[i] as number) * 256 + (d[i + 1] as number));
      tables.push({ at: at & 0x3fff, words });
      parts.push(d);
    } else {
      if ((d.length - 2) % 3) return no(OTHER);
      const n = (d.length - 2) / 3, word = (d[2] as number) * 65536 + (d[3] as number) * 256 + (d[4] as number);
      if (at === LOOP && n === 1 && (word === STOCK_WORD || word === JUMP)) { if (word === JUMP) start = true; else stops = true; continue; }
      if (at < ENTRY || at + n > 0x4000) return no(OTHER);
      parts.push(d);
      program = true;
      entry ||= at === ENTRY;
    }
  }
  if (stops && !start) return no("this file only stops a program. Use “Back to the stock sounds”.");
  // a program: only its own memory, and it must say where it starts
  if (start || program) return !start || !entry || tables.some((t) => t.at < 0x2000 || t.at + t.words.length > 0x3000) ? no(OTHER) : { is: "program", parts };
  if (!tables.length) return no("not a .syx file of sound data.");
  return { is: "tables", tables, words: tables.reduce((n, t) => n + t.words.length, 0) };
}
