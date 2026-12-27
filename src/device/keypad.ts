/** The unit's panel keys, held by firmware 1.4p1 or later (command 66). The unit holds what it was last told until it is told otherwise, so every
 *  way out of a press must let go: the pointer up, the window losing the focus, the tab hidden or closed, another unit chosen, a lost answer. */
import type { Exchange } from "jtx-panel-kit/core/session";
import { sleep } from "jtx-panel-kit/core/timer";
import { ask } from "./ask.js";
import { KEYS } from "./map.js";
import { keysRequest, NOTHING_HELD } from "./messages.js";

/** How long a tap holds the key, and the rest after it: as proven on the unit. */
export const TAP_MS = 150, REST_MS = 60;
const TRIES = 4;
export type KeyId = keyof typeof KEYS | "audition";
/** What the keypad needs of the unit. */
export interface KeyHost {
  readonly hasKeys: boolean;
  readonly locked: string | null;
  run<T>(fn: (x: Exchange) => Promise<T>): Promise<T | undefined>;
  send(m: Uint8Array): void;
  /** the panel as it is after a key */
  look(x: Exchange): Promise<void>;
  tell(): void;
}

export class Keypad {
  /** the key held down on the page */
  key: KeyId | null = null;
  /** AUDITION held down until it is let go (Shift and click) */
  audition = false;
  /** WRITE on Enable, whatever the switch on the unit says. Shown as true whenever it may be */
  write = false;
  /** the unit has not confirmed that it let go: a key may still be held and Write may be on Enable. Asked again at each poll */
  stuck = false;
  /** changes when everything is let go, so that a press still waiting its turn doesn't go out after it */
  private turn = 0;
  private downAt = 0;
  constructor(private readonly unit: KeyHost) {}

  private request(key: KeyId | null) {
    return keysRequest({ key: key && key !== "audition" ? (KEYS[key] ?? null) : null, audition: this.audition || key === "audition", write: this.write });
  }
  /** Nothing starts during a transfer, on a unit without this command, or in a wrong key. */
  private may(id?: KeyId) {
    return this.unit.hasKeys && !this.unit.locked && (id === undefined || id === "audition" || id in KEYS);
  }
  /** Down, a moment, up, and then a look at the panel: one job, so that nothing gets between. Returns whether the unit confirmed. */
  async tap(id: KeyId): Promise<boolean> {
    if (!this.may(id)) return false;
    const turn = this.turn;
    return !!(await this.unit.run(async (x) => {
      if (turn !== this.turn) return false;
      try {
        await ask(x, this.request(id));
        await sleep(TAP_MS);
        await ask(x, this.request(null));
      } catch (e) {
        await this.letGo(x);
        throw e;
      }
      await sleep(REST_MS);
      await this.unit.look(x);
      return true;
    }));
  }
  /** A key held for as long as a finger is on it. `up` must follow, whatever happens. */
  async down(id: KeyId): Promise<boolean> {
    if (!this.may(id) || this.key) return false;
    const turn = this.turn;
    this.key = id;
    this.unit.tell();
    return !!(await this.unit.run(async (x) => {
      if (turn !== this.turn) return false;
      this.downAt = performance.now();
      await this.holds(x, this.request(id));
      return true;
    }));
  }
  /** The unit reads its keys now and then, so a very short press is made as long as a tap. */
  async up(): Promise<void> {
    if (!this.key) return;
    this.key = null;
    const turn = this.turn;
    this.unit.tell();
    await this.unit.run(async (x) => {
      if (turn !== this.turn) return;
      const left = this.downAt + TAP_MS - performance.now();
      if (left > 0) await sleep(left);
      await this.holds(x, this.request(null));
      await sleep(REST_MS);
      await this.unit.look(x);
    });
  }
  /** AUDITION held down until this is called again. */
  async holdAudition(on: boolean): Promise<boolean> {
    if (!this.may()) return false;
    this.audition = on;
    this.unit.tell();
    return !!(await this.unit.run(async (x) => (await this.holds(x, this.request(this.key)), true)));
  }
  /** Turning on is shown at once; turning off only once the unit has answered. Ask the owner first: saving then overwrites programs. */
  async setWrite(on: boolean): Promise<boolean> {
    if (!this.may()) return false;
    if (on) (this.write = true), this.unit.tell();
    return !!(await this.unit.run(async (x) => {
      await this.holds(x, keysRequest({ key: null, audition: this.audition, write: on }));
      this.write = on;
      this.unit.tell();
      return true;
    }));
  }
  private async holds(x: Exchange, r: ReturnType<typeof keysRequest>) {
    try {
      await ask(x, r);
    } catch (e) {
      await this.letGo(x);
      throw e;
    }
  }
  /** Everything let go, and believed only when the unit says so. Until then Write is shown as Enable, which it may be. */
  async letGo(x: Exchange): Promise<boolean> {
    for (let i = 0; i < TRIES; i++) {
      try {
        await ask(x, keysRequest(NOTHING_HELD));
      } catch {
        continue;
      }
      this.key = null;
      this.audition = this.write = this.stuck = false;
      this.unit.tell();
      return true;
    }
    this.stuck = this.write = true;
    this.unit.tell();
    return false;
  }
  /** The window lost the focus or the tab was hidden: a finger or Shift can no longer be seen to go up. Write stays as the owner set it. */
  blur() {
    if (!this.key && !this.audition) return;
    this.key = null;
    this.audition = false;
    this.turn++;
    this.unit.tell();
    if (this.unit.hasKeys) void this.unit.run((x) => this.holds(x, this.request(null))).catch(() => undefined);
  }
  /** The page or this unit goes: everything let go, Write too, in one message that waits for nothing. */
  releaseAtOnce() {
    this.turn++;
    this.key = null;
    this.audition = this.write = this.stuck = false;
    if (this.unit.hasKeys) this.unit.send(keysRequest(NOTHING_HELD).message);
  }
  /** Another connection: nothing is known. */
  forget() {
    this.turn++;
    this.key = null;
    this.audition = this.write = this.stuck = false;
  }
}
