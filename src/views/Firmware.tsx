/** A new chip in, checked, and the old one back, step by step. What is done and allowed is installing.ts. Nothing here sends firmware to the unit. */
import { Steps } from "jtx-panel-kit/app/Steps";
import { noMidi } from "jtx-panel-kit/core/link";
import { BugReport } from "jtx-panel-kit/view/Links";
import { CHIP_NAME, type ChipSize, IMAGE_VERSION } from "../firmware.js";
import type { Installing, Way } from "../installing.js";
import { type Model, useModel } from "../model.js";
import type { Storing } from "../storing.js";
import { FilePick, Out, reportOf, Said, SOURCES, Tag } from "./bits.js";
import { Ports } from "./Trouble.js";

const NAMES: Record<string, string> = {
  choose: "Is this for me?", risk: "What can go wrong", backup: "Save your programs", out: "Take out the program chip", image: "Make your image", burn: "Burn and fit", power: "Cables and power", check: "Check over MIDI", listen: "Did it take? First use",
  refit: "Fit your old chip", after: "Back to the original",
};
/** The sums that a chip programmer shows. The tests hold them, and those in INSTALL.md, to the image itself. */
export const SUMS: readonly { what: string; crc: string; sum: string; sha: string }[] = [
  { what: "Old chip, 1.3 (32 KB)", crc: "37FAE871", sum: "003345B1", sha: "3b5f864fd2138f09d5a0e890387760eddea7bed9336a2786b20335b5cc67a992" },
  { what: "Old chip, 1.2 (32 KB)", crc: "AB9A8654", sum: "003345B9", sha: "5a026df5a747447f3b9d65162ace9ef97a04092229fd0979598f335d134c3d7c" },
  { what: "New 1.4p2 image, for a 27C256 (32 KB)", crc: "4F98A4AD", sum: "00338495", sha: "f48c4ed53ad85f284113409b3915ce2be712c57086c99990d3acdfbb54d455ab" },
  { what: "New 1.4p2 image, for a 27C512 (64 KB)", crc: "D24FCBDA", sum: "0067092A", sha: "24a43929a16b1bc538a4f3d19500a7b9d29c914a0db93c9aded45020fc81119f" },
];
const Sums = ({ from, to }: { from: number; to: number }) => (
  <table class="sums"><thead><tr><th>Chip or file</th><th>Your programmer shows one of these</th></tr></thead><tbody>
    {SUMS.slice(from, to).map((s) => <tr key={s.crc}><td>{s.what}</td><td>CRC32 <code>{s.crc}</code><br />Sum of bytes <code>{s.sum}</code> (16-bit: <code>{s.sum.slice(4)}</code>)<br />SHA-256 <code>{s.sha}</code></td></tr>)}
  </tbody></table>
);
const Cables = () => <>your MIDI interface’s <b>OUT</b> to the unit’s <b>IN</b>, and the unit’s <b>OUT</b> to the interface’s <b>IN</b></>;

