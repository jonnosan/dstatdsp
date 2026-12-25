#!/usr/bin/env python3
"""Write speech.asm: a formant speech synthesiser for the Drum Station's sound chip, one English phoneme per note.

Needs firmware 1.4p2, which leaves notes, controllers and pitch bend in DSP words 3DE0-3DE2. Our own synthesiser and
tables: a sawtooth "voice" and noise through three formant filters, and noise through a fourth for the hisses.

Notes 36-80 are the phonemes (NAMES below, in order). Hold the note for as long as the sound should last; stops and
affricates time themselves. Velocity is stress. Controllers: 1 intonation (0 = robot monotone), 12 volume, 14 pitch
(32 = 110 Hz, 32 steps an octave), 15 speed of the self-timed parts (64 = as made), 16 voice size (64 = as made),
120/123 all off. Pitch bend: an octave down to a fifth up.

    python gen_speech.py [speech.asm]
"""
import math
import os
import sys

RATE = 44100.0
NOTE, CC, BEND, LEAVE = 0x3DE0, 0x3DE1, 0x3DE2, 0x2002
TABLE, PITCH = 0x2100, 0x2A00
FIRST_NOTE = 36
TICK = 64                               # samples per control tick
UNIT = TICK / RATE * 1000 / 16          # ms per duration unit (speed 64 takes 16 units a tick)

NAMES = ("PA IY IH EH AE AX AH AA OH AO UH UW ER EY AY OY AW OW IA EA UA "
         "P B T D K G CH JH F V TH DH S Z SH ZH HH M N NG L R W Y").split()

# the 14 moving parameters, in order
PARAMS = "f1 f2 f3 q1 q2 q3 a1 a2 a3 av ah ff fq af".split()
GLIDE, LAST, BUSY, SELF, SNAP = 1, 2, 4, 8, 16      # segment flags


def seg(F=(500, 1500, 2500), L=(1.0, 0.6, 0.3), av=0.0, ah=0.0, fric=None, ms=0, flags=0, bw=(70, 100, 160)):
    """One stretch of a phoneme. fric = (centre Hz, q, level). ms = 0: lasts as long as the note."""
    ff, fq, af = fric or (3000, 0.4, 0.0)
    coefficient = lambda hz: min(32767, round(2 * math.sin(math.pi * hz / RATE) * 32768))     # half of 2 sin
    fraction = lambda x: min(32767, max(0, round(x * 65536)))
    words = [coefficient(f) for f in F]
    words += [fraction(min(0.5, b / f)) for b, f in zip(bw, F)]
    # a resonator's peak from a sawtooth goes as input / bandwidth, so the input is level * bandwidth
    words += [fraction(min(0.499, l * w * 0.0052)) for l, w in zip(L, bw)]
    words += [fraction(min(0.499, av)), fraction(min(0.499, ah)), coefficient(ff), fraction(min(0.5, fq)),
              fraction(min(0.499, af))]
    return words + [round(ms / UNIT), flags]


def vowel(f1, f2, f3, l2=0.7, l3=0.35, **kw):
    return seg((f1, f2, f3), (1.0, l2, l3), av=0.45, **kw)


V = {"IY": (270, 2290, 3010, 0.6, 0.5), "IH": (390, 1990, 2550, 0.6, 0.45), "EH": (530, 1840, 2480, 0.65, 0.4),
     "AE": (660, 1720, 2410, 0.75, 0.4), "AX": (500, 1500, 2500, 0.55, 0.3), "AH": (640, 1190, 2390, 0.7, 0.3),
     "AA": (730, 1090, 2440, 0.8, 0.25), "OH": (590, 880, 2540, 0.75, 0.2), "AO": (570, 840, 2410, 0.7, 0.2),
     "UH": (440, 1020, 2240, 0.55, 0.2), "UW": (300, 870, 2240, 0.45, 0.15), "ER": (490, 1350, 1690, 0.7, 0.5)}
DIPHTHONGS = {"EY": ("EH", "IY"), "AY": ("AA", "IH"), "OY": ("AO", "IH"), "AW": ("AA", "UH"), "OW": ("AX", "UW"),
              "IA": ("IH", "AX"), "EA": ("EH", "AX"), "UA": ("UH", "AX")}
