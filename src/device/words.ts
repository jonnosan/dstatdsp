/** What each message means, in words, for the log. A read of memory is a poll, a part of a transfer or a single question: only the driver
 *  knows which, so it names its purpose while it asks. */
import type { Direction } from "jtx-panel-kit/core/port";
import type { Describe, Meaning } from "jtx-panel-kit/core/log";
import { CMD, dataOf, dumpKind, isOurs, looksLikeDump } from "./messages.js";
import { nameOf } from "./map.js";

/** "poll": counted, not kept. Any other text: its messages count up on one line under that name. */
export type Purpose = "poll" | (string & {}) | null;

/** Address, count and the first two bytes' nibbles: a log that is copied into a bug report holds nothing of the maker's chip. */
const HEADER_ONLY = 11;

export class Words {
  purpose: Purpose = null;
  readonly describe: Describe = (dir, m) => {
    const d = meaning(dir, m);
    if (!isOurs(m) || !this.purpose || m[6] === CMD.keys || m[6] === CMD.keys + 0x10 || m[6] === CMD.ping || m[6] === CMD.ping + 0x10) return d;
    return this.purpose === "poll" ? { ...d, poll: true } : { ...d, group: this.purpose };
  };
}

const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");
export function meaning(dir: Direction, m: Uint8Array): Meaning {
  if (isOurs(m)) {
    const cmd = m[6] ?? 0, d = dataOf(m), at = d.length > 1 ? hex((d[0] as number) * 256 + (d[1] as number)) : "", chip = `${(d[0] ?? 0) & 0x40 ? "data" : "program"} ${hex((((d[0] ?? 0) & 0x3f) << 8) | (d[1] ?? 0))}`;
    const flags = d[2] ?? 0;
    const text: Record<number, string> = {
      [CMD.ping]: "ping", [CMD.peek]: `read memory ${at}`, [CMD.poke]: `write memory ${at}`, [CMD.call]: `call ${at}`, [CMD.program]: `read the program chip at ${at}`,
      [CMD.chipAsked]: `write the sound chip: ${chip}`, [CMD.chip]: `write the sound chip: ${chip}, no reply`,
      [CMD.keys]: d[1] || flags ? `hold: ${[d[1] ? "a panel key" : "", flags & 1 ? "AUDITION" : "", flags & 2 ? "Write on Enable" : ""].filter(Boolean).join(", ")}` : "let go of the panel keys",
      [CMD.ping + 0x10]: `it answers: version ${d[0]}, patch ${d[1]}`, [CMD.peek + 0x10]: `memory ${at}`, [CMD.poke + 0x10]: `written, up to ${at}`, [CMD.call + 0x10]: `called ${at}`,
      [CMD.program + 0x10]: `program chip ${at}`, [CMD.chipAsked + 0x10]: `sound chip written, up to ${chip}`, [CMD.keys + 0x10]: "panel keys taken",
    };
    return { text: text[cmd] ?? "unknown", ...(cmd === CMD.program + 0x10 ? { hidden: HEADER_ONLY } : {}) };
  }
  const kind = (m[0] ?? 0) & 0xf0, ch = `channel ${((m[0] ?? 0) & 15) + 1}`, n = m[1] ?? 0, v = m[2] ?? 0;
  if (kind === 0x90 && v) return { text: `note ${n} on, velocity ${v}, ${ch}` };
  if (kind === 0x80 || kind === 0x90) return { text: `note ${n} off, ${ch}` };
  if (kind === 0xb0) {
    const c = nameOf(n), what = c ? ` (${c.kit} ${c.title}${c.several ? `, ${c.drum}` : ""}, ${c.control})` : n === 7 ? " (volume)" : n === 123 ? " (all notes off)" : "";
    return { text: `controller ${n} = ${v}${what}, ${ch}` };
  }
  if (kind === 0xc0) return { text: `program ${n}, ${ch}` };
  if (kind === 0xe0) return { text: `pitch bend ${v * 128 + n}, ${ch}` };
  if (m[0] === 0xf0) {
    const whole = dumpKind(m);
    return { text: whole ? `a dump of ${whole === "all" ? "all programs" : "one program"}, complete` : looksLikeDump(m) ? "a dump, NOT complete" : dir === "out" ? "SysEx" : "SysEx from the unit" };
  }
  return { text: "unknown" };
}
