/** What is made by a script is what its source gives, and the chip image is the tested one. */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { crc32, sha256 } from "jtx-panel-kit/files/bytes";
import { programFile } from "../src/device/messages.js";
import { KIT606, SPEECH } from "../src/device/programs.js";
import { IMAGE_ANSWERS, IMAGE_SHA256, IMAGE_VERSION, makeImage, readStock } from "../src/firmware.js";
import recipe from "../src/firmware/recipe.json";
import { dictionary, speechEvents, toPhonemes } from "../src/speech.js";
import { OLD, oldPage } from "./old.js";

const root = new URL("../", import.meta.url).pathname, bytes = (f: string) => new Uint8Array(readFileSync(f)), ROM = process.env.DRUM_ROM ?? "";

describe("our sound chip programs", () => {
  it.each([["kit606", KIT606], ["speech", SPEECH]] as const)("%s.syx holds the page's words", (name, words) => expect(programFile(words)).toEqual(bytes(`${root}dsp/${name}.syx`)));
  it("are what the sources give", () => void execFileSync("python3", [`${root}tools/programs.py`, "--check"]));
});

describe("speech", () => {
  it("the dictionary is unpacked without a fetch, and a word it lacks is guessed", async () => {
    expect((await dictionary()).size).toBeGreaterThan(100_000);
    expect(await toPhonemes("Say 21 blorkle ☃.")).toEqual({ phonemes: expect.stringMatching(/^S EY! \| T W EH! N T IY \| W AH! N \| B L /), guessed: ["blorkle"], skipped: ["☃"] });
    expect(speechEvents("HH QQ .").unknown).toEqual(["QQ"]);
  });
});

describe("the chip image", () => {
  it("a file that isn't a known chip is refused, in words", async () => {
    await expect(makeImage(new Uint8Array(100), 32)).rejects.toThrow("the file is 100 bytes");
    await expect(makeImage(new Uint8Array(0x8000), 32)).rejects.toThrow("not a known 1.2 or 1.3 program");
    expect(IMAGE_ANSWERS).toEqual({ version: 14, patch: 2 });
  });
  it("the recipe has no more than our 627 bytes and 1.3's six", () => expect([...recipe.edits, ...recipe.to13].reduce((n, e) => n + e.now.length / 2, 0)).toBe(633));
  it.skipIf(!OLD)("the same bytes, places and sums as the old page's", () => {
    const old = oldPage().PATCH, spread = (l: { at: number; now: string }[]) => l.flatMap((e) => e.now.match(/../g)!.map((h, i) => `${e.at + i}:${h}`));
    expect(spread(recipe.edits)).toEqual(spread(old.runs.map(([at, now]: [number, string]) => ({ at, now }))));
    expect(recipe.to13.map((e) => [e.at, parseInt(e.now, 16)])).toEqual(JSON.parse(JSON.stringify(old.to13)));
    expect([IMAGE_SHA256, IMAGE_VERSION, Object.entries(recipe.stock).map(([v, s]) => [s, v])]).toEqual([old.sha256, `1.4p${old.patch}`, Object.entries(old.stock)]);
  });
});
describe.skipIf(!ROM)("the chip image from a real 1.3 chip", () => {
  const tmp = mkdtempSync(join(tmpdir(), "drum-"));
  afterAll(() => rmSync(tmp, { recursive: true }));
  it.each([[32, 0x4f98a4ad, []], [64, 0xd24fcbda, ["--27c512"]]] as const)("%i KB: as patch/build.py makes it, with the sums in INSTALL.md", async (size, crc, args) => {
    const image = await makeImage(bytes(ROM), size), out = join(tmp, "out.bin");
    execFileSync("python3", ["-B", `${root}patch/build.py`, ROM, out, ...args]);
    expect(image.bytes).toEqual(bytes(out));
    expect([crc32(image.bytes), await sha256(image.bytes.subarray(0, 0x8000)), image.from]).toEqual([crc, IMAGE_SHA256, "1.3"]);
  });
  it("1.2 becomes the same image", async () => {
    const rom = bytes(ROM), was = new Map([[0xda, 0x1c], [0xe5, 0x1c], [0xef, 0x1c], [0xf89, 0x0c], [0xf8e, 0x0c], [0x3677, 0xff]]);
    for (const [at, b] of was) rom[at] = b;
    expect(await readStock(rom)).toEqual({ version: "1.2" });
    expect(await sha256((await makeImage(rom, 32)).bytes)).toBe(IMAGE_SHA256);
  });
  it.skipIf(!OLD)("the old page gives the same files, by the same names", async () => {
    for (const size of [32, 64] as const) {
      const o = oldPage(), rom = bytes(ROM);
      o.$("stock").files = [{ size: rom.length, arrayBuffer: async () => rom.slice().buffer }];
      o.$("chip").value = String(size / 32);
      await o.make();
      const mine = await makeImage(rom, size);
      expect([o.$("dl").download, new Uint8Array(await o.files[0].arrayBuffer())]).toEqual([mine.name, mine.bytes]);
    }
  });
});
