/** What was tried on a real Drum Station, and how: the labels on the page, Help's table and TESTED.md come from here. A demo unit doesn't count. A
 *  part that was tried through the page before this one stays "yes" only where this one sends the same messages in the same order, which the golden
 *  tests compare. */
import type { Claims } from "jtx-panel-kit/core/claims";

const BEFORE = "On our unit through the page before this one, Dec 2026";
const ON = "On our unit through this page from its public address, 27 Dec 2026";
export const CLAIMS = {
  connect: { part: "Connecting with this page: the ports, one tab at a time, a second tab taking over", unit: true, how: `${ON}: the ports, remembered ports, a second tab taking over and giving back` },
  follow: { part: "The panel follows the unit: knobs, display, lamps, Select switches", unit: true, how: `${ON}: the bass drum’s Tune turned by hand (148 steps), the tom switch, programs chosen on the unit` },
  keys: { part: "The panel’s keys, the kit buttons, AUDITION and Write", unit: true, how: `${ON}: + and −, MODE, SAVE; AUDITION held and let go of before a load; Write set, and let go of on Disconnect` },
  controls: { part: "Every sound control: set, and read back", unit: true, how: `${BEFORE}: 121 of 121, at three values each. This page, 27 Dec 2026: five of them` },
  levels: { part: "The level of each drum", unit: true, how: `${BEFORE}, measured: silent at 0 and full at 127 on all 27; velocity goes on working as the program has it` },
  sound: { part: "A sound to a file, and back", unit: true, how: BEFORE },
  backup: { part: "Saving the unit’s own dump of all programs", unit: true, how: `${ON}: one message, 4104 bytes` },
  restore: { part: "Putting all programs back", unit: true, how: `${ON}: 85 bytes differed, 9 seconds; the unit’s own dump afterwards was the backup, byte for byte` },
  one: { part: "Sending a one-program dump", unit: true, how: `${ON}: into program 39; nothing else changed` },
  waves: { part: "New bass drum waves", unit: true, how: BEFORE },
  kit606: { part: "The 606 kit, and back to the stock sounds", unit: true, how: `${ON}: loaded and stopped, the unit’s own sum right. Recorded with the page before it` },
  speech: { part: "Speech: loading, talking, stopping", unit: true, how: `${BEFORE}, recorded` },
  voice: { part: "The voice’s sliders while it talks", unit: false, how: "New in this page: the values are sent apart from each other, since the unit drops some that come close together. On the demo unit only" },
  file: { part: "A sound chip program from a file", unit: true, how: `${BEFORE}: the SH-101 style synth, by ear` },
  image: { part: "The new chip: a 27C512 in a 1.3 unit", unit: true, how: `${BEFORE}: made by that page, burned, fitted, and it works; this page makes the same files` },
  check: { part: "Checking the whole chip over MIDI", unit: true, how: `${ON}: the whole chip matches, 68 seconds` },
  others: { part: "A 32 KB chip, any chip but the 27C512, or a unit with 1.2", unit: false, how: "Not tried. A 1.2 image gives the same result as a 1.3 one, off the unit" },
  back: { part: "Putting the original chip back", unit: false, how: "Not tried" },
  windows: { part: "Edge on Windows", unit: false, how: "The page before this one worked there with our unit. This one: not tried" },
  firefox: { part: "Firefox, a real phone", unit: false, how: "Not tried" },
} as const satisfies Claims;
