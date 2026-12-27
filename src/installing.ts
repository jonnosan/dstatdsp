/** The Firmware tab's steps: which way, what is chosen, made and checked. The chip is burned and fitted by hand: nothing here sends firmware to a
 *  unit. The image itself is firmware.ts. */
import { saveFile } from "jtx-panel-kit/files/save";
import { keepWalk, readKept, tabStore, Walk, type WalkStep } from "jtx-panel-kit/install/walk";
import { type Checked, checkUnit, type ChipSize, type Image, IMAGE_VERSION, makeImage, readStock, wrongSize } from "./firmware.js";
import { type Model, why } from "./model.js";
import { bytesOf, type Storing } from "./storing.js";

export type Way = "on" | "check" | "back";
const RISK = { id: "risk", ticks: [{ id: "risk", text: "read what can go wrong" }] }, CHOOSE = { id: "choose" };
export const WAYS: Record<Way, readonly WalkStep[]> = {
  on: [CHOOSE, RISK, { id: "backup", oneOf: [{ id: "saved", text: "save your programs" }, { id: "without", text: "say that you go on without" }] }, { id: "out", ticks: [{ id: "out", text: "take the old chip out" }] },
    { id: "image" }, { id: "burn", ticks: [{ id: "verified", text: "verify the new chip" }, { id: "fitted", text: "fit it" }] }, { id: "power" }, { id: "check" }, { id: "listen" }],
  check: [CHOOSE, { id: "power" }, { id: "check" }, { id: "listen" }],
  back: [CHOOSE, RISK, { id: "refit", ticks: [{ id: "refitted", text: "fit your old chip" }] }, { id: "after" }],
};
const KEY = "dstatdsp:steps";
const isWay = (w: string): w is Way => w in WAYS;

export class Installing {
  way: Way = "on";
  /** on the demo unit: no file is made, and nothing is taken for real */
  practice = false;
  walk: Walk;
  chip: ChipSize | null = null;
  image: Image | null = null;
  /** a pretend chip was read */
  pretend = false;
  said: { text: string; bad: boolean } | null = null;
  checked: Checked | null = null;
  /** percent of the chip read back, while it is */
  reading: number | null = null;
  private file: File | null = null;
  private turn = 0;
  private unkeep: () => void = () => undefined;

  constructor(private readonly m: Model, private readonly storing: Storing) {
    const store = tabStore(), was = readKept(store, KEY, IMAGE_VERSION, (w) => (isWay(w) ? WAYS[w] : null));
    if (was) this.way = was.way as Way;
    this.walk = this.make();
    if (was) this.walk.restore(was, false);
    this.keepIt(!!was);
  }
  private make(): Walk {
    const w = new Walk(this.way, WAYS[this.way], {
      until: this.way === "back" ? "after" : "listen",
      lacks: (s) => (s === "image" && !(this.practice ? this.pretend : this.image) ? [this.practice ? "read the pretend chip" : "make your image"] : []),
      running: () => this.busy,
    });
    w.subscribe(() => this.m.tell());
    return w;
  }
  /** Over a reload of the tab: the step and the ticks. Not the practice, and never a file. */
  private keepIt(own = false) {
    this.unkeep();
    this.unkeep = this.practice ? () => undefined : keepWalk(this.walk, tabStore(), KEY, IMAGE_VERSION, own);
  }
  get busy() { return this.reading !== null; }

  /** From the first step. */
  begin(way: Way = this.way, practice = this.practice) {
    if (this.busy) return;
    if (practice && !this.m.demo(way === "on")) return; // the unit that is there can't be let go of now
    if (!practice && this.practice && this.m.mode === "demo") void this.m.disconnect(); // the pretend unit must not be taken for the owner's
    this.way = way;
    this.practice = practice;
    this.chip = this.image = this.file = this.said = this.checked = null;
    this.pretend = false;
    this.turn++;
    this.walk = this.make();
    this.keepIt();
    this.m.tell();
  }
  go(id: string) { if (this.said?.bad) this.said = null; this.walk.go(id); }
  next() { this.said = null; this.walk.next(); }
  /** The file has been saved in this tab: the box is ticked for its owner. */
  async saveDump() {
    await this.storing.keep();
    if (this.storing.kept && this.storing.all && this.storing.demo === this.practice) this.walk.tick("saved", true);
  }

  // ---- the image
  choose(file: File) { this.file = file; return this.build(); }
  chooseChip(size: ChipSize | null) { this.chip = size; return this.build(); }
  /** Made anew after either choice; an older one that ends later says nothing. */
  private async build() {
    const turn = ++this.turn, file = this.file, chip = this.chip;
    this.image = null;
    this.said = null;
    this.m.tell();
    if (!file) return;
    const tell = (text: string, bad: boolean, image: Image | null = null) => {
      if (turn !== this.turn) return;
      this.said = { text, bad };
      this.image = image;
      this.m.tell();
    };
    try {
      const size = wrongSize(file.size); // a wrong file may be huge
      if (size) return tell(size, true);
      const bytes = await bytesOf(file), stock = await readStock(bytes);
      if ("why" in stock) return tell(stock.why, true);
      if (!chip) return tell(`Your file is ${stock.version}. Now choose the chip you will burn.`, false);
      const image = await makeImage(bytes, chip);
      tell(`Your file is ${image.from}. The ${IMAGE_VERSION} image is ready and checked.`, false, image);
    } catch (e) { tell(why(e), true); }
  }
  /** The old chip of a pretend unit: nothing is made of it. */
  pretendRead() {
    this.pretend = true;
    this.said = { text: "Read twice, and both are the same. With your own chip’s file, the page would now make the image. In practice no file is made.", bad: false };
    this.m.tell();
  }
  download() { if (this.image) saveFile(this.image.name, this.image.bytes); }

  // ---- the check
  async check() {
    const u = this.m.unit;
    this.checked = null;
    if (!u || !this.m.open) return this.result({ is: "fail", text: this.practice ? "Switch the pretend unit on first, one step back." : "Connect your unit first." });
    if (u.locked) return this.result({ is: "fail", text: `Wait: ${u.locked}.` });
    this.storing.dumps?.stop();
    this.reading = 0;
    this.m.tell();
    try {
      this.result(await checkUnit(u, (percent) => { this.reading = percent; this.m.tell(); }));
    } finally {
      this.reading = null;
      this.m.tell();
    }
  }
  private result(c: Checked) { this.checked = c; this.m.tell(); }
}
