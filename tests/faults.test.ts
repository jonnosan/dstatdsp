/** What a reviewer found by making things go wrong at the worst moment: the owner leaves, the unit is changed by hand, an answer or the whole
 *  interface goes missing. Each of these was wrong once. Pretend units and a pretend clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeMidi } from "jtx-panel-kit/testing/fakemidi";
import { NoAnswer } from "jtx-panel-kit/core/session";
import { DemoUnit } from "../src/demo.js";
import { PortBack } from "../src/device/ask.js";
import { AT, getControl, KEYS as PLACES, KIT } from "../src/device/map.js";
import { allDump, keysRequest, oneDump } from "../src/device/messages.js";
import { Broken } from "../src/device/store.js";
import { Model } from "../src/model.js";
import { SoundCode } from "../src/soundcode.js";
import { Storing } from "../src/storing.js";
import { fakeTime, hexes, newUnit, pass, through } from "./drive.js";
import { Peer } from "./peer.js";

const given: { name: string; bytes: Uint8Array | string }[] = [];
vi.mock("jtx-panel-kit/files/save", () => ({
  saveFile: (name: string, bytes: Uint8Array | string) => void given.push({ name, bytes }),
  keepFile: async (name: string, bytes: Uint8Array) => (given.push({ name, bytes }), "given"),
}));
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
beforeEach(() => { fakeTime(); given.length = 0; vi.stubGlobal("localStorage", store()); vi.stubGlobal("sessionStorage", store()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const KEYS = "f0002029027d66", LET_GO = `${KEYS}000000000000f7`, WRITE_ON = `${KEYS}000000000002f7`, PING = "f0002029027d60f7", POKE = "f0002029027d62";
const PLUS = hexes([{ t: 0, m: [...keysRequest({ key: PLACES["+"]!, audition: false, write: false }).message] }])[0]!;
const LEVEL = KIT[909][0]![1].BD!.Level!;
const keysOf = (p: Peer) => hexes(p.log).filter((h) => h.startsWith(KEYS));
const file = (name: string, b: Uint8Array | string) => new File([typeof b === "string" ? b : new Uint8Array(b)], name);
/** The page on pretend ports, one for each peer, connected to the first. */
async function real(peers: Record<string, Peer>) {
  vi.stubGlobal("navigator", { requestMIDIAccess: () => undefined, userAgent: "Chrome/1" }); vi.stubGlobal("isSecureContext", true);
  const midi = new FakeMidi(), wire = (id: string, q: Peer) => {
    midi.plug(id, id);
    midi.outs.get(id)!.send = (d) => void q.receive(d);
    q.ears.clear();
    q.ears.add((m) => midi.ins.get(id)?.feed([...m]));
  };
  for (const [id, q] of Object.entries(peers)) wire(id, q);
  const m = new Model(async () => midi);
  await through(m.connect());
  const choose = async (id: string) => { await through(m.link.ports!.choose("output", id)); await through(m.link.ports!.choose("input", id)); };
  await choose(Object.keys(peers)[0]!); await pass(500);
  expect(m.linked).toBe(true);
  return { m, midi, wire, choose };
}
async function demo(stock = false) {
  const m = new Model();
  m.demo(stock);
  await pass(1500);
  return { m, d: m.demoUnit as DemoUnit, s: new Storing(m) };
}

