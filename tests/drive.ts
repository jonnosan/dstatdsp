/** Both pages on the same pretend clock. */
import { vi } from "vitest";
import type { Port } from "jtx-panel-kit/core/port";
import { Unit, type UnitOptions } from "../src/device/unit.js";
import type { Peer, Sent } from "./peer.js";

export const fakeTime = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] });
/** Let time go on until this is done. */
export async function through<T>(p: Promise<T> | T, most = 600_000): Promise<T> {
  let done = false;
  const q = Promise.resolve(p).finally(() => (done = true));
  q.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(0);
  for (let t = 0; !done; t += 5) {
    if (t > most) throw new Error("it never ends");
    await vi.advanceTimersByTimeAsync(5);
  }
  return q;
}
export const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
export const portOf = (peer: Peer): Port => ({ name: "peer", send: (m) => peer.receive(m), listen: (fn) => (peer.ears.add(fn), () => void peer.ears.delete(fn)), close() {} });
/** A new Unit on this peer, read once. */
export async function newUnit(peer: Peer, o: UnitOptions = {}) {
  const tab = { hidden: false }, unit = new Unit(portOf(peer), { hidden: () => tab.hidden, ...o });
  const end = unit.begin();
  await pass(400);
  return { unit, tab, end: () => (end(), unit.session.close()) };
}
export const hexes = (log: Sent[]) => log.map((s) => s.m.map((b) => b.toString(16).padStart(2, "0")).join(""));
/** ms from the first message to each. */
export const times = (log: Sent[]) => log.map((s) => Math.round(s.t - (log[0]?.t ?? 0)));
