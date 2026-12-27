/** The unit's rules, each from what a real one did. A pretend unit and a pretend clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Log } from "jtx-panel-kit/core/log";
import { NoAnswer, Refused } from "jtx-panel-kit/core/session";
import { AT, getControl, KIT, wave, WAVE_AT } from "../src/device/map.js";
import { allDump, controller, dataOf, dumpKind, HEAD, isOurs, message, oneDump, programFile, tableFile } from "../src/device/messages.js";
import { readChipFile, readDumpFile, readSoundFile, soundFile } from "../src/device/files.js";
import { KIT606 } from "../src/device/programs.js";
import { Broken, Restore } from "../src/device/store.js";
import { Unit } from "../src/device/unit.js";
import { Words } from "../src/device/words.js";
import { DemoUnit } from "../src/demo.js";
import { Pacer } from "../src/pace.js";
import { speechEvents } from "../src/speech.js";
import { checkUnit } from "../src/firmware.js";
import { fakeTime, hexes, newUnit, pass, portOf, through } from "./drive.js";
import { Peer } from "./peer.js";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());
const LET_GO = "f0002029027d66000000000000f7", isPoll = (h: string) => h.startsWith("f0002029027d610002010d");
const keep = async () => true;

describe("pacing", () => {
  it("one at a time, a gap after each, only the newest of a control, and it goes on after a failure", async () => {
    const out: [string, number, number][] = [], failed: unknown[] = [], t0 = performance.now();
    const p = new Pacer<string>({ gapMs: 35, send: (k, v) => { out.push([k, v, performance.now() - t0]); if (v === 13) throw new Error("no"); }, failed: (e) => failed.push(e) });
    p.set("a", 1); p.set("b", 2); p.set("a", 3); p.set("b", 4);
    expect(p.busy).toBe(true);
    await through(p.idle());
    expect(out).toEqual([["a", 1, 0], ["b", 4, 35], ["a", 3, 70]]);
    p.set("c", 5); p.set("a", 13); p.set("b", 1); // b goes with the one that failed
    await pass(36); p.set("d", 6);
    await through(p.idle());
    expect([failed.length, out.slice(3).map((o) => o[0])]).toEqual([1, ["c", "a", "d"]]);
    p.set("a", 1); p.set("b", 2); p.set("c", 3); p.clear((k) => k === "b");
    await through(p.idle());
    expect(out.slice(6).map((o) => o[0])).toEqual(["a", "c"]);
  });
});

describe("a transfer has the unit to itself", () => {
  it("no poll, knob, key, note or second transfer gets in; what waits goes before it, and a note is ended first", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.clear();
    unit.play(36); unit.set(76, 1); unit.set(77, 2); unit.set(78, 3);
    const job = unit.loaded.load606();
    await pass(400);
    const from = p.log.length;
    expect(unit.locked).toBe("loading the 606 kit");
    expect([unit.set(76, 9), unit.choose(3), unit.play(40), await unit.keys.tap("+"), await unit.keys.down("+"), await unit.keys.setWrite(true)]).toEqual([false, false, false, false, false, false]);
    await expect(unit.writeTables([{ at: WAVE_AT, words: wave("sine") }])).rejects.toBeInstanceOf(Refused);
    await expect(unit.loaded.say([[0, 40, 80]])).rejects.toBeInstanceOf(Refused);
    unit.blur();
    await pass(1700);
    expect(hexes(p.log.slice(from)).every((h) => h.startsWith("f0002029027d67") || h.startsWith("f0002029027d62000006") || h.startsWith("f0002029027d610000060602"))).toBe(true);
    await through(job);
    expect(hexes(p.log).slice(0, 5)).toEqual(["992464", "b94c01", "b94d02", "b94e03", "892400"]);
    end();
  });
  it("one that waits for the owner, too", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    let yes: (v: boolean) => void = () => undefined;
    const store = p.ram.slice(AT.store, AT.store + 2048), dump = allDump(store.map((b, i) => (i === 5 ? b ^ 1 : b))), job = unit.putAllBack(dump, { keep: () => new Promise((r) => (yes = r)) });
    await pass(3000);
    p.clear();
    await pass(10_000);
    expect(p.log).toEqual([]);
    yes(false);
    expect(await through(job)).toEqual({ is: "no" });
    expect(p.log.every((s) => s.m[6] !== 0x62)).toBe(true);
    end();
  });
});

describe("panel keys never stay down", () => {
  it("let go on blur, but Write stays as the owner set it; on leaving, everything", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    await through(unit.keys.setWrite(true));
    await through(unit.keys.holdAudition(true));
    await through(unit.keys.down("+"));
    p.clear();
    unit.blur();
    await pass(50);
    expect(hexes(p.log)[0]).toBe("f0002029027d66000000000002f7");
    unit.partWith();
    expect(hexes(p.log).at(-1)).toBe(LET_GO);
    end();
  });
  it("a finger's press: down, up not before a tap's time, and the panel is read", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.clear();
    await through(Promise.all([unit.keys.down("5"), unit.keys.up()]));
    expect(hexes(p.log).slice(0, 2)).toEqual(["f0002029027d660e0000080000f7", LET_GO]);
    expect(p.log[1]!.t - p.log[0]!.t).toBeGreaterThanOrEqual(150);
    expect(isPoll(hexes(p.log)[2]!)).toBe(true);
    end();
  });
  it("a press that still waits its turn doesn't go out once the page has left", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    const first = unit.session.run(() => new Promise((r) => setTimeout(r, 50))), tap = unit.keys.tap("+"), down = unit.keys.down("-");
    p.clear();
    unit.partWith();
    await through(Promise.all([first, tap, down]));
    expect(hexes(p.log)).toEqual([LET_GO]);
    end();
  });
  it("a key may still be held when it answers again: it is let go before anything else", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    p.answers = false;
    const tap = unit.keys.tap("mode");
    await expect(through(tap)).rejects.toBeInstanceOf(NoAnswer);
    expect([unit.keys.stuck, unit.keys.write]).toEqual([true, true]);
    p.clear(); p.answers = true;
    await pass(3000);
    expect(hexes(p.log).slice(0, 2)).toEqual(["f0002029027d60f7", LET_GO]);
    expect([unit.keys.stuck, unit.keys.write]).toEqual([false, false]);
    end();
  });
});

describe("answers missed, and a unit that goes", () => {
  it("asks again by itself after a miss, first with a ping; after three it takes nothing for known", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    await through(unit.loaded.load606());
    expect(unit.loaded.running).toBe("606");
    p.answers = false;
    await pass(3000);
    expect([unit.gone, unit.loaded.running]).toEqual([false, "606"]);
    await pass(6000);
    expect([unit.gone, unit.loaded.running]).toEqual([true, null]);
    p.clear(); p.answers = true;
    await pass(3500);
    expect(hexes(p.log).slice(0, 2)).toEqual(["f0002029027d60f7", LET_GO]);
    expect(unit.gone).toBe(false);
    end();
  });
  it("no polls in a hidden tab, while a knob is held, or after the end", async () => {
    const p = new Peer(), { unit, tab, end } = await newUnit(p);
    tab.hidden = true; p.clear(); await pass(10_000);
    expect(p.log).toEqual([]);
    tab.hidden = false; unit.held = true; await pass(10_000);
    expect(p.log).toEqual([]);
    unit.held = false; await pass(1600);
    expect(p.log.length).toBeGreaterThan(8);
    end(); p.clear(); await pass(5000);
    expect(p.log).toEqual([]);
  });
  it("another port or the same one back: everything is asked again", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    unit.set(76, 1); unit.set(77, 2);
    unit.session.unplugged();
    expect([unit.firmware, unit.buffer, unit.open, unit.set(76, 3)]).toEqual([null, null, false, false]);
    p.clear();
    unit.session.recheck();
    await pass(400);
    expect(hexes(p.log).slice(0, 2)).toEqual(["f0002029027d60f7", LET_GO]);
    expect(p.log).toHaveLength(11);
    expect(unit.is14).toBe(true);
    end();
  });
  it("a reading that was on its way doesn't undo a knob just turned", async () => {
    const p = new Peer(), { unit, end } = await newUnit(p);
    await pass(1200);
    p.clear();
    while (!hexes(p.log).some((h) => h.startsWith("f0002029027d6100010000080c"))) await vi.advanceTimersByTimeAsync(1);
    unit.set(76, 100);
    await pass(100);
    expect(getControl(unit.buffer!, 76)).toBe(100);
    end();
  });
});

describe("a stock unit", () => {
  it("never answers, is asked seldom and not while it may send a dump, and still plays, changes and takes dumps and sounds", async () => {
    const d = new DemoUnit(true), sent: number[][] = [], real = d.send.bind(d);
    d.send = (m: Uint8Array) => { sent.push([...m]); real(m); };
    d.start();
    const unit = new Unit(d, { hidden: () => false }), end = unit.begin();
    await pass(9000);
    expect([unit.firmware, sent.length, unit.gone]).toEqual([null, 1, false]);
    unit.dumps.start(); await pass(60_000);
    expect(sent.length).toBe(1);
    d.saveOnUnit(); await pass(100);
    expect([unit.dumps.last, unit.dumps.size]).toEqual(["one", 288]);
    unit.dumps.stop(); await pass(11_000);
    expect(sent.length).toBe(2);
    expect([unit.play(36), unit.choose(5), unit.set(76, 100)]).toEqual([true, true, true]);
    await pass(100);
    expect([d.played, d.program, getControl(d.buffer, 76)]).toEqual([[36], 5, 100]);
    expect(await unit.keys.tap("+")).toBe(false);
    const other = new DemoUnit().buffer.slice(), before = d.buffer[1];
    other[1] = 3;
    expect(await through(unit.putSound(other))).toBe(false);
    expect([d.buffer[1], d.buffer[0]]).toEqual([before, other[0]]);
    await through(unit.sendDumps([oneDump(other)]));
    expect(dumpKind(d.received!)).toBe("one");
    await expect(unit.putAllBack(allDump(new Uint8Array(2048)), { keep })).rejects.toThrow("firmware 1.4");
    await expect(unit.loaded.load606()).rejects.toThrow("firmware 1.4");
    expect((await through(checkUnit(unit))).text).toContain("did not answer");
    expect(unit.locked).toBeNull();
    end(); d.close();
  });
});

describe("putting programs back", () => {
  const setup = async () => {
    const p = new Peer(), n = await newUnit(p), restore = new Restore();
    n.end();
    const store = p.ram.slice(AT.store, AT.store + 2048), want = store.slice();
    for (let i = 0; i < 60; i++) want[i * 30] = want[i * 30]! ^ 0xff;
    return { p, restore, store, want, connect: async (peer = p) => newUnit(peer, { restore }) };
  };
  it("after a break the first backup is kept, and a mixture never takes its place", async () => {
    const { p, restore, store, want, connect } = await setup(), files: Uint8Array[] = [], hooks = { keep: async (f: { bytes: Uint8Array }) => (files.push(f.bytes), true) };
    let u = await connect();
    p.fault = (c, n) => (c === 0x62 && n > 30 ? "lost" : undefined);
    p.clear();
    const e = await through(u.unit.putAllBack(allDump(want), hooks)).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Broken);
    expect((e as Broken).allWritten).toBe(false);
    expect(restore.files).toHaveLength(1);
    u.end(); p.fault = () => undefined;
    u = await connect();
    expect(await through(u.unit.putAllBack(allDump(want), hooks))).toMatchObject({ is: "done", files: [expect.stringMatching(/^drumstation-before-\d{8}-\d{6}\.syx$/)] });
    expect(files).toEqual([allDump(store)]);
    expect(p.ram.slice(AT.store, AT.store + 2048)).toEqual(want);
    expect(restore.files).toEqual([]);
    u.end();
  }, 30_000);
  it("another unit after a break is kept in a file of its own", async () => {
    const { p, want, connect } = await setup(), files: Uint8Array[] = [], hooks = { keep: async (f: { bytes: Uint8Array }) => (files.push(f.bytes), true) };
    let u = await connect();
    p.fault = (c, n) => (c === 0x62 && n > 30 ? "lost" : undefined); p.clear();
    await through(u.unit.putAllBack(allDump(want), hooks)).catch(() => undefined);
    u.end();
    const q = new Peer(14, 2, 99), other = q.ram.slice(AT.store, AT.store + 2048);
    u = await connect(q);
    await through(u.unit.putAllBack(allDump(want), hooks));
    expect(files[1]).toEqual(allDump(other));
    u.end();
  }, 60_000);
});

describe("the demo unit, driven by the page's code", () => {
  it("is read, turned, played, loaded, spoken through and restored", async () => {
    const d = new DemoUnit(), words = new Words(), log = new Log(words.describe), said: string[] = [];
    d.start();
    const port = { ...portOf(new Peer()), send: (m: Uint8Array) => (log.add("out", m), d.send(m)), listen: d.listen.bind(d), close: () => d.close() };
    d.listen((m) => log.add("in", m));
    const unit = new Unit(port, { words, demo: true, hidden: () => false, say: (t) => said.push(t) }), end = unit.begin();
    await pass(500);
    expect([unit.is14, unit.program, unit.channel, unit.kit, unit.buffer?.length]).toEqual([true, 0, 10, 909, 140]);
    const { Tune, Level } = KIT[909][0]![1].BD!;
    unit.set(Tune!, 100); unit.set(Level!, 20);
    await through(unit.settled());
    expect([getControl(d.buffer, Tune!), d.buffer[1]]).toEqual([100, 0x80 | 20]);
    expect(await unit.audition()).toContain("bass drum");
    d.turnKnob(45, 20); await pass(600);
    expect([getControl(unit.buffer!, 45), unit.kit, said.at(-1), unit.touched]).toEqual([20, 808, expect.stringContaining("808 Toms, High, Tune"), null]);
    await through(unit.keys.tap("+"));
    expect([d.program, unit.program, unit.gm909]).toEqual([1, 1, false]);
    d.moveSwitches(0x4a, 0x14); await pass(1600);
    expect(unit.switches).toEqual({ tom: 1, rs: 1, cg: 1, conga: -1, hh: 1, cy: 1 });
    const before = unit.buffer!.slice();
    await through(unit.loaded.load606());
    expect([d.kind, unit.loaded.running, getControl(d.buffer, 76)]).toEqual(["606", "606", 64]);
    await through(unit.loaded.stock());
    expect([d.kind, unit.loaded.running]).toEqual([null, null]);
    expect(getControl(d.buffer, 76)).toBe(getControl(before, 76));
    d.played.length = 0;
    expect(await through(unit.loaded.say(speechEvents("HH AX L OW!").events))).toBe("said");
    expect([d.kind, d.played]).toEqual(["speech", [73, 41, 77, 53]]);
    await through(unit.writeTables([{ at: WAVE_AT, words: wave("triangle") }]));
    expect([...d.dsp.subarray(WAVE_AT, WAVE_AT + 256)]).toEqual(wave("triangle"));
    const store = d.ram.slice(AT.store, AT.store + 2048);
    await through(unit.putAllBack(allDump(store.map((b, i) => (i === 100 ? 1 : i === 200 ? 2 : b))), { keep }));
    expect([d.ram[AT.store + 100], d.ram[AT.store + 200]]).toEqual([1, 2]);
    expect((await through(checkUnit(unit))).is).toBe("demo");
    const { program, buffer } = await through(unit.readSound());
    expect(readSoundFile(soundFile(program, buffer).text)).toEqual(d.buffer);
    // the log: no line for polls, one line for each long run, and words for the rest
    const lines = log.entries.map((e) => e.text);
    expect(log.pollCount).toBeGreaterThan(20);
    expect(lines.length).toBeLessThan(120);
    expect(lines).toEqual(expect.arrayContaining(["ping", "it answers: version 14, patch 2", "let go of the panel keys", "controller 76 = 64 (909 Bass drum, Tune), channel 10", "note 36 on, velocity 127, channel 10"]));
    expect(lines.some((t) => t.startsWith("stored programs: "))).toBe(true);
    expect(lines).not.toContain("unknown");
    end(); unit.session.close();
  }, 60_000);
  it("reads a dump that has lost bytes as not complete", async () => {
    const { unit, end } = await newUnit(new Peer());
    unit.dumps.start();
    unit.dumps.hear(oneDump(new Uint8Array(140)).slice(0, 200));
    expect([unit.dumps.last, unit.dumps.got.length]).toEqual([null, 1]);
    end();
  });
});

describe("files", () => {
  it("sound chip files: ours are taken, and what writes elsewhere is not", () => {
    const file = programFile(KIT606), got = readChipFile(file);
    expect(got.is === "program" && got.parts.length).toBe(65);
    expect(readChipFile(tableFile(WAVE_AT, wave("sine")))).toMatchObject({ is: "tables", words: 256 });
    const chip = (...d: number[]) => message(0x67, d), join = (...m: Uint8Array[]) => Uint8Array.from(m.flatMap((x) => [...x]));
    for (const bad of [file.slice(0, -1), file.slice(0, 20), chip(0, 0x70, 1, 2, 3), chip(0x7f, 0xf0, 1, 2), join(chip(0x10, 0, 1, 2, 3)), message(0x62, [0xb0, 0, 1, 2]), new Uint8Array(200_001), new Uint8Array(0), join(chip(0, 0x69, 0x83, 0xdf, 0x10))]) expect(readChipFile(bad).is).toBe("no");
  });
  it("dump files: only whole dumps, and all programs alone", () => {
    const one = oneDump(new Uint8Array(140)), all = allDump(new Uint8Array(2048)), join = (...m: Uint8Array[]) => Uint8Array.from(m.flatMap((x) => [...x]));
    expect(readDumpFile(join(one, one))).toMatchObject({ is: "one" });
    expect(readDumpFile(all)).toMatchObject({ is: "all" });
    for (const bad of [join(all, one), one.slice(0, -1), join(one, controller(1, 2, 3)), new Uint8Array(0)]) expect(readDumpFile(bad).is).toBe("no");
  });
  it("sound files: only ours", () => {
    for (const bad of ["", "null", "{}", '{"what":"Drum Station sound","buffer":[1]}', JSON.stringify({ what: "Drum Station sound", buffer: Array(140).fill(256) })]) expect(readSoundFile(bad)).toBeNull();
  });
  it("the log keeps only the header of what is read from the maker's chip", () => {
    const m = message(0x74, [0, 0, ...Array(256).fill(0x42)]), log = new Log(new Words().describe);
    log.add("in", m);
    expect([isOurs(m), dataOf(m).length, log.entries[0]!.bytes.length]).toEqual([true, 258, HEAD.length + 5]);
  });
});
