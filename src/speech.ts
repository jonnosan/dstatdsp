/** Text to phonemes to notes for the voice (dsp/speech.asm). Words come from the CMU Pronouncing Dictionary, packed into dict.txt.gz; a word
 *  it lacks is guessed by the few spelling rules below. */

export const PHONES = "PA IY IH EH AE AX AH AA OH AO UH UW ER EY AY OY AW OW IA EA UA P B T D K G CH JH F V TH DH S Z SH ZH HH M N NG L R W Y".split(" ");
/** A word for each, in the same order. */
export const EXAMPLES = ["(pause)", "see", "sit", "bed", "cat", "about", "cup", "father", "hot (British)", "law", "book", "too", "bird", "day", "my", "boy", "now", "go",
  "ear (British)", "air (British)", "tour (British)", "pin", "bin", "tin", "din", "kin", "go", "chin", "gin", "fin", "vat", "thin", "this", "sip", "zip", "ship", "measure", "hat",
  "man", "no", "sing", "let", "red", "wet", "yes"];
/** The note of the first phoneme; the others follow. */
export const FIRST_NOTE = 36;
export const STOPS = ["P", "B", "T", "D", "K", "G", "CH", "JH"];
const LONG = ["IY", "AA", "AO", "UW", "ER", "EY", "AY", "OY", "AW", "OW", "IA", "EA", "UA"], VOWELS = ["IH", "EH", "AE", "AX", "AH", "OH", "UH"];
const phoneMs = (p: string) => (STOPS.includes(p) ? 130 : LONG.includes(p) ? 200 : VOWELS.includes(p) ? 120 : p === "PA" ? 40 : 90);

