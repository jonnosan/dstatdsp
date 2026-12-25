"""Make firmware 1.4 from a Drum Station 1.2 or 1.3 program EPROM: a SysEx monitor over the tail of the demo song.

Off line: reads a ROM image, writes a new one. The protocol is in the README.
Usage: python build.py STOCK.bin OUT.bin [--27c512]     (the image twice over, for a 64 KB chip)
"""
import hashlib
import sys

CUT = 0x7D9D       # an event boundary before bar 35 of the demo: the loop mark goes here
ORG = CUT + 1      # monitor code and table
END = 0x8000
VERSION = 14       # firmware 1.4: what ping answers, and what AUDITION held at power-on shows (13 on 1.3)
PATCH = 2          # later builds are 1.4p1, 1.4p2...: still 1.4 (the display, VERSION), ping tells them apart

# The two program images this patches, by SHA-256. 1.2 is first given 1.3's changes, so both make the same 1.4.
STOCK = {
    "5a026df5a747447f3b9d65162ace9ef97a04092229fd0979598f335d134c3d7c": "1.2",
    "3b5f864fd2138f09d5a0e890387760eddea7bed9336a2786b20335b5cc67a992": "1.3",
}
# address: (1.2's byte, 1.3's byte)
TO_13 = {0x00DA: (0x1C, 0x19), 0x00E5: (0x1C, 0x19), 0x00EF: (0x1C, 0x19),
         0x0F89: (0x0C, 0x0D), 0x0F8E: (0x0C, 0x0D), 0x3677: (0xFF, 0xFE)}
SHOWN = (0x0F89, 0x0F8E)  # the version number on the display
ID = 0x7D          # our byte where stock messages have 01: stock ignores anything else there

SEND = 0x584C      # stock: send the byte in (86)
PAIR = 0x5941      # stock: a SysEx data pair has arrived in (8A),(8B)
EOX = 0x597D       # stock: F7
STOCK_01 = 0x592A  # stock: the third header pair began 01; look at the command
IGNORE = 0x5955    # stock: ignore the rest of this message
DSP_ADDR = 0x0E00  # stock: IDMA address from (A8):(A7)
DSP_DATA = 0x0E13  # stock: IDMA data word from (A8):(A7)

# Since 1.4p2 the notes, controllers and pitch bend on our channel are also left in three words of the sound chip, for
# a program of our own to read. Stock sound code never uses them. A program writes FFFF when it has taken one (no
# message makes that word). Note: note * 256 + velocity (0 = note off). Controller: number * 256 + value.
# Bend: high 7 bits * 256 + low 7 bits (4000 = centre).
# AUDITION's note arrives too, and so does the demo's traffic when its channel is ours.
NOTE_BOX, CC_BOX, BEND_BOX = 0x3DE0, 0x3DE1, 0x3DE2

# Direct-page bytes that the disassembly never names and the emulator never saw touched
LO, HI, S1, S2, SAVED = 0x72, 0x73, 0x74, 0x75, 0x76
# Virtual keys, held until the next key message (boot clears these): the keypad row's scan value (E0 D0 B0 70), the
# columns held in it (bits 0-3), and flags (bit 0 AUDITION, bit 1 the WRITE switch on Enable).
VROW, VMASK, VFLAG = 0x93, 0x94, 0x95
# Panel keys as (row scan value, column), for command 66. Mapped in the emulator.
KEYS = {name: (row, column) for column, names in enumerate((("909", "808", None, "mode"), ("9", "-", "0", "+"), ("1", "2", "3", "4"),
        ("5", "6", "7", "8"))) for row, name in zip((0xE0, 0xD0, 0xB0, 0x70), names) if name}
# A running check of the sound writes taken in (65 and 67), for the sender to read with 61 and clear with 62:
# SUM += each byte, address included, SUM2 += SUM, both mod 256. It covers what the CPU received, not what the DSP holds.
# Not B4 upwards: stock keeps its list of voices to steal there, and it grows.
SUM, SUM2 = 0x66, 0x67
# (7A) while one of our messages arrives: 80 | op << 4 | phase. Phase 0, 1 = address, 2 on = data.
PING, PEEK, POKE, CALL, PEEKP, DSP, KEY, DSPQ = (0x80 | n << 4 for n in range(8))


