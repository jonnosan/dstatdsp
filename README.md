# dstatdsp: firmware 1.4 for the Novation Drum Station

**Preview. Burned and checked on one 1.3 unit; drums play over MIDI; the page's own untested parts are marked on it. Use at your own risk.**

Page: <https://dstatdsp.jamtronix.com>. Its Firmware tab makes the image from your own chip, gives the steps to fit
it, and checks it over MIDI. The other tabs play and edit the unit, follow it, save sounds and dumps, and load new bass drum
waves and a ten-voice 606 kit of our own that runs on the sound chip; a demo unit does all of it with nothing connected.

Firmware 1.4 is a change to the 1.2 or 1.3 program: a small SysEx monitor (ping, peek, poke, call, program-ROM read,
DSP memory write) over the end of the built-in demo song. `patch/build.py` is its source and holds no Novation image.

    python patch/build.py your-old-chip.bin drumstation-1.4.bin

## Messages

`F0 00 20 29 02 7D <command> <data as two nibbles per byte, high first> F7`. Replies have command + 0x10.

| Command | Data | Does | Reply data |
|---|---|---|---|
| `60` | none | ping | version, patch level (`0E 02` = 1.4p2) |
| `61` | address, count (0 = 256) | read data memory | address, bytes |
| `62` | address, bytes | write data memory | address after the last byte |
| `63` | address | call a routine | address |
| `64` | address, count | read program ROM | address, bytes |
| `65` | address, words | write DSP memory (address bit 14: data, 2 bytes a word; else program, 3) | address after the last word |
| `66` | row, column mask, flags | 1.4p1: hold panel keys; flags bit 0 AUDITION, bit 1 Write on Enable. Held until the next `66` | row, mask |
| `67` | address, words | 1.4p1: write sound chip memory, no reply. `0066`-`0067` keep a running check | none |

Addresses are two bytes, high first. Wait for each reply before sending the next message.
`62`, `63` and `65` can crash the unit; switching off and on recovers it.

## Credits

See the page's Help tab. Not made or endorsed by Novation. Drum Station is Novation's name; TR-808 and TR-909 are
Roland's.

The page’s speech mode uses the CMU Pronouncing Dictionary (BSD-2-Clause, `CMUDICT-LICENSE.txt`).

## Writing your own sound chip program

[`dsp/`](dsp/) has a guide, the assembler, a first program and an SH-101 style synth as the worked demo.

## Notes for a sound chip program (1.4p2)

Each message on the unit’s channel is also written to one word of the sound chip’s data memory. A program writes `FFFF`
when it has taken one.

| Word | Message | Value |
|---|---|---|
| `3DE0` | note on and off, every note number | note × 256 + velocity (0 = off) |
| `3DE1` | controller | number × 256 + value |
| `3DE2` | pitch bend | high 7 bits × 256 + low 7 bits (`4000` = centre) |

The unit’s AUDITION key arrives as a note too, and turning a knob arrives in `3DE1` as the controller it sends.
