/** The chip image of firmware 1.4, made from the owner's own chip, and the check of a unit's chip against it. Nothing leaves the browser, and
 *  nothing of Novation's is in the page: recipe.json holds our bytes only (tools/recipe.py makes it from patch/build.py). */
import { sha256 } from "jtx-panel-kit/files/bytes";
import { NoAnswer } from "jtx-panel-kit/core/session";
import { build, RecipeError } from "jtx-panel-kit/install/recipe";
import { PortBack } from "./device/ask.js";
import type { Unit } from "./device/unit.js";
import recipe from "./firmware/recipe.json";

const SIZE = 0x8000;
/** "1.4p2" */
export const IMAGE_VERSION = recipe.version;
/** What a unit with this image answers to a ping. */
export const IMAGE_ANSWERS: Readonly<{ version: number; patch: number }> = recipe.answers;
export const IMAGE_SHA256 = recipe.result;
export type ChipSize = 32 | 64;
/** the chips the image may be burned on: a 64 KB one holds it twice */
export const CHIP_NAME: Record<ChipSize, string> = { 32: "27C256", 64: "27C512" };
export type StockVersion = keyof typeof recipe.stock;

/** Why a file of this length can't be it, or null: known before it is read. */
export const wrongSize = (bytes: number) => (bytes === SIZE ? null : `Not used: the file is ${bytes} bytes. Read the old chip as a 27C256, which gives ${SIZE}.`);
/** Which program a file is, or why it can't be used. */
export async function readStock(file: Uint8Array): Promise<{ version: StockVersion } | { why: string }> {
  const size = wrongSize(file.length);
  if (size) return { why: size };
  const sum = await sha256(file), found = (Object.keys(recipe.stock) as StockVersion[]).find((v) => recipe.stock[v] === sum);
  return found ? { version: found } : { why: "Not used: this is not a known 1.2 or 1.3 program. Read the chip again; a 32-pin chip is the sounds, not the program." };
}
export interface Image { name: string; bytes: Uint8Array; from: StockVersion; /** "27C256" or "27C512" */ chip: string }
/** The image for the chip that will be burned. Rejects with an error in words; nothing comes out that isn't exactly the tested image. */
export async function makeImage(file: Uint8Array, size: ChipSize): Promise<Image> {
  const stock = await readStock(file);
  if ("why" in stock) throw new Error(stock.why);
  let rom: Uint8Array;
  try {
    // 1.2 is first given 1.3's few different bytes, so both make the same 1.4
    rom = await build(file, { version: recipe.version, stock: recipe.stock[stock.version], result: recipe.result, edits: [...(stock.version === "1.2" ? recipe.to13 : []), ...recipe.edits] }, { length: SIZE, keep: [] });
  } catch (e) {
    if (e instanceof RecipeError) throw new Error("Stopped: the result is not the expected image. Do not burn anything.");
    throw e;
  }
  const bytes = new Uint8Array(size * 1024);
  for (let at = 0; at < bytes.length; at += SIZE) bytes.set(rom, at);
  return { name: `drumstation-${recipe.version}-${CHIP_NAME[size]}.bin`, bytes, from: stock.version, chip: CHIP_NAME[size] };
}

export interface Checked { is: "pass" | "demo" | "fail"; text: string }
/** Read the unit's whole chip back and compare it. It changes nothing on the unit. */
export async function checkUnit(unit: Unit, told: (percent: number) => void = () => undefined): Promise<Checked> {
  let says = "";
  const no = (text: string): Checked => ({ is: "fail", text });
  try {
    const chip = await unit.readChip((f) => {
      if (f.version !== recipe.answers.version || f.patch !== recipe.answers.patch) says = `Not this page’s image (${recipe.version}): the unit says version ${f.version}, patch ${f.patch}. Stopped.`;
      else if (unit.demo) says = "The demo unit answers as 1.4. It holds no real chip, so the whole-chip comparison runs only on your own unit.";
      return !says;
    }, (done, of) => told(Math.round((done / of) * 100)));
    if (!chip) return { is: says.startsWith("The demo") ? "demo" : "fail", text: says };
    return (await sha256(chip)) === recipe.result ? { is: "pass", text: `Pass: firmware ${recipe.version} is on, and the whole chip matches.` }
      : no("What was read back differs from the tested image. Check once more; if it still differs, unplug, refit the old chip, and burn the new one again.");
  } catch (e) {
    if (e instanceof NoAnswer && !(e instanceof PortBack) && !unit.firmware) return no("The unit did not answer. Either it is still on its original firmware, or a cable or port is wrong.");
    return no(`${(e instanceof Error ? e.message : String(e)).replace(/\.$/, "")}. Nothing on the unit was changed.`);
  }
}
