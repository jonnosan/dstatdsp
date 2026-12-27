/** Values for a unit that drops messages sent back to back: one at a time, a gap after each, and only the newest value of each control. No
 *  device is named here. */
import { sleep } from "jtx-panel-kit/core/timer";

export interface PacerOptions<K> {
  /** ms between two values, counted from when the last was sent (and answered, if `send` waits for that) */
  gapMs: number;
  send(key: K, value: number): void | Promise<unknown>;
  /** it couldn't be sent: what still waited has been dropped */
  failed?(e: unknown): void;
}
export class Pacer<K> {
  private readonly waiting = new Map<K, number>();
  private running = false;
  private idlers: (() => void)[] = [];
  constructor(private readonly o: PacerOptions<K>) {}

  /** A value still waiting for the same control is replaced, and keeps its place in the line. The first goes out at once. */
  set(key: K, value: number) {
    this.waiting.set(key, value);
    if (!this.running) void this.pump();
  }
  /** Forget what has not gone out (or those of it that `which` names): it was meant for something that is no longer there. */
  clear(which: (key: K) => boolean = () => true) {
    for (const key of [...this.waiting.keys()]) if (which(key)) this.waiting.delete(key);
  }
  /** Something waits, or the last value's gap isn't over. */
  get busy() {
    return this.running;
  }
  /** Resolves once everything is out and the last gap is over. */
  idle(): Promise<void> {
    return this.running ? new Promise((r) => this.idlers.push(r)) : Promise.resolve();
  }
  private async pump() {
    this.running = true;
    for (let next = this.next(); next; next = this.next()) {
      try {
        await this.o.send(next[0], next[1]);
      } catch (e) {
        this.waiting.clear();
        this.o.failed?.(e);
      }
      await sleep(this.o.gapMs); // also after a failure: the message may have gone out
    }
    this.running = false;
    for (const r of this.idlers.splice(0)) r();
  }
  private next(): [K, number] | null {
    const first = this.waiting.entries().next();
    if (first.done) return null;
    this.waiting.delete(first.value[0]);
    return first.value;
  }
}

/** The same for a list known beforehand, inside a job of its own: each in its order, a gap after each. `go` is asked before each: false stops. */
export async function sendPaced<K>(list: Iterable<readonly [K, number]>, gapMs: number, send: (key: K, value: number) => void | Promise<unknown>, go: (sent: number) => boolean = () => true): Promise<number> {
  let sent = 0;
  for (const [key, value] of list) {
    if (!go(sent)) break;
    await send(key, value);
    await sleep(gapMs);
    sent++;
  }
  return sent;
}
