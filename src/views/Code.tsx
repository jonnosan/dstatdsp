/** New sound data and new programs for the sound chip. All of it is gone when the unit is switched off. */
import { useEffect, useRef } from "preact/hooks";
import { VOICE } from "../device/loaded.js";
import type { Shape } from "../device/map.js";
import { type Model, NEEDS, useModel } from "../model.js";
import type { SoundCode } from "../soundcode.js";
import { EXAMPLES, FIRST_NOTE, PHONES } from "../speech.js";
import { DSP, FilePick, Out, Said, Tag } from "./bits.js";

const SHAPES: readonly (readonly [Shape, string])[] = [["sine", "Sine"], ["drive", "Drive"], ["triangle", "Triangle"]];
const HITS: readonly (readonly [string, string])[] = [["BD", "Bass drum"], ["SD", "Snare"], ["Low", "Low tom"], ["Mid", "Mid tom"], ["High", "High tom"], ["Rim", "Rim shot"], ["Clap", "Clap"], ["Closed", "Closed hat"], ["Open", "Open hat"], ["Crash", "Cymbal"]];
const SLIDERS: readonly (readonly [number, string, number, number])[] = [[VOICE.pitch, "Pitch", 0, 96], [VOICE.speed, "Speed of P, T, K and the like", 16, 127], [VOICE.size, "Voice size", 0, 127], [VOICE.intonation, "Intonation (left: robot)", 0, 127]];
const START: Record<number, number> = { [VOICE.pitch]: 32, [VOICE.speed]: 64, [VOICE.size]: 64, [VOICE.intonation]: 64 };

function Scope({ words }: { words: readonly number[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current, g = c?.getContext("2d");
    if (!c || !g) return;
    g.clearRect(0, 0, 512, 120);
    g.strokeStyle = getComputedStyle(c).color;
    g.lineWidth = 2;
    g.beginPath();
    words.forEach((v, i) => g[i ? "lineTo" : "moveTo"](i * 2, 60 - ((v << 16) >> 16) / 32768 * 55));
    g.stroke();
  }, [words]);
  return <canvas ref={ref} width={512} height={120} role="img" aria-label="The wave, one cycle" />;
}