let lexicon: Promise<Map<string, string>> | null = null;
/** Unpacked on first use, and kept. It is a script of its own, loaded only then: the page's content policy allows no fetch. */
export function dictionary(): Promise<Map<string, string>> {
  return (lexicon ??= (async () => {
    const { default: address } = await import("./dict.txt.gz?url&inline");
    const bytes = Uint8Array.from(atob(address.slice(address.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    return new Map(text.split("\n").map((line) => line.split(" ") as [string, string]));
  })().catch((e: unknown) => {
    lexicon = null; // it is asked for again next time
    throw e;
  }));
}
const unpack = (code: string) => {
  const list: string[] = [];
  for (const c of code) if (c === "~") list[list.length - 1] += "!"; else list.push(PHONES[c.charCodeAt(0) - 48] as string);
  return list;
};

// Rough, and the phonemes are shown so that they can be put right.
const RULES: readonly (readonly [string, string])[] = [["tch", "CH"], ["igh", "AY"], ["tion", "SH AX N"], ["ch", "CH"], ["sh", "SH"], ["th", "TH"], ["ph", "F"], ["wh", "W"], ["ck", "K"], ["ng", "NG"], ["qu", "K W"],
  ["ee", "IY"], ["ea", "IY"], ["oo", "UW"], ["ou", "AW"], ["ow", "OW"], ["oa", "OW"], ["oi", "OY"], ["oy", "OY"], ["ai", "EY"], ["ay", "EY"], ["au", "AO"], ["aw", "AO"],
  ["er", "ER"], ["ir", "ER"], ["ur", "ER"], ["ar", "AA R"], ["or", "AO R"], ["a", "AE"], ["b", "B"], ["c", "K"], ["d", "D"], ["e", "EH"], ["f", "F"], ["g", "G"], ["h", "HH"],
  ["i", "IH"], ["j", "JH"], ["k", "K"], ["l", "L"], ["m", "M"], ["n", "N"], ["o", "OH"], ["p", "P"], ["q", "K"], ["r", "R"], ["s", "S"], ["t", "T"], ["u", "AH"], ["v", "V"],
  ["w", "W"], ["x", "K S"], ["y", "IY"], ["z", "Z"]];
const NAMED: Record<string, string> = { a: "EY", e: "IY", i: "AY", o: "OW", u: "UW" };
function guess(word: string): string[] {
  // a silent final e lengthens the vowel before a single consonant: "bake", "tone"
  const m = /^(.*)([aeiou])([bcdfgklmnpstvz])e$/.exec(word);
  if (m) return [...guess(m[1] as string), NAMED[m[2] as string] as string, ...guess(m[3] as string)];
  const out: string[] = [];
  for (let i = 0; i < word.length; ) {
    const c = word[i] as string;
    if (i && c === word[i - 1] && !"aeiou".includes(c)) { i++; continue; }
    const rule = RULES.find(([s]) => word.startsWith(s, i));
    if (rule) out.push(...rule[1].split(" "));
    i += rule ? rule[0].length : 1;
  }
  return out;
}

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function numberWords(n: number): string {
  if (n < 20) return UNITS[n] as string;
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${UNITS[n % 10]}` : "");
  if (n < 1000) return `${UNITS[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ""}`;
  return `${numberWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numberWords(n % 1000)}` : ""}`;
}

export interface Spoken {
  /** NAME, NAME! (stressed), | between words, , and . for longer rests */
  phonemes: string;
  /** words that the dictionary lacks */
  guessed: string[];
  /** characters that can't be said */
  skipped: string[];
}
export async function toPhonemes(text: string): Promise<Spoken> {
  const dict = await dictionary(), out: string[] = [], guessed: string[] = [];
  const plain = text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/%/g, " percent ").replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/(^|[^\w.])[-−](?=\d)/g, "$1 minus ").replace(/\.(\d+)(?!\d)/g, (m: string, b: string, i: number, all: string) => (/\d/.test(all[i - 1] ?? "") ? ` point ${[...b].join(" ")}` : m));
  const skipped = [...new Set(plain.match(/[^\w\s.,;:!?'’"“”()\-–—…\/]/gu) ?? [])];
  const spoken = plain.toLowerCase().replace(/’/g, "'").replace(/\d+/g, (d) => (d.length > 6 ? [...d].map((c) => UNITS[Number(c)]).join(" ") : ` ${numberWords(Number(d))} `));
  for (const token of spoken.match(/[a-z']+|[.,;:!?]/g) ?? []) {
    if (/^[.!?]$/.test(token)) { out.push("."); continue; }
    if (/^[,;:]$/.test(token)) { out.push(","); continue; }
    const word = token.replace(/^'+|'+$/g, ""), code = dict.get(word) ?? dict.get(token);
    if (!word) continue;
    if (out.length && !/^[.,|]$/.test(out[out.length - 1] as string)) out.push("|");
    if (code) out.push(...unpack(code));
    else { out.push(...guess(word.replace(/'/g, ""))); guessed.push(word); }
  }
  return { phonemes: out.join(" "), guessed, skipped };
}

/** ms from the start, note, velocity (0: let go) */
export type SpeechEvent = readonly [ms: number, note: number, velocity: number];
const RESTS: Record<string, number> = { "|": 60, ",": 250, ".": 450 };
/** A phoneme string to its notes in order. `unknown`: tokens that are no phoneme. */
export function speechEvents(phonemes: string): { events: SpeechEvent[]; unknown: string[] } {
  const events: SpeechEvent[] = [], unknown: string[] = [];
  let t = 0;
  for (const token of phonemes.toUpperCase().split(/\s+/).filter(Boolean)) {
    const rest = RESTS[token];
    if (rest) { t += rest; continue; }
    const name = token.replace(/!$/, ""), i = PHONES.indexOf(name);
    if (i < 0) { unknown.push(token); continue; }
    events.push([t, FIRST_NOTE + i, token.endsWith("!") ? 112 : 80]);
    t += phoneMs(name);
    events.push([t, FIRST_NOTE + i, 0]);
  }
  return { events, unknown };
}
