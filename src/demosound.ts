/** What the demo unit sounds like: rough imitations made in the browser, nothing of the maker's. The audio starts with the first note, which a
 *  click asked for, as browsers want it. */
import { getControl, isFixedNote, KIT, type Kit, LEVELS, noteFor, WAVE_AT } from "./device/map.js";
import { FIRST_NOTE, PHONES, STOPS } from "./speech.js";
import { VOICE } from "./device/loaded.js";

/** What it needs of the unit. */
interface Sounding { readonly buffer: Uint8Array; readonly gm909: boolean; readonly dsp: Uint16Array; readonly kind: "606" | "speech" | "other" | null }
interface Held { note: number; stop(at: number): void }

// The voice: a buzz through three formants, and hiss. Hz.
const FORMANTS: Record<string, readonly [number, number, number]> = {
  IY: [270, 2290, 3010], IH: [390, 1990, 2550], EH: [530, 1840, 2480], AE: [660, 1720, 2410], AX: [500, 1500, 2500], AH: [640, 1190, 2390], AA: [730, 1090, 2440], OH: [590, 880, 2540],
  AO: [570, 840, 2410], UH: [440, 1020, 2240], UW: [300, 870, 2240], ER: [490, 1350, 1690], M: [250, 1100, 2200], N: [250, 1600, 2600], NG: [250, 2100, 2700], L: [360, 1100, 2800], R: [320, 1060, 1400], W: [290, 610, 2150], Y: [260, 2200, 3000],
  B: [400, 900, 2300], D: [400, 1700, 2600], G: [400, 2100, 2600], V: [280, 1500, 2500], DH: [280, 1500, 2500], Z: [280, 1500, 2500], ZH: [280, 1500, 2500], JH: [300, 1800, 2600],
};
const GLIDES: Record<string, string> = { EY: "EH IY", AY: "AA IH", OY: "AO IH", AW: "AA UH", OW: "AX UW", IA: "IH AX", EA: "EH AX", UA: "UH AX" };
const HISSES: Record<string, number> = { F: 4500, V: 4500, TH: 6000, DH: 6000, S: 6500, Z: 6500, SH: 2700, ZH: 2700, CH: 2700, JH: 2700, P: 900, T: 4500, K: 1900, B: 900, D: 4500, G: 1900, HH: 1500 };

export class DemoSound {
  private audio: AudioContext | null = null;
  private speaking: Held | null = null;
  private plain: Held | null = null;
  private readonly voice: Record<number, number> = { [VOICE.pitch]: 32, [VOICE.size]: 64 };
  constructor(private readonly unit: Sounding) {}

  /** A tone that goes on until it is let go of. */
  get sounding() { return !!(this.speaking || this.plain); }
  controller(n: number, v: number) {
    this.voice[n] = v;
    if (n === 123) this.release();
  }
  close() {
    this.release();
    const a = this.audio;
    this.audio = null;
    if (a) setTimeout(() => void a.close().catch(() => undefined), 150);
  }
  release(note?: number) {
    const now = this.audio?.currentTime ?? 0;
    if (this.speaking && (note === undefined || this.speaking.note === note)) { this.speaking.stop(now); this.speaking = null; }
    if (this.plain && (note === undefined || this.plain.note === note)) { this.plain.stop(now); this.plain = null; }
  }

