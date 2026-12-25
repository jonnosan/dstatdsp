#!/usr/bin/env python3
"""Write sh101.asm: an SH-101 style one-voice synth in place of the Drum Station's mixing loop (firmware 1.4p2).

It takes notes, controllers and pitch bend from the words the CPU leaves them in (3DE0-3DE2, build.py in ../monitor).
Saw, pulse with width modulation, sub-oscillator and noise; a resonant 12 dB low-pass filter run twice a sample; an
ADSR; an LFO; glide; a held-note stack with the last note on top. Controls are MIDI controllers: CCS below.

    python gen_sh101.py [sh101.asm]
"""
import os
import sys

RATE = 44100.0
NOTE, CC, BEND = 0x3DE0, 0x3DE1, 0x3DE2
PARAMS = 0x2500                 # (not 2000-2003: 2002 is the leave word)
# 128 words: the last value of each controller
TABLE = 0x2100                  # 129 x (step hi, step lo, 1/256 of a semitone more: hi, lo) for notes 0-128
VARS = 0x2400
STACK_SIZE = 10

# controller: (name, value at load)
CCS = {
    1: ("mod wheel: LFO to pitch", 0), 5: ("glide time", 40), 65: ("glide: 0 off, 64 legato only, 127 on", 0),
    7: ("volume", 100), 14: ("range: 16' 8' 4' 2' in quarters", 40), 15: ("tune, 64 = in tune, +/-1 semitone", 64),
    16: ("LFO to pitch", 0), 17: ("pulse width, 0 = square", 0), 18: ("pulse width mod depth", 0),
    19: ("pulse width source: 0 LFO, 64 none, 127 envelope", 0), 20: ("pulse level", 0), 21: ("saw level", 100),
    22: ("sub level", 0), 23: ("sub: 0 -1 oct, 64 -2 oct, 127 -2 oct narrow", 0), 24: ("noise level", 0),
    74: ("cutoff", 90), 71: ("resonance", 30), 25: ("envelope to cutoff", 30), 26: ("LFO to cutoff", 0),
    27: ("cutoff follows the key", 64), 73: ("attack", 0), 75: ("decay", 70), 79: ("sustain", 90),
    72: ("release", 50), 28: ("envelope trigger: 0 every key, 64 legato, 127 LFO", 0),
    29: ("amplifier: 0 envelope, 127 gate", 0), 76: ("LFO rate", 60), 77: ("LFO wave: tri, square, random, noise", 0),
    30: ("bend range, semitones 0-12", 2), 31: ("bend to cutoff", 0),
}

a = []
names = {}
free = [VARS]
count = [0]


def var(name, n=1):
    if name not in names:
        names[name] = free[0]
        free[0] += n
    return names[name]


def D(name, off=0):
    return f"DM(${var(name) + off:04X})"


def P(cc):
    return f"DM(${PARAMS + cc:04X})"


def L(text):
    a.append(f"        {text}")


def label(name):
    a.append(f"{name}:")


def new(stem):
    count[0] += 1
    return f"{stem}{count[0]}"


def put(name, value, off=0):
    L(f"AX0 = ${value & 0xFFFF:04X}")
    L(f"{D(name, off)} = AX0")


def shr32(n, arithmetic=True):
    """SR = MR >> n (0 < n < 16), the 32-bit product."""
    L(f"SR = {'ASHIFT' if arithmetic else 'LSHIFT'} MR1 BY {16 - n} (LO)")
    L(f"SR = SR OR LSHIFT MR0 BY -{n} (LO)")


def times(x_src, y_src, mode):
    L(f"MX0 = {x_src}")
    L(f"MY0 = {y_src}")
    L(f"MR = MX0 * MY0 ({mode})")


def add_ar(src):
    """AR = AR + src, saturating."""
    L(f"AY0 = {src}")
    L("ENA AR_SAT")
    L("AR = AR + AY0")
    L("DIS AR_SAT")


def jump_below(cc, limit, where):
    """Jump if controller cc < limit."""
    L(f"AX0 = {P(cc)}")
    L(f"AY0 = ${limit:04X}")
    L("AR = AX0 - AY0")
    L(f"IF LT JUMP {where}")