export function Code({ m, c }: { m: Model; c: SoundCode }) {
  useModel(m);
  const u = m.unit, busy = !!u?.locked, back = (part: "606" | "speech" | "file", id: string) => <button id={id} disabled={busy} onClick={() => void c.stock(part)}>Back to the stock sounds</button>;
  const setVoice = (cc: number, v: number) => (u ? u.loaded.setVoice(cc, v) : c.say("speech", NEEDS));
  return (
    <>
      <h1>Sound code</h1>
      <p>Load new sounds into the sound chip. Nothing is changed in the unit’s memory chips: <b>it all lasts until you switch the unit off</b>. New waves need firmware 1.4. Programs (the 606 kit, speech, your own) need 1.4p1 or later.</p>
      <section class="card"><h2>606 kit: a program of our own <Tag of="kit606" /></h2>
        <p>A whole kit in the style of a 606: bass drum, snare, three toms, rim shot, clap, closed and open hi-hat and cymbal, synthesised in the sound chip from our own recipe. No samples. While it runs, each drum’s notes play the 606 (the ride plays the cymbal, the congas play the toms) and <b>cowbell, maracas and claves are silent</b>.</p>
        <div class="row"><button class="main" id="load606" disabled={busy} onClick={() => void c.load606()}>Load the 606 kit</button>{back("606", "stock606")}<button id="save606" onClick={() => c.save606()}>Save as .syx</button></div>
        <Said id="said606">{c.said[606]}</Said>
        <div class="row" id="hits">{HITS.map(([drum, name]) => <button key={drum} class="small" data-hit={drum} onClick={() => (u ? m.hit(drum, 909) : c.say("606", NEEDS))}>{name}</button>)}</div>
        <details><summary>What the knobs do</summary><p>Each voice’s <b>Tune</b> and <b>Decay</b>, and the snare’s <b>Snappy</b>, work from the unit or from the Play tab (on the 808 cymbal, Tone and Decay). Tone, Attack, Dist and Front cut do nothing. With a knob in the middle you hear the kit as made: loading it moves those knobs to the middle, and going back puts them where they were. The hats and cymbal share one metal tone, so the last of them you hit sets its Tune. Velocity, level, pan and the separate outputs work as before.</p></details>
      </section>
      <section class="card"><h2>Speech: the unit talks <Tag of="speech" /></h2>
        <p>Our own speech synthesiser for the sound chip, in the manner of an old talking toy: one English sound per note. While it runs, <b>the drums are replaced by speech</b>.</p>
        <label class="field">Type something<input type="text" id="text" value={c.text} onInput={(e) => (c.text = e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") void c.sayText(); }} /></label>
        <div class="row"><button class="main" id="speak" disabled={busy} onClick={() => void c.sayText()}>Say it</button><button id="hush" onClick={() => c.stop()}>Stop talking</button></div>
        <Said id="saidspeech">{c.said.speech}</Said>
        <label class="field"><span>The sounds it will play (you can change them; <code>!</code> marks a stressed one)</span><input type="text" id="phones" value={c.phonemes} onInput={(e) => (c.phonemes = e.currentTarget.value)} /></label>
        <div class="row"><button id="speakphones" disabled={busy} onClick={() => void c.sayPhonemes()}>Say these sounds</button></div>
        <h3>The voice <Tag of="voice" /></h3>
        <div class="sliders">{SLIDERS.map(([cc, name, min, max]) => <label key={cc}>{name}<input type="range" data-voice={cc} min={min} max={max} value={u?.loaded.voice.get(cc) ?? START[cc]} disabled={!u} onInput={(e) => setVoice(cc, Number(e.currentTarget.value))} /></label>)}</div>
        <div class="row"><button id="loadspeech" disabled={busy} onClick={() => void c.loadSpeech()}>Load speech</button>{back("speech", "stopspeech")}<button id="savespeech" onClick={() => c.saveSpeech()}>Save as .syx</button></div>
        <details id="notes"><summary>Which note makes which sound</summary>
          <p>Play them yourself from a keyboard or sequencer on the unit’s channel. Hold a note for as long as the sound should last; P, B, T, D, K, G, CH and JH time themselves. Velocity is stress. Controllers: 1 intonation, 12 volume, 14 pitch, 15 speed, 16 voice size, 123 all off; pitch bend works too.</p>
          <table id="notemap"><thead><tr><th>Note</th><th>Sound</th><th>As in</th></tr></thead><tbody>{PHONES.map((p, i) => <tr key={p}><td>{FIRST_NOTE + i}</td><td>{p}</td><td>{EXAMPLES[i]}</td></tr>)}</tbody></table>
        </details>
      </section>
      <section class="card"><h2>New bass drum waves <Tag of="waves" /></h2>
        <p>The 909 bass drum (note 36, or 24 in programs that put the 808 first) is made from one wave. Send another, then play it.</p>
        <div class="row" role="group" aria-label="The wave">{SHAPES.map(([id, name]) => <button key={id} data-shape={id} aria-pressed={c.shape === id} onClick={() => c.set(id)}>{name}</button>)}</div>
        <div class="sliders"><label>Drive amount: {c.drive}<input type="range" id="drive" min={1} max={12} step={0.5} value={c.drive} disabled={c.shape !== "drive"} onInput={(e) => c.set("drive", Number(e.currentTarget.value))} /></label></div>
        <Scope words={c.wave} />
        <div class="row"><button class="main" id="send" disabled={busy} onClick={() => void c.sendWave()}>Send to the unit</button><button id="hit" onClick={() => (u ? m.hit("BD", 909) : c.say("wave", NEEDS))}>Play the bass drum</button><button id="export" onClick={() => c.saveWave()}>Save as .syx</button></div>
        <Said id="wsaid">{c.said.wave}</Said>
        <p class="mute">“Sine” is close to the original. For the exact original, switch the unit off and on.</p>
      </section>
      <section class="card"><h2>Send a .syx file of sound data or a program <Tag of="file" /></h2>
        <div class="row"><FilePick id="code" accept=".syx" off={busy} take={(f) => void c.choose(f)}>Choose a file</FilePick><button id="codesend" class={c.file ? "main" : ""} disabled={busy || !c.file} onClick={() => void c.sendFile()}>Send it</button>{back("file", "stockfile")}</div>
        <Said id="codesaid">{c.said.file}</Said>
        <p>To hear one, download the <a href="./dsp/sh101.syx" download="sh101.syx">SH-101 style synth</a> and choose it here. To write your own program, see the <Out to={DSP}>guide and assembler</Out>.</p>
        <p class="mute">Accepted: files that write the sound chip’s data memory, or load a program of your own the way the 606 kit does (program memory 1000 up, data 2000 up). A file from somewhere else can hang the unit until you switch it off and on. A .syx librarian can also send these files: leave at least 0.1 s between messages. It can’t check what arrived: if a program misbehaves after that, switch the unit off and on.</p>
      </section>
    </>
  );
}