class Asm:
    def __init__(self, org):
        self.org, self.code, self.labels, self.fix = org, bytearray(), {}, []

    def pc(self):
        return self.org + len(self.code)

    def label(self, name):
        assert name not in self.labels, name
        self.labels[name] = self.pc()

    def emit(self, *b):
        self.code.extend(b)

    def _abs(self, op, target):
        self.emit(op)
        if isinstance(target, str):
            self.fix.append(("abs", len(self.code), target))
            target = 0
        self.emit(target >> 8, target & 0xFF)

    def _rel(self, target, *head):
        self.emit(*head)
        self.fix.append(("rel", len(self.code), target))
        self.emit(0)

    def br(self, t): self._abs(0xF6, t)
    def call(self, t): self._abs(0xF7, t)
    def ret(self): self.emit(0xF4)
    def beq(self, addr, imm, t): self._rel(t, 0xF9, imm, addr)
    def bne(self, addr, imm, t): self._rel(t, 0xF1, imm, addr)
    def bnc(self, t): self._rel(t, 0x89)
    def seti(self, addr, imm): self.emit(0x57, imm, addr)
    def mov(self, dst, src): self.emit(0x56, src, dst)
    def andi(self, addr, imm): self.emit(0x67, imm, addr)
    def or_(self, dst, src): self.emit(0x6E, src, dst)
    def swap(self, addr): self.emit(0x47, addr)
    def inc(self, addr): self.emit(0x49, addr)
    def clr(self, addr): self.emit(0x4B, addr)
    def ori(self, addr, imm): self.emit(0x6F, imm, addr)
    def bit7_clear(self, addr, t): self._rel(t, 0x2F, addr)
    def bit6_clear(self, addr, t): self._rel(t, 0x2E, addr)
    def dec(self, addr): self.emit(0x41, addr)
    def xp(self, word): self.emit(0x31, word & 0xFF, word >> 8)
    def yp(self, word):
        self.emit(0x33)
        if isinstance(word, str):
            self.fix.append(("le", len(self.code), word))
            word = 0
        self.emit(word & 0xFF, word >> 8)
    def xp_from(self, addr): self.emit(0x38, addr)
    def store(self, src): self.emit(0x36, src)     # (xp) = (src)
    def load(self, dst): self.emit(0x37, dst)      # (dst) = (yp)
    def inc_xp(self): self.emit(0xE5)
    def inc_yp(self): self.emit(0xE7)
    def rdtbl(self): self.emit(0xFE)               # (xp) = program[yp]
    def call_xp(self): self.emit(0xFD)

    def put(self, ram, src):
        self.xp(ram)
        self.store(src)

    def get(self, dst, ram):
        self.yp(ram)
        self.load(dst)

    def build(self):
        for kind, at, name in self.fix:
            target = self.labels[name]
            if kind == "abs":
                self.code[at:at + 2] = target.to_bytes(2, "big")
            elif kind == "le":
                self.code[at:at + 2] = target.to_bytes(2, "little")
            else:
                delta = target - (self.org + at + 1)
                assert -128 <= delta < 128, (name, delta)
                self.code[at] = delta & 0xFF
        return bytes(self.code)


