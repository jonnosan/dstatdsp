/** The messages of firmware 1.4 (README, "How the firmware works"), and the stock unit's dumps. Bytes only.
 *
 *  F0 00 20 29 02 7D, a command, its data with each byte as two nibbles (high first), F7. A reply has the command + 10. */
import { AT, BUFFER } from "./map.js";

export const HEAD: readonly number[] = [0xf0, 0x00, 0x20, 0x29, 0x02, 0x7d];
export const CMD = { ping: 0x60, peek: 0x61, poke: 0x62, call: 0x63, program: 0x64, chipAsked: 0x65, keys: 0x66, chip: 0x67 } as const;

export const nib = (bytes: Iterable<number>) => [...bytes].flatMap((b) => [b >> 4, b & 15]);
export const unNib = (d: ArrayLike<number>) => { const out: number[] = []; for (let i = 0; i + 1 < d.length; i += 2) out.push((d[i] ?? 0) * 16 + (d[i + 1] ?? 0)); return out; };
const starts = (m: ArrayLike<number>, head: readonly number[]) => head.every((b, i) => m[i] === b);

export const message = (cmd: number, data: Iterable<number> = []) => Uint8Array.from([...HEAD, cmd, ...nib(data), 0xf7]);
export const isOurs = (m: ArrayLike<number>) => starts(m, HEAD);
/** The data bytes of one of our messages. */
export const dataOf = (m: Uint8Array) => unNib(m.subarray(7, -1));
/** Takes the reply to `cmd` whose data `fits`; another message is not it. */
export const replyTo = (cmd: number, fits: (d: number[]) => boolean) => (m: Uint8Array): number[] | undefined => {
  if (!isOurs(m) || m[6] !== cmd + 0x10) return undefined;
  const d = dataOf(m);
  return fits(d) ? d : undefined;
};
const word = (d: readonly number[]) => (d[0] ?? 0) * 256 + (d[1] ?? 0);
/** A reply that is only the address after what was written. */
const endsAt = (end: number) => (d: number[]) => d.length === 2 && word(d) === end;
const at = (a: number) => [a >> 8, a & 255];

/** One request: the message, and what its reply must be. The match gives the reply's bytes, without the address. */
export interface Request { message: Uint8Array; match: (m: Uint8Array) => number[] | undefined }
const read = (cmd: number, address: number, n: number): Request => {
  const match = replyTo(cmd, (d) => d.length === n + 2 && word(d) === address);
  return { message: message(cmd, [...at(address), n & 255]), match: (m) => match(m)?.slice(2) }; // a count of 0 is 256
};
export const pingRequest: Request = { message: message(CMD.ping), match: replyTo(CMD.ping, (d) => d.length === 2) };
/** Data memory, 1 to 256 bytes. */
export const peek = (address: number, n: number) => read(CMD.peek, address, n);
/** The unit's program chip, 1 to 256 bytes. */
export const readProgram = (address: number, n: number) => read(CMD.program, address, n);
export const poke = (address: number, bytes: readonly number[]): Request => ({ message: message(CMD.poke, [...at(address), ...bytes]), match: replyTo(CMD.poke, endsAt(address + bytes.length)) });

/** What the unit is to hold of its panel, until the next such message: one key (or none), AUDITION, and WRITE on Enable. */
export interface Held { key: readonly [number, number] | null; audition: boolean; write: boolean }
export const NOTHING_HELD: Held = { key: null, audition: false, write: false };
export function keysRequest(h: Held): Request {
  const data = [h.key ? h.key[0] : 0, h.key ? 1 << h.key[1] : 0, (h.audition ? 1 : 0) | (h.write ? 2 : 0)];
  return { message: message(CMD.keys, data), match: replyTo(CMD.keys, (d) => d.length === 2 && d[0] === data[0] && d[1] === data[1]) };
}

// ---- the sound chip
/** A sound chip program of our own runs from 1000 in program memory, its data at 2000-2FFF. It is entered by changing program word 0069, the
 *  start of the stock loop. Data word 2002 tells it to leave. In an address, bit 14 means data memory. */
