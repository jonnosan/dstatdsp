/** The new code beside the old page: the same messages, in the same order, with the same gaps. Run with OLD_PAGE=.../app */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as map from "../src/device/map.js";
import { allDump, chipMessage, programFile, split, dumpKind, stopParts, tableFile } from "../src/device/messages.js";
import { readFileSync } from "node:fs";
import { readChipFile } from "../src/device/files.js";
import { checkUnit } from "../src/firmware.js";
import { KIT606 } from "../src/device/programs.js";
import { dictionary, speechEvents, toPhonemes } from "../src/speech.js";
import { VOICE } from "../src/device/loaded.js";
import { DemoUnit } from "../src/demo.js";
import { fakeTime, hexes, newUnit, pass, through, times } from "./drive.js";
import { OLD, oldPage, oldPorts } from "./old.js";
import { type Fault, Peer } from "./peer.js";

const KITS = [909, 808] as const;
/** Arrays from the sandbox have its own Array, which toEqual tells apart. */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
async function oldUnit(peer: Peer) {
  const o = oldPage(), { inp, out } = oldPorts(peer);
  await o.unit.open(inp, out, false);
  await through(o.hello());
  return o;
}
interface Setup { version?: number; patch?: number; seed?: number; ready?: (p: Peer) => void; /** the panel is read again after a key only in a tab that is seen */ seen?: boolean }
/** Both on units that are alike, connected and with polling off; `go` is what is compared. */
async function both(oldGo: (o: any, p: Peer) => unknown, newGo: (u: Awaited<ReturnType<typeof newUnit>>, p: Peer) => unknown, s: Setup = {}) {
  const make = () => new Peer(s.version, s.patch, s.seed);
  const a = make(), o = await oldUnit(a);
  o.document.hidden = true;
  await pass(3000);
  a.clear(); s.ready?.(a); o.document.hidden = !s.seen;
  const oldSaid = await through(oldGo(o, a));
  if (s.seen) o.document.hidden = true, o.S.busy = true;
  await pass(300);
  const b = make(), n = await newUnit(b);
  n.tab.hidden = true;
  await pass(3000);
  b.clear(); s.ready?.(b);
  let failed: unknown = null;
  const newSaid = await through(Promise.resolve(newGo(n, b)).catch((e: unknown) => ((failed = e), undefined)));
  await pass(300);
  n.end();
  return { a, b, o, n, oldSaid, newSaid, failed };
}
type Pair = Awaited<ReturnType<typeof both>>;
function same({ a, b }: Pair, ms = 1) {
  expect(hexes(b.log)).toEqual(hexes(a.log));
  const ta = times(a.log), tb = times(b.log);
  tb.forEach((t, i) => expect(Math.abs(t - ta[i]!), `message ${i} at ${t}, was ${ta[i]}`).toBeLessThanOrEqual(ms));
}

