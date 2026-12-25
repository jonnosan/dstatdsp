#!/usr/bin/env python3
"""A small ADSP-2181 assembler for the Drum Station's sound chip.

    python asm.py prog.asm                    print address, word and source
    python asm.py --check listing.txt         reassemble a disassembly and compare every word

The syntax is that of MAME's disassembler (src/devices/cpu/adsp2100/2100dasm.cpp, BSD-3-Clause, Aaron Giles), from
which the encodings here were read. Added: labels ("name:"), ";" comments, ".org ADDR", ".equ NAME VALUE" and names
in place of $ numbers. ALU "pass" is written as the disassembler prints it: "AR = AX0".
Not covered: program-memory shifts, DIVS/DIVQ, flag and I/O instructions beyond what the stock program needs.
"""
import re
import sys

XA = ["AX0", "AX1", "AR", "MR0", "MR1", "MR2", "SR0", "SR1"]
YA = ["AY0", "AY1", "AF", "0"]
XM = ["MX0", "MX1", "AR", "MR0", "MR1", "MR2", "SR0", "SR1"]
YM = ["MY0", "MY1", "MF", "0"]
XS = ["SI", "??", "AR", "MR0", "MR1", "MR2", "SR0", "SR1"]
GRP = [["AX0", "AX1", "MX0", "MX1", "AY0", "AY1", "MY0", "MY1", "SI", "SE", "AR", "MR0", "MR1", "MR2", "SR0", "SR1"],
       ["I0", "I1", "I2", "I3", "M0", "M1", "M2", "M3", "L0", "L1", "L2", "L3", None, None, "PMOVLAY", "DMOVLAY"],
       ["I4", "I5", "I6", "I7", "M4", "M5", "M6", "M7", "L4", "L5", "L6", "L7", None, None, None, None],
       ["ASTAT", "MSTAT", "SSTAT", "IMASK", "ICNTL", "CNTR", "SB", "PX", "RX0", "TX0", "RX1", "TX1", "IFC",
        "OWRCNTR", None, None]]
COND = ["EQ", "NE", "GT", "LE", "LT", "GE", "AV", "NOT AV", "AC", "NOT AC", "NEG", "POS", "MV", "NOT MV", "NOT CE"]
DOC = ["NE", "EQ", "LE", "GT", "GE", "LT", "NOT AV", "AV", "NOT AC", "AC", "POS", "NEG", "NOT MV", "MV", "CE",
       "FOREVER"]
# (text when the y operand is a register, text when it is "0"); "!" swaps the operands to (y, x)
OPS = [("", ""),
       ("{d} = {x} * {y} (RND)",) * 2, ("{d} = MR + {x} * {y} (RND)",) * 2, ("{d} = MR - {x} * {y} (RND)",) * 2,
       ("{d} = {x} * {y} (SS)", "{d} = 0"), ("{d} = {x} * {y} (SU)",) * 2, ("{d} = {x} * {y} (US)",) * 2,
       ("{d} = {x} * {y} (UU)",) * 2, ("{d} = MR + {x} * {y} (SS)",) * 2, ("{d} = MR + {x} * {y} (SU)",) * 2,
       ("{d} = MR + {x} * {y} (US)",) * 2, ("{d} = MR + {x} * {y} (UU)",) * 2, ("{d} = MR - {x} * {y} (SS)",) * 2,
       ("{d} = MR - {x} * {y} (SS)",) * 2, ("{d} = MR - {x} * {y} (US)",) * 2, ("{d} = MR - {x} * {y} (UU)",) * 2,
       ("{d} = {y}", "{d} = 0"), ("{d} = {y} + 1", "{d} = 1"), ("{d} = {x} + {y} + C",) * 2,
       ("{d} = {x} + {y}", "{d} = {x}"), ("{d} = NOT {y}",) * 2, ("{d} = -{y}",) * 2,
       ("{d} = {x} - {y} + C - 1", "{d} = {x} + C - 1"), ("{d} = {x} - {y}",) * 2,
       ("{d} = {y} - 1", "{d} = -1"), ("{d} = {y} - {x}", "{d} = -{x}"),
       ("{d} = {y} - {x} + C - 1", "{d} = -{x} + C - 1"), ("{d} = NOT {x}",) * 2, ("{d} = {x} AND {y}",) * 2,
       ("{d} = {x} OR {y}",) * 2, ("{d} = {x} XOR {y}",) * 2, ("{d} = ABS {x}",) * 2]