# ---------------------------------------------------------------- init
for _name in ("env", "cur", "low", "band"):     # 32 bits: the high word, then the low
    var(_name, 2)
a.append(".org $1000")
label("start")
L("DIS AR_SAT")
steps = [round(440 * 2 ** ((n - 69) / 12) * 2 ** 32 / RATE) for n in range(130)]
for n in range(129):
    d = round((steps[n + 1] - steps[n]) / 256)
    for i, w in enumerate((steps[n] >> 16, steps[n] & 0xFFFF, d >> 16, d & 0xFFFF)):
        L(f"AX0 = ${w:04X}")
        L(f"DM(${TABLE + 4 * n + i:04X}) = AX0")
L("AX0 = $0000")
for address in range(PARAMS, PARAMS + 128):
    L(f"DM(${address:04X}) = AX0")
for cc, (_, value) in CCS.items():
    L(f"AX0 = ${value:04X}")
    L(f"{P(cc)} = AX0")
a.append("@clear")
for i in range(STACK_SIZE):
    var("stack", STACK_SIZE)
    put("stack", 0xFFFF, i)
for address, value in ((NOTE, 0xFFFF), (CC, 0xFFFF), (BEND, 0x4000)):
    L(f"AX0 = ${value:04X}")
    L(f"DM(${address:04X}) = AX0")

# ---------------------------------------------------------------- main loop
label("main")
L("AX0 = DM($3DF1)")
L("AR = AX0")
L("IF EQ JUMP main")
L("AX0 = $0000")
L("DM($3DF1) = AX0")

# -- a note
L(f"AX0 = DM(${NOTE:04X})")
L("AY0 = $FFFF")
L("AR = AX0 - AY0")
L("IF EQ JUMP nonote")
L(f"DM(${NOTE:04X}) = AY0")
L("AY0 = $00FF")
L("AR = AX0 AND AY0")
L(f"{D('vel')} = AR")
L("SI = AX0")
L("SR = LSHIFT SI BY -8 (LO)")
L(f"{D('key')} = SR0")
# take the note out of the stack, wherever it is
L("AY0 = SR0")
for i in range(STACK_SIZE):
    L(f"AX0 = {D('stack', i)}")
    L("AR = AX0 - AY0")
    L(f"IF EQ JUMP drop{i}")
L("JUMP dropped")
for i in range(STACK_SIZE):
    label(f"drop{i}")
    if i < STACK_SIZE - 1:
        L(f"AX0 = {D('stack', i + 1)}")
        L(f"{D('stack', i)} = AX0")
    else:
        put("stack", 0xFFFF, i)
label("dropped")
L(f"AX0 = {D('vel')}")
L("AR = AX0")
L("IF EQ JUMP noteoff")
for i in range(STACK_SIZE - 1, 0, -1):
    L(f"AX0 = {D('stack', i - 1)}")
    L(f"{D('stack', i)} = AX0")
L(f"AX0 = {D('key')}")
L(f"{D('stack', 0)} = AX0")
L("CALL aim")
# a first key, or one played over another?
L(f"AX0 = {D('stack', 1)}")
L("AY0 = $FFFF")
L("AR = AX0 - AY0")
L("IF EQ JUMP first")
# legato: retrigger only when the trigger is "every key"; glide unless it is off
jump_below(28, 43, "retrig")
L("JUMP glidechk")
label("first")
jump_below(65, 96, "jumpto")          # off, or legato-only: a first key starts at its own pitch
label("retrig_first")
label("retrig")
put("stage", 1)
label("glidechk")
jump_below(65, 32, "jumpto")
put("gate", 1)
L("JUMP nonote")
label("jumpto")
L(f"AX0 = {D('target')}")
L(f"{D('cur')} = AX0")
put("cur", 0, 1)
put("gate", 1)
L(f"AX0 = {D('stack', 1)}")
L("AY0 = $FFFF")
L("AR = AX0 - AY0")
L("IF NE JUMP nonote")
put("stage", 1)
L("JUMP nonote")
label("noteoff")
L(f"AX0 = {D('stack', 0)}")
L("AY0 = $FFFF")
L("AR = AX0 - AY0")
L("IF EQ JUMP allup")
L("CALL aim")
jump_below(65, 32, "jumpback")
L("JUMP nonote")
label("jumpback")
L(f"AX0 = {D('target')}")
L(f"{D('cur')} = AX0")
L("JUMP nonote")
label("allup")
put("gate", 0)
put("stage", 0)
label("nonote")

