#!/usr/bin/env python3
"""Write kit606.asm: the ten voices of a TT-606 in place of the Drum Station's mixing loop.

Every sound is synthesised; no sample is used. Pitches, times and balance were measured from our own recordings of our
TT-606. The hats and the cymbal share one metal source (three sawtooths, differenced twice, into a resonator), the
method of the "max 606" kit in <https://github.com/jonnosan/virtualizer-303>. The stock CPU is unchanged: it still sets a bit for each drum it starts and
writes where it goes and how loud (velocity, level, pan and separate outputs), and this program reads those.

The unit's sound knobs work too: each shows up as one value in what the CPU writes for a hit, so it is read and turned
into a pitch, a length or a level when the drum is struck, and costs nothing while it sounds. Knobs in the middle give
the TT-606 sound; the ends follow the range its Tone control has, or the Drum Station's own decay range.

    python gen_606.py [kit606.asm]
"""
import math
import os
import sys

RATE = 44100.0                  # measured on the unit

# Each voice's level (a fraction of full scale) and how many times it is added into its buses. The stock program's
# own gain differs a lot from slot to slot (the hats' is about a quarter of the bass drum's), and these make up for
# it, so that with the factory settings the voices balance as on the TT-606. Set by measuring in the emulator.
LEVEL = {"bd": (0.70, 1), "sd": (0.61, 1), "lt": (0.96, 1), "mt": (0.80, 1), "ht": (0.81, 1), "rs": (0.78, 2),
         "cp": (0.90, 1), "hh": (0.90, 4), "cy": (0.66, 5)}


def inc(hz):
    return round(hz * 65536 / RATE)


def decay(tau):
    """What leaves a 32-bit envelope each fourth sample, as a fraction of 65536, for a time constant of tau seconds."""
    return max(1, round(4 * 65536 / (tau * RATE)))


def samples(ms):
    return round(ms * RATE / 1000)


def fraction(x):
    return min(0xFFFF, max(0, round(x * 65536)))


# voice: ((register, bit, where the stock CPU writes that slot's bus and gain words), ...): one for each of its kits
M0, M1 = 0x3FDE, 0x3FDF
SLOTS = {"bd": ((M0, 1, 0x3028), (M0, 7, 0x30F0)), "sd": ((M0, 0, 0x3001), (M0, 6, 0x30D0)),
         "lt": ((M0, 2, 0x3040), (M0, 8, 0x3108)), "mt": ((M0, 3, 0x3070), (M0, 9, 0x3120)),
         "ht": ((M1, 4, 0x3290), (M1, 5, 0x32B0)), "rs": ((M0, 11, 0x3170), (M0, 14, 0x31D0)),
         "cp": ((M0, 12, 0x3190), (M1, 0, 0x3210)), "hh": ((M0, 4, 0x30A0), (M0, 5, 0x30B8)),
         "cy": ((M1, 2, 0x3250), (M1, 3, 0x3270), (M0, 10, 0x313A))}

a = []
words = {}
free = [0x2008]


def var(name, n=1):
    if name not in words:
        words[name] = free[0]
        free[0] += n
    return words[name]


def line(text, note=""):
    a.append(f"        {text}" + (f"{' ' * max(1, 32 - len(text))}; {note}" if note else ""))


def label(name):
    a.append(f"{name}:")


def D(name, off=0):
    return f"DM(${var(name) + off:04X})"


def setv(name, value, off=0):
    line(f"AX0 = ${value & 0xFFFF:04X}")
    line(f"{D(name, off)} = AX0")


def env(name):
    """A 32-bit envelope: high word, low word, and what leaves it each sample."""
    var(name, 3)
    return name


def strike(name, value, tau=None):
    setv(env(name), value)
    setv(name, 0, 1)
    setv(name, decay(tau) if tau else 0, 2)


def fade(name):
    """env -= env_high * k / 65536, on 32 bits."""
    line(f"MX0 = {D(name)}")
    line(f"MY0 = {D(name, 2)}")
    line("MR = MX0 * MY0 (UU)")
    line(f"AX0 = {D(name, 1)}")
    line("AY0 = MR0")
    line("AR = AX0 - AY0")
    line(f"{D(name, 1)} = AR")
    line(f"AX0 = {D(name)}")
    line("AY0 = MR1")
    line("AR = AX0 - AY0 + C - 1")
    line(f"{D(name)} = AR")