# which of those entries print (destination, y, x) and not (destination, x, y)
SWAP = {16, 17, 20, 21, 24, 25, 26}
CONSTS = [v for b in range(16) for v in (1 << b, 0xFFFF ^ (1 << b))]
SHIFTS = ["LSHIFT {x} {b}(HI)", "OR LSHIFT {x} {b}(HI)", "LSHIFT {x} {b}(LO)", "OR LSHIFT {x} {b}(LO)",
          "ASHIFT {x} {b}(HI)", "OR ASHIFT {x} {b}(HI)", "ASHIFT {x} {b}(LO)", "OR ASHIFT {x} {b}(LO)"]


def shift_text(sf, x, by=None):
    body = SHIFTS[sf].format(x=x, b="" if by is None else f"BY {by} ")
    return "SR = " + ("SR OR " + body[3:] if body.startswith("OR ") else body)


def _alu_tables():
    plain, const = {}, {}
    for amf in range(1, 32):
        alu = amf >= 16
        xs, ys, ds = (XA, YA, ["AR", "AF"]) if alu else (XM, YM, ["MR", "MF"])
        for dest, d in enumerate(ds):
            for yi, y in enumerate(ys):
                for xi, x in enumerate(xs):
                    a, b = (y, x) if (amf in SWAP and yi != 3) else (x, y)
                    text = OPS[amf][yi == 3]
                    text = text.format(d=d, x=x, y=y)
                    plain.setdefault(text, (amf, yi, xi, dest))
            if alu and amf in (19, 23, 28, 29, 30):
                for xi, x in enumerate(xs):
                    for ci, value in enumerate(CONSTS):
                        text = OPS[amf][0].format(d=d, x=x, y=f"${value:04X}")
                        const.setdefault(text, (amf, ci, xi, dest))
    return plain, const


PLAIN, CONST = _alu_tables()


def number(text):
    text = text.strip()
    if text.startswith("$"):
        return int(text[1:], 16)
    return int(text, 0)


def reg(name, groups=(0, 1, 2, 3)):
    for g in groups:
        if name in GRP[g]:
            return g, GRP[g].index(name)
    raise ValueError(f"unknown register {name}")


def dag(i, m):
    """(dag number, i, m) for an indirect access; both registers must belong to the same address generator."""
    i, m = int(i), int(m)
    if (i >= 4) != (m >= 4):
        raise ValueError(f"I{i} and M{m} are on different address generators")
    return i >> 2, i & 3, m & 3


def alu(text):
    """(amf, yop, xop, dest) of a computation, or None."""
    return PLAIN.get(text)


