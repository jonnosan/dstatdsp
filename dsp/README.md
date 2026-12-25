# Writing your own sound chip program for the Drum Station

The Drum Station's sounds are made by an Analog Devices **ADSP-2181**. With firmware 1.4p2 you can load your own
program into it over MIDI. It runs in place of the stock sound program until you switch back or turn the unit off;
nothing is written to any memory chip.

| File | What it is |
|---|---|
| `note.asm` | A first program, about 90 words: a sine that plays the note you hold |
| `gen_sh101.py`, `sh101.asm`, `sh101.syx` | The worked demo: an SH-101 style synth. The Python script writes the assembler source |
| `gen_606.py`, `kit606.asm`, `kit606.syx` | The page's 606 kit. It takes its hits from the stock voice slots, so level, pan and the outputs still work |
| `gen_speech.py`, `speech.asm`, `speech.syx` | The page's speech mode, one phoneme a note |
| `asm.py` | The assembler (Python 3, no packages) |
| `tosyx.py` | Source to a `.syx` file you can send |

## Quick start

    python tosyx.py note.asm note.syx

On the web page, open **Sound code**, choose the file under **Send a .syx file**, send it, and play notes on the unit's
channel. **Back to the stock sounds** (or off and on) returns the drums.

The bigger programs are written by scripts because a table or a repeated voice is easier in Python than by hand:

    python gen_sh101.py sh101.asm
    python tosyx.py sh101.asm sh101.syx

The SH-101's controls are MIDI controllers, listed with their starting values under `CCS` in `gen_sh101.py`. Several
are numbers the drums use too, so playing with them also changes the drum settings of the program you are on, until
you choose a program again.

## How a program runs

1. It is written to program memory from `1000` while the stock program keeps playing.
2. The first word of the stock main loop, at `0069`, is then replaced by a jump to `1000`.
3. Your program is the main loop now. A timer interrupt, still the stock one, sends your samples to the outputs.

Your loop, once a sample:

| Step | What to do |
|---|---|
| Wait | until data word `3DF1` is not 0, then set it to 0. That is the sample clock: 44,100 a second |
| Read | the notes and controllers (below), if you want them |
| Make | a sample, and **add** it into the mix words, which are zeroed every sample |
| Leave? | if data word `2002` is not 0, `JUMP $0069` |

The last step matters: without it a new program is written on top of yours while it runs.

## Memory

| Range | Use |
|---|---|
| program `1000`-`3FFF` | yours (12,288 words of 24 bits) |
| data `2000`-`2FFF` | yours (16-bit words). `2002` is the leave word |
| data `0500`-`05FF` | a sine wave, one cycle, 256 words (the stock bass drum's table; the page's wave sender replaces it) |
| data `3FCE`, `3FCC` | the main output pair, to add into |
| data `3FC0`-`3FCA` | six more mix words, for the other outputs (which is which: not worked out) |
| data `3DF1` | sample flag |

There are **756 instruction cycles a sample**, and the timer interrupt takes about 90 of them. Every instruction is
one cycle. A loop that runs over sounds low and rough.

Leave the stock program's settings alone: registers `M3`, `M4`, the `L` registers, `DMOVLAY`, the multiplier mode and
`IMASK`, and the secondary register set, which the interrupt uses. Switch `AR_SAT` off before you leave.

## Notes, controllers and bend

The unit's processor writes each message on its MIDI channel into one data word. Write `FFFF` into a word when you
have taken it, or compare it with the last value you saw.

| Word | Message | Value |
|---|---|---|
| `3DE0` | note on and off, all 128 notes | note × 256 + velocity (0 = released) |
| `3DE1` | controller, including the front panel knobs | number × 256 + value |
| `3DE2` | pitch bend | high 7 bits × 256 + low 7 bits (`4000` = centre) |

The processor also acts on these messages itself, so a controller number the drums use will change a drum setting
too. The drums use 20-119, and CC 7 is the unit's volume. That leaves 1-6 and 8-19 (0 and 120-127 have meanings of
their own).

## The assembler

The syntax is the one MAME's ADSP-21xx disassembler prints, so it reads like Analog Devices' own.

**Lines.** One instruction a line. `;` starts a comment. `name:` is a label. `.org $1000` sets the address.
`.equ NAME $3DE0` names a number; use the name wherever a number goes. Numbers are `$1F` (hex) or `31`.
Write instructions in capitals, with spaces as shown.