describe.skipIf(!OLD)("the old page and the new code", () => {
  beforeEach(() => void fakeTime());
  afterEach(() => void vi.useRealTimers());

  it("the map: fields, values, words, notes, waves", () => {
    const o = oldPage();
    expect(map.ALL).toEqual(plain(Object.keys(o.CCMAP).map(Number)));
    expect(map.KIT).toEqual(plain(o.KIT));
    expect(map.LEVELS).toEqual(plain(o.LEVELS));
    expect(map.KNOBS_606).toEqual(plain(o.knobs606()));
    expect(map.KEYS).toEqual(plain(o.PATCH.keys));
    expect(map.DIGITS).toEqual(plain(o.DIGITS));
    expect(map.SEGMENT).toEqual(plain(o.SEGMENT));
    const x = Uint8Array.from({ length: 140 }, (_, i) => (i * 53) & 255), y = x.slice();
    for (const cc of map.ALL) for (let v = 0; v < 128; v++) {
      expect(map.fieldFor(cc, v)).toBe(o.fieldFor(cc, v));
      map.setControl(x, cc, v); o.setControl(y, cc, v);
      expect(map.getControl(x, cc)).toBe(o.getControl(y, cc));
    }
    expect(x).toEqual(y);
    for (const c of ["Tune", "Pan", "Dist", "Level", "Front cut"]) for (let v = 0; v < 128; v++) expect(map.words(c, v)).toBe(o.words(c, v));
    for (const k of KITS) for (const [, drums] of map.KIT[k]) for (const d of Object.keys(drums)) for (const gm of [true, false]) expect(map.noteFor(d, k, gm)).toBe(o.noteFor(d, k, gm ? 1 : 0));
    for (const s of ["sine", "drive", "triangle"] as const) for (const d of [1, 3, 12]) expect(map.wave(s, d)).toEqual(plain(o.wave(s, d)));
    for (const cc of map.ALL) {
      const d = o.drumOf(cc), n = map.nameOf(cc)!;
      expect([n.kit, n.drum]).toEqual(plain(d));
      expect(map.sayControl(cc, null).replace(" 12 o’clock", "")).toBe(o.named(cc).replace(" 12 o’clock", ""));
    }
  });
  it("connecting: ping, everything let go, the first reading; then a poll", async () => {
    const a = new Peer(), o = await oldUnit(a), b = new Peer(), n = await newUnit(b);
    expect(hexes(b.log)).toEqual(hexes(a.log));
    expect(b.log).toHaveLength(11);
    expect([n.unit.program, n.unit.channel, n.unit.kit, n.unit.drum]).toEqual([o.S.prog, o.S.channel, o.S.kit, o.S.drum]);
    expect(n.unit.buffer).toEqual(Uint8Array.from(o.S.buffer));
    a.clear(); b.clear();
    await through(o.poll());
    await pass(1500);
    expect(hexes(b.log)).toHaveLength(9);
    expect(hexes(b.log)).toEqual(hexes(a.log).slice(0, 9)); // the old one's own timer has come round as well
    n.end();
  });
  it("every control at 0, 64 and 127, on both kits, levels too", async () => {
    const all = [...map.ALL, 7];
    for (const v of [0, 64, 127]) same(await both(
      async (o) => { for (const cc of all) o.setValue(cc, v); while (o.isPumping()) await new Promise((r) => setTimeout(r, 5)); },
      async ({ unit }) => { for (const cc of all) unit.set(cc, v); await unit.settled(); }));
  });
  it("a knob moved fast: the newest value, 35 ms apart, and nothing for the old program after a change", async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const r = await both(
      async (o) => { for (let v = 0; v < 60; v++) { o.setValue(76, v); if (v % 7 === 0) o.setValue(1001, v); await wait(4); } o.setValue(78, 9); o.setValue(1001, 5); o.program(12); await wait(200); },
      async ({ unit }) => { for (let v = 0; v < 60; v++) { unit.set(76, v); if (v % 7 === 0) unit.set(1001, v); await wait(4); } unit.set(78, 9); unit.set(1001, 5); unit.choose(12); await wait(200); });
    same(r);
    const cc = r.b.log.filter((s) => s.m[0] === 0xb9);
    cc.slice(1).forEach((s, i) => expect(s.t - cc[i]!.t).toBeGreaterThanOrEqual(35));
    expect(r.b.log.some((s) => s.m[1] === 78)).toBe(false);
  });
  it.each<[string, (cmd: number, n: number) => Fault | undefined]>([
    ["the read is missed", (c, n) => (c === 0x61 && n === 1 ? "lost" : undefined)], ["the write is missed", (c, n) => (c === 0x62 && n === 1 ? "mute" : undefined)],
    ["it is missed twice", (c, n) => (c === 0x62 && n < 3 ? "lost" : undefined)],
  ])("a level: %s", async (_, fault) => {
    const r = await both(async (o) => { o.setValue(1001, 90); while (o.isPumping()) await new Promise((q) => setTimeout(q, 5)); }, async ({ unit }) => { unit.set(1001, 90); await unit.settled(); }, { ready: (p) => (p.fault = fault) });
    same(r);
  });
  it("notes, pads, audition, program changes", async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    same(await both(
      async (o) => { o.play(36); await wait(50); o.play(38); await wait(300); o.program(-1); await wait(10); o.program(40); await wait(10); o.setValue(1033, 80); await wait(100); },
      async ({ unit }) => { unit.play(36); await wait(50); unit.play(38); await wait(300); unit.choose(-1); await wait(10); unit.choose(40); await wait(10); unit.set(1033, 80); await wait(100); }));
    same(await both((o) => o.audition(), ({ unit }) => unit.audition(), { seen: true }));
    // 1.4 without a patch level has no panel keys: the drum's note is looked up in the chip
    same(await both((o) => o.audition(), ({ unit }) => unit.audition(), { patch: 0 }));
  });
  it("panel keys: every key, AUDITION, and AUDITION and Write held", async () => {
    for (const id of [...Object.keys(map.KEYS), "audition"]) same(await both((o) => o.tap(id), ({ unit }) => unit.keys.tap(id), { seen: true }));
    same(await both(async (o) => { await o.holdAudition(); await o.tap("+"); await o.holdAudition(); }, async ({ unit }) => { await unit.keys.holdAudition(true); await unit.keys.tap("+"); await unit.keys.holdAudition(false); }, { seen: true }));
    same(await both(async (o) => { await o.writeSwitch(); await o.tap("1"); await o.writeSwitch(); }, async ({ unit }) => { await unit.keys.setWrite(true); await unit.keys.tap("1"); await unit.keys.setWrite(false); }, { seen: true }));
  });
  it("a panel key whose answer is missed: let go, and asked until it is confirmed", async () => {
    for (const miss of [1, 2]) same(await both((o) => o.tap("mode"), ({ unit }) => unit.keys.tap("mode"), { ready: (p) => (p.fault = (c, n) => (c === 0x66 && n >= miss && n < miss + 3 ? "mute" : undefined)) }));
    const r = await both((o) => o.tap("mode"), ({ unit }) => unit.keys.tap("mode"), { ready: (p) => (p.fault = (c) => (c === 0x66 ? "mute" : undefined)) });
    same(r);
    expect([r.o.S.stuck, r.o.S.write, r.n.unit.keys.stuck, r.n.unit.keys.write]).toEqual([true, true, true, true]);
  });
  it("leaving: the last message lets everything go", async () => {
    const r = await both(async (o) => { await o.writeSwitch(); o.play(40); o.partWith(); }, async ({ unit }) => { await unit.keys.setWrite(true); unit.play(40); unit.partWith(); });
    same(r);
    expect(hexes(r.b.log).at(-1)).toBe("f0002029027d66000000000000f7");
  });
  it("waves, with the running check, and on 1.4 without it", async () => {
    for (const patch of [0, 2]) for (const s of ["sine", "drive", "triangle"] as const) {
      const tables = [{ at: map.WAVE_AT, words: map.wave(s) }, { at: 0x900, words: map.wave(s).slice(0, 70) }];
      const said: string[] = [];
      const r = await both((o) => o.sendTables(tables.map((t) => [t.at, t.words]), (t: string) => said.push(t)), ({ unit }) => unit.writeTables(tables), { patch });
      same(r);
      expect([said.at(-1)?.startsWith("Sent."), r.failed]).toEqual([true, null]);
    }
  });
  it("the 606 kit: loaded, its knobs in the middle, and back", async () => {
    const r = await both(async (o) => { await o.$("load606").onclick(); await o.$("stock606").onclick(); }, async ({ unit }) => { await unit.loaded.load606(); await unit.loaded.stock(); });
    same(r, 60); // the old page looked every 50 ms whether the knobs were out
    expect(r.failed).toBeNull();
    expect(r.b.log.length).toBeGreaterThan(100);
  }, 60_000);
  it("a program that isn't received whole: at each of its parts, and the stock loop is put back", async () => {
    for (const bad of [2, 4, 6, 8]) { // the reads of the running check, one for each part
      const r = await both((o) => o.$("load606").onclick(), ({ unit }) => unit.loaded.load606(), { ready: (p) => (p.fault = (c, n, d) => (c === 0x61 && d[1] === 0x66 && n === bad / 2 ? "wrong" : undefined)) });
      same(r);
      expect([String(r.failed).includes("did not receive all of it"), r.n.unit.loaded.running]).toEqual([true, null]);
      if (bad === 8) expect(hexes(r.b.log).slice(-4)[1]).toBe(hexes([{ t: 0, m: [...chipMessage(stopParts()[0]!)] }])[0]);
    }
  }, 60_000);
  it("speech: loaded, and every note at its time", async () => {
    vi.useRealTimers();
    await dictionary();
    const o0 = oldPage(), lexicon = new Map(o0.gunzip().split("\n").map((l: string) => l.split(" ")));
    const texts = ["Hello, I am a drum station.", "It's 1,234.5% & -7 blorkle strengths; café!", "What? Yes: 1000000 tones… don't stop."];
    fakeTime();
    for (const [i, text] of texts.entries()) {
      const mine = await toPhonemes(text);
      const r = await both(
        async (o) => { o.setLexicon(lexicon); const t = plain(await o.toPhonemes(text)); await o.sayPhonemes(t.phonemes); return t; },
        async ({ unit }) => { const e = speechEvents(mine.phonemes); expect(e.unknown).toEqual([]); return unit.loaded.say(e.events); });
      expect(mine).toEqual(r.oldSaid);
      expect(r.newSaid).toBe("said");
      same(r, 2);
      if (i === 0) expect(r.b.log.length).toBeGreaterThan(100);
    }
  }, 120_000);
  it("speech stopped in the middle, and while it still loads", async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), words = "HH AX L OW! | W ER L D . M AY | N EY M";
    const r = await both(async (o) => { const p = o.sayPhonemes(words); while (!o.$("saidspeech").textContent.startsWith("Saying")) await wait(1); await wait(500); o.hush(); await p; },
      async ({ unit }) => { const p = unit.loaded.say(speechEvents(words).events); while (!unit.loaded.talking) await wait(1); await wait(500); unit.loaded.hush(); return p; });
    same(r, 3);
    expect([r.newSaid, hexes(r.b.log).at(-1)]).toEqual(["stopped", "b97b00"]);
    const early = await both(async (o) => { const p = o.sayPhonemes(words); await wait(1000); o.hush(); await p; }, async ({ unit }) => { const p = unit.loaded.say(speechEvents(words).events); await wait(1000); unit.loaded.hush(); return p; });
    same(early);
    expect(early.newSaid).toBe("stopped");
  }, 60_000);
  it("the voice's settings use its own controllers", () => { expect(Object.values(VOICE)).toEqual([14, 15, 16, 1]); });

  /** A dump that differs from the store in some places. */
  const changed = (p: Peer, places: number[]) => { const s = p.ram.slice(0xb000, 0xb800); for (const i of places) s[i] = s[i]! ^ 0x21; return allDump(s); };
  const some = [0, 1, 63, 64, 700, 701, 1023, 2047, ...Array.from({ length: 40 }, (_, i) => 1100 + i * 9)];
  const restore = async (fault?: Peer["fault"], places = some) => {
    const dump = changed(new Peer(), places), said: string[] = [], kept: string[] = [];
    const r = await both((o) => o.putBackAll(dump, (t: string) => said.push(t)), async ({ unit }) => { const got = await unit.putAllBack(dump, { keep: async (f) => { kept.push(f.name); await new Promise((q) => setTimeout(q, 400)); return true; } }); return got; }, { ready: (p) => { if (fault) p.fault = fault; } });
    return { ...r, dump, said, kept };
  };
  it("all programs put back: only what differs, a byte at a time, each read back, then all again", async () => {
    const r = await restore();
    same(r);
    expect(r.newSaid).toEqual({ is: "done", files: r.kept });
    expect(allDump(r.b.ram.subarray(0xb000, 0xb800))).toEqual(r.dump);
    expect(new Uint8Array(await r.o.files[0].arrayBuffer())).toEqual(allDump(new Peer().ram.subarray(0xb000, 0xb800)));
    expect(Math.max(...r.b.log.map((s) => s.m.length))).toBeLessThan(20); // never the long message
    const nothing = await restore(undefined, []);
    same(nothing);
    expect(nothing.newSaid).toEqual({ is: "same" });
  }, 60_000);
  it.each<[string, Peer["fault"], boolean]>([
    ["reads missed now and then", (c, n) => (c === 0x61 && n % 9 === 0 ? "mute" : undefined), true],
    ["writes missed now and then", (c, n) => (c === 0x62 && n % 7 === 0 ? "lost" : undefined), true],
    ["answers to writes missed", (c, n) => (c === 0x62 && n % 5 === 0 ? "mute" : undefined), true],
    ["wrong bytes the first time", (c, n) => (c === 0x62 && n % 4 === 0 && n < 40 ? "wrong" : undefined), true],
    ["one byte that never takes", (c, _n, d) => (c === 0x62 && d[1] === 0x40 ? "wrong" : undefined), false],
    ["it stops answering half way", (c, n) => (c === 0x62 && n > 20 ? "lost" : undefined), false],
    ["it stops answering at the start", (c, n) => (c === 0x61 && n > 5 ? "lost" : undefined), false],
  ])("a restore with faults: %s", async (_, fault, well) => {
    const r = await restore(fault);
    same(r);
    expect(r.failed === null).toBe(well);
    expect(r.said.at(-1)!.startsWith("Put back")).toBe(well);
    if (well) expect(allDump(r.b.ram.subarray(0xb000, 0xb800))).toEqual(r.dump);
  }, 60_000);

  it("a saved sound sent control by control", async () => {
    const buffer = Array.from({ length: 140 }, (_, i) => (i * 29 + 5) & 255), file = { text: async () => JSON.stringify({ what: "Drum Station sound", program: 3, buffer }) };
    const r = await both((o) => { o.$("load").files = [file]; return o.$("load").onchange(); }, ({ unit }) => unit.putSound(Uint8Array.from(buffer)));
    expect(hexes(r.b.log)).toEqual(hexes(r.a.log));
    r.b.log.filter((s) => s.m[0] === 0xb9).reduce((p, s) => (expect(s.t - p.t).toBeGreaterThanOrEqual(35), s));
    expect(r.n.unit.buffer).toEqual(Uint8Array.from(r.o.S.buffer));
  });
  it("one-program dumps go out whole, with the same waits", async () => {
    const one = Uint8Array.from([0xf0, 0, 0x20, 0x29, 2, 1, 0x22, ...Array.from({ length: 280 }, (_, i) => i % 16), 0xf7]), file = { arrayBuffer: async () => Uint8Array.from([...one, ...one]).buffer };
    const r = await both((o) => { o.$("syx").files = [file]; return o.$("syx").onchange(); }, async ({ unit }) => { expect(await unit.selected()).toBe(7); await unit.sendDumps([one, one]); });
    same(r);
    expect(r.b.log.map((s) => s.m.length)).toEqual([14, 288, 288]);
  });
  it("files: programs, waves, and which dumps are whole", async () => {
    const o = oldPage();
    expect(programFile(KIT606)).toEqual(Uint8Array.from([...o.dspStop(), ...o.dspProgram(KIT606), o.dspData(o.LOOP, [o.dspJump])].flatMap((d: number[]) => o.dspMessage(d))));
    expect(tableFile(map.WAVE_AT, map.wave("drive"))).toEqual(Uint8Array.from(o.tableSyx(map.WAVE_AT, o.wave("drive"))));
    const all = allDump(new Uint8Array(2048));
    for (const m of [all, all.slice(0, -1), Uint8Array.from([...all.slice(0, 900), 0xf7]), all.map((b, i) => (i === 20 ? 17 : b))]) expect([dumpKind(m) !== null, split(m)?.length ?? null]).toEqual([o.isDump(m), o.messages(m)?.length ?? null]);
  });
  it("sound files from the owner: the same ones taken and refused, and a program sent the same", async () => {
    const o = oldPage(), join = (...m: number[][]) => Uint8Array.from(m.flat()), dsp = (f: string) => new Uint8Array(readFileSync(new URL(`../dsp/${f}.syx`, import.meta.url)));
    const chip = (...d: number[]) => [...chipMessage(d)], sh = dsp("sh101"), wave = tableFile(map.WAVE_AT, map.wave("sine"));
    const files = [sh, dsp("kit606"), dsp("speech"), wave, sh.slice(0, -1), sh.slice(0, 700), join([...sh], [...wave]), join(chip(0, 0x69, 0x83, 0xdf, 0x10)), join(chip(0, 0x69, 0x19, 0, 0x0f)), join(chip(0x10, 0, 1, 2, 3)), join(chip(0x10, 0, 1, 2)),
      join(chip(0x7f, 0xf0, 1, 2)), join(chip(0x80, 0, 1, 2)), join(chip(0x45, 0, 1)), join(chip(0x40, 0, 0, 7)), Uint8Array.from([0x90, 1, 2]), new Uint8Array(0)];
    for (const f of files) {
      o.$("code").files = [{ size: f.length, name: "x.syx", arrayBuffer: async () => f.slice().buffer }];
      await o.$("code").onchange();
      const mine = readChipFile(f);
      expect(mine.is === "no" ? mine.why : "", o.$("codesaid").textContent).toBe(o.$("codesaid").textContent.startsWith("Not used: ") ? o.$("codesaid").textContent.slice(10).replace(" above.", ".") : "");
      if (mine.is !== "no") expect(mine.is === "program" ? mine.parts.length : mine.words).toBe(Number(/(\d+) (messages|words)/.exec(o.$("codesaid").textContent.slice(6))![1]));
    }
    const got = readChipFile(sh);
    if (got.is !== "program") throw new Error("sh101 is a program");
    same(await both(async (p) => { p.$("code").files = [{ size: sh.length, name: "sh101.syx", arrayBuffer: async () => sh.slice().buffer }]; await p.$("code").onchange(); await p.$("codesend").onclick(); }, ({ unit }) => unit.loaded.loadFile(got.parts)));
  }, 60_000);
  it("the check reads the whole chip", async () => {
    const r = await both((o) => o.$("check").onclick(), ({ unit }) => checkUnit(unit));
    expect(hexes(r.b.log)).toEqual(hexes(r.a.log));
    expect(r.b.log).toHaveLength(129);
    expect(r.newSaid).toEqual({ is: "fail", text: r.o.$("checked").textContent });
  }, 60_000);
  it("the demo unit answers and changes as the old one did", async () => {
    for (const stock of [false, true]) {
      const o = oldPage(), a = o.makeDemo(stock), b = new DemoUnit(stock), ra: number[][] = [], rb: number[][] = [];
      a.inp.onmidimessage = (e: { data: Uint8Array }) => ra.push([...e.data]);
      b.listen((m) => rb.push([...m]));
      b.start();
      const H = [0xf0, 0, 0x20, 0x29, 2, 0x7d], cmd = (c: number, ...d: number[]) => [...H, c, ...d.flatMap((x) => [x >> 4, x & 15]), 0xf7];
      const go = async (m: number[]) => { a.out.send(m); b.send(Uint8Array.from(m)); await pass(12); };
      const level = () => expect(b.ram.every((v, i) => v === a.ram[i])).toBe(true);
      level();
      for (const m of [cmd(0x60), cmd(0x61, 0xb0, 0, 64), cmd(0x61, 1, 0, 140), cmd(0x61, 2, 0x37, 0), cmd(0x64, 8, 0x57, 22), cmd(0x64, 7, 0xa1, 22), cmd(0x62, 0xb0, 5, 1, 2, 3), cmd(0x60, 1), cmd(0x61, 1),
        [0xb9, 76, 100], [0xb9, 28, 90], [0xb8, 76, 3], [0xc9, 13], [0xc9, 77], [0x99, 36, 100], [0x89, 36, 0], [0xb9, 7, 100], cmd(0x65, 0x45, 0, 1, 2, 3, 4), cmd(0x67, 0x45, 2, 9, 9), cmd(0x61, 0, 0x66, 2)]) { await go(m); level(); }
      for (const [r, c] of Object.values(map.KEYS)) for (const f of [0, 1, 2, 3]) { await go(cmd(0x66, r, 1 << c, f)); await go(cmd(0x66, r, 1 << c, f)); await go(cmd(0x66, 0, 0, f & 2)); level(); }
      for (const m of split(programFile(KIT606))!) await go([...m]);
      level();
      expect(b.kind).toBe(plain(a.kind));
      expect(b.dsp.every((v, i) => v === a.dsp[i])).toBe(true);
      a.turnKnob(45, 9); b.turnKnob(45, 9); a.pickProgram(12); b.pickProgram(12); a.saveOnUnit(); b.saveOnUnit(); await pass(80); level();
      expect(rb).toEqual(ra);
      expect(b.played).toEqual(plain(a.played));
      b.close();
    }
  });
});