# -- a controller
L(f"AX0 = DM(${CC:04X})")
L("AY0 = $FFFF")
L("AR = AX0 - AY0")
L("IF EQ JUMP nocc")
L(f"DM(${CC:04X}) = AY0")
L("AY0 = $007F")
L("AR = AX0 AND AY0")
L("AX1 = AR")
L("SI = AX0")
L("SR = LSHIFT SI BY -8 (LO)")
L(f"AY0 = ${PARAMS:04X}")
L("AR = SR0 + AY0")
L("I4 = AR")
L("DM(I4,M4) = AX1")
L("AY0 = $0078")
L("AR = SR0 - AY0")
L("IF EQ JUMP silence")
L("AY0 = $007B")
L("AR = SR0 - AY0")
L("IF NE JUMP nocc")
L("JUMP release")
label("silence")
put("env", 0)
put("env", 0, 1)
put("amp", 0)
label("release")
for i in range(STACK_SIZE):
    put("stack", 0xFFFF, i)
put("gate", 0)
put("stage", 0)
label("nocc")

# -- one slow job a sample, sixteen in a round
L(f"AX0 = {D('tick')}")
L("AY0 = $0001")
L("AR = AX0 + AY0")
L("AY0 = $000F")
L("AR = AR AND AY0")
L(f"{D('tick')} = AR")
JOBS = ["lfo", "env", "pitch", "step", "cut", "coef", "levels"]
for n, job in enumerate(JOBS):
    L(f"AY0 = ${n:04X}")
    L(f"AX0 = {D('tick')}")
    L("AR = AX0 - AY0")
    L(f"IF EQ JUMP job_{job}")
L("JUMP audio")

# LFO: a 16-bit phase; inc = the table's step for note rate/2, about 0.5 to 20 Hz
label("job_lfo")
L(f"AX0 = {P(76)}")
L("SI = AX0")
L("SR = LSHIFT SI BY 1 (LO)")          # (rate / 2) * 4 words a note
L("AY0 = $01FC")
L("AR = SR0 AND AY0")
L(f"AY0 = ${TABLE:04X}")
L("AR = AR + AY0")
L("I4 = AR")
L("AY0 = DM(I4,M4)")
L(f"AX0 = {D('lfoph')}")
L("AR = AX0 + AY0")
L(f"{D('lfoph')} = AR")
L("IF NOT AC JUMP nowrap")
L(f"AX0 = {D('noise')}")
L(f"{D('held')} = AX0")
jump_below(28, 96, "nowrap")           # trigger by LFO
L(f"AX0 = {D('gate')}")
L("AR = AX0")
L("IF EQ JUMP nowrap")
put("stage", 1)
label("nowrap")
jump_below(77, 32, "w_tri")
jump_below(77, 64, "w_sq")
jump_below(77, 96, "w_rnd")
L(f"AX0 = {D('noise')}")
L("JUMP lfoset")
label("w_tri")
L(f"AX0 = {D('lfoph')}")
L("AR = ABS AX0")
L("AY0 = $4000")
L("AR = AR - AY0")
L("ENA AR_SAT")
L("AY0 = AR")
L("AR = AR + AY0")
L("DIS AR_SAT")
L("AX0 = AR")
L("JUMP lfoset")
label("w_sq")
L(f"AX0 = {D('lfoph')}")
L("AR = AX0")
L("AX0 = $7FFF")
L("IF GE JUMP lfoset")
L("AX0 = $8001")
L("JUMP lfoset")
label("w_rnd")
L(f"AX0 = {D('held')}")
label("lfoset")
L(f"{D('lfo')} = AX0")
L("JUMP audio")