# fricative noise: (centre, q, level)
HISS = {"F": (4500, 0.5, 0.14), "TH": (6000, 0.5, 0.11), "S": (6500, 0.14, 0.13), "SH": (2700, 0.18, 0.14)}
VOICED = {"V": "F", "DH": "TH", "Z": "S", "ZH": "SH"}
SONORANT = {"M": ((250, 1100, 2200), (0.9, 0.12, 0.05)), "N": ((250, 1600, 2600), (0.9, 0.1, 0.07)),
            "NG": ((250, 2100, 2700), (0.9, 0.1, 0.05)), "L": ((360, 1100, 2800), (0.9, 0.35, 0.15)),
            "R": ((320, 1060, 1400), (0.9, 0.45, 0.35)), "W": ((290, 610, 2150), (0.9, 0.35, 0.05)),
            "Y": ((260, 2200, 3000), (0.8, 0.4, 0.3))}
# stops: burst noise, and the formants the mouth is leaving (the glide into the vowel is what names the place)
PLACE = {"P": ((900, 0.5, 0.25), (400, 900, 2300)), "T": ((4500, 0.3, 0.3), (400, 1700, 2600)),
         "K": ((1900, 0.15, 0.26), (400, 2100, 2600))}


def phoneme(name):
    if name == "PA":
        return [seg()]
    if name in V:
        return [vowel(*V[name][:3], *V[name][3:])]
    if name in DIPHTHONGS:
        a, b = (V[x] for x in DIPHTHONGS[name])
        return [vowel(*a[:3], *a[3:], ms=90), vowel(*b[:3], *b[3:], flags=GLIDE)]
    if name in HISS:
        return [seg(fric=HISS[name])]
    if name in VOICED:
        c, q, l = HISS[VOICED[name]]
        return [seg((280, 1500, 2500), (0.6, 0.12, 0.06), av=0.22, fric=(c, q, l * 1.4))]
    if name == "HH":
        return [seg((550, 1500, 2500), (0.8, 0.6, 0.4), ah=0.3, bw=(120, 160, 220))]
    if name in SONORANT:
        F, L = SONORANT[name]
        return [seg(F, L, av=0.4)]
    voiced = name in "BDG"
    if name in ("CH", "JH"):
        v = 0.25 if name == "JH" else 0.0
        return [seg((250, 1700, 2600), (0.3 if v else 0, 0, 0), av=v / 2, ms=45, flags=BUSY | SELF),
                seg((300, 1800, 2600), fric=(3800, 0.3, 0.15), av=v, ms=12, flags=BUSY | SELF | SNAP),
                seg((300, 1800, 2600), (0.3 if v else 0, 0.05, 0), av=v, fric=(2700, 0.18, 0.14 if not v else 0.09),
                    ms=85 if not v else 60, flags=LAST | SELF)]
    burst, F = PLACE[{"B": "P", "D": "T", "G": "K"}.get(name, name)]
    closure = seg((200, F[1], F[2]), (0.35 if voiced else 0, 0, 0), av=0.2 if voiced else 0.0, ms=50 if voiced else 60,
                  flags=BUSY | SELF)
    pop = seg(F, (0.5 if voiced else 0, 0.2 if voiced else 0, 0), av=0.3 if voiced else 0.0,
              fric=(burst[0], burst[1], burst[2] * (0.7 if voiced else 1)), ms=10, flags=BUSY | SELF | SNAP)
    after = (seg(F, (0.8, 0.5, 0.2), av=0.35, ms=25, flags=LAST | SELF) if voiced else
             seg(F, (0.5, 0.45, 0.3), ah=0.2, ms=35, flags=LAST | SELF, bw=(120, 160, 220)))
    return [closure, pop, after]


def table():
    words = []
    for name in NAMES:
        segs = phoneme(name)
        segs += [[0] * 16] * (3 - len(segs))
        words += [w for s in segs for w in s]
    return words


# ---------------------------------------------------------------- the program

a = []
free = [0x2010]
words = {}


def var(name, n=1):
    if name not in words:
        words[name] = free[0]
        free[0] += n
    return words[name]


def D(name, off=0):
    return f"DM(${var(name) + off:04X})"


def line(*texts):
    a.extend(texts)


def label(name):
    a.append(f"{name}:")


def store(name, value, off=0):
    line(f"AX0 = ${value & 0xFFFF:04X}", f"{D(name, off)} = AX0")


def copy(dst, src, off=0):
    line(f"AX0 = {D(src)}", f"{D(dst, off)} = AX0")


def test(name, value=0):
    """Flags from word - value."""
    line(f"AX0 = {D(name)}", f"AY0 = ${value & 0xFFFF:04X}", "AR = AX0 - AY0")