def monitor():
    a = Asm(ORG)

    a.label("header")  # replaces the stock "does the third pair start 01?"
    a.bne(0x8A, 0x01, "not_stock")
    a.br(STOCK_01)
    a.label("not_stock")
    a.bne(0x8A, ID, "ignore")
    a.mov(0x86, 0x8B)
    a.andi(0x86, 0xF8)
    a.bne(0x86, 0x60, "ignore")        # 70-77 are our own replies, looped back
    a.mov(0x7A, 0x8B)
    a.andi(0x7A, 0x07)
    a.swap(0x7A)
    a.ori(0x7A, 0x80)
    a.ret()
    a.label("ignore")
    a.br(IGNORE)

    a.label("status")  # any new status byte but F7 ends an unfinished SysEx, stock's too
    a.clr(0x7A)
    a.mov(0x77, 0x86)
    a.ret()

    a.label("pair")  # wraps the stock data-pair handler
    a.bit7_clear(0x7A, "stock_pair")
    a.swap(0x8A)
    a.or_(0x8A, 0x8B)                  # (8A) = the byte
    a.mov(0x87, 0x7A)
    a.andi(0x87, 0xF0)
    a.beq(0x87, DSP, "summed")
    a.bne(0x87, DSPQ, "unsummed")
    a.label("summed")
    a.emit(0x87, 0x7A, 0x8A, SUM)      # clr cf; addc (SUM),(8A)
    a.emit(0x87, 0x7A, SUM, SUM2)      # clr cf; addc (SUM2),(SUM)
    a.label("unsummed")
    a.mov(0x86, 0x7A)
    a.andi(0x86, 0x0F)
    a.beq(0x86, 0, "addr_hi")
    a.beq(0x86, 1, "addr_lo")
    a.mov(0x87, 0x7A)
    a.andi(0x87, 0xF0)
    a.beq(0x87, POKE, "poke")
    a.beq(0x87, DSP, "dsp")
    a.beq(0x87, DSPQ, "dsp")
    a.bne(0x86, 2, "done")             # peeks: one count byte, anything after it is ignored
    a.mov(S1, 0x8A)
    a.br("next")
    a.label("addr_hi")
    a.mov(HI, 0x8A)
    a.br("next")
    a.label("addr_lo")
    a.mov(LO, 0x8A)
    a.label("next")
    a.inc(0x7A)
    a.label("done")
    a.ret()
    a.label("stock_pair")
    a.br(PAIR)
    a.label("poke")
    a.mov(0x70, LO)
    a.mov(0x71, HI)
    a.xp_from(0x70)
    a.store(0x8A)
    a.label("advance")
    a.inc(LO)
    a.bnc("done")
    a.inc(HI)
    a.ret()

    # DSP: a data word (address bit 14) is two bytes, a program word three. The address is set again before
    # every word, as stock code moves it between bytes of ours.
    a.label("dsp")
    a.beq(0x86, 2, "hold1")
    a.bit6_clear(HI, "program")
    a.call("address")
    a.mov(0xA8, S1)
    a.mov(0xA7, 0x8A)
    a.br("word")
    a.label("program")
    a.beq(0x86, 3, "hold2")
    a.call("address")
    a.mov(0xA8, S1)
    a.mov(0xA7, S2)
    a.call(DSP_DATA)
    a.seti(0xA8, 0)
    a.mov(0xA7, 0x8A)
    a.label("word")
    a.call(DSP_DATA)
    a.andi(0x7A, 0xF0)
    a.ori(0x7A, 0x02)
    a.br("advance")
    a.label("hold1")
    a.mov(S1, 0x8A)
    a.br("next")
    a.label("hold2")
    a.mov(S2, 0x8A)
    a.br("next")
    a.label("address")
    a.mov(0xA8, HI)
    a.mov(0xA7, LO)
    a.br(DSP_ADDR)

    a.label("eox")  # wraps the stock F7 handler
    a.bit7_clear(0x7A, "stock_eox")
    a.mov(SAVED, 0x7A)
    a.clr(0x7A)
    a.mov(0x87, SAVED)
    a.andi(0x87, 0xF0)
    a.mov(0x86, SAVED)
    a.andi(0x86, 0x0F)
    a.beq(0x87, PING, "ping")
    a.beq(0x87, PEEK, "want_peek")
    a.beq(0x87, PEEKP, "want_peek")
    a.beq(0x87, KEY, "key")
    a.bne(0x86, 2, "out")              # no address, or part of a DSP word left over: no reply
    a.beq(0x87, CALL, "do_call")
    a.beq(0x87, POKE, "ack")
    a.beq(0x87, DSP, "ack")
    a.ret()
    a.label("stock_eox")
    a.br(EOX)
    a.label("ping")
    a.call("head_only")
    a.seti(0x86, VERSION)
    a.call("nibbles")
    a.seti(0x86, PATCH)
    a.call("nibbles")
    a.br("tail")
    a.label("do_call")
    a.mov(0x70, LO)
    a.mov(0x71, HI)
    a.xp_from(0x70)
    a.call_xp()
    a.label("ack")
    a.call("head")
    a.br("tail")
    a.label("key")
    a.bne(0x86, 3, "out")              # no flags byte
    a.mov(VROW, HI)
    a.mov(VMASK, LO)
    a.mov(VFLAG, S1)
    a.br("ack")
    a.label("want_peek")
    a.bne(0x86, 3, "out")              # no count
    a.call("head")
    a.mov(0x70, LO)
    a.mov(0x71, HI)
    a.emit(0x3A, 0x70)                 # yp = (70),(71)
    a.mov(0x87, SAVED)
    a.andi(0x87, 0xF0)
    a.beq(0x87, PEEKP, "peekp_loop")
    a.label("peek_loop")
    a.load(0x86)
    a.call("nibbles")
    a.inc_yp()
    a.dec(S1)
    a.bne(S1, 0, "peek_loop")
    a.br("tail")
    a.label("peekp_loop")
    a.xp(0x0086)
    a.rdtbl()
    a.call("nibbles")
    a.inc_yp()
    a.dec(S1)
    a.bne(S1, 0, "peekp_loop")
    a.label("tail")
    a.seti(0x86, 0xF7)
    a.call(SEND)
    a.label("out")
    a.ret()

    a.label("head_only")               # F0 00 20 29 02 7D (70 | op)
    a.seti(S2, 6)
    a.yp("table")
    a.label("head_loop")
    a.xp(0x0086)
    a.rdtbl()
    a.call(SEND)
    a.inc_yp()
    a.dec(S2)
    a.bne(S2, 0, "head_loop")
    a.mov(0x86, SAVED)
    a.swap(0x86)
    a.andi(0x86, 0x07)
    a.ori(0x86, 0x70)
    a.br(SEND)
    a.label("head")                    # head_only, then the address
    a.call("head_only")
    a.mov(0x86, HI)
    a.call("nibbles")
    a.mov(0x86, LO)
    a.br("nibbles")

    a.label("nibbles")                 # send (86) as two bytes, high nibble first
    a.mov(0x87, 0x86)
    a.swap(0x86)
    a.andi(0x86, 0x0F)
    a.call(SEND)
    a.andi(0x87, 0x0F)
    a.mov(0x86, 0x87)
    a.br(SEND)

    # Hooks in the stock key reading. Each keeps what stock did and adds the virtual key.
    a.label("keyrow")                  # end of the matrix read: (86) holds the four columns, low = pressed
    a.emit(0xDF)                       # xp = yp, the variable that holds this row's scan value
    a.load(0x87)
    a.emit(0x62, VROW, 0x87)           # cmp (87),(VROW)
    a._rel("row_done", 0x8A)           # bnz
    a.emit(0x6B, 0x0F, 0x86)           # xor (86),0F
    a.or_(0x86, VMASK)
    a.emit(0x6B, 0x0F, 0x86)
    a.label("row_done")
    a.store(0x86)
    a.ret()
    a.label("audition")                # was: t1bz (02)4, pressed
    a._rel("aud_pin", 0x28, VFLAG)
    a.br(0x10C5)
    a.label("aud_pin")
    a._rel("aud_down", 0x2C, 0x02)
    a.br(0x10BD)
    a.label("aud_down")
    a.br(0x10C5)
    a.label("write")                   # the switch column that carries WRITE in bit 7
    a.call(0x0D2A)
    a._rel("write_done", 0x29, VFLAG)
    a.ori(0x86, 0x80)
    a.label("write_done")
    a.ret()

    # The three mailboxes. In all of them (8A),(8B) are the message's two data bytes.
    a.label("note")                    # before the note is looked up; every note passes, those with no drum too
    a.seti(0xA7, NOTE_BOX & 0xFF)
    a.call("box")
    a.mov(0xA8, 0x8A)
    a.mov(0xA7, 0x8B)
    a.call(DSP_DATA)
    a.yp(0x018B)                       # what the hook replaced
    a.ret()
    a.label("cc")                      # before the controller is acted on
    a.seti(0xA7, CC_BOX & 0xFF)
    a.call("box")
    a.mov(0xA8, 0x8A)
    a.mov(0xA7, 0x8B)
    a.call(DSP_DATA)
    a.emit(0x3D, 0x8A)                 # asl (8A) and movl (70),0593: what the hook replaced
    a.emit(0x5F, 0x93, 0x70, 0x05)
    a.br(0x303B)
    a.label("bend")                    # the status stock does nothing with: (86) holds its high nibble
    a.bne(0x86, 0xE0, "not_bend")
    a.seti(0xA7, BEND_BOX & 0xFF)
    a.call("box")
    a.mov(0xA8, 0x8B)
    a.mov(0xA7, 0x8A)
    a.call(DSP_DATA)
    a.label("not_bend")
    a.br(0x2F73)
    a.label("knob")                    # a knob turned on the unit: the controller it sends out, (A1),(A2), goes in too
    a.seti(0xA7, CC_BOX & 0xFF)
    a.call("box")
    a.mov(0xA8, 0xA1)
    a.mov(0xA7, 0xA2)
    a.call(DSP_DATA)
    a.br(0x3349)                       # stock: send the message
    a.label("box")                     # point the sound chip at a mailbox
    a.seti(0xA8, (0x4000 | NOTE_BOX) >> 8)
    a.br(DSP_ADDR)

    a.label("table")
    a.emit(0xF0, 0x00, 0x20, 0x29, 0x02, ID)
    return a


