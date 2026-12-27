# What has been tested

One Drum Station with OS 1.3, then firmware 1.4p2, in December 2026.

## Through the page

The same table is on the page, under Help. It comes from `src/claims.ts`, and a test holds this one to it. A "yes" from the page before this one
stands only where this page sends the same messages in the same order: tests compare the two (`tests/golden.test.ts`).

This page also sends a few messages that the one before it did not. They were tried on pretend units only (`tests/faults.test.ts`): AUDITION is
let go of before a long transfer; after a missed answer all keys are let go of before the next key is pressed; everything is let go of once more
at the very end; and the program number is read once more after a sound is saved and before a one-program dump is sent.

| Part | On a real unit | How |
|---|---|---|
| Connecting with this page: the ports, one tab at a time, a second tab taking over | yes | On our unit through this page from its public address, 27 Dec 2026: the ports, remembered ports, a second tab taking over and giving back |
| The panel follows the unit: knobs, display, lamps, Select switches | yes | On our unit through this page from its public address, 27 Dec 2026: the bass drum’s Tune turned by hand (148 steps), the tom switch, programs chosen on the unit |
| The panel’s keys, the kit buttons, AUDITION and Write | yes | On our unit through this page from its public address, 27 Dec 2026: + and −, MODE, SAVE; AUDITION held and let go of before a load; Write set, and let go of on Disconnect |
| Every sound control: set, and read back | yes | On our unit through the page before this one, Dec 2026: 121 of 121, at three values each. This page, 27 Dec 2026: five of them |
| The level of each drum | yes | On our unit through the page before this one, Dec 2026, measured: silent at 0 and full at 127 on all 27; velocity goes on working as the program has it |
| A sound to a file, and back | yes | On our unit through the page before this one, Dec 2026 |
| Saving the unit’s own dump of all programs | yes | On our unit through this page from its public address, 27 Dec 2026: one message, 4104 bytes |
| Putting all programs back | yes | On our unit through this page from its public address, 27 Dec 2026: 85 bytes differed, 9 seconds; the unit’s own dump afterwards was the backup, byte for byte |
| Sending a one-program dump | yes | On our unit through this page from its public address, 27 Dec 2026: into program 39; nothing else changed |
| New bass drum waves | yes | On our unit through the page before this one, Dec 2026 |
| The 606 kit, and back to the stock sounds | yes | On our unit through this page from its public address, 27 Dec 2026: loaded and stopped, the unit’s own sum right. Recorded with the page before it |
| Speech: loading, talking, stopping | yes | On our unit through the page before this one, Dec 2026, recorded |
| The voice’s sliders while it talks | no | New in this page: the values are sent apart from each other, since the unit drops some that come close together. On the demo unit only |
| A sound chip program from a file | yes | On our unit through the page before this one, Dec 2026: the SH-101 style synth, by ear |
| The new chip: a 27C512 in a 1.3 unit | yes | On our unit through the page before this one, Dec 2026: made by that page, burned, fitted, and it works; this page makes the same files |
| Checking the whole chip over MIDI | yes | On our unit through this page from its public address, 27 Dec 2026: the whole chip matches, 68 seconds |
| A 32 KB chip, any chip but the 27C512, or a unit with 1.2 | no | Not tried. A 1.2 image gives the same result as a 1.3 one, off the unit |
| Putting the original chip back | no | Not tried |
| Edge on Windows | no | The page before this one worked there with our unit. This one: not tried |
| Firefox, a real phone | no | Not tried |

## The firmware and the sound chip programs

"Unit" is that real unit; "emulator" is the same firmware in an emulator.

| Part | Tested on | Result |
|---|---|---|
| Stock sounds after the change | emulator | the same, starting 1 to 4 samples later |
| A dump of all programs sent back as one long message | unit | **failed**: bytes were lost on the way, garbage was stored and the unit hung until switched off and on. The page never does this |
| `note.asm`, the first program in `dsp/` | unit, recorded | in tune, five notes from 110 to 880 Hz |
| Dense MIDI with programs loaded | emulator | no note lost or stuck |

Safari has no Web MIDI: there only the demo unit works.