CUR, TGT = var("cur", 16), var("tgt", 16)
C = {p: CUR + i for i, p in enumerate(PARAMS)}

a.append(".org $1000")
label("start")
line("@init")
store("phase", 0)

label("main")
line("AX0 = DM($3DF1)", "AR = AX0", "IF EQ JUMP main", "AX0 = $0000", "DM($3DF1) = AX0")

# ---- a note
line(f"AX0 = DM(${NOTE:04X})", "AY0 = $FFFF", "AR = AX0 - AY0", "IF EQ JUMP nonote")
line(f"DM(${NOTE:04X}) = AY0", "AY0 = $00FF", "AR = AX0 AND AY0", f"{D('vel')} = AR")
line("SR = LSHIFT AR BY 0 (LO)", "SI = AX0", "SR = LSHIFT SI BY -8 (LO)", f"{D('new')} = SR0")
line(f"AX0 = {D('vel')}", "AR = AX0", "IF EQ JUMP noteoff")
line(f"AX0 = {D('new')}", f"AY0 = ${FIRST_NOTE:04X}", "AR = AX0 - AY0", "IF LT JUMP nonote", f"AY0 = ${len(NAMES):04X}",
     f"{D('ph')} = AR", "AR = AR - AY0", "IF GE JUMP nonote")
line(f"AX0 = {D('busy')}", "AR = AX0", "IF EQ JUMP startnow")
copy("pend", "new")
copy("pendph", "ph")
copy("pendvel", "vel")
store("pendoff", 0)
line("JUMP nonote")
label("startnow")
store("dup", 0)
line(f"AX0 = {D('new')}", f"AY0 = {D('note')}", "AR = AX0 - AY0", "IF NE JUMP notdup")
store("dup", 1)
label("notdup")
copy("note", "new")
copy("curph", "ph")
copy("curvel", "vel")
line("CALL begin", "JUMP nonote")

label("noteoff")
line(f"AX0 = {D('new')}", f"AY0 = {D('pend')}", "AR = AX0 - AY0", "IF NE JUMP offcur")
store("pendoff", 1)
line("JUMP nonote")
label("offcur")
line(f"AX0 = {D('new')}", f"AY0 = {D('note')}", "AR = AX0 - AY0", "IF NE JUMP nonote")
line(f"AX0 = {D('dup')}", "AR = AX0", "IF EQ JUMP released")
store("dup", 0)
line("JUMP nonote")
label("released")
store("note", 0)
line(f"AX0 = {D('flags')}", f"AY0 = ${SELF | BUSY:04X}", "AR = AX0 AND AY0", "IF NE JUMP nonote")
line("CALL quiet")
store("timer", 0)
label("nonote")

# ---- a controller
line(f"AX0 = DM(${CC:04X})", "AY0 = $FFFF", "AR = AX0 - AY0", "IF EQ JUMP nocc")
line(f"DM(${CC:04X}) = AY0", "AY0 = $007F", "AR = AX0 AND AY0", "MX0 = AR", "SI = AX0", "SR = LSHIFT SI BY -8 (LO)", "AX1 = SR0")
for number, name in ((1, "cc_int"), (12, "cc_vol"), (14, "cc_pitch"), (15, "cc_speed"), (16, "cc_size"), (120, "cc_off"),
                     (123, "cc_off")):
    line(f"AY0 = ${number:04X}", "AR = AX1 - AY0", f"IF EQ JUMP {name}")
line("JUMP nocc")
label("cc_int")
line("SI = MX0", "SR = LSHIFT SI BY 9 (LO)", f"{D('inton')} = SR0", "JUMP nocc")
label("cc_vol")
line("SI = MX0", "SR = LSHIFT SI BY 8 (LO)", f"{D('vol')} = SR0", "JUMP nocc")
label("cc_pitch")
line(f"AY0 = ${PITCH:04X}", "AR = MX0", "AR = AR + AY0", "I4 = AR", "AX0 = DM(I4,M4)", f"{D('base')} = AX0", "JUMP nocc")
label("cc_speed")
line("SI = MX0", "SR = LSHIFT SI BY -2 (LO)", "AR = SR0", "IF NE JUMP spdok", "AR = $0001")
label("spdok")
line(f"{D('speed')} = AR", "JUMP nocc")
label("cc_size")
line("SI = MX0", "SR = LSHIFT SI BY 7 (LO)", "AY0 = $6000", "AR = SR0 + AY0", f"{D('size')} = AR", "JUMP nocc")
label("cc_off")
store("note", 0)
store("pend", 0)
store("busy", 0)
store("timer", 0)
store("flags", 0)
line("CALL quiet")
label("nocc")