describe("Write is on Enable only while its owner wants it so", () => {
  it("not after the unit has missed an answer: it may have been switched off, or be another one, and no key goes out with it", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    expect(await through(unit.keys.setWrite(true))).toBe(true);
    p.mute = true;
    for (let k = 0; k < 40 && !unit.misses; k++) await pass(200);
    expect([unit.misses > 0, unit.keys.write]).toEqual([true, true]); // shown as maybe on
    p.mute = false; p.clear();
    await through(unit.keys.tap("+"));
    const sent = keysOf(p);
    expect(sent[0]).toBe(LET_GO);
    expect(sent).toContain(PLUS);
    expect(sent.filter((h) => h.endsWith("2f7"))).toEqual([]);
    expect(unit.keys.write).toBe(false);
    end();
  });
  it("not when the question was asked for the unit before", async () => {
    const a = new Peer(), b = new Peer(), { m, choose } = await real({ a, b });
    const set = m.writeSwitch(); await pass(20);
    await choose("b"); await pass(600); b.clear();
    m.asking.answer(true);
    await through(set); await pass(500);
    expect(keysOf(b).filter((h) => h.endsWith("2f7"))).toEqual([]);
    expect(m.unit!.keys.write).toBe(false);
  });
  it("presses that still wait when a transfer begins are dropped, not sent after it", async () => {
    const { m, d } = await demo(), u = m.unit!;
    const taps = Array.from({ length: 10 }, () => u.keys.tap("+").catch(() => false)), write = u.keys.setWrite(true).catch(() => false);
    await pass(300);
    await through(u.loaded.load606());
    const at = d.ram[AT.program];
    await through(Promise.all([...taps, write])); await pass(3000);
    expect([d.ram[AT.program], u.keys.write, u.loaded.running]).toEqual([at, false, "606"]);
    expect(at).toBeLessThan(10);
  });
  it("nothing is left hanging on a unit that could never confirm", async () => {
    const a = new Peer(), { m, midi } = await real({ a }), u = m.unit!;
    a.mute = true;
    const tap = u.keys.tap("5").catch(() => false); await pass(30);
    const out = midi.outs.get("a"), inp = midi.ins.get("a");
    u.session.unplugged(); await pass(60); u.session.recheck(); // back at once, and it doesn't answer: a stock unit
    await through(tap); await pass(4000);
    expect([!!out, !!inp, u.keys.stuck, u.keys.held]).toEqual([true, true, false, false]);
  });
  it("not after Disconnect, though it had just been set and still waited its turn", async () => {
    const a = new Peer(), { m } = await real({ a });
    m.unit!.soon(0); await pass(8); a.clear(); // a poll is under way
    const set = m.writeSwitch(); m.asking.answer(true); await vi.advanceTimersByTimeAsync(0);
    await through(Promise.all([set, m.disconnect()]));
    expect(keysOf(a)).not.toContain(WRITE_ON);
    expect([keysOf(a).at(-1), m.mode]).toEqual([LET_GO, "none"]);
  });
  it("not after Disconnect while the message was on its way, nor is it shown so", async () => {
    const a = new Peer(), { m } = await real({ a }), u = m.unit!;
    a.clear();
    const set = u.keys.setWrite(true); await pass(1);
    expect(keysOf(a)).toEqual([WRITE_ON]);
    const left = m.disconnect();
    expect(await through(set)).toBe(false);
    await through(left);
    expect([keysOf(a).at(-1), u.keys.write]).toEqual([LET_GO, false]);
  });
  it("the let-go is the last word, after a key that was being pressed", async () => {
    const a = new Peer(), { m } = await real({ a });
    a.clear();
    const tap = m.unit!.keys.tap("5"); await pass(20);
    await through(Promise.all([tap, m.disconnect()]));
    expect(hexes(a.log).at(-1)).toBe(LET_GO);
  });
  it("not on the next unit, when the ports are changed first", async () => {
    const a = new Peer(), b = new Peer(14, 2, 99), { m, choose } = await real({ a, b });
    a.answers = false; await pass(1600);
    const set = m.writeSwitch(); m.asking.answer(true); await pass(20);
    await choose("b"); await through(set); await pass(5000);
    expect(keysOf(b)).not.toContain(WRITE_ON);
    expect([keysOf(b).length > 0, m.write]).toEqual([true, false]);
    m.stop();
  });
  it("a key after a missed let-go: first everything is let go, and Write is never sent, though it is shown as maybe on", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.answers = false;
    await expect(through(unit.keys.tap("5"))).rejects.toBeInstanceOf(NoAnswer);
    expect([unit.keys.stuck, unit.keys.write]).toEqual([true, true]);
    p.clear(); p.answers = true;
    expect(await through(unit.keys.tap("+"))).toBe(true);
    expect(hexes(p.log).slice(0, 4)).toEqual([PING, LET_GO, PLUS, LET_GO]);
    expect([unit.keys.stuck, unit.keys.write]).toEqual([false, false]);
    end();
  });
  it("and while the unit does not confirm that, nothing is pressed or held at all", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.fault = (c) => (c === 0x66 ? "lost" : undefined);
    await expect(through(unit.keys.tap("5"))).rejects.toBeInstanceOf(NoAnswer);
    p.clear();
    for (const go of [() => unit.keys.tap("+"), () => unit.keys.holdAudition(true), () => unit.keys.setWrite(true)]) await expect(through(go())).rejects.toBeInstanceOf(NoAnswer);
    expect(new Set(keysOf(p))).toEqual(new Set([LET_GO]));
    expect([unit.keys.audition, unit.keys.write]).toEqual([false, true]);
    end();
  });
  it("a key pressed just before Write was set goes out without it", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.clear();
    unit.soon(0); await pass(8);
    await through(Promise.all([unit.keys.tap("+"), unit.keys.setWrite(true)]));
    const sent = keysOf(p);
    expect([sent.length, sent[1], sent[2], sent[0]!.endsWith("0000f7"), unit.keys.write]).toEqual([3, LET_GO, WRITE_ON, true, true]);
    end();
  });
});