def times(name, level):
    """MX1 = MX1 * the word at name (a fraction of full scale)."""
    line(f"MY1 = {level}")
    line("MR = MX1 * MY1 (SU)")
    line("MX1 = MR1")


def phase(name, step):
    """AR = the phase, moved on by step (a register or a number already in AY0)."""
    line(f"AX0 = {D(name)}")
    line("AR = AX0 + AY0")
    line(f"{D(name)} = AR")


def lookup(target):
    """target = the sine at the phase in AR (the kick's wave table)."""
    line("SR = LSHIFT AR BY -8 (LO)")
    line("AY0 = $0500")
    line("AR = SR0 + AY0")
    line("I4 = AR")
    line(f"{target} = DM(I4,M4)")


def sine(name, step, sweep=None, depth=0.0):
    """MX1 = a sine whose step per sample is in the word step; with sweep, depth hertz higher at the start."""
    if sweep:
        line(f"MX0 = {D(sweep)}")
        line(f"MY0 = ${inc(depth):04X}")
        line("MR = MX0 * MY0 (UU)")
        line(f"AY0 = {D(step)}")
        line("AR = MR1 + AY0")
        line("AY0 = AR")
    else:
        line(f"AY0 = {D(step)}")
    phase(name, "AY0")
    lookup("MX1")


def send(voice):
    level, count = LEVEL[voice]
    times(voice, f"${fraction(level):04X}")
    mix(voice, count)


def mix(voice, count):
    """MX1 into the voice's two buses, count times its gain (added up in MR, which saturates at the end)."""
    line(f"I4 = ${var(voice + 'out', 4):04X}")
    line("ENA AR_SAT")
    for _ in range(2):
        line("AX0 = DM(I4,M4)")
        line("I3 = AX0")
        line("MY1 = DM(I4,M4)")
        line("MR = MX1 * MY1 (SU)")
        for _ in range(count - 1):
            line("MR = MR + MX1 * MY1 (SU)")
        line("IF MV SAT MR")
        line("AY0 = DM(I3,M3)")
        line("AR = MR1 + AY0")
        line("DM(I3,M3) = AR")
    line("DIS AR_SAT")


def s16(x):
    return (x + 0x8000) % 0x10000 - 0x8000


def scaled():
    """SR0 = MR >> 8."""
    line("SR = ASHIFT MR1 BY 8 (LO)")
    line("SR = SR OR LSHIFT MR0 BY -8 (LO)")


def linear(name, address, ends):
    """A knob whose word the CPU moves evenly: ends = ((word, value) at CC 0, 64 and 127), a slope on each side."""
    (w0, o0), (w64, o64), (w127, o127) = ends
    slope = {True: 0.0, False: 0.0}
    for w, o in ((w0, o0), (w127, o127)):
        d = s16(w - w64)
        if d:
            slope[d > 0] = (o - o64) / d
    biggest = max(abs(m) for m in slope.values())
    assert biggest < 127, (name, slope)
    fine = biggest < 0.45                   # a gentle slope is held in 65536ths and the product's high word taken
    unit = 65536 if fine else 256
    tag = f"knob{len(a)}"
    line(f"AX0 = DM(${address:04X})", f"knob: {name}")
    line(f"AY0 = ${w64:04X}")
    line("AR = AX0 - AY0")
    line("MX0 = AR")
    line("AX0 = AR")
    line("AR = AX0")
    line(f"MY0 = ${round(slope[True] * unit) & 0xFFFF:04X}")
    line(f"IF GE JUMP {tag}")
    line(f"MY0 = ${round(slope[False] * unit) & 0xFFFF:04X}")
    label(tag)
    line("MR = MX0 * MY0 (SS)")
    if not fine:
        scaled()
    line(f"AY0 = ${o64 & 0xFFFF:04X}")
    line(f"AR = {'MR1' if fine else 'SR0'} + AY0")
    line(f"{D(name)} = AR")