# ---- control rate: one parameter moved toward its target each sample; on the other two, time and pitch
line(f"AX0 = {D('count')}", "AY0 = $0001", "AR = AX0 + AY0", f"{D('count')} = AR", "AY0 = $000F", "AR = AR AND AY0",
     "AX1 = AR", "AY0 = $000E", "AR = AX1 - AY0", "IF EQ JUMP tick", "AY0 = $000F", "AR = AX1 - AY0", "IF EQ JUMP pitch")
line(f"AX0 = {D('flags')}", f"AY0 = ${GLIDE:04X}", "AR = AX0 AND AY0", "IF EQ JUMP move",
     f"AX0 = {D('count')}", "AY0 = $0070", "AR = AX0 AND AY0", "IF NE JUMP control_done")
label("move")
line(f"AY0 = ${CUR:04X}", "AR = AX1 + AY0", "I3 = AR", f"AY0 = ${TGT:04X}", "AR = AX1 + AY0", "I4 = AR",
     "AX0 = DM(I4,M4)", "AY0 = DM(I3,M3)", "AR = AX0 - AY0", "SR = ASHIFT AR BY -4 (LO)", "AR = SR0 + AY0",
     "DM(I3,M3) = AR", "JUMP control_done")

label("tick")                           # every 16 samples; time moves every fourth of them (64 samples)
line(f"AX0 = {D('count')}", "AY0 = $0030", "AR = AX0 AND AY0", "IF NE JUMP control_done")
line(f"AX0 = {D('timer')}", "AR = AX0", "IF EQ JUMP contour", f"AY0 = {D('speed')}", "AR = AX0 - AY0",
     f"{D('timer')} = AR", "IF GT JUMP contour")
store("timer", 0)
line("CALL advance")
label("contour")                        # pitch falls through a sentence; a new one starts after 0.4 s of nothing
line(f"AX0 = {D('note')}", f"AY0 = {D('busy')}", "AR = AX0 OR AY0", "IF EQ JUMP silent")
store("gap", 0)
line(f"AX0 = {D('decl')}", "AY0 = $0004", "AR = AX0 - AY0", f"{D('decl')} = AR", "AY0 = $F000", "AR = AR - AY0",
     "IF GE JUMP control_done")
store("decl", 0xF000)
line("JUMP control_done")
label("silent")
line(f"AX0 = {D('gap')}", "AY0 = $0001", "AR = AX0 + AY0", f"{D('gap')} = AR", "AY0 = $0114", "AR = AR - AY0",
     "IF LT JUMP control_done")
store("gap", 0x0114)
store("decl", 0x1800)
line("JUMP control_done")

label("pitch")                          # step = base, bent, with the sentence's contour and the stress
line(f"MX0 = {D('decl')}", f"AX0 = {D('curvel')}", "AY0 = $0050", "AR = AX0 - AY0", "SR = LSHIFT AR BY 6 (LO)",
     "AY0 = MX0", "AR = SR0 + AY0", "MX0 = AR", f"MY0 = {D('inton')}", "MR = MX0 * MY0 (SU)",
     "MX0 = MR1", f"MY0 = {D('base')}", "MR = MX0 * MY0 (SU)", "SR = ASHIFT MR1 BY 1 (LO)",
     f"AY0 = {D('base')}", "AR = SR0 + AY0", "MY0 = AR",
     f"AX0 = DM(${BEND:04X})", "AY0 = $4000", "AR = AX0 - AY0", "MX0 = AR", "MR = MX0 * MY0 (SU)",
     "SR = ASHIFT MR1 BY 1 (LO)", "AY0 = MY0", "AR = SR0 + AY0", f"{D('step')} = AR")
label("control_done")

# ---- the two sources
line(f"MX0 = {D('noise')}", "MY0 = $6255", "MR = MX0 * MY0 (UU)", "AX0 = MR0", "AY0 = $3619", "AR = AX0 + AY0",
     f"{D('noise')} = AR", "SR = ASHIFT AR BY -2 (LO)", f"{D('hiss')} = SR0")
line(f"AX0 = {D('phase')}", f"AY0 = {D('step')}", "AR = AX0 + AY0", f"{D('phase')} = AR",
     "SR = ASHIFT AR BY -1 (LO)", "MX0 = SR0", f"MY0 = DM(${C['av']:04X})", "MR = MX0 * MY0 (SU)",
     f"MX1 = {D('hiss')}", f"MY1 = DM(${C['ah']:04X})", "MR = MR + MX1 * MY1 (SU)",
     "SR = ASHIFT MR1 BY 1 (LO)", f"{D('exc')} = SR0")