describe("AUDITION doesn't stay down", () => {
  it("through a transfer: it is let go of, and confirmed, before the first message of it", async () => {
    const a = new Peer(), { m } = await real({ a }), c = new SoundCode(m);
    await through(m.unit!.keys.setWrite(true));
    await through(m.unit!.keys.holdAudition(true));
    a.clear();
    const load = c.load606(); await pass(500);
    expect(hexes(a.log)[0]).toBe(WRITE_ON); // AUDITION up; Write stays as its owner set it
    expect([m.unit!.keys.audition, m.unit!.keys.write, hexes(a.log)[1]!.startsWith("f0002029027d62000006")]).toEqual([false, true, true]);
    await through(load);
    expect(keysOf(a)).toEqual([WRITE_ON]);
    m.stop();
  });
  it("nor when the let-go could not even be sent: it is tried until it is confirmed", async () => {
    for (const go of ["blur", "click", "a transfer"] as const) {
      const p = new Peer(), { unit, end } = await newUnit(p);
      await through(unit.keys.holdAudition(true));
      p.answers = false;
      await through(unit.session.run((x) => x(Uint8Array.of(0xfe), () => undefined, 5)).catch(() => undefined)); // the session must ping first now
      if (go === "blur") unit.blur(); else if (go === "a transfer") unit.loaded.load606().catch(() => undefined); else unit.keys.holdAudition(false).catch(() => undefined);
      await pass(1300);
      expect(unit.keys.stuck).toBe(true);
      p.clear(); p.answers = true; await pass(4000);
      expect(keysOf(p)[0]).toBe(LET_GO);
      expect(unit.keys.stuck).toBe(false);
      end();
    }
  });
});

