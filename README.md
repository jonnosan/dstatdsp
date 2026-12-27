# dstatdsp: firmware 1.4 and a web editor for the Novation Drum Station

<https://dstatdsp.jamtronix.com>

A new program chip for the Drum Station (OS 1.2 or 1.3) that lets a web page show the front panel and work its keys, and lets you
load **your own sound programs into its DSP over MIDI**. The page has a demo unit, so you can try it with nothing connected.

Version 2 of the page is a rebuild that sends the unit the same messages as the page before it, with a few more checks
([TESTED.md](TESTED.md)). With the firmware on, the page can:

- show the front panel live and work its keys
- edit every sound that has a MIDI control, and save sounds and dumps as files
- load new bass drum waves
- load a ten-voice **606 style kit**, and a **speech synthesiser** that says what you type
- check the new chip over MIDI, after taking you through making and fitting it, step by step
- load any sound chip program you write: see [`dsp/`](dsp/), with an SH-101 style synth as the worked demo

Loaded programs last until you switch off. The stock drums are unchanged; only the built-in demo song is shorter.

| Read | For |
|---|---|
| [INSTALL.md](INSTALL.md) | making and fitting the chip, checking it, going back |
| [MANUAL.md](MANUAL.md) | using the page and the loaded programs |
| [dsp/](dsp/) | writing your own sound chip program |
| [TESTED.md](TESTED.md) | what has been tried on a real unit and what hasn't |

**You need to open the unit and change a socketed chip, at your own risk.** No firmware image is here: the page changes a
copy of your own chip's contents, in your browser, and uploads nothing.

## How the firmware works

Firmware 1.4 is a small change to the 1.2 or 1.3 program: a SysEx monitor over the end of the built-in demo song.
`patch/build.py` is its source.

    python patch/build.py your-old-chip.bin drumstation-1.4p2.bin              (32 KB, for a 27C256)
    python patch/build.py your-old-chip.bin drumstation-1.4p2.bin --27c512    (64 KB, for a 27C512)

Messages are `F0 00 20 29 02 7D <command> <data as two nibbles per byte, high first> F7`. Replies have command + 0x10.

| Command | Data | Does | Reply data |
|---|---|---|---|
| `60` | none | ping | version, patch level (`0E 02` = 1.4p2) |
| `61` | address, count (0 = 256) | read data memory | address, bytes |
| `62` | address, bytes | write data memory | address after the last byte |
| `63` | address | call a routine | address |
| `64` | address, count | read program ROM | address, bytes |
| `65` | address, words | write DSP memory (address bit 14: data, 2 bytes a word; else program, 3) | address after the last word |
| `66` | row, column mask, flags | from 1.4p1: hold panel keys; flags bit 0 AUDITION, bit 1 Write on Enable. Held until the next `66` | row, mask |
| `67` | address, words | from 1.4p1: write DSP memory, no reply. Data memory `0066`-`0067` keep a running check | none |

Addresses are two bytes, high first. Wait for each reply before sending the next message.
`62`, `63` and `65` can crash the unit; switching off and on recovers it.

From 1.4p2, each note, controller and pitch bend on the unit's channel is also written to a word of the sound chip's
data memory, for a program of yours to play: see [`dsp/`](dsp/).

## The page's source

TypeScript and Preact on [jtx-panel-kit](https://github.com/jonnosan/jtx-panel-kit). `src/device/` is the unit: its map, messages and
driver. `src/demo.ts` is the demo unit. `src/model.ts` is what the page knows, `src/views/` what it shows, and `src/claims.ts` what was tried
on a real unit.

    npm install
    npm run dev        # the page on this computer
    npm test           # no test opens a MIDI port
    npm run build      # dist/

Then the built page in Chrome, on the demo unit and pretend MIDI ports, at two sizes:

    uv run --no-project --with playwright python tests/browser.py [your-1.3-chip.bin] [--shots FOLDER]

| Made by a script | From | By |
|---|---|---|
| `src/device/programs.ts` | `dsp/kit606.asm`, `dsp/speech.asm` | `python3 tools/programs.py` |
| `src/firmware/recipe.json` | `patch/build.py` and your own 1.3 image | `python3 tools/recipe.py stock-1.3.bin` |

Some tests need files that are not here, and are skipped without them: `DRUM_ROM` is the path of a 1.3 chip image, `OLD_PAGE` the folder of
the page before version 2, whose messages the new code is compared with.

Publishing is by GitHub Pages from `main` (`.github/workflows/pages.yml`: test, build, publish `dist/`), so the site's Pages source must be
"GitHub Actions". A branch `next`, if there is one, is at `/next/`.

## Credits

Made by Jonno Downes. Worked out with [drumstation-emulator](https://github.com/amorgan101010/drumstation-emulator) by Aileen
Morgan (GPL-3.0-or-later), the [MAME](https://github.com/mamedev/mame) Drum Station driver and CPU cores (BSD-3-Clause
and GPL-2.0-or-later) and [modem-dsp-emu](https://github.com/cryan209/modem-dsp-emu); none of their code is used here,
except that the assembler's syntax and encodings come from MAME's disassembler (`dsp/MAME-LICENSE.txt`). Speech looks
words up in the [CMU Pronouncing Dictionary](https://github.com/cmusphinx/cmudict) (BSD-2-Clause, `CMUDICT-LICENSE.txt`).

MIT licence. Not made or endorsed by Novation. Drum Station is Novation's name; TR-606, TR-808, TR-909 and SH-101 are
Roland's.