  play(note: number, velocity: number) {
    if (typeof AudioContext === "undefined") return;
    const audio = (this.audio ??= new AudioContext()), { unit } = this, { buffer: buf, kind } = unit, now = audio.currentTime;
    const kit: Kit = isFixedNote(note) || note >= 36 !== unit.gm909 ? 808 : 909, place = Object.entries(LEVELS[kit]).find(([d]) => noteFor(d, kit, unit.gm909) === note)?.[1];
    // in its place, bit 7 says that velocity counts
    const level = place !== undefined && kind !== "speech" ? (buf[place] ?? 0) : 0xe4, v = ((level & 0x80 ? velocity / 127 : 1) * (level & 0x7f)) / 100;
    const get = (card: number, drum: string, control: string) => { const cc = KIT[kit][card]?.[1][drum]?.[control]; return cc === undefined ? 64 : getControl(buf, cc); };
    const out = (pan: number) => { const g = audio.createGain(), p = audio.createStereoPanner(); p.pan.value = (pan - 64) / 64; g.connect(p).connect(audio.destination); return g; };
    const decay = (g: GainNode, loud: number, t: number) => { g.gain.setValueAtTime(loud * v, now); g.gain.exponentialRampToValueAtTime(0.001, now + t); };
    const noise = (freq: number, type: BiquadFilterType, loud: number, t: number, pan = 64) => {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = out(pan);
      s.buffer = this.hiss(audio, t); f.type = type; f.frequency.value = freq; s.connect(f).connect(g); decay(g, loud, t); s.start(now);
    };
    const tone = (freq: number, loud: number, t: number, pan = 64, table?: Uint16Array) => {
      let s: OscillatorNode | AudioBufferSourceNode;
      if (table) {
        const b = audio.createBuffer(1, table.length, audio.sampleRate), d = b.getChannelData(0), base = audio.sampleRate / table.length;
        table.forEach((w, i) => (d[i] = ((w << 16) >> 16) / 32768));
        s = audio.createBufferSource(); s.buffer = b; s.loop = true;
        s.playbackRate.setValueAtTime((freq * 3) / base, now); s.playbackRate.exponentialRampToValueAtTime(freq / base, now + 0.06);
      } else { s = audio.createOscillator(); s.frequency.setValueAtTime(freq * 1.5, now); s.frequency.exponentialRampToValueAtTime(freq, now + 0.05); }
      const g = out(pan); s.connect(g); decay(g, loud, t); s.start(now); s.stop(now + t);
    };
    if (kind === "speech") return this.speak(audio, note, v);
    if (kind === "other") { // it can't run a program: a plain tone for each note
      this.release();
      const o = audio.createOscillator(), g = out(64);
      o.frequency.value = 440 * 2 ** ((note - 69) / 12); g.gain.value = 0.15 * v; o.connect(g); o.start(now);
      this.plain = { note, stop: (t) => { g.gain.setTargetAtTime(0, t, 0.01); o.stop(t + 0.1); } };
      return;
    }
    const is = (...n: number[]) => n.includes(note);
    if (kind === "606") {
      if (is(36, 24)) tone(55, 0.8, 0.25);
      else if (is(41, 28, 64)) tone(132, 0.5, 0.2);
      else if (is(45, 29, 63)) tone(163, 0.5, 0.18);
      else if (is(48, 31, 62)) tone(196, 0.5, 0.17);
      else if (is(37, 25)) tone(500, 0.4, 0.02);
      else if (is(39, 27)) noise(1800, "bandpass", 0.7, 0.2);
      else if (is(49, 32, 51)) noise(7000, "highpass", 0.2, 0.8);
      else if (is(38, 26)) { tone(200, 0.35, 0.1); noise(1800, "highpass", 0.3, 0.12); }
      else if (is(42, 30)) noise(7000, "highpass", 0.25, 0.07);
      else if (is(46, 34)) noise(7000, "highpass", 0.2, 0.5);
      return;
    }
    if (is(36, 24)) // the 909's bass drum is the one that uses the wave in the sound chip
      tone(35 + get(0, "BD", "Tune") / 3, 0.8, 0.15 + get(0, "BD", "Decay") / 127, get(0, "BD", "Pan"), kit === 909 ? unit.dsp.slice(WAVE_AT, WAVE_AT + 256) : undefined);
    else if (is(38, 40, 26)) { const pan = get(1, "SD", "Pan"); tone(160 + get(1, "SD", "Tune"), 0.35, 0.15, pan); noise(1800, "highpass", 0.2 + get(1, "SD", "Snappy") / 400, 0.22, pan); }
    else if (is(42, 30)) noise(8000, "highpass", 0.25, 0.05);
    else if (is(46, 34)) noise(7000, "highpass", 0.2, 0.4);
    else if (is(49, 32, 51)) noise(5000, "highpass", 0.2, 1.2);
    else if (is(39, 27)) noise(1200, "bandpass", 0.7, 0.25);
    else if (is(37, 25)) tone(500, 0.4, 0.03);
    else tone(90 + (note % 12) * 12, 0.5, 0.3);
  }
  private hiss(audio: AudioContext, seconds: number) {
    const b = audio.createBuffer(1, Math.ceil(audio.sampleRate * seconds), audio.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  private speak(audio: AudioContext, note: number, level: number) {
    this.release();
    const name = PHONES[note - FIRST_NOTE], now = audio.currentTime, bus = audio.createGain(), ends: AudioScheduledSourceNode[] = [];
    if (!name || name === "PA") return;
    bus.connect(audio.destination); bus.gain.setValueAtTime(0, now); bus.gain.linearRampToValueAtTime(level, now + 0.015);
    const [from, to] = (GLIDES[name] ?? name).split(" "), size = 2 ** (((this.voice[VOICE.size] ?? 64) - 64) / 128), f0 = FORMANTS[from ?? ""], f1 = FORMANTS[to ?? ""], hz = HISSES[name];
    if (f0) {
      const o = audio.createOscillator();
      o.type = "sawtooth"; o.frequency.value = 110 * 2 ** (((this.voice[VOICE.pitch] ?? 32) - 32) / 32);
      f0.forEach((h, i) => {
        const f = audio.createBiquadFilter(), g = audio.createGain(), wide = [70, 100, 160][i] as number;
        f.type = "bandpass"; f.Q.value = h / wide; g.gain.value = ((([0.25, 0.15, 0.08][i] as number) * h) / 70); // a sawtooth falls off as 1/frequency
        f.frequency.setValueAtTime(h * size, now);
        if (f1) f.frequency.linearRampToValueAtTime((f1[i] as number) * size, now + 0.14);
        o.connect(f).connect(g).connect(bus);
      });
      o.start(now); ends.push(o);
    }
    if (hz) {
      const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
      s.buffer = this.hiss(audio, 0.5); s.loop = true; f.type = "bandpass"; f.frequency.value = hz; f.Q.value = 1.5;
      g.gain.setValueAtTime(STOPS.includes(name) ? 0 : 0.25, now);
      if (STOPS.includes(name)) { g.gain.setValueAtTime(0.4, now + 0.05); g.gain.setTargetAtTime(0, now + 0.06, name === "CH" || name === "JH" ? 0.04 : 0.012); }
      s.connect(f).connect(g).connect(bus); s.start(now); ends.push(s);
    }
    this.speaking = { note, stop: (t) => { bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(0, t, 0.012); for (const e of ends) e.stop(t + 0.1); } };
  }
}