def patch(stock):
    version = STOCK.get(hashlib.sha256(stock).hexdigest())
    if version is None:
        raise SystemExit("not a Drum Station 1.2 or 1.3 program image (32 KB, checked by SHA-256)")
    rom = bytearray(stock)
    if version == "1.2":
        for at, (old, new) in TO_13.items():
            assert rom[at] == old, f"stock bytes differ at {at:04X}"
            rom[at] = new

    def swap(at, old, new):
        assert rom[at:at + len(old)] == old, f"stock bytes differ at {at:04X}"
        rom[at:at + len(new)] = new

    for at in SHOWN:
        swap(at, bytes([0x0D]), bytes([VERSION]))
    a = monitor()
    code = a.build()
    assert ORG + len(code) <= END, f"monitor is {len(code)} bytes"
    labels = a.labels
    rom[CUT] = 0xFF
    rom[ORG:ORG + len(code)] = code
    def hook(at, op, label, old, pad=b""):
        swap(at, old, bytes([op]) + labels[label].to_bytes(2, "big") + pad)

    hook(0x3051, 0xF7, "note", bytes([0x33, 0x8B, 0x01]))
    hook(0x3035, 0xF6, "cc", bytes([0x3D, 0x8A, 0x5F]))    # the three bytes after are stepped over
    hook(0x54B8, 0xF7, "knob", bytes([0xF7, 0x33, 0x49]))
    hook(0x2FEF, 0xF6, "bend", bytes([0xF6, 0x2F, 0x73]))
    hook(0x2FAE, 0xF7, "pair", bytes([0xF7, 0x59, 0x41]))
    hook(0x2FB7, 0xF7, "eox", bytes([0xF7, 0x59, 0x7D]))
    hook(0x32AA, 0xF7, "status", bytes([0x56, 0x86, 0x77]))
    hook(0x5926, 0xF6, "header", bytes([0xF1, 0x01, 0x8A, 0x2B]), b"\x00")
    hook(0x0D55, 0xF6, "keyrow", bytes([0xDF, 0x36, 0x86, 0xF4]), b"\x00")
    hook(0x10BA, 0xF6, "audition", bytes([0x2C, 0x02, 0x08]))
    hook(0x4E97, 0xF7, "write", bytes([0xF7, 0x0D, 0x2A]))
    return bytes(rom), labels, len(code)


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4) or sys.argv[3:] not in ([], ["--27c512"]):
        sys.exit(__doc__)
    stock = open(sys.argv[1], "rb").read()
    rom, labels, size = patch(stock)
    open(sys.argv[2], "wb").write(rom * (2 if sys.argv[3:] else 1))
    print("firmware 1.4" + (f"p{PATCH}" if PATCH else ""))
    print(f"monitor {size} bytes at {ORG:04X}-{ORG + size - 1:04X}, {END - ORG - size} spare")
    print("sha256", hashlib.sha256(rom).hexdigest())
