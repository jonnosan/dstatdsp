/** The unit's panel keys, held by firmware 1.4p1 or later (command 66). The unit holds what it was last told until it is told otherwise, so every
 *  way out must let go: the window losing the focus, the tab hidden or closed, a transfer about to begin, another unit chosen, a lost answer.
 *
 *  What the owner asked for and what may be so on the unit are two things. After a let-go that was not confirmed (`stuck`) Write MAY be on
 *  Enable, and is shown so; but it is never sent so, for with it the unit's + key saves over the present program. */
import { type Exchange, NoAnswer } from "jtx-panel-kit/core/session";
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
  look(x: Exchange): Promise<unknown>;
  tell(): void;
}

export class Keypad {
  /** AUDITION held down until it is let go (Shift and click), as the page shows it */
  audition = false;
  /** the unit has not confirmed that it let go: a key may still be held and Write may be on Enable. Asked again at each poll */
  stuck = false;
  /** the unit may have been told to hold AUDITION */
  private down = false;
  /** the unit was told to have Write on Enable, by the owner's wish. Only this is ever sent */
  private enabled = false;
  /** the owner has just asked for Enable, and it is on its way */
  private enabling = false;
  /** changes when presses that still wait their turn must not go out any more */
  private turn = 0;
  /** changes when this unit is left, or may be another one */
  private visit = 0;
  constructor(private readonly unit: KeyHost) {}

  /** WRITE on Enable, whatever the switch on the unit says. True whenever it may be: for showing, never for sending. */
  get write() { return this.enabled || this.enabling || this.stuck; }
  /** Changes with every connection: what the owner said of the unit before is not said of this one. */
  get here() { return this.visit; }
  /** An answer is missing: the unit may have been switched off, or be another one on the same port. Write was wished for that one, so it is not sent
   *  again; it MAY still be on, and is let go of before anything is pressed. */
  missed() {
    if (!this.enabled) return;
    this.enabled = false;
    this.stuck = true;
    this.unit.tell();
  }
  /** Something else gets the unit to itself: presses that still wait would only go out after it, when nobody expects them. */
  drop() { this.turn++; }
  /** Something may be held on the unit, or is about to be. */
  get held() { return this.audition || this.down || this.stuck; }

  private request(key: KeyId | null) {
    return keysRequest({ key: key && key !== "audition" ? (KEYS[key] ?? null) : null, audition: this.down || key === "audition", write: this.enabled });
  }
  /** Nothing starts during a transfer, on a unit without this command, or in a wrong key. */
  private may(id?: KeyId) {
    return this.unit.hasKeys && !this.unit.locked && (id === undefined || id === "audition" || id in KEYS);
  }
  /** Before anything is pressed: what an earlier try may have left held is let go of, or nothing is pressed. */
  private async clean(x: Exchange) {
    if (this.stuck && !(await this.letGo(x))) throw new NoAnswer();
  }
  /** Down, a moment, up, and then a look at the panel: one job, so that nothing gets between. Returns whether the unit confirmed. */
  async tap(id: KeyId): Promise<boolean> {
    if (!this.may(id)) return false;
    const turn = this.turn;
    return !!(await this.unit.run(async (x) => {
      if (turn !== this.turn) return false;
      await this.clean(x);
      if (turn !== this.turn) return false;
      await this.holds(x, this.request(id));
      await sleep(TAP_MS);
      await this.holds(x, this.request(null));
      await sleep(REST_MS);
      await this.unit.look(x);
      return true;
    }));
  }
  /** AUDITION held down until this is called again. */
  async holdAudition(on: boolean): Promise<boolean> {
    if (!this.may()) return false;
    const turn = this.turn;
    let ran = false;
    this.audition = on;
    this.unit.tell();
    try {
      return !!(await this.unit.run(async (x) => {
        ran = true;
        if (turn !== this.turn) return false;
        await this.clean(x);
        if (turn !== this.turn) return false;
        this.audition = on;
        if (on) this.down = true;
        await this.holds(x, keysRequest({ key: null, audition: on, write: this.enabled }));
        if (turn !== this.turn) return false; // let go of since, and that is on its way
        this.down = on;
        return true;
      }));
    } catch (e) {
      if (!ran && turn === this.turn) this.unsent();
      throw e;
    }
  }
  /** The unit didn't even answer the ping: nothing new is held, and what was held still is. */
  private unsent() {
    this.audition = false;
    this.stuck ||= this.down;
    this.unit.tell();
  }
  /** Turning on is shown at once; turning off only once the unit has answered. Ask the owner first: saving then overwrites programs. */
  async setWrite(on: boolean): Promise<boolean> {
    if (!this.may()) return false;
    const visit = this.visit, turn = this.turn;
    this.enabling = on;
    this.unit.tell();
    try {
      return !!(await this.unit.run(async (x) => {
        if (visit !== this.visit || turn !== this.turn) return false;
        await this.clean(x);
        if (visit !== this.visit || turn !== this.turn) return false;
        await this.holds(x, keysRequest({ key: null, audition: this.down, write: on }));
        if (visit !== this.visit) return false; // everything was let go of while the answer was on its way
        this.enabled = on;
        return true;
      }));
    } finally {
      if (visit === this.visit) this.enabling = false;
      this.unit.tell();
    }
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
    const visit = this.visit;
    // it could never confirm: a unit without this command, or one that has only just come and will be let go of when it has said who it is
    if (!this.unit.hasKeys) return this.audition = this.down = this.enabled = this.stuck = false, this.unit.tell(), true;
    let done = false;
    for (let i = 0; i < TRIES && !done; i++) done = await ask(x, keysRequest(NOTHING_HELD)).then(() => true, () => false);
    if (visit !== this.visit) return done; // what is so on the unit that was left is not said of the next one
    this.audition = this.down = this.enabled = false;
    this.stuck = !done;
    this.unit.tell();
    return done;
  }
  /** AUDITION let go of, and confirmed, before something else has the unit to itself: nobody could let go of it then. Write stays. */
  async rest(): Promise<void> {
    if (!this.held) return;
    const turn = this.turn;
    let ran = false;
    this.audition = false;
    this.unit.tell();
    try {
      await this.unit.run(async (x) => {
        ran = true;
        await this.clean(x);
        await this.release(x);
      });
    } catch (e) {
      if (!ran && turn === this.turn) this.unsent();
      throw e;
    }
  }
  private async release(x: Exchange) {
    const visit = this.visit;
    await this.holds(x, keysRequest({ key: null, audition: false, write: this.enabled }));
    if (visit === this.visit) this.down = false;
  }
  /** The window lost the focus or the tab was hidden: Shift can no longer be seen to go up. Write stays as the owner set it. */
  blur() {
    if (!this.audition && !this.down) return;
    const turn = ++this.turn;
    let ran = false;
    this.audition = false;
    this.unit.tell();
    if (this.unit.hasKeys) void this.unit.run((x) => ((ran = true), this.release(x))).catch(() => { if (!ran && turn === this.turn) this.unsent(); });
  }
  /** The page or this unit goes: everything let go, Write too, in one message that waits for nothing. What still waits its turn is dropped. */
  releaseAtOnce() {
    this.forget();
    if (this.unit.hasKeys) this.unit.send(keysRequest(NOTHING_HELD).message);
  }
  /** Another connection: nothing is known. */
  forget() {
    this.turn++;
    this.visit++;
    this.audition = this.down = this.enabled = this.enabling = this.stuck = false;
  }
}
