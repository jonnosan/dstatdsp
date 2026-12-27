/** Writes to the sound chip (firmware 1.4p1 on): they get no reply, so the unit keeps a running check of the bytes that came, and it is compared
 *  after each part. */
import type { Exchange } from "jtx-panel-kit/core/session";
import { sleep } from "jtx-panel-kit/core/timer";
import { ask, PortBack } from "./ask.js";
import { AT } from "./map.js";
import { chipMessage, clearLeavePart, peek, pingRequest, poke, stopParts, switchPart } from "./messages.js";

/** Sends one message. It throws when the port has gone. */
export type Send = (m: Uint8Array) => void;
/** What this message takes over the cable, and a moment for the unit. */
const pause = (m: Uint8Array) => sleep(m.length / 3 + 20);

export async function writeChecked(x: Exchange, send: Send, parts: readonly (readonly number[])[], told: (sent: number) => void = () => undefined): Promise<void> {
  await ask(x, poke(AT.check, [0, 0]));
  let one = 0, two = 0;
  for (const [i, data] of parts.entries()) {
    for (const b of data) (one = (one + b) & 255), (two = (two + one) & 255);
    const m = chipMessage(data);
    send(m);
    await pause(m);
    told(i + 1);
  }
  const [a, b] = await ask(x, peek(AT.check, 2));
  if (a !== one || b !== two) throw new Error("The unit did not receive all of it.");
}
/** Start a program: stop any that runs, write the new one while the stock sounds play, and only then switch over. If the last step goes wrong, the
 *  stock loop is put back. */
export async function startProgram(x: Exchange, send: Send, parts: readonly (readonly number[])[], told?: (sent: number) => void): Promise<void> {
  await writeChecked(x, send, stopParts());
  await writeChecked(x, send, parts, told);
  await writeChecked(x, send, [clearLeavePart()]); // whatever the program's own data left in that word
  try {
    await writeChecked(x, send, [switchPart()]);
  } catch (e) {
    const back = () => writeChecked(x, send, stopParts());
    // after a break in the connection nothing but a ping is taken first
    await back().catch((why: unknown) => (why instanceof PortBack ? ask(x, pingRequest).then(back) : undefined)).catch(() => undefined);
    throw e;
  }
}
export const stopProgram = (x: Exchange, send: Send) => writeChecked(x, send, stopParts());