def decaying(name, address, middle, ours):
    """A decay knob: the word is minus the rate of the Drum Station's own envelope, and ours moves in proportion."""
    line(f"AY0 = DM(${address:04X})", f"knob: {name}")
    line("AX0 = $0000")
    line("AR = AX0 - AY0")
    line("MX0 = AR")
    line(f"MY0 = ${round(ours / (0x10000 - middle) * 256):04X}")
    line("MR = MX0 * MY0 (UU)")
    scaled()
    line(f"{D(name)} = SR0")


def amount(name, address, middle, ours):
    """A level knob: our value moves in proportion to the word."""
    line(f"MX0 = DM(${address:04X})", f"knob: {name}")
    line(f"MY0 = ${round(ours / middle * 256):04X}")
    line("MR = MX0 * MY0 (UU)")
    scaled()
    line(f"{D(name)} = SR0")


def strike_by(name, value, rate):
    """strike(), with the decay a knob has set."""
    setv(env(name), value)
    setv(name, 0, 1)
    line(f"AX0 = {D(rate)}")
    line(f"{D(name, 2)} = AX0")


def bright(hz):
    """The metal resonator's first coefficient for a centre of hz."""
    return fraction(2 * 0.82 * math.cos(2 * math.pi * hz / RATE))


def cutoff(hz):
    return fraction(2 * math.sin(math.pi * hz / RATE))


def knots(words_, values):
    return tuple(zip(words_, values))


METAL = (bright(7000), bright(8000), bright(9500))
CLAP = (cutoff(1300), cutoff(1800), cutoff(2500))
HOLD = tuple(round(samples(ms) / 16) for ms in (40, 100, 350))      # how long an open hat holds, in 16s of samples
# The words of each drum's block that carry a knob, at CC 0, 64 and 127 (found by turning each knob in the emulator):
# (offset, words) for pitches and levels, (offset, word at the middle) for decays; keyed by the block's address.
TUNE = {0x3028: (8, (0x0119, 0x012C, 0x013E)), 0x30F0: (9, (0x0031, 0x0045, 0x0060)),
        0x3001: (7, (0x00B0, 0x0106, 0x0158)), 0x30D0: (6, (0x016B, 0x0202, 0x02D2)),
        0x3040: (7, (0xBC00, 0x7C58, 0x5DE3)), 0x3108: (8, (0x0078, 0x0084, 0x008F)),
        0x3070: (7, (0xB0F4, 0x5CA0, 0x49DF)), 0x3120: (8, (0x00B8, 0x00D0, 0x00E7)),
        0x3290: (7, (0x7B91, 0x5896, 0x3BEB)), 0x32B0: (8, (0x0108, 0x0120, 0x013F)),
        0x3170: (11, (0x0B50, 0x0800, 0x05B0)), 0x31D0: (11, (0x05A8, 0x0400, 0x02D8)),
        0x3190: (11, (0x87C0, 0x6000, 0x4440)), 0x3210: (11, (0x87C0, 0x6000, 0x4440)),
        0x3250: (7, (0xC300, 0x9080, 0x5D00)), 0x3270: (7, (0xBC00, 0x8980, 0x5A80)),
        0x313A: (17, (0x5FA0, 0x52AD, 0x26D9))}
HAT_TUNE = {"closed": (7, (0x2D40, 0x2000, 0x16C0)), "open": (7, (0x87C0, 0x6000, 0x4440))}
DECAY = {0x3028: (16, 0xFFE3), 0x30F0: (12, 0xFF97), 0x3040: (17, 0xFFF0), 0x3108: (16, 0xFFC5),
         0x3070: (17, 0xFFDF), 0x3120: (16, 0xFF9C), 0x3290: (17, 0xFFDB), 0x32B0: (16, 0xFF66),
         0x30A0: (13, 0xFF80), 0x30B8: (13, 0xFF80), 0x3250: (13, 0xFFDD), 0x3270: (13, 0xFFDD), 0x313A: (27, 0xFFE0)}
OPEN_HOLD = {0x30A0: (13, (0xFFAE, 0xFFD5, 0xFFE1)), 0x30B8: (12, (0x0138, 0x0E08, 0x1726))}
SNAPPY = {0x3001: (23, 0x4700), 0x30D0: (14, 0x6510)}
TOMS = {"lt": (111, 132, 184, 0.041), "mt": (133, 163, 235, 0.038), "ht": (146, 196, 292, 0.034)}
# what every knob value is before the first hit has set it
DEFAULTS = {"bdi": inc(55), "bdk": decay(0.060), "sdi": inc(200), "sdv": 0x7800, "rsi": inc(500), "rsj": inc(1600),
            "cpf": CLAP[1], "ma1": METAL[1], "chk": decay(0.0165), "ohl": HOLD[1], "cyk": decay(0.160),
            **{n + "i": inc(TOMS[n][1]) for n in TOMS}, **{n + "k": decay(TOMS[n][3]) for n in TOMS}}


