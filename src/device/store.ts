/** The unit's stored programs and settings, 2048 bytes: read, put back, and what was there kept first.
 *
 *  The one long dump message that the unit itself sends is NEVER sent back: on our own unit part of one was lost on the way, garbage was stored
 *  and the unit hung. The bytes go back one at a time by command 62, only those that differ, each read back at once, and then the whole store
 *  is read again. */
import type { Exchange } from "jtx-panel-kit/core/session";
import { NoAnswer } from "jtx-panel-kit/core/session";
import { ask, askTwice } from "./ask.js";
import { AT } from "./map.js";
import { allDump, dataOf, peek, poke } from "./messages.js";

const BLOCK = 64, PASSES = 3;
/** @param told how many bytes have been read */
export async function readStore(x: Exchange, told: (read: number) => void = () => undefined): Promise<Uint8Array> {
  const all = new Uint8Array(AT.storeSize);
  for (let a = 0; a < all.length; a += BLOCK) {
    all.set(await askTwice(x, peek(AT.store + a, BLOCK)), a);
    told(a);
  }
  return all;
}
/** Make the store equal to `want`. Three times over at most. @param told done, of how many; equal: all written, and read again now */
export async function writeStore(x: Exchange, want: Uint8Array, found: Uint8Array, told: (done: number, of: number) => void = () => undefined): Promise<void> {
  let now = found;
  for (let pass = 0; ; pass++) {
    const todo = [...want.keys()].filter((i) => now[i] !== want[i]);
    if (!todo.length) return;
    if (pass === PASSES) throw new Error("Some bytes did not take.");
    for (const [k, i] of todo.entries()) {
      await askTwice(x, poke(AT.store + i, [want[i] as number]));
      // it gives the chip its moment, which a timer in a hidden tab would not; what it says is judged when all is read again
      await ask(x, peek(AT.store + i, 1), true).catch((e: unknown) => { if (!(e instanceof NoAnswer)) throw e; });
      if (k % 16 === 0) told(k, todo.length);
    }
    told(todo.length, todo.length);
    now = await readStore(x);
  }
}

export interface Kept { name: string; bytes: Uint8Array }
export type Progress = { is: "reading"; done: number; of: number } | { is: "writing"; done: number; of: number } | { is: "checking" };
export interface RestoreHooks {
  told?(p: Progress): void;
  /** Give the owner this file and ask whether it is there. Nothing is written unless it says yes. */
  keep(file: Kept): Promise<boolean>;
}
/** "same": the unit held exactly this already. "no": the owner didn't say yes. `files`: where the old contents are. */
export type Restored = { is: "done"; files: readonly string[] } | { is: "same" } | { is: "no" };
/** A restore that stopped after it began to write, or could not check it all. */
export class Broken extends Error {
  override name = "Broken";
  /** @param allWritten everything was written but not all checked; else the unit may hold a mixture */
  constructor(why: string, readonly allWritten: boolean, readonly files: readonly string[]) { super(why); }
}
const stamp = (d: Date) => `${d.getFullYear()}${[d.getMonth() + 1, d.getDate()].map(two).join("")}-${[d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join("")}`;
const two = (n: number) => String(n).padStart(2, "0");

/** One for the page, not one for each connection: after a restore that broke off, what the unit held BEFORE it stays the file to go back to, and
 *  a mixture never takes its place. */
export class Restore {
  private kept: Kept[] = [];
  private wanted: Uint8Array[] = [];
  /** the files with what was stored before a restore that has not ended well */
  get files(): readonly string[] { return this.kept.map((k) => k.name); }

  /** @param dump a whole dump of all programs (`dumpKind` "all") */
  async run(x: Exchange, dump: Uint8Array, hooks: RestoreHooks): Promise<Restored> {
    const want = Uint8Array.from(unwrap(dump)), found = await readStore(x, (n) => hooks.told?.({ is: "reading", done: n, of: want.length }));
    if (found.every((b, i) => b === want[i])) return { is: "same" };
    if (!this.known(found)) {
      const file = { name: `drumstation-before-${stamp(new Date())}.syx`, bytes: allDump(found) };
      if (!(await hooks.keep(file))) return { is: "no" };
      this.kept.push(file);
    }
    this.wanted.push(want);
    let at: [number, number] = [0, 1];
    try {
      await writeStore(x, want, found, (done, of) => { at = [done, of]; hooks.told?.(done < of ? { is: "writing", done, of } : { is: "checking" }); });
    } catch (e) {
      throw new Broken(e instanceof Error ? e.message : String(e), at[0] === at[1], this.files);
    }
    const files = this.files;
    this.kept = [];
    this.wanted = [];
    return { is: "done", files };
  }
  /** Every byte is one that a kept file holds or that this page was writing: a mixture of a restore that broke off. Anything else is
   *  another unit, or something stored since, and is kept as well. */
  private known(found: Uint8Array) {
    const from = [...this.kept.map((k) => Uint8Array.from(dataOf(k.bytes))), ...this.wanted];
    return this.kept.length > 0 && found.every((b, i) => from.some((f) => f[i] === b));
  }
}
const unwrap = (dump: Uint8Array) => {
  const d = dataOf(dump);
  if (d.length !== AT.storeSize) throw new RangeError("not a dump of all programs");
  return d;
};