**Registers.** ALU: `AX0 AX1 AY0 AY1 AR AF`. Multiplier: `MX0 MX1 MY0 MY1 MR0 MR1 MR2 MF`. Shifter: `SI SE SR0 SR1`.
Addresses: `I0`-`I7`, `M0`-`M7`, `L0`-`L7`.

```asm
; loading, storing and moving
AX0 = $7FFF             ; a number into a data register (16 bits; other registers take 14)
AX0 = DM($2010)         ; read data memory at a fixed address
DM($2010) = AR          ; write it
I4 = AR                 ; register to register
MX0 = DM(I4,M4)         ; read through an address register, then add M4 to it
DM(I0,M0) = AX0         ; write through one. I0-I3 go with M0-M3, I4-I7 with M4-M7
AX0 = PM(I4,M4)         ; read program memory
DM(I0,M0) = $1234       ; store a number
MODIFY (I4,M4)

; arithmetic: results go to AR or AF
AR = AX0 + AY0
AR = AX0 - AY0
AR = AY0 - AX0
AR = AX0 + AY0 + C
AR = AX0 AND AY0
AR = AX0 OR AY0
AR = AX0 XOR AY0
AR = NOT AX0
AR = -AX0
AR = ABS AX0
AR = AX0                ; "pass": copy, and set the flags
AR = AY0 + 1
AR = AY0 - 1
AR = AX0 + $0100        ; a number works with + - AND OR XOR if it is one bit set, or all but one
AR = AX0 AND $FFFE

; multiply: results go to MR or MF. SS signed*signed, SU signed*unsigned, US, UU
MR = MX0 * MY0 (SS)
MR = MX0 * MY0 (UU)
MR = MR + MX0 * MY0 (SS)
MR = MR - MX0 * MY0 (SS)
MR = MX0 * MY0 (RND)
MR = 0
IF MV SAT MR

; shifts: the result is SR1:SR0. (HI) or (LO) says which half the input starts in
SR = LSHIFT SI BY -8 (LO)
SR = ASHIFT MR1 BY -2 (HI)
SR = SR OR LSHIFT SR0 BY 4 (LO)
SR = LSHIFT SI (LO)     ; shift by the count in SE

; jumps and conditions: EQ NE GT LE LT GE AV NOT AV AC NOT AC NEG POS MV NOT MV NOT CE
JUMP $0069
CALL $1000
RTS
IF EQ JUMP $1000
IF NE AR = AX0 + AY0
JUMP (I4)
CNTR = $0010
DO $1020 UNTIL CE       ; repeat up to and including that address, CNTR times
NOP
IDLE

; modes, and two things in one instruction
ENA AR_SAT              ; clip instead of wrapping when AR overflows
DIS AR_SAT
AR = AX0 + AY0, AX1 = DM(I0,M0)
MR = MR + MX0 * MY0 (SS), MX0 = DM(I0,M0)
MR = MR + MX0 * MY0 (SS), MX0 = DM(I0,M0), MY0 = PM(I4,M4)
```

Things that caught us out:

- A conditional instruction can't load or store memory. Jump round it instead.
- `LSHIFT`/`ASHIFT` can't take `AX0` or `AY0` as input: move it to `SI` first.
- `(HI)` with a right shift of a small number throws the low bits away into `SR0`; shift `(LO)` when you want them.
- The multiplier's result is shifted up one bit (1.15 numbers): `$4000 * $4000` gives `MR1 = $2000`.

## Sending

Commands are SysEx `F0 00 20 29 02 7D 67 ... F7`: an address and then words, each byte as two nibbles. Address bit 14
means data memory. Program words are three bytes, data words two. `tosyx.py` shows the whole of it in a few lines.
A stock unit ignores all of it.

A bad program can silence the unit until you switch it off and on; nothing permanent can be harmed that way. The
sound chip can't be read back, so to debug, send a value out of an output, or try the program in an emulator
([drumstation-emulator](https://github.com/amorgan101010/drumstation-emulator) by Aileen Morgan).

## Credits

`asm.py` takes its syntax and instruction encodings from the ADSP-21xx disassembler in
[MAME](https://github.com/mamedev/mame) by Aaron Giles (BSD-3-Clause, `MAME-LICENSE.txt`).