def tune(name, block, values):
    off, words_ = TUNE[block]
    linear(name, block + off, knots(words_, values))


def clock(voice):
    """Count the samples since the hit, up to 32767; AR = the count."""
    line(f"AX0 = {D(voice + 't')}")
    line("AY0 = $0001")
    line("AR = AX0 + AY0")
    line(f"{D(voice + 't')} = AR")


def at(voice, when, then):
    """Run then() on the one sample that is when ms after the hit."""
    skip = f"{voice}at{when}".replace(".", "_")
    line(f"AX0 = {D(voice + 't')}")
    line(f"AY0 = ${samples(when):04X}")
    line("AR = AX0 - AY0")
    line(f"IF NE JUMP {skip}")
    then()
    label(skip)


def on_hit(voice, block):
    if voice == "bd":
        tune("bdi", block, (inc(45), inc(55), inc(83)))
        decaying("bdk", block + DECAY[block][0], DECAY[block][1], decay(0.060))
        strike_by("bde", 0xFFFF, "bdk")
        setv("bdp", 0)
    elif voice == "sd":
        tune("sdi", block, (inc(150), inc(200), inc(280)))
        amount("sdv", block + SNAPPY[block][0], SNAPPY[block][1], 0x7800)
        strike("sdt", 0xFFFF, 0.029)
        strike("sdn", 0, 0.029)
        line(f"AX0 = {D('sdv')}")
        line(f"{D('sdn')} = AX0")
        strike("sds", 0xFFFF, 0.016)
        setv("sdp", 0)
    elif voice in TOMS:
        low, mid, high, tau = TOMS[voice]
        tune(voice + "i", block, (inc(low), inc(mid), inc(high)))
        decaying(voice + "k", block + DECAY[block][0], DECAY[block][1], decay(tau))
        strike_by(voice + "e", 0xFFFF, voice + "k")
        strike(voice + "s", 0xFFFF, 0.030)
        setv(voice + "p", 0)
    elif voice == "rs":
        tune("rsi", block, (inc(360), inc(500), inc(700)))
        tune("rsj", block, (inc(1150), inc(1600), inc(2250)))
        strike("rse", 0xFFFF)
        setv("rst", 0)
        setv("rsp", 0)
        setv("rsq", 0)
    elif voice == "cp":
        tune("cpf", block, CLAP)
        strike("cpe", 0x6000)
        strike("cpr", 0, 0.110)
        setv("cpt", 0)
    elif voice == "cy":
        tune("ma1", block, METAL)
        decaying("cyk", block + DECAY[block][0], DECAY[block][1], decay(0.160))
        strike("cyf", 0xD800, 0.020)
        strike_by("cyl", 0x27FF, "cyk")


a.append("; Written by gen_606.py: edit that, not this.")
a.append(".org $1000")
label("start")
a.append("@clear")
line("AX0 = DM($3FDE)", "what is sounding now does not count as a hit")
line(f"{D('prev0')} = AX0")
line("AX0 = DM($3FDF)")
line(f"{D('prev1')} = AX0")
label("main")
line("AX0 = DM($3DF1)", "the timer interrupt's once-a-sample flag")
line("AR = AX0")
line("IF EQ JUMP main")
line("AX0 = $0000")
line("DM($3DF1) = AX0")

for reg, n in ((M0, 0), (M1, 1)):
    line(f"AX0 = DM(${reg:04X})", "a mask bit going 0 to 1 is a hit")
    line(f"AY0 = {D(f'prev{n}')}")
    line(f"{D(f'prev{n}')} = AX0")
    line("AR = NOT AY0")
    line("AY0 = AR")
    line("AR = AX0 AND AY0")
    line(f"{D(f'rise{n}')} = AR")