describe("a value is for the unit and the program it was meant for", () => {
  it("a level that waits does not land on the next unit", async () => {
    const a = new Peer(), b = new Peer(14, 2, 99), { m, choose } = await real({ a, b });
    a.answers = false; await pass(1600); // a poll waits for its answer
    const was = b.ram[AT.buffer + 1];
    expect(m.unit!.set(LEVEL, 0)).toBe(true);
    await pass(50);
    await choose("b"); await pass(5000);
    expect([b.ram[AT.buffer + 1], hexes(b.log).some((h) => h.startsWith(POKE))]).toEqual([was, false]);
    m.stop();
  });
  it("nor in the program that a key has just chosen", async () => {
    const { m, d } = await demo(), was = (() => { const x = new DemoUnit(); x.pickProgram(1); return x.buffer[1]; })();
    m.press("+"); await pass(60);
    m.turn(LEVEL, 3); await pass(1000);
    expect([d.program, d.buffer[1]]).toEqual([1, was]);
    m.stop();
  });
  it("a sound: another program is chosen on the unit, and the rest is not sent", async () => {
    const { m, d, s } = await demo(), other = new DemoUnit(), x = new DemoUnit();
    other.pickProgram(20); x.pickProgram(12);
    const send = s.loadSound(file("a.json", JSON.stringify({ what: "Drum Station sound", program: 20, buffer: [...other.buffer] })));
    await pass(1500); d.pickProgram(12); await through(send);
    expect(d.buffer.filter((b, i) => b !== x.buffer[i]).length).toBeLessThan(2);
    expect(s.soundSaid).toContain("The program was changed on the unit, so the rest was not sent.");
    m.stop();
  });
  it("the 606 kit's knobs likewise, and nothing of the old program is put back into the new one", async () => {
    const { m, d } = await demo(), c = new SoundCode(m), x = new DemoUnit();
    const stored = getControl(x.buffer, 76);
    x.pickProgram(12);
    m.turn(76, 5); await pass(100); // not stored, so it is gone once another program is chosen
    const load = c.load606();
    while (getControl(d.buffer, 76) !== 64 || !m.unit!.loaded.running) await pass(5);
    await pass(40); d.pickProgram(12); await through(load);
    expect([c.said[606], m.unit!.loaded.running]).toEqual([expect.stringContaining("The 606 kit is running, but the program was changed"), "606"]);
    expect(d.buffer.filter((b, i) => b !== x.buffer[i]).length).toBeLessThan(2);
    d.pickProgram(0); await pass(500);
    await through(c.stock());
    expect([c.said[606], stored === 5, getControl(d.buffer, 76)]).toEqual(["The stock sounds are back.", false, stored]);
    m.stop();
  });
  it("a saved sound is whole, and of the program it names, whenever the unit's program changes", async () => {
    const x = new DemoUnit(), zero = x.buffer.slice();
    x.pickProgram(12);
    const twelve = x.buffer.slice();
    for (let ms = 0; ms < 110; ms += 1) {
      given.length = 0;
      const { m, d, s } = await demo(), save = s.saveSound();
      await pass(ms);
      const over = given.length > 0;
      d.pickProgram(12); await through(save);
      const f = JSON.parse(given[0]!.bytes as string) as { program: number; buffer: number[] };
      expect([ms, Uint8Array.from(f.buffer)]).toEqual([ms, f.program === 12 ? twelve : zero]);
      expect(given[0]!.name).toBe(`demo-drumstation-program-${String(f.program).padStart(2, "0")}.json`);
      m.stop();
      if (over) return;
    }
    throw new Error("never saved");
  }, 30_000);
  it("a real unit's sound has a plain name", async () => {
    const a = new Peer(), { m } = await real({ a }), s = new Storing(m);
    await through(s.saveSound());
    expect(given.map((g) => g.name)).toEqual(["drumstation-program-07.json"]);
    m.stop();
  });
  it("a one-program dump goes only where its owner said: else it asks again, with the new number", async () => {
    const { m, d, s } = await demo(), dump = file("x.syx", oneDump(new Uint8Array(140)));
    d.pickProgram(30); await pass(500);
    const send = s.send(dump); await pass(300);
    expect(m.asking.now?.lines[0]).toContain("NOW (30)");
    d.pickProgram(31); await pass(1000);
    m.asking.answer(true); await pass(300);
    expect([d.received, m.asking.now?.lines]).toEqual([null, [expect.stringContaining("Nothing was sent"), expect.stringContaining("NOW (31)"), expect.any(String)]]);
    m.asking.answer(true); await through(send);
    expect([d.received?.length, d.program, s.dumpSaid]).toEqual([288, 31, expect.stringContaining("Sent 1 message")]);
    d.received = null;
    const no = s.send(dump); await pass(300); d.pickProgram(32); await pass(300); m.asking.answer(true); await pass(300); m.asking.answer(false); await through(no);
    expect([d.received, s.dumpSaid]).toEqual([null, "Nothing was sent."]);
    m.stop();
  });
  it("and is not sent when the unit can't say which program is selected", async () => {
    const a = new Peer(), { m } = await real({ a }), s = new Storing(m);
    a.answers = false;
    await through(s.send(file("x.syx", oneDump(new Uint8Array(140)))));
    expect([m.asking.now, a.log.some((x) => x.m.length === 288), s.dumpSaid]).toEqual([null, false, expect.stringContaining("Not sent: the unit did not answer")]);
    m.stop();
  });
});

describe("listening for a dump", () => {
  it("ends with the connection, says so, and works again on the next one", async () => {
    const { m, s } = await demo(true);
    s.listen();
    expect(s.words).toContain("Listening.");
    await through(m.disconnect());
    expect([s.listening, s.words, s.dumpSaid]).toEqual([false, "", expect.stringContaining("Listening has stopped")]);
    m.demo(true); await pass(1500);
    expect(s.listening).toBe(false);
    s.listen(); (m.demoUnit as DemoUnit).saveAllOnUnit(); await pass(200);
    expect([s.arrived, s.all, s.dumpSaid]).toEqual([1, true, ""]);
    m.stop();
  });
  it("a demo unit started meanwhile gives nothing to what was meant for the owner's", async () => {
    const a = new Peer(), { m } = await real({ a }), s = new Storing(m);
    s.listen(); m.demo(); await pass(1500);
    (m.demoUnit as DemoUnit).saveAllOnUnit(); await pass(200);
    expect([s.listening, s.arrived]).toEqual([false, 0]);
    m.stop();
  });
  it("goes on when only the ports are changed", async () => {
    const a = new Peer(), b = new Peer(), { m, choose } = await real({ a, b }), s = new Storing(m);
    s.listen(); await choose("b"); await pass(1500);
    b.emit(allDump(new Uint8Array(2048))); await pass(10);
    expect(s.all).toBe(true);
    m.stop();
  });
});

