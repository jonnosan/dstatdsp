/** A plain stand-in for a Drum Station with firmware 1.4, for driving two versions of the page in the same way: memory, the running check, keys. It
 *  writes down every message with its time, and can be made to lose or spoil some. */
export type Fault =
  /** the message never arrives */
  | "lost"
  /** it is done, but the answer is lost */
  | "mute"
  /** what is written, or the running check, is wrong */
  | "wrong";
const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x02, 0x7d];
export interface Sent { t: number; m: number[] }
export class Peer {
  /** answers nothing at all, as when it is switched off */
  mute = false;
  ram = new Uint8Array(0x10000);
  rom = Uint8Array.from({ length: 0x8000 }, (_, i) => (i * 31 + (i >> 8)) & 255);
  log: Sent[] = [];
  answers = true;
  /** @param n this command's how-manyth message since the last `clear` */
  fault: (cmd: number, n: number, data: number[]) => Fault | undefined = () => undefined;
  private counts = new Map<number, number>();
  ears = new Set<(m: Uint8Array) => void>();
  constructor(readonly version = 14, readonly patch = 2, seed = 1) {
    let s = seed;
    for (let i = 0; i < this.ram.length; i++) this.ram[i] = (s = (Math.imul(s, 1103515245) + 12345) >>> 0) >>> 24;
    this.ram[0x21d] = 7; this.ram[0x21e] = 10; this.ram[0x18b] = 1; this.ram[0x6f] = 3;
  }
  clear() { this.log = []; this.counts.clear(); }
  emit(m: ArrayLike<number>, ms = 0) { const go = () => { for (const e of [...this.ears]) e(Uint8Array.from(m)); }; ms ? setTimeout(go, ms) : go(); }
  receive(bytes: ArrayLike<number>) {
    const m = Array.from(bytes);
    this.log.push({ t: performance.now(), m });
    if (m[0] !== 0xf0) { if ((m[0]! & 0xf0) === 0xc0) this.ram[0x21d] = m[1]!; return; }
    if (!HEAD.every((b, i) => m[i] === b) || !this.answers) return;
    const cmd = m[6]!, d: number[] = [], n = (this.counts.get(cmd) ?? 0) + 1;
    for (let i = 7; i + 1 < m.length - 1; i += 2) d.push(m[i]! * 16 + m[i + 1]!);
    this.counts.set(cmd, n);
    const fault = this.fault(cmd, n, d), at = d[0]! * 256 + d[1]!;
    if (fault === "lost") return;
    const reply = (data: number[]) => { if (fault !== "mute" && !this.mute) this.emit([...HEAD, cmd + 0x10, ...data.flatMap((b) => [b >> 4, b & 15]), 0xf7], 3); };
    if (cmd === 0x60) reply([this.version, this.patch]);
    else if (cmd === 0x61) reply([d[0]!, d[1]!, ...Array.from({ length: d[2] || 256 }, (_, i) => this.ram[(at + i) & 0xffff]! ^ (fault === "wrong" ? 1 : 0))]);
    else if (cmd === 0x64) reply([d[0]!, d[1]!, ...Array.from({ length: d[2] || 256 }, (_, i) => this.rom[at + i]!)]);
    else if (cmd === 0x62) { d.slice(2).forEach((b, i) => (this.ram[at + i] = fault === "wrong" ? b ^ 0x55 : b)); const e = at + d.length - 2; reply([e >> 8, e & 255]); }
    else if (cmd === 0x66) reply([d[0]!, d[1]!]);
    else if (cmd === 0x67 || cmd === 0x65) {
      for (const b of d) { this.ram[0x66]! += b; this.ram[0x67]! += this.ram[0x66]!; }
      if (cmd === 0x65) { const e = at + (d.length - 2) / (at & 0x4000 ? 2 : 3); reply([e >> 8, e & 255]); }
    }
  }
}