line(f"AX0 = {D('rise0')}")
line(f"AY0 = {D('rise1')}")
line("AR = AX0 OR AY0")
line("IF EQ JUMP voices")
for voice, slots in SLOTS.items():
    for reg, bit, block in slots:
        skip = f"no{reg & 1}_{bit}"
        line(f"AX0 = {D(f'rise{reg & 1}')}")
        line(f"AY0 = ${1 << bit:04X}")
        line("AR = AX0 AND AY0")
        line(f"IF EQ JUMP {skip}")
        var(voice + "out", 4)
        for i in range(4):
            line(f"AX0 = DM(${block + i:04X})", "bus, gain, bus, gain" if i == 0 else "")
            line(f"{D(voice + 'out', i)} = AX0")
        if voice == "hh":
            # closed or open: one word of the block differs; which one and which bit depends on the slot
            word, flag = (block + 6, 0x8000) if bit == 4 else (block + 12, 0xFFFF)
            line(f"AX0 = DM(${word:04X})", "open or closed")
            line(f"AY0 = ${flag:04X}")
            line("AR = AX0 AND AY0")
            line(f"IF NE JUMP open{bit}")
            off, words_ = HAT_TUNE["closed"]
            linear("ma1", block + off, knots(words_, METAL))
            decaying("chk", block + DECAY[block][0], DECAY[block][1], decay(0.0165))
            strike_by("hhe", 0xC100, "chk")
            setv("hho", 0)
            line(f"JUMP {skip}")
            label(f"open{bit}")
            off, words_ = HAT_TUNE["open"]
            linear("ma1", block + off, knots(words_, METAL))
            off, words_ = OPEN_HOLD[block]
            linear("ohl", block + off, knots(words_, HOLD))
            strike("hhe", 0x5800, 0.160)
            setv("hho", 1)
            setv("hht", 0)
        else:
            on_hit(voice, block)
        label(skip)

label("voices")
line(f"MX0 = {D('noise')}", "noise: x = 25173 x + 13849")
line("MY0 = $6255")
line("MR = MX0 * MY0 (UU)")
line("AX0 = MR0")
line("AY0 = $3619")
line("AR = AX0 + AY0")
line(f"{D('noise')} = AR")


def voice_start(name, *envelopes):
    label(name)
    line(f"AX0 = {D(envelopes[0])}")
    for other in envelopes[1:]:
        line(f"AY0 = {D(other)}")
        line("AR = AX0 OR AY0")
        line("AX0 = AR")
    line("AR = AX0")
    line(f"IF EQ JUMP {name}_end")


# bass drum: a 55 Hz sine
voice_start("bd", env("bde"))
sine("bdp", "bdi")
times("bd", D("bde"))
send("bd")
label("bd_end")

# snare: a tone falling from 300 to 200 Hz, and noise between about 1.5 and 9 kHz
voice_start("sd", env("sdt"), env("sdn"))
line(f"MR1 = {D('noise')}")
line("SR = ASHIFT MR1 BY -1 (HI)")
line("AX0 = SR1")
line(f"AY0 = {D('sdlow')}", "highpass: hp = x - low, low += 0.2 hp")
line("AR = AX0 - AY0")
line("MX1 = AR")
line(f"{D('sdhp')} = AR")
line(f"MY1 = ${fraction(0.20):04X}")
line("MR = MX1 * MY1 (SU)")
line("AR = MR1 + AY0")
line(f"{D('sdlow')} = AR")
line(f"AX0 = {D('sdhp')}", "then lowpass")
line(f"AY0 = {D('sdlp')}")
line("AR = AX0 - AY0")
line("MX1 = AR")
line(f"MY1 = ${fraction(0.70):04X}")
line("MR = MX1 * MY1 (SU)")
line("AR = MR1 + AY0")
line(f"{D('sdlp')} = AR")
line("MX1 = AR")
times("sdn", D("sdn"))
line(f"{D('sdhp')} = MX1")
sine("sdp", "sdi", "sds", 105)
times("sdt", D("sdt"))
line(f"MY1 = ${fraction(0.36):04X}")
line("MR = MX1 * MY1 (SU)")
line("ENA AR_SAT")
line(f"AX0 = {D('sdhp')}", "the noise four times over")
line(f"AY0 = {D('sdhp')}")
line("AR = AX0 + AY0")
line("AX0 = AR")
line("AY0 = AR")
line("AR = AX0 + AY0")
line("AY0 = AR")
line("AX0 = MR1")
line("AR = AX0 + AY0")
line("DIS AR_SAT")
line("MX1 = AR")
send("sd")
label("sd_end")