# envelope: attack adds, decay and release close the gap by a fraction; rates are the table's steps
label("job_env")
L(f"AX0 = {D('stage')}")
L("AR = AX0")
L("IF EQ JUMP rel")
L("AY0 = $0001")
L("AR = AX0 - AY0")
L("IF NE JUMP dec")
L(f"AX0 = {P(73)}")
L("AY0 = $007F")
L("AR = AY0 - AX0")
L("SI = AR")
L("SR = LSHIFT SI BY 2 (LO)")
L(f"AY0 = ${TABLE:04X}")
L("AR = SR0 + AY0")
L("I4 = AR")
L("AY0 = DM(I4,M4)")
L(f"AX0 = {D('env')}")
L("AR = AX0 + AY0")
L("IF AV JUMP top")
L(f"{D('env')} = AR")
L("JUMP audio")
label("top")
put("env", 0x7FFF)
put("stage", 2)
L("JUMP audio")
for stage, cc_, goal in (("dec", 75, 79), ("rel", 72, None)):
    label(stage)
    L(f"AX0 = {P(cc_)}")
    L("AY0 = $007F")
    L("AR = AY0 - AX0")
    L("SI = AR")
    L("SR = LSHIFT SI BY 2 (LO)")
    L(f"AY0 = ${TABLE:04X}")
    L("AR = SR0 + AY0")
    L("I4 = AR")
    L("MY0 = DM(I4,M4)")
    if goal:
        L(f"AX0 = {P(goal)}")
        L("SI = AX0")
        L("SR = LSHIFT SI BY 8 (LO)")
        L("AY0 = SR0")
    else:
        L("AY0 = $0000")
    L(f"AX0 = {D('env')}")
    L("AR = AY0 - AX0")
    L("MX0 = AR")
    L(f"MR1 = {D('env')}")
    L(f"MR0 = {D('env', 1)}")
    L("MR = MR + MX0 * MY0 (SU)")
    L(f"{D('env')} = MR1")
    L(f"{D('env', 1)} = MR0")
    L("JUMP audio")

# pitch: glide toward the target, then range, tune, bend and vibrato, all in 1/256 semitones
label("job_pitch")
L(f"AX0 = {P(5)}")
L("AY0 = $007F")
L("AR = AY0 - AX0")
L("SI = AR")
L("SR = LSHIFT SI BY 2 (LO)")
L(f"AY0 = ${TABLE:04X}")
L("AR = SR0 + AY0")
L("I4 = AR")
L("MY0 = DM(I4,M4)")
L(f"AX0 = {D('target')}")
L(f"AY0 = {D('cur')}")
L("AR = AX0 - AY0")
L("MX0 = AR")
L(f"MR1 = {D('cur')}")
L(f"MR0 = {D('cur', 1)}")
L("MR = MR + MX0 * MY0 (SU)")
L(f"{D('cur')} = MR1")
L(f"{D('cur', 1)} = MR0")
# range: -1, 0, +1, +2 octaves
L(f"AX0 = {P(14)}")
L("SI = AX0")
L("SR = LSHIFT SI BY -5 (LO)")
L("AY0 = $0001")
L("AR = SR0 - AY0")
L("MX0 = AR")
L("MY0 = $0C00")
L("MR = MX0 * MY0 (SS)")
L("AR = MR0")
add_ar(D("cur"))
L("AX1 = AR")
L(f"AX0 = {P(15)}")
L("AY0 = $0040")
L("AR = AX0 - AY0")
L("SI = AR")
L("SR = ASHIFT SI BY 2 (LO)")
L("AY1 = SR0")
L("AR = AX1 + AY1")
L("AX1 = AR")
# bend: 14 bits from the two 7-bit bytes, then semitones
L(f"AX0 = DM(${BEND:04X})")
L("AY0 = $007F")
L("AR = AX0 AND AY0")
L("AY1 = AR")
L("SI = AX0")
L("SR = LSHIFT SI BY -1 (LO)")
L("AY0 = $3F80")
L("AR = SR0 AND AY0")
L("AR = AR + AY1")
L("AY0 = $2000")
L("AR = AR - AY0")
L(f"{D('bendv')} = AR")
L("MX0 = AR")
L(f"MY0 = {P(30)}")
L("MR = MX0 * MY0 (SS)")
shr32(5)
L("AY1 = SR0")
L("AR = AX1 + AY1")
L("AX1 = AR")
# vibrato: the LFO by (depth + mod wheel)
L(f"AX0 = {P(16)}")
L(f"AY0 = {P(1)}")
L("AR = AX0 + AY0")
L("MY0 = AR")
L(f"MX0 = {D('lfo')}")
L("MR = MX0 * MY0 (SS)")
shr32(13)
L("AY1 = SR0")
L("ENA AR_SAT")
L("AR = AX1 + AY1")
L("DIS AR_SAT")
L("IF GE JUMP pitchok")
L("AR = 0")
label("pitchok")
L(f"{D('pitch')} = AR")
L("JUMP audio")

