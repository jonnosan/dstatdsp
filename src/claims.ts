/** What was tried on a real Drum Station, and how: the labels on the page, Help's table and TESTED.md come from here. A demo unit doesn't count. A
 *  part that was tried through the page before this one stays "yes" only where this one sends the same messages in the same order, which the golden
 *  tests compare. */
import type { Claims } from "jtx-panel-kit/core/claims";

const BEFORE = "On our unit through the page before this one, Dec 2026";
export const CLAIMS = {
  connect: { part: "Connecting with this page: the ports, one tab at a time, a second tab taking over", unit: false, how: "New in this page. On pretend units only" },
  follow: { part: "The panel follows the unit: knobs, display, lamps, Select switches", unit: true, how: `${BEFORE}, by eye` },
  keys: { part: "The panel’s keys, the kit buttons, AUDITION and Write", unit: true, how: BEFORE },
  controls: { part: "Every sound control: set, and read back", unit: true, how: `${BEFORE}: 121 of 121, at three values each` },
  levels: { part: "The level of each drum", unit: true, how: `${BEFORE}, measured: silent at 0 and full at 127 on all 27; velocity goes on working as the program has it` },
  sound: { part: "A sound to a file, and back", unit: true, how: BEFORE },
  backup: { part: "Saving the unit’s own dump of all programs", unit: true, how: `${BEFORE}: one message, 4104 bytes` },
  restore: { part: "Putting all programs back", unit: true, how: `${BEFORE}: byte by byte, 2 bytes differed, all read back; 893 by the same method from a script` },
  one: { part: "Sending a one-program dump", unit: false, how: "Demo unit only" },
  waves: { part: "New bass drum waves", unit: true, how: BEFORE },
  kit606: { part: "The 606 kit, and back to the stock sounds", unit: true, how: `${BEFORE}, recorded` },
  speech: { part: "Speech: loading, talking, stopping", unit: true, how: `${BEFORE}, recorded` },
  voice: { part: "The voice’s sliders while it talks", unit: false, how: "New in this page: the values are sent apart from each other, since the unit drops some that come close together. On the demo unit only" },
  file: { part: "A sound chip program from a file", unit: true, how: `${BEFORE}: the SH-101 style synth, by ear` },
  image: { part: "The new chip: a 27C512 in a 1.3 unit", unit: true, how: `${BEFORE}: made by that page, burned, fitted, and it works; this page makes the same files` },
  check: { part: "Checking the whole chip over MIDI", unit: true, how: `${BEFORE}: it reads back the same` },
  others: { part: "A 32 KB chip, any chip but the 27C512, or a unit with 1.2", unit: false, how: "Not tried. A 1.2 image gives the same result as a 1.3 one, off the unit" },
  back: { part: "Putting the original chip back", unit: false, how: "Not tried" },
  windows: { part: "Edge on Windows", unit: false, how: "The page before this one worked there with our unit. This one: not tried" },
  firefox: { part: "Firefox, a real phone", unit: false, how: "Not tried" },
} as const satisfies Claims;
