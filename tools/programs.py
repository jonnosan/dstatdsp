"""Assemble the sound chip programs that the page carries into src/device/programs.ts.

    python3 tools/programs.py            write it
    python3 tools/programs.py --check    say whether it is what the sources give (exit 1 if not)

The .syx files in dsp/ are made from the same sources by dsp/tosyx.py. The tests compare the module with them.
"""
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "dsp"))
import asm  # noqa: E402

ENTRY, PER_LINE = 0x1000, 24
PROGRAMS = {"KIT606": ("kit606", "the ten 606 style voices"), "SPEECH": ("speech", "the voice that says text")}


def words(name):
    got, _ = asm.assemble((ROOT / "dsp" / f"{name}.asm").read_text(encoding="utf-8"))
    if sorted(got) != list(range(ENTRY, ENTRY + len(got))):
        raise SystemExit(f"{name}: a program must run from 1000 without gaps")
    return [got[a] for a in sorted(got)]


def module():
    out = ["/** Made by tools/programs.py from dsp/*.asm: don't change it by hand. Our own sound chip programs, 24-bit words from program",
           " *  memory 1000 on. */", 'const unpack = (hex: string) => Array.from({ length: hex.length / 6 }, (_, i) => parseInt(hex.slice(i * 6, i * 6 + 6), 16));']
    for const, (name, what) in PROGRAMS.items():
        code = [f"{w:06x}" for w in words(name)]
        lines = ["".join(code[k:k + PER_LINE]) for k in range(0, len(code), PER_LINE)]
        out += ["", f"/** dsp/{name}.asm: {what} ({len(code)} words) */", f"export const {const}: readonly number[] = unpack("]
        out += [f'  "{line}"' + (" +" if i + 1 < len(lines) else ",") for i, line in enumerate(lines)] + [");"]
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    path = ROOT / "src" / "device" / "programs.ts"
    text = module()
    if sys.argv[1:] == ["--check"]:
        sys.exit(0 if path.read_text(encoding="utf-8") == text else "src/device/programs.ts is not what dsp/*.asm gives")
    path.write_text(text, encoding="utf-8")
    print(f"{path.relative_to(ROOT)}: {len(text)} bytes")