label("job_step")
L(f"AR = {D('pitch')}")
L("CALL lookup")
L(f"{D('steph')} = AR")
L(f"{D('stepl')} = MR0")
L("JUMP audio")

# cutoff, in the same note units: the knob, envelope, LFO, key and bend
label("job_cut")
L(f"AX0 = {P(74)}")
L("SI = AX0")
L("SR = LSHIFT SI BY 8 (LO)")
L("AX1 = SR0")
times(D("env"), P(25), "SS")
shr32(7)
L("AY1 = SR0")
L("ENA AR_SAT")
L("AR = AX1 + AY1")
L("DIS AR_SAT")
L("AX1 = AR")
times(D("lfo"), P(26), "SS")
shr32(9)
L("AY1 = SR0")
L("ENA AR_SAT")
L("AR = AX1 + AY1")
L("DIS AR_SAT")
L("AX1 = AR")
L(f"AX0 = {D('cur')}")
L("AY0 = $3C00")
L("AR = AX0 - AY0")
L("MX0 = AR")
L(f"MY0 = {P(27)}")
L("MR = MX0 * MY0 (SS)")
shr32(7)
L("AY1 = SR0")
L("ENA AR_SAT")
L("AR = AX1 + AY1")
L("DIS AR_SAT")
L("AX1 = AR")
times(D("bendv"), P(31), "SS")
shr32(6)
L("AY1 = SR0")
L("ENA AR_SAT")
L("AR = AX1 + AY1")
L("DIS AR_SAT")
L("AX0 = AR")
L("AR = AX0")
L("IF GE JUMP cutpos")
L("AR = 0")
label("cutpos")
L("AX0 = AR")
L("AY0 = $7B00")
L("AR = AX0 - AY0")
L("IF LE JUMP cutok")
L("AX0 = $7B00")
label("cutok")
L(f"{D('cutn')} = AX0")
L("JUMP audio")

# filter coefficient: f = step_hi(cutoff) * pi; damping q/2 = 1 - resonance
label("job_coef")
L(f"AR = {D('cutn')}")
L("CALL lookup")
L("MX0 = AR")
L("MY0 = $C90F")
L("MR = MX0 * MY0 (UU)")
shr32(14, False)
L(f"{D('f')} = SR0")
L(f"MX0 = {P(71)}")
L("MY0 = $01F4")
L("MR = MX0 * MY0 (UU)")
L("AY0 = MR0")
L("AX0 = $FFFF")
L("AR = AX0 - AY0")
L(f"{D('q')} = AR")
L("JUMP audio")

# levels, volume and pulse width
label("job_levels")
for cc_, name in ((21, "lsaw"), (20, "lpul"), (22, "lsub"), (24, "lnoi")):
    L(f"AX0 = {P(cc_)}")
    L("SI = AX0")
    L("SR = LSHIFT SI BY 7 (LO)")
    L(f"{D(name)} = SR0")