# toms: a sine that falls a little in pitch
for name, depth in (("lt", 14), ("mt", 14), ("ht", 15)):
    voice_start(name, env(name + "e"))
    sine(name + "p", name + "i", name + "s", depth)
    times(name, D(name + "e"))
    send(name)
    label(name + "_end")

# rimshot: two short tones and a little noise, held 6 ms
voice_start("rs", env("rse"))
clock("rs")
at("rs", 6.0, lambda: setv("rse", decay(0.0024), 2))
sine("rsp", "rsi")
line("MR1 = MX1")
line("SR = ASHIFT MR1 BY -2 (HI)")
line(f"{D('rsmix')} = SR1")
sine("rsq", "rsj")
line("MR1 = MX1")
line("SR = ASHIFT MR1 BY -3 (HI)")
line("AX0 = SR1")
line(f"AY0 = {D('rsmix')}")
line("AR = AX0 + AY0")
line("AY0 = AR")
line(f"MR1 = {D('noise')}")
line("SR = ASHIFT MR1 BY -2 (HI)")
line("AR = SR1 + AY0")
line("MX1 = AR")
times("rs", D("rse"))
send("rs")
label("rs_end")

# clap: noise around 2 kHz in three bursts, 0, 7 and 19 ms, then a fade
voice_start("cp", env("cpe"), env("cpr"))
clock("cp")


def burst(value, tau=None):
    setv("cpe", value)
    setv("cpe", decay(tau) if tau else 0, 2)


at("cp", 7.0, lambda: burst(0xFFFF, 0.0062))
at("cp", 19.0, lambda: burst(0xB000))
at("cp", 32.0, lambda: (burst(0xB000, 0.009), setv("cpr", 0x0500)))
line(f"MR1 = {D('noise')}", "bandpass: hp = x - low - 0.8 band; band += f hp; low += f band")
line("SR = ASHIFT MR1 BY -2 (HI)")
line("AX0 = SR1")
line(f"AY0 = {D('cplow')}")
line("AR = AX0 - AY0")
line("AY0 = AR")
line(f"MX1 = {D('cpband')}")
line(f"MY1 = ${fraction(0.80):04X}")
line("MR = MX1 * MY1 (SU)")
line("AR = AY0 - MR1")
line("MX1 = AR")
line(f"MY1 = {D('cpf')}")
line("MR = MX1 * MY1 (SU)")
line(f"AY0 = {D('cpband')}")
line("AR = MR1 + AY0")
line(f"{D('cpband')} = AR")
line("MX1 = AR")
line("MR = MX1 * MY1 (SU)")
line(f"AY0 = {D('cplow')}")
line("AR = MR1 + AY0")
line(f"{D('cplow')} = AR")
line(f"MR1 = {D('cpband')}")
line("SR = ASHIFT MR1 BY 1 (HI)")
line("MX1 = SR1")
line(f"AX0 = {D('cpe')}")
line(f"AY0 = {D('cpr')}")
line("AR = AX0 + AY0")
line(f"{D('cpsum')} = AR")
times("cp", D("cpsum"))
send("cp")
label("cp_end")

# the metal source, only while a hat or the cymbal sounds
r = 0.82
label("metal")
line(f"AX0 = {D(env('hhe'))}")
line(f"AY0 = {D(env('cyf'))}")
line("AR = AX0 OR AY0")
line("AX0 = AR")
line(f"AY0 = {D(env('cyl'))}")
line("AR = AX0 OR AY0")
line("IF EQ JUMP done")
for i, hz in enumerate((623, 817, 1267.5)):
    line(f"AY0 = ${inc(hz):04X}", "three sawtooths" if not i else "")
    phase(f"m{i}", "AY0")
    line("MX0 = AR")
    line(f"MY0 = ${fraction(0.2):04X}")
    line(("MR = MR + " if i else "MR = ") + "MX0 * MY0 (SU)")
