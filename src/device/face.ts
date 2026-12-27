/** The front panel as it is laid out: which knob edits which drum. A section's Select switch chooses the drum its knobs work on, as on the unit.
 *  The names are the drawing's own ("tom.Tune"). Nothing here draws or sends. */
import { KIT, type Card, type Controls, type Kit, type SwitchId, VOLUME, WAYS } from "./map.js";

export type Section = "bd" | "sd" | "tom" | "rs" | "hh" | "cy" | "cg";
/** each section's card, by its title in either kit */
export const SECTION: Record<Section, readonly string[]> = {
  bd: ["Bass drum"], sd: ["Snare"], tom: ["Toms"], rs: ["Rim / clap", "Rim / clap / cowbell"], hh: ["Hi-hat"], cy: ["Cymbals", "Cymbal"], cg: ["Congas / maracas / claves"],
};
export type Positions = Record<SwitchId, number>;
export const FIRST: Readonly<Positions> = { tom: 0, rs: 0, hh: 0, cy: 0, conga: 0, cg: 0 };
export const SWITCHES = Object.keys(WAYS) as SwitchId[];
export const sectionOf = (id: SwitchId): Section => (id === "conga" ? "cg" : id);
export const cardOf = (kit: Kit, s: Section): Card | null => KIT[kit].find(([title]) => SECTION[s].includes(title)) ?? null;

/** The drum that a section's knobs edit with the switches at `at`, or null: this kit has none there. */
export function drumAt(kit: Kit, s: Section, at: Positions): { title: string; drum: string; controls: Controls } | null {
  const card = cardOf(kit, s);
  if (!card) return null;
  const [title, drums] = card;
  const drum = s === "bd" ? "BD" : s === "sd" ? "SD" : s === "cg" ? (at.cg === 0 ? `${WAYS.conga[at.conga as 0]} conga` : WAYS.cg[at.cg as 0]) : (WAYS[s] as readonly string[])[at[s]] ?? "";
  const controls = drums[drum];
  return controls ? { title, drum, controls } : null;
}
/** What a drawn knob is just now. `cc` null: it does nothing on this kit. */
export function knobAt(kit: Kit, key: string, at: Positions): { where: string; name: string; cc: number | null } {
  if (key === "vol") return { where: "Volume", name: "Volume", cc: VOLUME };
  const [s, printed] = key.split(".") as [Section, string], d = drumAt(kit, s, at);
  if (!d) return { where: SECTION[s][0] as string, name: printed, cc: null };
  // one knob, two names: "ATTACK / TONE" and "TUNE / TONE" on the panel
  const name = (printed === "Attack" && kit === 808) || (printed === "Tune" && d.controls.Tune === undefined) ? "Tone" : printed;
  return { where: s === "bd" || s === "sd" ? d.title : `${d.title}, ${d.drum}`, name, cc: d.controls[name] ?? null };
}