L(f"AX0 = {P(7)}")
L("SI = AX0")
L("SR = LSHIFT SI BY 9 (LO)")
L(f"{D('vol')} = SR0")
# width: the phase above which the pulse is high; 8000 = square, up to about 95 %
jump_below(19, 43, "pw_lfo")
jump_below(19, 96, "pw_man")
L(f"MX0 = {D('env')}")
L("JUMP pw_mod")
label("pw_lfo")
L(f"AX0 = {D('lfo')}")
L("SI = AX0")
L("SR = ASHIFT SI BY -1 (LO)")
L("AY0 = $4000")
L("AR = SR0 + AY0")
L("MX0 = AR")
label("pw_mod")
L(f"MY0 = {P(18)}")
L("MR = MX0 * MY0 (SU)")
shr32(7)
L("AX1 = SR0")
L("JUMP pw_sum")
label("pw_man")
L("AX1 = $0000")
label("pw_sum")
L(f"AX0 = {P(17)}")
L("SI = AX0")
L("SR = LSHIFT SI BY 8 (LO)")
L("AY1 = AX1")
L("AR = SR0 + AY1")
L("AX0 = AR")
L("AY0 = $7400")
L("AR = AY0 - AX0")          # no carry: more than the most we allow
L("IF AC JUMP pwok")
L("AX0 = $7400")
label("pwok")
L("AY0 = $8000")
L("AR = AX0 + AY0")
L("AX0 = AR")
L(f"{D('pw')} = AX0")
L("JUMP audio")

# -- the sound
label("audio")
L(f"AX0 = {D('noise')}")
L("MX0 = AX0")
L("MY0 = $6255")
L("MR = MX0 * MY0 (UU)")
L("AY0 = $3619")
L("AR = MR0 + AY0")
L(f"{D('noise')} = AR")
L(f"AX0 = {D('phl')}")
L(f"AY0 = {D('stepl')}")
L("AR = AX0 + AY0")
L(f"{D('phl')} = AR")
L(f"AX0 = {D('phh')}")
L(f"AY0 = {D('steph')}")
L("AR = AX0 + AY0 + C")
L(f"{D('phh')} = AR")
L("AX1 = AR")
L("IF NOT AC JUMP nosub")
L(f"AX0 = {D('subn')}")
L("AY0 = $0001")
L("AR = AX0 + AY0")
L(f"{D('subn')} = AR")
label("nosub")
# saw = phase - 8000
L("AY0 = $8000")
L("AR = AX1 - AY0")
L("MX0 = AR")
L(f"MY0 = {D('lsaw')}")
L("MR = MX0 * MY0 (SS)")
# pulse: high while phase >= width (unsigned)
L(f"AY0 = {D('pw')}")
L("AR = AX1 - AY0")
L("MX0 = $7FFF")
L("IF AC JUMP phi")
L("MX0 = $8001")
label("phi")
L(f"MY0 = {D('lpul')}")
L("MR = MR + MX0 * MY0 (SS)")
# sub: bit 0 or bit 1 of the wrap count; narrow = both of the last two
jump_below(23, 43, "sub1")
jump_below(23, 96, "sub2")
L(f"AX0 = {D('subn')}")
L("AY0 = $0003")
L("AR = AX0 AND AY0")
L("AR = AR - AY0")
L("IF EQ JUMP subhi")
L("JUMP sublo")
label("sub1")
L(f"AX0 = {D('subn')}")
L("AY0 = $0001")
L("AR = AX0 AND AY0")
L("IF NE JUMP subhi")
L("JUMP sublo")
label("sub2")
L(f"AX0 = {D('subn')}")
L("AY0 = $0002")
L("AR = AX0 AND AY0")
L("IF NE JUMP subhi")
label("sublo")
L("MX0 = $8001")
L("JUMP subm")
label("subhi")
L("MX0 = $7FFF")
label("subm")
L(f"MY0 = {D('lsub')}")
L("MR = MR + MX0 * MY0 (SS)")
L(f"MX0 = {D('noise')}")
L(f"MY0 = {D('lnoi')}")
L("MR = MR + MX0 * MY0 (SS)")
L("IF MV SAT MR")
L(f"{D('in')} = MR1")
# the filter, twice: low += f band; high = in - low - q band; band += f high
for _ in range(2):
    L(f"MX0 = {D('band')}")
    L(f"MY0 = {D('f')}")
    L(f"MR1 = {D('low')}")
    L(f"MR0 = {D('low', 1)}")
    L("MR = MR + MX0 * MY0 (SU)")
    L("IF MV SAT MR")
    L(f"{D('low')} = MR1")
    L(f"{D('low', 1)} = MR0")
    L("AY0 = MR1")
    L(f"AX0 = {D('in')}")
    L("ENA AR_SAT")
    L("AR = AX0 - AY0")
    L("AX0 = AR")
    L(f"MX0 = {D('band')}")
    L(f"MY0 = {D('q')}")
    L("MR = MX0 * MY0 (SU)")
    L("AY0 = MR1")
    L("AR = AX0 - AY0")
    L("AR = AR - AY0")
    L("DIS AR_SAT")
    L("MX0 = AR")
    L(f"MY0 = {D('f')}")
    L(f"MR1 = {D('band')}")
    L(f"MR0 = {D('band', 1)}")
    L("MR = MR + MX0 * MY0 (SU)")
    L("IF MV SAT MR")
    L(f"{D('band')} = MR1")
    L(f"{D('band', 1)} = MR0")