export function Firmware({ m, f, s, go, connect }: { m: Model; f: Installing; s: Storing; go(tab: string): void; connect(): void }) {
  useModel(m);
  const w = f.walk, { practice, way } = f, u = m.unit, d = m.demoUnit;
  const tick = (id: string, text: string) => <label class="check"><input id={id} type="checkbox" checked={w.ticked(id)} disabled={f.busy} onChange={(e) => w.tick(id, e.currentTarget.checked)} /> {text}</label>;
  const either = (id: string, text: string) => <label class="check"><input id={id} type="radio" name="backup" checked={w.ticked(id)} onChange={() => w.tick(id, true)} /> {text}</label>;
  const option = (id: Way, title: string, tag: Parameters<typeof Tag>[0]["of"], text: string) => <label class="opt"><input type="radio" name="way" id={`way-${id}`} checked={way === id} disabled={f.busy} onChange={() => f.begin(id)} /> <b>{title}</b> <Tag of={tag} /><span>{text}</span></label>;
  /** Getting to the unit from inside a step. */
  const link = practice
    ? d ? <p class="good" id="fw-link">✓ The demo unit is on, with {d.stock ? "its original firmware" : "firmware 1.4p2"}.</p> : <div class="row"><button id="fw-start" class="main" onClick={() => m.demo(way === "on" && w.at === "backup")}>Switch the pretend unit on</button></div>
    : m.mode === "unit" ? <>{m.linked ? <p class="good" id="fw-link">✓ {m.status}</p> : <><p class="mute" id="fw-link">{m.status}</p><Ports m={m} /></>}</>
    : <div class="row"><button id="fw-connect" class="main" disabled={!!noMidi()} onClick={connect}>Connect my Drum Station</button>{noMidi() && <span>{noMidi()}</span>}</div>;
  const step = {
    choose: () => <>
      {option("on", `Put firmware ${IMAGE_VERSION} in`, "image", "You make a new program chip and fit it in place of the old one. If you already have 1.4, do the same steps with your original chip’s file and a new or erased chip.")}
      {option("check", "The new chip is in: check it", "check", "Cables, power, and the check over MIDI.")}
      {option("back", "Go back to the original firmware", "back", "You fit your own old chip again.")}
      <p><b>Is this for you?</b> A Novation Drum Station with OS <b>1.2 or 1.3</b>, with a socketed program chip. Not the D-Station, not the A-Station, not other versions. Original firmware may show its version with AUDITION held at power-on. Some units show none, and then the chip’s label is the guide.</p>
      <p><b>What you gain:</b> this page can read and follow the unit, press its keys (and the Write switch), show its display and lamps, and load new sound data into it. <b>What you lose:</b> the built-in demo song is cut to 34 bars. The stock drums stay as they are.</p>
      <p><b>How long:</b> about half an hour. The steps were done with this image on one 1.3 unit, and that unit got a <b>27C512</b>. Not yet tried: the 32 KB chip types, a 1.2 unit, and putting the old chip back. <Tag of="others" /></p>
      <h3>You need</h3>
      <ul>
        <li>A spare <b>27C512 or W27C512</b> (64 KB; a 27C512 is what we fitted), or a <b>27C256, W27C256 or SST27SF256</b> (32 KB; these should work, but we have not tried them). <b>Not a 28C256</b>: its pins differ. 150 ns or faster is a safe choice.</li>
        <li>A chip programmer that reads and writes these.</li>
        <li>A MIDI interface with an in and an out, and two MIDI cables. Cheap USB-MIDI cables often corrupt long messages: don’t use one.</li>
        <li>Chrome or Edge, for the check over MIDI.</li>
        <li>A screwdriver for the case, and a small flat one to lift the chip.</li>
      </ul>
      <p class="mute">What the new firmware changes, and how: <Out to={SOURCES.firmware}>the firmware’s source</Out>. This page sends no firmware to the unit: it makes a file for your chip programmer.</p></>,
    risk: () => <>
      <ul>
        <li>Static or a bent pin can damage a chip. A chip the wrong way round can be destroyed.</li>
        <li>The unit runs from an external power supply: <b>unplug it before you open the case</b>.</li>
        <li>Your old chip is the way back, so keep it safe.</li>
        <li>It is unofficial, not made or supported by Novation.</li>
      </ul>
      <p><b>Everything here is at your own risk.</b></p>
      {tick("risk", "I have read that, and go on at my own risk.")}</>,
    backup: () => <>
      <p>Your programs live in a separate memory that the new chip does not touch, but save them anyway. This uses the unit’s own SAVE function, which the original firmware has. We have saved a unit this way with 1.4p2 fitted. All programs can be put back from the file while 1.4 is fitted, not with the original firmware.</p>
      <ol>
        <li>Cables: <Cables />.</li>
        <li>{practice ? "The pretend unit has its original firmware, so it does not answer the page: that is expected." : <>Connect, and choose both ports. With the original firmware the unit <b>does not answer</b>: that is expected.</>}{link}</li>
        <li><button id="fw-listen" disabled={!u} onClick={() => s.listen()}>Listen for a dump</button></li>
        <li>On the unit, press <b>MODE</b> until the SAVE lamp lights. Press <b>−</b> (SAVE TYPE) until the display shows <code>SA</code>, for all programs, then <b>+</b> (SAVE).{d && <div class="row"><button id="fw-save" class="small" disabled={!s.listening} onClick={() => d.saveAllOnUnit()}>Do that on the pretend unit</button></div>}</li>
        <li>When the page says “all programs, complete”, save the file, and check that it is on your disk.<div class="row"><button id="fw-keep" class={s.arrived && !s.kept ? "main" : ""} disabled={!s.arrived} onClick={() => void f.saveDump()}>Save what arrived</button></div></li>
      </ol>
      <p id="fw-dump" role="status">{s.words}</p><Said id="fw-dump-said">{s.dumpSaid}</Said>
      {either("saved", "I have the file, and it is all programs, complete.")}
      {either("without", "I go on without a file of my programs.")}</>,
    out: () => <>
      <ol>
        <li><b>Switch off and unplug the power.</b> Touch bare metal before touching the board.</li>
        <li>Open the case. Find the socketed <b>28-pin</b> chip with a <b>DRUM</b> version label. The 32-pin one holds the sounds: leave it.</li>
        <li><b>Photograph it in its socket</b>, so you can see which way the notch faces.</li>
        <li>Lift it out evenly, a little from each end.</li>
      </ol>
      <p><b>There are two chips with a DRUM label.</b> Take out only the 28-pin one, in the middle of the board. Leave the one at the left end:</p>
      <figure><img src="./board.svg" alt="Board layout seen from the front: the 28-pin program EPROM to take out is in the middle of the board, by the CPU; the 32-pin sample EPROM to leave in is at the left end" />
        <figcaption>Red: take this one out. Blue: leave this one in. <Out to="./board.svg">The drawing alone, larger</Out></figcaption></figure>
      <figure><img src="./board.jpg" alt="Inside a Drum Station 1.3: the 28-pin program chip, labelled DRUM V1.3, at the bottom right of the photo" />
        <figcaption>The program chip up close. This is part of a 1.3 unit’s board: only the program chip is in this photo. It is shown the same way round as the diagram, front panel towards you, so the label reads upside down. The sample chip is off to the left. Yours may be labelled or laid out differently: count 14 pins a side.</figcaption></figure>
      {tick("out", practice ? "Pretend that the chip is out." : "The 28-pin chip is out, and I have a photo of how it sat.")}</>,
    image: () => <>
      <ol>
        <li>Read the old chip in your programmer as a <b>27C256</b> and save the file. Read it twice: the two must be the same, and match one of these sums. Keep this file and the chip.<Sums from={0} to={2} /></li>
        {practice ? <li><button id="fw-pretend" class={f.pretend ? "" : "main"} onClick={() => f.pretendRead()}>Read the pretend chip</button></li> : <>
          <li><label class="field">Choose the chip you will burn<select id="chip" value={f.chip ?? ""} onChange={(e) => void f.chooseChip((Number(e.currentTarget.value) || null) as ChipSize | null)}><option value="">(choose the chip)</option><option value="64">27C512, W27C512 (64 KB, the image twice)</option><option value="32">27C256, W27C256, SST27SF256 (32 KB)</option></select></label></li>
          <li>Choose your file. It stays in your browser: nothing is uploaded.<div class="row"><FilePick id="stock" main={!f.image} take={(x) => void f.choose(x)}>Choose my old chip’s file</FilePick></div></li></>}
      </ol>
      {f.said && <p id="result" class={f.said.bad ? "bad" : "good"} role={f.said.bad ? "alert" : "status"}>{f.said.text}</p>}
      {f.image && <div class="row"><button id="dl" class="main" onClick={() => f.download()}>Download {f.image.name} ({f.image.bytes.length / 1024} KB)</button></div>}</>,
    burn: () => <>
      <ol>
        <li>Put the spare chip in the programmer and choose its exact type.</li>
        <li>Blank check. If it is not blank: a W27C or SST27SF chip can be erased in the programmer; a plain 27C chip needs a UV eraser.</li>
        <li>Load the image you downloaded{f.image && <> (<code>{f.image.name}</code>)</>} and compare its sum with these. Write it, then verify. Go on only if verify passes.<Sums from={2} to={4} /></li>
      </ol>
      <p class="warn"><b>A 27C512 showing <code>00B30495</code>?</b> You have loaded the 32 KB image, which leaves half the chip blank. Load the 64 KB one.</p>
      {tick("verified", practice ? "Pretend that the new chip is written and verified." : `The new chip${f.image ? ` (a ${CHIP_NAME[(f.image.bytes.length / 1024) as ChipSize]})` : ""} is written, and verify passed.`)}
      <ol start={4}>
        <li>With the unit still unplugged, fit the new chip with the notch the same way as the old one. Check that no pin is bent under or outside the socket.</li>
        <li>Close the case before you connect power.</li>
      </ol>
      {tick("fitted", practice ? "Pretend that it is fitted." : "It is fitted, the notch as before, and the case is closed.")}</>,
    power: () => <>
      <ol>
        <li>Cables: <Cables />.</li>
        <li>Leave the Write switch on <b>Protect</b> and the volume low.</li>
        <li>Hold <b>AUDITION</b> and power on. It may show 14. Some units show no version here, so <b>no 14 is not a failure</b>.</li>
        <li>It should come up on a program number as usual. Dark or odd: power off, <b>unplug</b>, and check the chip. Still wrong: refit the old one.</li>
      </ol>
      {practice && <div class="row"><button id="fw-on" class={d && !d.stock ? "" : "main"} onClick={() => void m.demo(false)}>Switch on the pretend unit with the new chip</button>{d && !d.stock && <span class="good">✓ It is on.</span>}</div>}</>,
    check: () => <>
      <p>It only reads: the firmware version, then the whole chip, compared with the {IMAGE_VERSION} image. About 70 seconds. While it reads, the unit’s display may flicker, with one digit solid and then the other. That is normal: it is busy sending.</p>
      {link}
      <div class="row"><button id="check" class={m.linked && !f.checked ? "main" : ""} disabled={f.busy || !u} onClick={() => void f.check()}>Check the unit</button></div>
      {f.reading !== null && <><progress max={100} value={f.reading} /><p role="status" id="checking">Reading the chip: {f.reading}%</p></>}
      {f.checked && <p id="checked" class={f.checked.is === "fail" ? "bad" : "good"} role={f.checked.is === "fail" ? "alert" : "status"}>{f.checked.text}</p>}</>,
    listen: () => <>
      <p>Turn the volume down first.</p>
      <ol>
        <li>Play the drums on the <button class="link" onClick={() => go("play")}>Play</button> tab.</li>
        <li>Click the number keys, + and − on the panel there: the unit should change program.</li>
        <li>Change program and turn a knob on the unit: the panel on the page should follow.</li>
        <li>The built-in demo: press <b>MODE</b> until the UTILITY lamp lights, then <b>9</b>. 9 again stops it. It should start again after about 34 bars. It also sends a bass part on MIDI channel 1 from the OUT.</li>
      </ol>
      <p>Then try what is new: a <button class="link" onClick={() => go("code")}>606 style kit, or speech</button>. Keep your old chip and its file: they are the way back.</p></>,
    refit: () => <>
      <p>It is your own original chip, refitted. Putting the new chip in has been done on our unit. Putting the old one back afterwards has not. <Tag of="back" /></p>
      <ol>
        <li>To keep changes you made since, save the unit’s dump on the <button class="link" onClick={() => go("programs")}>Programs</button> tab first. A dump of all programs can be put back only while 1.4 is fitted.</li>
        <li><b>Switch off and unplug.</b> Touch bare metal before touching the board. Open the case.</li>
        <li>Lift the new chip out evenly, and fit the old one with the notch the same way. Check every pin.</li>
        <li>Close the case, then power on.</li>
      </ol>
      {tick("refitted", practice ? "Pretend that the old chip is back." : "The old chip is back in, and the case is closed.")}</>,
    after: () => <>
      {practice && <div class="row"><button id="fw-stock" class={d?.stock ? "" : "main"} onClick={() => void m.demo(true)}>Switch on the pretend unit with its old chip</button></div>}
      <p id="fw-back">The unit should be exactly as before. The new firmware writes nothing to the unit’s memory on its own, so your programs stay. This page gets no answer from it any more: it can still play notes, change programs and take a dump.</p></>,
  }[w.at] ?? (() => null);
  return (
    <>
      <h1>Firmware</h1>
      <div class="row" role="group" aria-label="Which unit">
        <button id="fw-mine" aria-pressed={!practice} disabled={f.busy} onClick={() => f.begin(way, false)}>My Drum Station</button>
        <button id="fw-demo" aria-pressed={practice} disabled={f.busy} onClick={() => f.begin(way, true)}>Practise on a pretend one</button>
      </div>
      <Steps steps={w.steps.map((x) => ({ id: x.id, name: NAMES[x.id]!, note: x.id === "choose" ? { on: "put 1.4 in", check: "check it", back: "go back" }[way] : "done" }))} at={w.at} busy={f.busy} missing={w.missing(w.at)[0] ?? ""} go={(id) => f.go(id)} next={() => f.next()}>
        {step()}
      </Steps>
      <h2>Something is wrong?</h2>
      <table id="troubles"><thead><tr><th>What you see</th><th>Try</th></tr></thead><tbody>
        <tr><td>Dark, garbled or stuck display</td><td>Switch off and unplug. Check the notch’s direction, every pin, and the chip type. Still wrong: refit the old chip.</td></tr>
        <tr><td>Odd sounds after loading sound data or a program, or drums that have gone silent</td><td>Switch off and on: loaded sounds are gone at power-off. (The 606 kit has no cowbell, maracas or claves.)</td></tr>
        <tr><td>“The unit did not answer”</td><td>Both MIDI cables, the right way round; the right ports; no other program using them.</td></tr>
        <tr><td>“Differs from the tested image”</td><td>Check again. If it still differs: unplug, refit the old chip, and burn the new one again.</td></tr>
        <tr><td>“Not this page’s image”</td><td>The chip holds another build of 1.4. It still works. To move to this one, make and burn this page’s image.</td></tr>
        <tr><td>The unit’s AUDITION key does nothing</td><td>The key may be faulty. With 1.4p2 the AUDITION key on this page works without it.</td></tr>
        <tr><td>You want the original back</td><td>Unplug, lift the new chip, fit the old one with the notch the same way, power on. <button class="link" onClick={() => f.begin("back")}>The steps</button></td></tr>
      </tbody></table>
      <p>Something else? <BugReport about={() => reportOf(m)} />, with what the page said and what the unit shows.</p>
    </>
  );
}