line(f"MX0 = {D('noise')}", "and a little noise")
line(f"MY0 = ${fraction(0.2):04X}")
line("MR = MR + MX0 * MY0 (SU)")
line("AX0 = MR1")
line(f"AY0 = {D('mx')}", "difference")
line(f"{D('mx')} = AX0")
line("AR = AX0 - AY0")
line("AX0 = AR")
line(f"AY0 = {D('md2')}", "and against two samples ago")
line(f"AY1 = {D('md1')}")
line(f"{D('md2')} = AY1")
line(f"{D('md1')} = AX0")
line("AR = AX0 - AY0")
line("MX0 = AR", "the resonator: y = 0.6 a + 2r cos w y1 - r^2 y2")
line(f"MY0 = ${fraction(0.6):04X}")
line("MR = MX0 * MY0 (SU)")
line(f"MX0 = {D('my1')}")
line(f"MY0 = {D('ma1')}")
line("MR = MR + MX0 * MY0 (SU)")
line(f"MX0 = ${fraction(r * r):04X}")
line(f"MY0 = {D('my2')}")
line("MR = MR - MX0 * MY0 (US)")
line("IF MV SAT MR")
line(f"AX0 = {D('my1')}")
line(f"{D('my2')} = AX0")
line(f"{D('my1')} = MR1")
line(f"{D('metalout')} = MR1")

voice_start("hh", env("hhe"))
clock("hh")
line(f"AX0 = {D('hho')}", "the open hat holds 100 ms, then is cut")
line("AR = AX0")
line("IF EQ JUMP hhplay")
line(f"SI = {D('ohl')}")
line("SR = LSHIFT SI BY 4 (LO)")
line("AY0 = SR0")
line(f"AX0 = {D('hht')}")
line("AR = AX0 - AY0")
line("IF NE JUMP hhplay")
setv("hhe", decay(0.020), 2)
label("hhplay")
line(f"MX1 = {D('metalout')}")
times("hh", D("hhe"))
send("hh")
label("hh_end")

voice_start("cy", env("cyf"), env("cyl"))
line(f"AX0 = {D('cyf')}")
line(f"AY0 = {D('cyl')}")
line("AR = AX0 + AY0")
line(f"{D('cysum')} = AR", "unsigned: the two never come to more than FFFF")
line(f"MX1 = {D('metalout')}")
line(f"MY1 = {D('cysum')}")
line("MR = MX1 * MY1 (SU)")
line("MX1 = MR1")
send("cy")
label("cy_end")

label("done")
# each envelope is moved on every fourth sample, a quarter of them at a time, so that no sample carries them all
GROUPS = (("bde", "sdt", "sdn", "sds"), ("lte", "lts", "mte", "mts"), ("hte", "hts", "rse", "hhe"), ("cpe", "cpr", "cyf", "cyl"))
line(f"AX0 = {D('tick')}")
line("AY0 = $0001")
line("AR = AX0 + AY0")
line(f"{D('tick')} = AR")
line("AY0 = $0003")
line("AR = AR AND AY0")
line("IF EQ JUMP group0")
line("AY0 = $0001")
for n in (1, 2):
    line("AR = AR - AY0")
    line(f"IF EQ JUMP group{n}")
for n in (3, 0, 1, 2):
    label(f"group{n}")
    for name in GROUPS[n]:
        fade(env(name))
    line("JUMP faded")
label("faded")
line("AX0 = DM($2002)", "asked to leave?")
line("AR = AX0")
line("IF EQ JUMP main")
line("JUMP $0069")

# every word of ours starts at 0, except that a bus address must always be a bus
for name in DEFAULTS:
    var(name)
clear = ["        AX0 = $0000"]
clear += [f"        DM(${address:04X}) = AX0" for address in range(0x2008, free[0])]
for name, value in DEFAULTS.items():
    clear += [f"        AX0 = ${value:04X}", f"        DM(${var(name):04X}) = AX0"]
for voice in SLOTS:
    for off, bus in ((0, 0x3FCE), (2, 0x3FCC)):
        clear += [f"        AX0 = ${bus:04X}", f"        DM(${words[voice + 'out'] + off:04X}) = AX0"]
a[a.index("@clear"):a.index("@clear") + 1] = clear

out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "kit606.asm")
with open(out, "w", newline="\n") as f:
    f.write("\n".join(a) + "\n")