def encode(line):
    line = " ".join(line.split())
    if line == "NOP":
        return 0x000000
    if line == "IDLE":
        return 0x028000
    if line == "IF MV SAT MR":
        return 0x050000
    cond = 15
    m = re.match(r"IF (NOT CE|NOT AV|NOT AC|NOT MV|EQ|NE|GT|LE|LT|GE|AV|AC|NEG|POS|MV) (.*)$", line)
    if m:
        cond, line = COND.index(m[1]), m[2]
    if m := re.match(r"(JUMP|CALL) \(I([4-7])\)$", line):
        return 0x0B0000 | (int(m[2]) - 4) << 6 | (m[1] == "CALL") << 4 | cond
    if m := re.match(r"(JUMP|CALL) (\S+)$", line):
        return 0x180000 | (m[1] == "CALL") << 18 | (number(m[2]) & 0x3FFF) << 4 | cond
    if line in ("RTS", "RTI"):
        return 0x0A0000 | (line == "RTI") << 4 | cond
    for sf in range(8):
        for xi, x in enumerate(XS):
            if line == shift_text(sf, x):
                return 0x0E0000 | sf << 11 | xi << 8 | cond
    if line in CONST:
        amf, ci, xi, dest = CONST[line]
        return 0x200000 | dest << 18 | amf << 13 | (ci >> 3) << 11 | xi << 8 | (ci & 7) << 5 | 0x10 | cond
    if cond != 15:
        if a := alu(line):
            amf, yi, xi, dest = a
            return 0x200000 | dest << 18 | amf << 13 | yi << 11 | xi << 8 | cond
        raise ValueError("no conditional form")

    if m := re.match(r"DO (\S+) UNTIL (.+)$", line):
        return 0x140000 | (number(m[1]) & 0x3FFF) << 4 | DOC.index(m[2])
    if re.match(r"(ENA|DIS) ", line):
        order = {"G_MODE": 2, "SEC_REG": 4, "BIT_REV": 6, "AV_LATCH": 8, "AR_SAT": 10, "M_MODE": 12, "TIMER": 14}
        word = 0x0C0000
        for verb, mode in re.findall(r"(ENA|DIS) (\w+)", line):
            word |= (3 if verb == "ENA" else 2) << order[mode]
        return word
    if m := re.match(r"MODIFY \(I(\d),M(\d)\)$", line):
        g, i, mm = dag(m[1], m[2])
        return 0x090000 | g << 4 | i << 2 | mm
    for sf in range(8):
        for xi, x in enumerate(XS):
            for by_re in (re.escape(shift_text(sf, x, "@")).replace("@", r"(-?\d+)"),):
                if m := re.match(by_re + "$", line):
                    return 0x0F0000 | sf << 11 | xi << 8 | (int(m[1]) & 0xFF)

    # a computation and a second operation, or the second operation alone
    head, amf, yi, xi, dest = line, 0, 0, 0, 0
    if ", " in line:
        first, head = line.split(", ", 1)
        shifts = [(sf, x) for sf in range(8) for x, name in enumerate(XS) if first == shift_text(sf, name)]
        if shifts:
            sf, sx = shifts[0]
            if m := re.match(r"(\w+) = (\w+)$", head):
                return 0x100000 | sf << 11 | sx << 8 | reg(m[1], (0,))[1] << 4 | reg(m[2], (0,))[1]
            if m := re.match(r"DM\(I(\d),M(\d)\) = (\w+)$", head):
                g, i, mm = dag(m[1], m[2])
                return 0x120000 | g << 16 | sf << 11 | sx << 8 | 0x8000 | reg(m[3], (0,))[1] << 4 | i << 2 | mm
            if m := re.match(r"(\w+) = DM\(I(\d),M(\d)\)$", head):
                g, i, mm = dag(m[2], m[3])
                return 0x120000 | g << 16 | sf << 11 | sx << 8 | reg(m[1], (0,))[1] << 4 | i << 2 | mm
            raise ValueError("unsupported shift form")
        a = alu(first)
        if not a:
            raise ValueError(f"unknown computation {first!r}")
        amf, yi, xi, dest = a
    elif a := alu(line):
        amf, yi, xi, dest = a
        return 0x200000 | dest << 18 | amf << 13 | yi << 11 | xi << 8 | 15
    op = dest << 18 | amf << 13 | yi << 11 | xi << 8

    if m := re.match(r"(AX0|AX1|MX0|MX1) = DM\(I([0-3]),M([0-3])\), (AY0|AY1|MY0|MY1) = PM\(I([4-7]),M([4-7])\)$", head):
        return (0xC00000 | ["AY0", "AY1", "MY0", "MY1"].index(m[4]) << 20 | ["AX0", "AX1", "MX0", "MX1"].index(m[1]) << 18
                | amf << 13 | yi << 11 | xi << 8 | (int(m[5]) - 4) << 6 | (int(m[6]) - 4) << 4 | int(m[2]) << 2 | int(m[3]))
    if m := re.match(r"DM\(I(\d),M(\d)\) = (\$\w+)$", head):
        g, i, mm = dag(m[1], m[2])
        return 0xA00000 | g << 20 | (number(m[3]) & 0xFFFF) << 4 | i << 2 | mm
    if m := re.match(r"(DM|PM)\(I(\d),M(\d)\) = (\w+)$", head):
        g, i, mm = dag(m[2], m[3])
        r = reg(m[4], (0,))[1]
        if m[1] == "PM":
            return 0x500000 | 1 << 19 | op | r << 4 | i << 2 | mm
        return 0x600000 | g << 20 | 1 << 19 | op | r << 4 | i << 2 | mm
    if m := re.match(r"(\w+) = (DM|PM)\(I(\d),M(\d)\)$", head):
        g, i, mm = dag(m[3], m[4])
        r = reg(m[1], (0,))[1]
        if m[2] == "PM":
            return 0x500000 | op | r << 4 | i << 2 | mm
        return 0x600000 | g << 20 | op | r << 4 | i << 2 | mm
    if m := re.match(r"DM\((\S+)\) = (\w+)$", head):
        g, r = reg(m[2])
        return 0x900000 | g << 18 | (number(m[1]) & 0x3FFF) << 4 | r
    if m := re.match(r"(\w+) = DM\((\S+)\)$", head):
        g, r = reg(m[1])
        return 0x800000 | g << 18 | (number(m[2]) & 0x3FFF) << 4 | r
    if m := re.match(r"(\w+) = ([A-Z]\w*)$", head):
        (dg, d), (sg, s) = reg(m[1]), reg(m[2])
        if amf:
            if dg or sg:
                raise ValueError("a move beside a computation takes data registers only")
            return 0x280000 | op | d << 4 | s
        return 0x0D0000 | dg << 10 | sg << 8 | d << 4 | s
    if m := re.match(r"(\w+) = (\$\w+|-?\d+)$", head):
        g, r = reg(m[1])
        value = number(m[2])
        if g == 0:
            return 0x400000 | (value & 0xFFFF) << 4 | r
        return 0x300000 | g << 18 | (value & 0x3FFF) << 4 | r
    raise ValueError("unknown instruction")


