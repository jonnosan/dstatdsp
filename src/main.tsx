import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { Notice, Shell } from "jtx-panel-kit/app/Shell";
import { Start } from "jtx-panel-kit/app/Start";
import { Strip } from "jtx-panel-kit/app/Strip";
import { noMidi } from "jtx-panel-kit/core/link";
import { LogView } from "jtx-panel-kit/view/LogView";
import { IMAGE_VERSION } from "./firmware.js";
import { Installing } from "./installing.js";
import { HINT, Model, useModel } from "./model.js";
import { SoundCode } from "./soundcode.js";
import { Storing } from "./storing.js";
import { firmwareNow, NoUnit, pageNow, reportOf, SOURCES } from "./views/bits.js";
import { Code } from "./views/Code.js";
import { Firmware } from "./views/Firmware.js";
import { Front } from "./views/Front.js";
import { Help } from "./views/Help.js";
import { DemoHands, PAD_KEYS, PADS, Play } from "./views/Play.js";
import { Programs } from "./views/Programs.js";
import { Question } from "./views/Question.js";
import { Trouble } from "./views/Trouble.js";

const TABS = [["start", "Start"], ["play", "Play"], ["programs", "Programs"], ["code", "Sound code"], ["firmware", "Firmware"], ["log", "MIDI log"], ["help", "Help"]].map(([id, name]) => ({ id: id!, name: name! }));
/** The tabs' addresses on the page before this one. Before the shell looks, at the start and when an address is typed. */
const OLD: Record<string, string> = { "#sounds": "#play", "#sound code": "#code", "#midi log": "#log" };
const oldAddress = () => {
  const to = OLD[location.hash.toLowerCase().replace(/%20/g, " ")];
  if (to) history.replaceState(null, "", to);
};
oldAddress();
addEventListener("popstate", oldAddress);

const m = new Model(), storing = new Storing(m), code = new SoundCode(m), installing = new Installing(m, storing);

// everything that holds something on the unit lets go when nobody can be seen to let go of it
addEventListener("pagehide", () => m.stop());
addEventListener("blur", () => m.blur());
document.addEventListener("visibilitychange", () => { if (document.hidden) m.blur(); });
addEventListener("keydown", (e) => {
  const i = PAD_KEYS.indexOf(e.key.toLowerCase()), at = e.target as Element | null, drum = PADS[i]?.[1];
  if (!drum || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !m.unit || m.asking.now || /^(INPUT|SELECT|TEXTAREA)$/.test(at?.tagName ?? "")) return;
  m.hit(drum);
});
// a hidden tab says in its title that a transfer still runs
const TITLE = document.title, title = () => { document.title = m.link.holds && document.hidden ? "Transfer running: keep this tab open" : TITLE; };
m.on(title);
document.addEventListener("visibilitychange", title);

