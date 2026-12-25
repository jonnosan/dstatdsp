# What has been tested

One Drum Station with OS 1.3, firmware 1.4p2, on 25 and 26 December 2026. "Unit" is that real unit; "emulator" is the same
firmware in an emulator; "demo" is the page's pretend unit.

| Part | Tested on | Result |
|---|---|---|
| Image made by the page, burned to a 27C512, fitted | unit | works; the whole chip reads back the same |
| Patching a 1.2 image | off the unit | gives the same image as 1.3; no 1.2 unit tried |
| A 27C256, or any chip type but the 27C512 | not tried | |
| Putting the original chip back | **not tried** | |
| Stock sounds after the change | emulator | the same, starting 1 to 4 samples later |
| Every control the page has: set, read back | unit | 121 of 121, at three values each |
| Level of each drum, by the sound | unit | silent at 0, full at 127 on all 27; velocity goes on working as the program has it |
| Panel keys, kit buttons, Write switch from the page | unit | work |
| Page's panel following a knob turned on the unit | unit, by eye | works |
| Saving a sound to a file and putting it back | unit | works |
| Saving the unit's own dump (SAVE, all programs) through the page | unit | works: one message, 4104 bytes |
| Putting a dump of all programs back, with 1.4 | unit | works: written byte by byte, every byte read back. 2 bytes differed in the page's run; 893 by the same method from a script |
| The same dump sent as one long message | unit | **failed**: bytes were lost on the way, garbage was stored and the unit hung until switched off and on. The page does not do this |
| Sending a one-program dump to the unit | demo | not yet tried with a real unit |
| The drawn Select switches follow the unit's | unit | works, by eye |
| Bass drum waves | unit | work |
| 606 kit: loads, its drums sound, settings restored | unit, recorded | works |
| Speech: loads, talks, pitch, stop | unit, recorded | works |
| SH-101 program: loads and plays | unit, by ear | works |
| `note.asm`, the first program in `dsp/` | unit, recorded | in tune, five notes from 110 to 880 Hz |
| Dense MIDI with programs loaded | emulator | no note lost or stuck |
| Using the same MIDI ports as last time | demo | works |
| Edge on Windows | unit, automated | works |
| Firefox, Safari, a real phone, macOS | not tried | Safari has no Web MIDI: demo unit only |