def assemble(source, org=0):
    """{address: word} and the listing [(address, word, source line)]."""
    lines, labels, pc = [], {}, org
    for number_, raw in enumerate(source.splitlines(), 1):
        text = raw.split(";")[0].strip()
        if m := re.match(r"\.org\s+(\S+)$", text):
            pc = number(m[1])
            continue
        if m := re.match(r"\.equ\s+(\w+)\s+(\S+)$", text):
            labels[m[1]] = number(m[2])
            continue
        while m := re.match(r"(\w+):\s*(.*)$", text):
            labels[m[1]] = pc
            text = m[2]
        if text:
            lines.append((pc, text, number_))
            pc += 1
    words, listing = {}, []
    for pc, text, number_ in lines:
        full = text
        for name in sorted(labels, key=len, reverse=True):
            full = re.sub(rf"\b{name}\b", f"${labels[name]:04X}", full)
        try:
            word = encode(full)
        except (ValueError, KeyError) as e:
            raise ValueError(f"line {number_}: {text}: {e}") from None
        if pc in words:
            raise ValueError(f"line {number_}: address {pc:04X} is used twice")
        words[pc] = word
        listing.append((pc, word, text))
    return words, listing


def check(path):
    bad = total = 0
    for line in open(path):
        m = re.match(r"([0-9a-f]{4}): ([0-9a-f]{6})\s+(.*?)\s*$", line)
        if not m or "???" in m[3]:
            continue
        total += 1
        word = int(m[2], 16)
        try:
            got = encode(m[3])
        except (ValueError, KeyError) as e:
            got = str(e)
        if got != word:
            bad += 1
            if bad <= 25:
                print(f"{m[1]}: {m[2]} {m[3]!r} -> {got if isinstance(got, str) else f'{got:06x}'}")
    print(f"{total - bad} of {total} instructions reassemble to the same word")
    return bad


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("usage: python asm.py SOURCE.asm     (prints address, word and source)")
    if sys.argv[1] == "--check":
        sys.exit(1 if check(sys.argv[2]) else 0)
    for pc, word, text in assemble(open(sys.argv[1]).read())[1]:
        print(f"{pc:04X} {word:06X}  {text}")