function Readout() {
  useModel(m);
  return <p id="readout" role="status">{m.readout}</p>;
}
function App() {
  useModel(m);
  const [tab, setTab] = useState("start");
  useEffect(() => scrollTo(0, 0), [tab]);
  const go = (t: string) => setTab(t), firmware = () => go("firmware");
  const demo = () => { if (m.demo()) go("play"); }, mine = () => void m.connect().then((ok) => ok && go("play"));
  const { link } = m, on = m.mode !== "none", cant = noMidi();
  const inUse = <button class="main" id="in-use" onClick={() => go("play")}>In use now: show it</button>;
  const trouble = (link.elsewhere || m.silent) && <Trouble m={m} firmware={firmware} />;
  return (
    <>
      <Shell name="Drum Station 1.4" lamp={m.linked ? "on" : on ? "wait" : "off"} busy={link.elsewhere ? null : m.unit?.session.status.busy ?? null}
        status={m.strange ? `${m.status} · firmware this page does not know` : m.status}
        actions={on ? <button id="disconnect" onClick={() => void m.disconnect().then((ok) => ok && go("start"))}>Disconnect</button> : <><button id="hdr-demo" onClick={demo}>Demo unit</button><button id="hdr-mine" onClick={mine}>Connect…</button></>}
        tabs={TABS} tab={tab} go={go}
        notices={<>
          {link.message && <Notice id="message">{link.message}</Notice>}
          {m.unit?.keys.stuck && <Notice alert id="stuck">The unit has not confirmed that it let go: a key may be held, and Write may be on Enable. The page is still trying. Switching the unit off and on also clears it.</Notice>}
          {on && !["start", "play", "firmware"].includes(tab) && trouble && <Notice id="trouble-away">{m.status}. <button class="small" onClick={() => go("play")}>What to do</button></Notice>}
        </>}
        panel={!on || tab === "start" ? null : tab === "play" ? <><Front m={m} /><p class="slide-hint mute">Slide the panel sideways to see all of it.</p><Readout /></>
          : m.unit ? <Strip words={m.program} more={m.readout === HINT ? "" : m.readout} show={() => go("play")}><Front m={m} /></Strip> : null}
        about={() => reportOf(m)} sources={SOURCES} small={<>{pageNow}. An independent project, not made or endorsed by Novation. Drum Station is Novation’s name; TR-606, TR-808, TR-909 and SH-101 are Roland’s.</>}>
        {tab === "start" ? <><Start name={<>Drum Station <span class="accent">1.4</span></>} lead="New firmware and a web panel for the Novation Drum Station."
            text={<>Firmware {IMAGE_VERSION} lets this page show and work the unit’s front panel, edit its sounds, and load new ones over MIDI: a 606 style kit, speech that says what you type, or a program you write yourself. The stock drums stay as they are. <b>It is unofficial, not made by Novation.</b></>} cant={cant}
            demo={{ id: "demo", title: "Demo unit", text: "No hardware needed. A made-up Drum Station in your browser, with rough imitations of its sounds.", children: m.mode === "demo" ? inUse : <button class={on ? "" : "main"} id="demo" onClick={demo}>{on ? "Start the demo unit instead" : "Start the demo unit"}</button> }}
            cards={[{ id: "mine", title: "My unit has firmware 1.4", text: "Chrome or Edge, and a MIDI interface with both cables.", children: m.mode === "unit" ? inUse : <button class="main" id="mine" disabled={!!cant} onClick={mine}>{on ? "Connect it instead of the demo" : "Connect my Drum Station"}</button> },
              { id: "stock", title: "My unit still has its original firmware", text: "For OS 1.2 or 1.3. You open the case and replace one socketed chip, at your own risk. Every step, and how to go back.", children: <button id="stock-start" onClick={firmware}>Show me</button> }]} />
              {!on && <div class="picture" inert aria-hidden="true"><Front m={m} /></div>}</>
          : tab === "firmware" ? <Firmware m={m} f={installing} s={storing} go={go} connect={() => void m.connect()} />
          : tab === "log" ? <LogView log={m.log} what="the panel and the sound" about={() => `${pageNow}; ${firmwareNow(m)}`} report={() => reportOf(m)} />
          : tab === "help" ? <Help m={m} go={go} />
          : tab === "programs" ? <><NoUnit m={m} demo={() => void m.demo()} mine={() => void m.connect()} /><Programs m={m} s={storing} /></>
          : tab === "code" ? <><NoUnit m={m} demo={() => void m.demo()} mine={() => void m.connect()} /><Code m={m} c={code} /></>
          : !on ? <><h1>Play</h1><NoUnit m={m} demo={demo} mine={mine} /></>
          : link.elsewhere ? trouble
          : m.strange ? <section id="strange" class="card"><h1>Firmware this page does not know</h1><p>The unit answers, but not as firmware 1.4. The page won’t guess what it can do, and reads nothing from it. Load the page again to get the newest one.</p></section>
          : <>{trouble}<DemoHands m={m} save={() => { storing.listen(); m.demoUnit?.saveOnUnit(); go("programs"); }} /><Play m={m} code={code} /></>}
      </Shell>
      {m.asking.now && <Question asking={m.asking} now={m.asking.now} />}
    </>
  );
}
render(<App />, document.getElementById("app") as HTMLElement);