export const LOOP = 0x69, STOCK_WORD = 0x83df10, ENTRY = 0x1000, LEAVE = 0x2002, JUMP = 0x18000f | (ENTRY << 4), DATA = 0x4000;
/** The data bytes of one write: address, then 2 bytes a word in data memory and 3 in program memory. */
export const chipData = (address: number, words: readonly number[]) => [...at(address), ...words.flatMap((w) => (address & DATA ? [(w >> 8) & 255, w & 255] : [(w >> 16) & 255, (w >> 8) & 255, w & 255]))];
/** Written with no reply (1.4p1 on); the unit's running check says at the end whether all of it came. */
export const chipMessage = (data: readonly number[]) => message(CMD.chip, data);
/** The write with a reply, for 1.4 without a patch level. */
export const chipAsked = (address: number, words: readonly number[]): Request => ({ message: message(CMD.chipAsked, chipData(address, words)), match: replyTo(CMD.chipAsked, endsAt(address + words.length)) });
/** Back to the stock loop, and the word that makes a program of ours leave. */
export const stopParts = () => [chipData(LOOP, [STOCK_WORD]), chipData(DATA | LEAVE, [1])];
/** The writes of a whole program, without the one that switches over. */
export function programParts(words: readonly number[]): number[][] {
  const list = [chipData(DATA | 0x2000, [0, 0, 0])];
  for (let k = 0; k < words.length; k += 32) list.push(chipData(ENTRY + k, words.slice(k, k + 32)));
  return list;
}
export const switchPart = () => chipData(LOOP, [JUMP]);
export const clearLeavePart = () => chipData(DATA | LEAVE, [0]);
/** A table for the sound chip's data memory, in writes of 64 words. */
export function tableParts(address: number, words: readonly number[]): number[][] {
  const list: number[][] = [];
  for (let k = 0; k < words.length; k += 64) list.push(chipData(DATA + address + k, words.slice(k, k + 64)));
  return list;
}
const join = (list: readonly Uint8Array[]) => { const out = new Uint8Array(list.reduce((n, m) => n + m.length, 0)); let n = 0; for (const m of list) out.set(m, n), (n += m.length); return out; };
/** A program as a .syx file: stop, program, switch over. */
export const programFile = (words: readonly number[]) => join([...stopParts(), ...programParts(words), switchPart()].map(chipMessage));
/** A table as a .syx file. */
export const tableFile = (address: number, words: readonly number[]) => join(tableParts(address, words).map(chipMessage));

// ---- channel messages
export const noteOn = (channel: number, note: number, velocity: number) => Uint8Array.of(0x90 + channel - 1, note, velocity);
export const noteOff = (channel: number, note: number) => Uint8Array.of(0x80 + channel - 1, note, 0);
export const controller = (channel: number, cc: number, value: number) => Uint8Array.of(0xb0 + channel - 1, cc, value);
export const programChange = (channel: number, program: number) => Uint8Array.of(0xc0 + channel - 1, program);

// ---- the stock unit's dumps
const DUMP: readonly number[] = [0xf0, 0x00, 0x20, 0x29, 0x02, 0x01];
export const ONE_LENGTH = 8 + 2 * BUFFER, ALL_LENGTH = 8 + 2 * AT.storeSize;
/** It has a dump's beginning (it may still be cut short). */
export const looksLikeDump = (m: ArrayLike<number>) => m[0] === 0xf0 && m[5] === 0x01;
/** A whole Drum Station dump: the right beginning, the exact length for its kind, and only nibbles in it. */
export const dumpKind = (m: Uint8Array): "one" | "all" | null =>
  !starts(m, DUMP) || m[m.length - 1] !== 0xf7 || !m.subarray(7, -1).every((n) => n < 16) ? null
    : m[6] === 0x22 && m.length === ONE_LENGTH ? "one" : m[6] === 0x11 && m.length === ALL_LENGTH ? "all" : null;
export const allDump = (store: Iterable<number>) => Uint8Array.from([...DUMP, 0x11, ...nib(store), 0xf7]);
export const oneDump = (buffer: Iterable<number>) => Uint8Array.from([...DUMP, 0x22, ...nib(buffer), 0xf7]);
/** The SysEx messages of a file, or null if it is anything but whole messages one after another. */
export function split(bytes: Uint8Array): Uint8Array[] | null {
  const out: Uint8Array[] = [];
  let start = -1;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] as number;
    if (b === 0xf0) { if (start >= 0) return null; start = i; }
    else if (b === 0xf7) { if (start < 0) return null; out.push(bytes.slice(start, i + 1)); start = -1; }
    else if (start < 0 || b > 127) return null;
  }
  return start < 0 && out.length ? out : null;
}
