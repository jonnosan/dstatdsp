#!/usr/bin/env python3
"""Assemble a sound chip program into a .syx file for a Drum Station with firmware 1.4p2.

    python tosyx.py note.asm note.syx

Send the file with the web page (Sound code tab) or any SysEx librarian, leaving 0.1 s between messages.
"""
import sys

import asm

LOOP, STOCK, ENTRY, LEAVE = 0x0069, 0x83DF10, 0x1000, 0x2002


def message(space, address, words):
    """One write: address (bit 14 = data memory) and words, as nibbles, in command 67."""
    if space == "dm":
        address |= 0x4000
        data = [b for w in words for b in (w >> 8 & 255, w & 255)]
    else:
        data = [b for w in words for b in (w >> 16 & 255, w >> 8 & 255, w & 255)]
    nibbles = [n for b in (address >> 8, address & 255, *data) for n in (b >> 4, b & 15)]
    return bytes([0xF0, 0x00, 0x20, 0x29, 0x02, 0x7D, 0x67, *nibbles, 0xF7])


def syx(words):
    """Stop whatever is running, write the program, then switch over to it."""
    if sorted(words) != list(range(ENTRY, ENTRY + len(words))) or ENTRY + len(words) > 0x4000:
        raise ValueError("the program must run from 1000 without gaps, and end by 3FFF")
    code = [words[a] for a in sorted(words)]
    out = [message("pm", LOOP, [STOCK]), message("dm", LEAVE, [1]), message("dm", 0x2000, [0, 0, 0])]
    out += [message("pm", ENTRY + k, code[k:k + 32]) for k in range(0, len(code), 32)]
    out.append(message("pm", LOOP, [0x18000F | ENTRY << 4]))         # JUMP 1000
    return b"".join(out)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: python tosyx.py SOURCE.asm OUT.syx")
    words, _ = asm.assemble(open(sys.argv[1], encoding="utf-8").read())
    data = syx(words)
    open(sys.argv[2], "wb").write(data)
    print(f"{sys.argv[2]}: {len(words)} words, {len(data)} bytes")
