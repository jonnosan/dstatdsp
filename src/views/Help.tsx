import { ClaimTable } from "jtx-panel-kit/app/Untested";
import { BugReport } from "jtx-panel-kit/view/Links";
import { CLAIMS } from "../claims.js";
import type { Model } from "../model.js";
import { DSP, Out, pageNow, reportOf, SOURCES } from "./bits.js";

export function Help({ m, go }: { m: Model; go(tab: string): void }) {
  const To = ({ tab, children }: { tab: string; children: string }) => <button class="link" onClick={() => go(tab)}>{children}</button>;
  return (
    <div class="help">
      <h1>Help</h1>
      <h2>Start</h2>
      <ul>
        <li><b>No unit?</b> Start the demo unit. Everything can be tried except checking a real chip. Its sounds are rough imitations, and it does not run sound chip programs of your own.</li>
        <li><b>With your unit:</b> Chrome or Edge on a computer (Firefox untested; Safari, iPhone and iPad have no MIDI, so there only the demo unit works). Your interface’s OUT goes to the unit’s IN, and the unit’s OUT to the interface’s IN. Press “Connect…”, allow MIDI, and choose both ports. Next time the page uses the same two if they are there.</li>
        <li><b>First three things:</b> play a drum. Change the program. Turn a knob on the unit and watch the panel.</li>
      </ul>
      <h2>Controls</h2>
      <ul>
        <li>Drag a knob up or down, by mouse or touch. With the keyboard: Tab to it, then the arrow keys, Page Up and Page Down.</li>
        <li>Click a switch to move it on. Enter presses a key or a switch. A dimmed control says why when you touch it.</li>
        <li>On a narrow screen the panel slides sideways in its own box.</li>
        <li>The keys Z X C V B N M and comma of your computer play drums.</li>
        <li>Audition plays the drum whose knob you turned last, here or on the unit.</li>
        <li>With 1.4p2 the panel’s keys press the unit’s keys. Shift-click AUDITION to hold it down, then press 0 for the auto trigger; shift-click again to let go. The page also lets go when you leave the window, and before it loads or sends something long.</li>
        <li>The Write switch here can set Enable. It never overrides the unit’s own switch to Protect.</li>
      </ul>
      <h2>What differs from the original firmware</h2>
      <p>Notes, controllers, pitch bend and knob turns also reach the sound chip, for a sound chip program of your own to play. 1.4p2 adds a way for the page to read and write the unit’s memory, press its keys and load sound data, over SysEx that an original unit ignores. The demo song is shorter. Everything else is the same.</p>
      <h2>Firmware</h2>
      <p><button onClick={() => go("firmware")}>Install, check, go back</button></p>
      <p>The build in your unit is shown at the top of the page. This page: {pageNow}.</p>
      <h2>Limits</h2>
      <ul>
        <li>Levels have no CC: the page can set them, a sequencer can’t.</li>
        <li>The page can’t read the unit’s volume. It starts low, at 40 of 127, when you first move it here.</li>
        <li>The unit’s own Write switch wins: the page can turn Write on, but can’t protect a unit set to Enable.</li>
        <li>Knobs on the unit send their movements. The page also reads the unit again every second or two, so a change can take a moment.</li>
        <li>Loaded sound data and sound chip programs, the 606 kit and speech included, are lost at power-off: the unit has no room to store them. The unit can’t say which one runs, so the page shows what it loaded last.</li>
      </ul>
      <h2>What was tried on a real Drum Station</h2>
      <p>On one unit only, with 1.3 and then firmware 1.4p2. The parts marked <span class="untested">untested</span> on the page are the ones with a “no” here. A “yes” from the page before this one stands only where this page sends the same messages in the same order. Tests compare the two.</p>
      <ClaimTable claims={CLAIMS} />
      <h2>Nothing happens?</h2>
      <ul>
        <li><b>No sound:</b> the unit’s volume and level knobs; the audio cables; does the line at the top say connected?</li>
        <li><b>Not connected, or no answer:</b> original firmware, cables both ways, the right ports, another program holding the port.</li>
        <li><b>One side only:</b> the drum is probably panned: set Pan to centre.</li>
        <li><b>Drums where you expected something else, or none:</b> load the 606 kit or speech again, or switch the unit off and on.</li>
        <li><b>Trouble with the chip:</b> the table at the end of the <To tab="firmware">Firmware</To> tab.</li>
        <li><b>Still stuck?</b> <BugReport about={() => reportOf(m)} /> on GitHub (it needs a free account there). The form opens with this page’s version, the firmware and your browser filled in; please add the <To tab="log">MIDI log</To>.</li>
      </ul>
      <h2>More</h2>
      <ul>
        <li>Writing your own sound chip program: the <Out to={DSP}>guide and SH-101 demo</Out></li>
        <li><Out to={SOURCES.firmware}>The source code of the firmware</Out>, and <Out to={SOURCES.page}>of this page, with the install guide and manual</Out></li>
        <li><Out to={SOURCES.notes}>Technical notes on the Drum Station, on the Jamtronix wiki</Out></li>
        <li>The maker’s manual is on Novation’s downloads site.</li>
      </ul>
      <h2>Credits</h2>
      <p>Made by Jonno Downes.</p>
      <ul>
        <li>Worked out with <Out to="https://github.com/amorgan101010/drumstation-emulator">drumstation-emulator</Out> by Aileen Morgan (GPL-3.0-or-later), the <Out to="https://github.com/mamedev/mame">MAME</Out> Drum Station driver and CPU cores (BSD-3-Clause and GPL-2.0-or-later), and <Out to="https://github.com/cryan209/modem-dsp-emu">modem-dsp-emu</Out>. The page uses none of their code.</li>
        <li>The speech mode looks words up in the <Out to="https://github.com/cmusphinx/cmudict">CMU Pronouncing Dictionary</Out>, copyright © 1993–2015 Carnegie Mellon University (BSD-2-Clause, <Out to="https://github.com/cmusphinx/cmudict/blob/master/LICENSE">licence</Out>: provided “as is”, without warranty of any kind).</li>
        <li><Out to="https://preactjs.com">Preact</Out> (MIT licence) and <Out to="https://github.com/jonnosan/jtx-panel-kit">jtx-panel-kit</Out> (MIT licence) draw the page.</li>
      </ul>
      <p>This page and its patch are MIT licensed. No Novation firmware image is included. Not made or endorsed by Novation. Drum Station is Novation’s name; TR-606, TR-808, TR-909 and SH-101 are Roland’s.</p>
      <h2>Privacy</h2>
      <p>The page sends nothing anywhere. Files you choose stay in your browser. After you close it, this browser keeps only the names of the two MIDI ports you used last (and, if you used the page before this one, its own note of them); clearing the site’s data removes that. While this tab is open it also keeps which firmware step you are at. “Report a bug” opens a form on GitHub with the page’s version, the firmware and the browser filled in; nothing is sent until you submit it there.</p>
    </div>
  );
}