line("ENA AR_SAT")


def resonator(n, f, q, source, amp):
    """One state variable band pass: f is half of 2 sin(w/2), so each product by it is taken twice."""
    low, band = f"low{n}", f"band{n}"
    line(f"MX0 = {D(source)}", f"MY0 = DM(${C[amp]:04X})", "MR = MX0 * MY0 (SU)", "MX1 = MR1",       # the input
         f"MX0 = {D(band)}", f"MY0 = DM(${C[f]:04X})", "MR = MX0 * MY0 (SU)", "MR = MR + MX0 * MY0 (SU)",
         f"AY0 = {D(low)}", "AR = MR1 + AY0", f"{D(low)} = AR",                                       # low
         "AY0 = AR", "AR = MX1 - AY0" if False else "AX0 = MX1", "AR = AX0 - AY0", "AY0 = AR",
         f"MY1 = DM(${C[q]:04X})", "MR = MX0 * MY1 (SU)", "AR = AY0 - MR1",                           # high
         "MX1 = AR", "MR = MX1 * MY0 (SU)", "MR = MR + MX1 * MY0 (SU)",
         "AY0 = MX0", "AR = MR1 + AY0", f"{D(band)} = AR")


resonator(1, "f1", "q1", "exc", "a1")
line(f"{D('sum')} = AR")
resonator(2, "f2", "q2", "exc", "a2")
line(f"AY0 = {D('sum')}", "AR = AR + AY0", f"{D('sum')} = AR")
resonator(3, "f3", "q3", "exc", "a3")
line(f"AY0 = {D('sum')}", "AR = AR + AY0", f"{D('sum')} = AR")
# a voiced hiss comes and goes with the voice
line(f"AX0 = DM(${C['av']:04X})", "AY0 = $1000", "AR = AX0 - AY0", "IF LT JUMP steady",
     f"AX0 = {D('phase')}", "AR = AX0", "IF GE JUMP steady", f"AX0 = {D('hiss')}", "SR = ASHIFT AX0 BY 0 (LO)" if False else
     "SI = AX0", "SR = ASHIFT SI BY -2 (LO)", f"{D('hiss')} = SR0")
label("steady")
resonator(4, "ff", "fq", "hiss", "af")
line(f"AY0 = {D('sum')}", "AR = AR + AY0", "MX0 = AR")
# level: velocity and volume, then four times over
line(f"MY0 = {D('gain')}", "MR = MX0 * MY0 (SU)", "AR = MR1 + MR1" if False else "AX0 = MR1", "AY0 = MR1",
     "AR = AX0 + AY0", "AY0 = AR", "AR = AR + AY0", "MX0 = AR", f"MY0 = {D('vol')}", "MR = MX0 * MY0 (SU)",
     "SR = ASHIFT MR1 BY 1 (LO)", "AY0 = SR0",
     "AX0 = DM($3FCE)", "AR = AX0 + AY0", "DM($3FCE) = AR", "AX0 = DM($3FCC)", "AR = AX0 + AY0", "DM($3FCC) = AR")
line("DIS AR_SAT")
line(f"AX0 = DM(${LEAVE:04X})", "AR = AX0", "IF EQ JUMP main", "JUMP $0069")

# ---- start the current phoneme (curph, curvel)
label("begin")
line(f"MX0 = {D('curph')}", "MY0 = $0030", "MR = MX0 * MY0 (UU)", f"AY0 = ${TABLE:04X}", "AR = MR0 + AY0",
     f"{D('segptr')} = AR")
line(f"SI = {D('curvel')}", "SR = LSHIFT SI BY 7 (LO)", "AY0 = $1800", "AR = SR0 + AY0", f"{D('gain')} = AR")

# load the segment at segptr: fourteen targets (the four pitches of the filters scaled by the voice's size), time, flags
label("load")
line(f"AX0 = {D('segptr')}", "I4 = AX0", f"MY0 = {D('size')}")
for i, p in enumerate(PARAMS):
    if p in ("f1", "f2", "f3", "ff"):
        line("MX0 = DM(I4,M4)", "MR = MX0 * MY0 (SU)", "SR = ASHIFT MR1 BY 1 (LO)", f"DM(${TGT + i:04X}) = SR0")
    else:
        line("AX0 = DM(I4,M4)", f"DM(${TGT + i:04X}) = AX0")