# amplifier: the envelope or the gate, smoothed
jump_below(29, 64, "vca_env")
L(f"AX0 = {D('gate')}")
L("AR = AX0")
L("AY0 = $0000")
L("IF EQ JUMP vca")
L("AY0 = $7FFF")
L("JUMP vca")
label("vca_env")
L(f"AY0 = {D('env')}")
label("vca")
L(f"AX0 = {D('amp')}")
L("AR = AY0 - AX0")
L("SI = AR")
L("SR = ASHIFT SI BY -5 (LO)")
L("AY0 = SR0")
L("AR = AX0 + AY0")
L(f"{D('amp')} = AR")
L("MX0 = AR")
L(f"MY0 = {D('vol')}")
L("MR = MX0 * MY0 (SU)")
L("MY0 = MR1")
L(f"MX0 = {D('low')}")
L("MR = MX0 * MY0 (SS)")
shr32(15)
L("MX1 = SR0")
L("ENA AR_SAT")
for bus in (0x3FCE, 0x3FCC):
    L(f"AX0 = DM(${bus:04X})")
    L(f"AY0 = DM(${bus:04X})")
    L("AX0 = MX1")
    L("AR = AX0 + AY0")
    L(f"DM(${bus:04X}) = AR")
L("DIS AR_SAT")
L("AX0 = DM($2002)")
L("AR = AX0")
L("IF EQ JUMP main")
L("JUMP $0069")

# -- AR = note * 256 + fraction: AR = the step's high word, MR0 = its low word
label("lookup")
L("AX0 = AR")
L("SI = AR")
L("AY0 = $00FF")
L("AR = AX0 AND AY0")
L("MY0 = AR")
L("SR = LSHIFT SI BY -6 (LO)")
L("AY0 = $03FC")
L("AR = SR0 AND AY0")
L(f"AY0 = ${TABLE:04X}")
L("AR = AR + AY0")
L("I4 = AR")
L("AX0 = DM(I4,M4)")          # hi
L("AX1 = DM(I4,M4)")          # lo
L("MX1 = DM(I4,M4)")          # step per 1/256: hi
L("MX0 = DM(I4,M4)")          # lo
L("MR = MX0 * MY0 (UU)")
L("AY0 = MR0")
L("AR = AX1 + AY0")
L(f"{D('tmpl')} = AR")
L("AY0 = MR1")
L("AR = AX0 + AY0 + C")
L("AX0 = AR")
L("MR = MX1 * MY0 (UU)")
L("AY0 = MR0")
L("AR = AX0 + AY0")
L(f"MR0 = {D('tmpl')}")
L("RTS")

# -- the target pitch from the top of the stack
label("aim")
L(f"AX0 = {D('stack', 0)}")
L("SI = AX0")
L("SR = LSHIFT SI BY 8 (LO)")
L(f"{D('target')} = SR0")
L("RTS")

# every variable starts at 0; the stack and the boxes are set after
clear = ["        AX0 = $0000"] + [f"        DM(${address:04X}) = AX0" for address in range(VARS, free[0])]
a[a.index("@clear"):a.index("@clear") + 1] = clear
text = "\n".join(a)

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "sh101.asm")
with open(out, "w", newline="\n") as f:
    f.write("; Written by gen_sh101.py: edit that, not this.\n" + text + "\n")
