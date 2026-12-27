/** Asking the unit, over the kit's session, and what can end a long job besides a missed answer. */
import { type Exchange, NoAnswer } from "jtx-panel-kit/core/session";
import type { Request } from "./messages.js";

/** What the unit takes at most to answer: 256 bytes go as 522 over the cable, 0.17 s. */
export const ANSWER_MS = 1500;
/** The MIDI interface went and came back in the middle of a long job. Another unit may be there now, so the job doesn't go on. */
export class PortBack extends NoAnswer {
  override message = "The MIDI connection was broken for a moment.";
}
/** Another program was chosen on the unit, so what was still to be sent was not meant for it. */
export class Moved extends Error {
  constructor(what = "The program was changed on the unit, so the rest was not sent.") { super(what); this.name = "Moved"; }
}
export const ask = (x: Exchange, r: Request, soft = false) => x(r.message, r.match, ANSWER_MS, soft);
/** Asked once more after a missed answer. Only for what may be done twice: a read, or writing the same byte again. No ping is needed between
 *  the two: a late first answer says the same as the second, and no later request takes it for its own (every reply carries its address).
 *  The session pings before whatever comes after the job. */
export const askTwice = (x: Exchange, r: Request) => ask(x, r, true).catch((e: unknown) => { if (!(e instanceof NoAnswer)) throw e; return ask(x, r); });