line("AX0 = DM(I4,M4)", f"{D('timer')} = AX0", "AX0 = DM(I4,M4)", f"{D('flags')} = AX0",
     f"AY0 = ${BUSY:04X}", "AR = AX0 AND AY0", f"{D('busy')} = AR",
     f"AY0 = ${SNAP:04X}", "AR = AX0 AND AY0", "IF EQ RTS", f"AX0 = DM(${TGT + PARAMS.index('af'):04X})",
     f"DM(${C['af']:04X}) = AX0", "RTS")

# silence, the filters left where they are
label("quiet")
line("AX0 = $0000", *[f"DM(${TGT + PARAMS.index(p):04X}) = AX0" for p in ("av", "ah", "af")], "RTS")

# a timed segment has run out
label("advance")
line(f"AX0 = {D('flags')}", f"AY0 = ${LAST:04X}", "AR = AX0 AND AY0", "IF NE JUMP finished")
line(f"AX0 = {D('segptr')}", "AY0 = $0010", "AR = AX0 + AY0", f"{D('segptr')} = AR", "CALL load")
line(f"AX0 = {D('note')}", "AR = AX0", "IF NE JUMP stillheld", f"AX0 = {D('flags')}", f"AY0 = ${SELF | BUSY:04X}",
     "AR = AX0 AND AY0", "IF NE JUMP stillheld", f"AX0 = {D('timer')}", "AR = AX0", "IF NE JUMP stillheld")
store("timer", round(80 / UNIT))
line(f"AX0 = {D('flags')}", f"AY0 = ${LAST:04X}", "AR = AX0 OR AY0", f"{D('flags')} = AR")
label("stillheld")
# a waiting phoneme need not sit out the breath after a stop
line(f"AX0 = {D('busy')}", "AR = AX0", "IF NE RTS", f"AX0 = {D('pend')}", "AR = AX0", "IF EQ RTS",
     f"AX0 = {D('flags')}", f"AY0 = ${LAST:04X}", "AR = AX0 AND AY0", "IF EQ JUMP expired", f"AX0 = {D('timer')}",
     "SR = LSHIFT AR BY 0 (LO)" if False else "SI = AX0", "SR = LSHIFT SI BY -1 (LO)", f"{D('timer')} = SR0", "RTS")
label("expired")
line("RTS")
label("finished")
store("busy", 0)
store("flags", 0)
line(f"AX0 = {D('pend')}", "AR = AX0", "IF EQ JUMP quiet")
copy("note", "pend")
copy("curph", "pendph")
copy("curvel", "pendvel")
store("pend", 0)
line("CALL begin")
# let go already: give it 80 ms and then silence
line(f"AX0 = {D('pendoff')}", "AR = AX0", "IF EQ RTS")
store("note", 0)
line(f"AX0 = {D('timer')}", "AR = AX0", "IF NE RTS")
store("timer", round(80 / UNIT))
store("flags", LAST)
line("RTS")


def init():
    out = [f"I4 = ${TABLE:04X}"] + [f"DM(I4,M4) = ${w:04X}" for w in table()]
    out += [f"I4 = ${PITCH:04X}"] + [f"DM(I4,M4) = ${min(0x3FFF, round(55 * 2 ** (n / 32) * 65536 / RATE)):04X}"
                                    for n in range(128)]
    out += ["AX0 = $0000"] + [f"DM(${x:04X}) = AX0" for x in range(0x2010, free[0])]
    start = seg()
    for i in range(14):
        out += [f"AX0 = ${start[i]:04X}", f"DM(${CUR + i:04X}) = AX0", f"DM(${TGT + i:04X}) = AX0"]
    step = round(110 * 65536 / RATE)
    for name, value in (("base", step), ("step", step), ("inton", 40 << 9), ("vol", 100 << 8), ("speed", 16),
                        ("size", 0x8000), ("gain", 0x4000), ("decl", 0x1800), ("curvel", 80), ("noise", 0x1234)):
        out += [f"AX0 = ${value:04X}", f"{D(name)} = AX0"]
    for address, value in ((NOTE, 0xFFFF), (CC, 0xFFFF), (BEND, 0x4000)):
        out += [f"AX0 = ${value:04X}", f"DM(${address:04X}) = AX0"]
    return out


i = a.index("@init")
a[i:i + 1] = init()

if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "speech.asm")
    with open(out, "w", newline="\n") as f:
        f.write("; Written by gen_speech.py: edit that, not this.\n" + "\n".join(a) + "\n")
