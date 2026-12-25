# What has been tested

One Drum Station with OS 1.3, firmware 1.4p2, on 25 December 2026. "Unit" is that real unit; "emulator" is the same
firmware in an emulator; "demo" is the page's pretend unit.

| Part | Tested on | Result |
|---|---|---|
| Image made by the page, burned to a 27C512, fitted | unit | works; the whole chip reads back the same |
| Patching a 1.2 image | off the unit | gives the same image as 1.3; no 1.2 unit tried |
| A 27C256, or any chip type but the 27C512 | not tried | |
| Putting the original chip back | **not tried** | |
| Stock sounds after the change | emulator | the same, starting 1 to 4 samples later |
| Every control the page has: set, read back | unit | 94 of 94, at three values each |
| Panel keys, kit buttons, Write switch from the page | unit | work |
| Page's panel following a knob turned on the unit | demo | not checked by eye on the unit |
| Saving a sound to a file and putting it back | unit | works |
| Saving the unit's own dumps through the page | demo | not yet tried with a real unit |
| Bass drum waves | unit | work |
| 606 kit: loads, its drums sound, settings restored | unit, recorded | works |
| Speech: loads, talks, pitch, stop | unit, recorded | works |
| SH-101 program: loads and plays | unit, by ear | works |
| `note.asm`, the first program in `dsp/` | emulator | in tune over five octaves |
| Dense MIDI with programs loaded | emulator | no note lost or stuck |
| Edge on Windows | unit, automated | works |
| Firefox, Safari, a real phone, macOS | not tried | Safari has no Web MIDI: demo unit only |