describe("the interface comes back in the middle of a transfer", () => {
  it("a restore stops there, without writing to what may be another unit, and goes on when it is sent again", async () => {
    const a = new Peer(), { m, midi, wire } = await real({ a }), s = new Storing(m), want = a.ram.slice(AT.store, AT.store + 2048).map((b, i) => (i % 40 ? b : b ^ 255));
    const answer = async () => { while (!m.asking.now) await pass(5); m.asking.answer(true); };
    let send = s.send(file("a.syx", allDump(want)));
    await answer();
    while (!m.asking.now) await pass(5); // "Is it there?"
    midi.unplug("a"); await pass(100); wire("a", a); await pass(100);
    a.clear();
    m.asking.answer(true); await through(send);
    expect(hexes(a.log).some((h) => h.startsWith(POKE))).toBe(false);
    expect(s.dumpSaid).toContain("The MIDI connection was broken for a moment.");
    await pass(3000);
    expect([hexes(a.log)[0], m.linked]).toEqual([PING, true]);
    send = s.send(file("a.syx", allDump(want))); await answer(); await through(send);
    expect(a.ram.slice(AT.store, AT.store + 2048)).toEqual(want);
    m.stop();
  }, 60_000);
  it("also in the middle of the writing", async () => {
    const { unit, end, p } = await (async () => { const p = new Peer(); return { p, ...(await newUnit(p)) }; })(), want = p.ram.slice(AT.store, AT.store + 2048).map((b, i) => (i % 40 ? b : b ^ 255));
    p.clear();
    const e = unit.putAllBack(allDump(want), { keep: async () => true }).catch((x: unknown) => x);
    while (p.log.filter((x) => x.m[6] === 0x62).length < 10) await pass(1);
    unit.session.unplugged(); unit.session.recheck();
    const from = p.log.length;
    expect(await through(e)).toBeInstanceOf(Broken);
    expect(hexes(p.log.slice(from)).some((h) => h.startsWith(POKE))).toBe(false);
    end();
  });
  it("a sound chip load stops as well; at its last step the unit is pinged and the stock loop put back", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p), cut = () => { unit.session.unplugged(); unit.session.recheck(); }, SWITCH = "f0002029027d6700000609010800000ff7".length;
    p.clear();
    let e = unit.loaded.load606().catch((x: unknown) => x);
    await pass(1000); cut();
    let from = p.log.length;
    expect(await through(e)).toBeInstanceOf(PortBack);
    expect(p.log.slice(from).filter((x) => x.m[6] === 0x67)).toEqual([]);
    await pass(3000); p.clear();
    e = unit.loaded.load606().catch((x: unknown) => x);
    const loop = () => hexes(p.log).filter((h) => h.startsWith("f0002029027d6700000609") && h.length <= SWITCH + 8);
    while (loop().length < 2) await pass(1); // stop, then the switch-over
    cut(); from = p.log.length;
    expect(await through(e)).toBeInstanceOf(PortBack);
    expect([hexes(p.log.slice(from))[0], loop().at(-1), unit.loaded.running]).toEqual([PING, loop()[0], null]);
    end();
  });
});

describe("firmware 1.4 without a patch level", () => {
  it("the page says which firmware it lacks", async () => {
    const a = new Peer(14, 0), { m } = await real({ a }), c = new SoundCode(m), need = expect.stringMatching(/firmware 1\.4p1 or later.*Firmware tab/);
    await through(c.load606());
    m.press("mode");
    const mode = m.readout;
    await through(m.writeSwitch());
    expect([c.said[606], mode, m.readout]).toEqual([need, need, need]);
    m.stop();
  });
});
