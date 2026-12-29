/** The page's own rules above the driver: what the drawn panel is and does, the files, the firmware steps, and the claims. No port is opened. */
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { claimRows } from "jtx-panel-kit/core/claims";
import { crc32, sha256 } from "jtx-panel-kit/files/bytes";
import { FakeMidi } from "jtx-panel-kit/testing/fakemidi";
import { CLAIMS } from "../src/claims.js";
import { DemoUnit, fromDemo } from "../src/demo.js";
import { FIRST, knobAt, SECTION, type Section } from "../src/device/face.js";
import { allDump, dataOf } from "../src/device/messages.js";
import { DIGITS, shapeOf, KIT, nameOf, SEGMENT, WAYS } from "../src/device/map.js";
import { IMAGE_SHA256, makeImage } from "../src/firmware.js";
import { Installing } from "../src/installing.js";
import { carryPorts, Model, PORTS } from "../src/model.js";
import { SoundCode } from "../src/soundcode.js";
import { Storing } from "../src/storing.js";
import { SUMS } from "../src/views/Firmware.js";
import { fakeTime, pass, through } from "./drive.js";
import { OLD, oldPage } from "./old.js";

const given: { name: string; bytes: Uint8Array }[] = [];
vi.mock("jtx-panel-kit/files/save", () => ({
  saveFile: (name: string, b: Uint8Array | string) => void given.push({ name, bytes: typeof b === "string" ? new TextEncoder().encode(b) : b }),
  keepFile: async (name: string, bytes: Uint8Array) => (given.push({ name, bytes }), "given"),
}));
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8"), ROM = process.env.DRUM_ROM ?? "";
const file = (name: string, b: Uint8Array | string) => new File([typeof b === "string" ? b : new Uint8Array(b)], name);
beforeEach(() => { fakeTime(); given.length = 0; vi.stubGlobal("localStorage", store()); vi.stubGlobal("sessionStorage", store()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
async function demo(stock = false) {
  const m = new Model();
  m.demo(stock);
  await pass(1500);
  return { m, d: m.demoUnit as DemoUnit };
}

describe("the drawn panel", () => {
  it("each knob is a control of the unit, on both kits and every switch position", () => {
    const seen = new Set<number>();
    for (const kit of [909, 808] as const) for (const s of Object.keys(SECTION) as Section[]) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (const p of ["Tune", "Level", "Attack", "Decay", "Tone", "Snappy"]) {
      const cc = knobAt(kit, `${s}.${p}`, { ...FIRST, tom: i, rs: i, hh: i % 2, cy: i % 2, cg: i, conga: j }).cc;
      if (cc !== null) seen.add(cc), expect(nameOf(cc)?.kit).toBe(kit);
    }
    // all but those that the panel has no knob for
    const all = ([909, 808] as const).flatMap((k) => KIT[k].flatMap(([, drums]) => Object.values(drums).flatMap((c) => Object.entries(c)))).filter(([n]) => !["Dist", "Pan", "Front cut"].includes(n)).map(([, cc]) => cc);
    expect([...seen].sort((a, b) => a - b)).toEqual(all.sort((a, b) => a - b));
  });
  it.skipIf(!OLD)("the same control as on the old page, for every knob", () => {
    const o = oldPage(), keys = ["bd.Tune", "bd.Level", "bd.Attack", "bd.Decay", "sd.Tune", "sd.Level", "sd.Tone", "sd.Snappy", "tom.Tune", "tom.Level", "tom.Decay", "rs.Tune", "rs.Level", "hh.Tune", "hh.Level", "hh.Decay", "cy.Tune", "cy.Level", "cy.Decay", "cg.Tune", "cg.Level", "vol"];
    for (const kit of [909, 808] as const) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const at = { tom: i, rs: i, hh: i % 2, cy: i % 2, cg: i, conga: j };
      o.S.kit = kit; Object.assign(o.at, at);
      for (const k of keys) { const [where, name, cc] = o.control(k) as [string, string, number], n = knobAt(kit, k, at); expect([kit, k, n.where, n.name, n.cc ?? 0]).toEqual([kit, k, where, name, cc]); }
    }
  });
  it("shows the unit's digits, lamps, kit and switches, and a click on a switch holds until the real one moves", async () => {
    const { m, d } = await demo();
    expect([m.linked, m.number, m.program, m.lamp(909), m.lamp(808), m.status]).toEqual([true, "00", "Factory program 00", true, false, "Demo unit · firmware 1.4p2, channel 10"]);
    m.press("1"); await pass(400);
    expect((Object.keys(SEGMENT) as (keyof typeof SEGMENT)[]).map((s) => m.segment(1, s))).toEqual(Array(7).fill(false));
    m.press("7"); await pass(400);
    expect([d.program, m.number]).toEqual([17, "17"]);
    m.press("808"); await pass(400);
    expect([m.unit!.kit, m.lamp(808), m.lamp(909)]).toEqual([808, true, false]);
    m.press("909"); await pass(400);
    m.flip("tom");
    expect([m.at.tom, m.picked["909Toms"], m.readout]).toEqual([1, "Mid", expect.stringContaining("still on Low")]);
    await pass(3200);
    expect(m.at.tom).toBe(1);
    d.moveSwitches(0x37, 0); await pass(1600);
    expect([m.at.tom, m.picked["909Toms"]]).toEqual([WAYS.tom.indexOf("High"), "High"]);
    m.stop();
  });
  it("Write asks first, and leaving lets go of it and of AUDITION", async () => {
    const { m, d } = await demo();
    let gone = m.writeSwitch();
    m.asking.answer(false); await through(gone);
    expect([m.write, m.lamp("write")]).toEqual([false, false]);
    gone = m.writeSwitch();
    m.asking.answer(true); await through(gone); await pass(400);
    expect([m.write, m.lamp("write")]).toEqual([true, true]);
    m.press("audition", true); await pass(100);
    expect(d.sounding).toBeDefined();
    expect(m.unit!.keys.audition).toBe(true);
    const heard: number[][] = [], send = d.send.bind(d);
    d.send = (x: Uint8Array) => { heard.push([...x]); send(x); };
    m.stop();
    expect(heard.at(-1)).toEqual([0xf0, 0, 0x20, 0x29, 2, 0x7d, 0x66, 0, 0, 0, 0, 0, 0, 0xf7]);
  });
  it("a stock unit: a number is typed on the drawn keys, knobs say why not, drums play", async () => {
    const { m, d } = await demo(true);
    expect([m.linked, m.silent, m.number]).toEqual([false, true, "--"]);
    m.press("4"); m.press("5");
    expect(m.readout).toBe("There is no program 45: they run from 00 to 39.");
    m.press("0"); expect(m.typed).toBe("0");
    m.press("5"); await pass(50);
    expect([d.program, m.typed]).toEqual([5, ""]);
    expect(m.may(76)).toBe(false);
    expect(m.readout).toContain("needs firmware 1.4");
    m.hit("BD"); await pass(50);
    expect(d.played.at(-1)).toBe(36); // which kit is on which notes can't be read: General MIDI's, as on the page before
    m.stop();
  });
  it("the first arrow on the volume sends nothing", async () => {
    const { m } = await demo();
    expect([m.step(7, 1), m.unit!.volume]).toEqual([false, 40]);
    expect([m.step(7, 1), m.unit!.volume]).toEqual([true, 41]);
    m.stop();
  });
});

describe("the ports", () => {
  it("the old page's choice is taken over once, by name; one made here wins", () => {
    localStorage.setItem("drumstation-ports", JSON.stringify({ out: { id: "1", name: "Mio out" }, inp: { id: "2", name: "Mio in" } }));
    carryPorts();
    expect(JSON.parse(localStorage.getItem(PORTS)!)).toEqual({ input: "Mio in", output: "Mio out" });
    localStorage.setItem(PORTS, JSON.stringify({ input: "A", output: "B" }));
    carryPorts();
    expect(localStorage.getItem(PORTS)).toContain('"A"');
    localStorage.removeItem(PORTS); localStorage.setItem("drumstation-ports", "{half");
    carryPorts();
    expect(localStorage.getItem(PORTS)).toBeNull();
  });
  it("another port isn't chosen while a transfer runs, and the unit that is left lets go first", async () => {
    vi.stubGlobal("navigator", { requestMIDIAccess: () => undefined, userAgent: "Chrome/1" }); vi.stubGlobal("isSecureContext", true);
    const midi = new FakeMidi(), ping = [0xf0, 0, 0x20, 0x29, 2, 0x7d, 0x70, 0, 14, 0, 2, 0xf7];
    midi.plug("a", "One"); midi.plug("b", "Two");
    const m = new Model(async () => midi);
    await through(m.connect());
    const ports = m.link.ports!;
    expect([ports.chosen, midi.outs.get("a")!.got]).toEqual([{ input: null, output: null }, []]);
    await through(ports.choose("output", "a")); await through(ports.choose("input", "a")); await pass(30);
    midi.ins.get("a")!.feed(ping); await pass(10);
    const end = m.unit!.session.busy.begin("sending a dump", { job: true });
    await through(ports.choose("output", "b"));
    expect([ports.chosen.output?.id, m.link.message]).toEqual(["a", expect.stringContaining("Not now: sending a dump")]);
    end();
    await through(ports.choose("output", "b"));
    expect(midi.outs.get("a")!.got.at(-1)!.d.slice(6)).toEqual([0x66, 0, 0, 0, 0, 0, 0, 0xf7]);
    m.stop();
  });
});

describe("files", () => {
  it("a sound goes to a file and back", async () => {
    const { m, d } = await demo(), s = new Storing(m);
    d.pickProgram(9); await pass(1600);
    await through(s.saveSound());
    const want = d.buffer.slice();
    m.choose(3); await pass(600);
    await through(s.loadSound(file("a.json", given[0]!.bytes)));
    expect([given[0]!.name, s.soundSaid]).toEqual(["demo-drumstation-program-09.json", "Sent."]);
    expect(d.buffer.filter((b, i) => b !== want[i]).length).toBeLessThan(3); // fields that are none of the page's
    m.stop();
  });
  it("all programs: asked, kept first, and nothing written without both", async () => {
    const { m, d } = await demo(), s = new Storing(m), was = d.ram.slice(0xb000, 0xb800), want = was.slice();
    want[5]! ^= 9;
    const put = async (...answers: boolean[]) => { const p = s.send(file("a.syx", allDump(want))); for (const a of answers) { for (let i = 0; !m.asking.now && i < 2000; i++) await pass(5); m.asking.answer(a); } await through(p); };
    await put(false);
    expect([given.length, s.dumpSaid]).toEqual([0, "Nothing was changed."]);
    await put(true, false);
    expect([given.length, dataOf(given[0]!.bytes), d.ram.slice(0xb000, 0xb800)]).toEqual([1, [...was], was]);
    await put(true, true);
    expect(d.ram.slice(0xb000, 0xb800)).toEqual(want);
    expect(s.dumpSaid).toContain("every byte read back right");
    expect(s.dumpSaid).toContain(given[1]!.name);
    m.stop();
  });
  it("a demo unit's programs are never put into a real one", () => {
    const d = new DemoUnit();
    expect([fromDemo(allDump(d.ram.subarray(0xb000, 0xb800))), fromDemo(allDump(new Uint8Array(2048)))]).toEqual([true, false]);
  });
  it("a dump that arrived outlasts the connection", async () => {
    const { m, d } = await demo(true), s = new Storing(m);
    s.listen(); d.saveAllOnUnit(); await pass(100);
    await through(m.disconnect());
    expect([m.unit, s.all]).toEqual([null, true]);
    await through(s.keep());
    expect([given[0]!.name, given[0]!.bytes.length, s.listening]).toEqual(["demo-drumstation-dump.syx", 4104, false]);
  });
  it("only one thing at a time, with the reason", async () => {
    const { m } = await demo(), s = new Storing(m), c = new SoundCode(m);
    const load = c.load606();
    await pass(200);
    await through(s.saveSound());
    expect(s.soundSaid).toBe("Wait: loading the 606 kit.");
    expect(await through(m.disconnect())).toBe(false);
    m.hit("BD"); expect(m.readout).toBe("Wait: loading the 606 kit.");
    await through(load);
    expect(c.said[606]).toContain("is running");
    m.stop();
  });
  it("Stop, while speech still loads, says nothing after it", async () => {
    const { m, d } = await demo(), c = new SoundCode(m);
    c.phonemes = "AA B AA";
    const p = c.sayPhonemes();
    await pass(300); c.stop(); await through(p); await pass(500);
    expect([d.kind, d.played, c.said.speech]).toEqual(["speech", [], "Stopped."]);
    m.stop();
  });
});

describe("the firmware steps", () => {
  const steps = (m = new Model()) => { const s = new Storing(m); return { m, s, f: new Installing(m, s) }; };
  it("none opens before what it needs, and a reload goes on where it was", async () => {
    const { m, f } = steps();
    f.next(); f.next();
    expect([f.walk.at, f.walk.missing("risk")]).toEqual(["risk", ["read what can go wrong"]]);
    f.walk.tick("risk", true); f.next(); f.next();
    expect(f.walk.at).toBe("backup");
    f.walk.tick("without", true); f.next(); f.walk.tick("out", true); f.next(); f.next();
    expect([f.walk.at, f.walk.missing("image")]).toEqual(["image", ["make your image"]]);
    expect(new Installing(m, new Storing(m)).walk.at).toBe("image");
    f.begin("back");
    expect([f.walk.at, f.walk.ticked("risk")]).toEqual(["choose", false]);
  });
  it("practice: a stock unit, its dump, then the new chip; the owner's own steps start clean", async () => {
    const { m, s, f } = steps();
    f.begin("on", true); await pass(1500);
    expect(m.silent).toBe(true);
    s.listen(); m.demoUnit!.saveAllOnUnit(); await pass(100); await through(f.saveDump());
    expect(f.walk.ticked("saved")).toBe(true);
    m.demo(false); await pass(1500); await through(f.check());
    expect(f.checked?.is).toBe("demo");
    f.begin("on", false); await pass(2000);
    expect([m.mode, f.walk.at, f.image]).toEqual(["none", "choose", null]);
  });
  it("a demo unit's dump doesn't count as the owner's backup", async () => {
    const { m, s, f } = steps();
    m.demo(true); await pass(1500);
    s.listen(); m.demoUnit!.saveAllOnUnit(); await pass(100); await through(f.saveDump());
    expect([s.kept, f.walk.ticked("saved")]).toEqual([true, false]);
    m.stop();
  });
  it("wrong files are refused, a huge one unread", async () => {
    const { f } = steps();
    await through(f.choose({ size: 5e9, arrayBuffer: () => { throw new Error("read"); } } as unknown as File));
    expect(f.said).toEqual({ bad: true, text: expect.stringContaining("5000000000 bytes") });
  });
  it.skipIf(!ROM)("the right one, and a new choice of chip makes a new image", async () => {
    vi.useRealTimers();
    const { f } = steps(), rom = file("a.bin", new Uint8Array(readFileSync(ROM)));
    await f.choose(rom);
    expect([f.image, f.said?.text]).toEqual([null, "Your file is 1.3. Now choose the chip you will burn."]);
    await Promise.all([f.chooseChip(64), f.chooseChip(32)]);
    expect(f.image?.name).toBe("drumstation-1.4p2-27C256.bin");
    f.download();
    expect(await sha256(given[0]!.bytes)).toBe(IMAGE_SHA256);
  });
});

describe("what the page and the papers say", () => {
  it("TESTED.md has the page's own table", () => { const t = read("TESTED.md"); for (const row of claimRows(CLAIMS)) expect(t).toContain(row); expect(t.match(/\| (yes|no) \|/g)).toHaveLength(Object.keys(CLAIMS).length); });
  it("INSTALL.md has the page's sums", () => { const t = read("INSTALL.md"); for (const s of SUMS) expect(t).toContain(`\`${s.crc}\` | \`${s.sum}\``); expect(SUMS[2]!.sha).toBe(IMAGE_SHA256); });
  it.skipIf(!ROM)("the sums are those of the chip and of the images", async () => {
    vi.useRealTimers();
    const rom = new Uint8Array(readFileSync(ROM)), hex = (n: number) => n.toString(16).toUpperCase().padStart(8, "0");
    const files = [[0, rom], [2, (await makeImage(rom, 32)).bytes], [3, (await makeImage(rom, 64)).bytes]] as const;
    for (const [i, b] of files) expect([hex(crc32(b)), hex(b.reduce((n, x) => n + x, 0)), await sha256(b)]).toEqual([SUMS[i]!.crc, SUMS[i]!.sum, SUMS[i]!.sha]);
  });
});
it("the display is read out as it is drawn: numbers as numbers, the unit's menus as letters", () => {
  const byte = (b: number) => (s: keyof typeof SEGMENT) => ((b >> SEGMENT[s]) & 1) === 1;
  expect(DIGITS.map((b) => shapeOf(byte(b))).join("")).toBe("0123456789");
  expect([shapeOf(byte(0x97), true), shapeOf(byte(0x3f), true), shapeOf(byte(1)), shapeOf(byte(0))]).toEqual(["S", "A", "-", " "]);
});

describe("links that give a file", () => {
  // a bare `download` reaches the browser as the filename "true"
  it("name the file", () => {
    for (const f of readdirSync(new URL("../src/views", import.meta.url))) expect(read(`src/views/${f}`), f).not.toMatch(/<a\b[^>]*\sdownload(?!=)[\s/>]/);
  });
});
