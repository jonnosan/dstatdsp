"""Write src/firmware/recipe.json: what the page changes in the owner's own chip image to make firmware 1.4.

    python3 tools/recipe.py STOCK-1.3.bin

It runs patch/build.py on a 1.3 image and keeps only the bytes that are new, which are ours. Nothing of the maker's goes into the
file. An image of 1.2 is first given 1.3's few different bytes (TO_13 in patch/build.py).
"""
import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "patch"))
import build  # noqa: E402


def recipe(stock):
    if build.STOCK.get(hashlib.sha256(stock).hexdigest()) != "1.3":
        raise SystemExit("give it a 1.3 image")
    rom, _, _ = build.patch(stock)
    edits, at = [], 0
    while at < len(rom):
        if rom[at] == stock[at]:
            at += 1
            continue
        end = at
        while end < len(rom) and rom[end] != stock[end]:
            end += 1
        edits.append({"at": at, "now": rom[at:end].hex()})
        at = end
    return {"version": f"1.4p{build.PATCH}", "answers": {"version": build.VERSION, "patch": build.PATCH},
            "stock": {name: sha for sha, name in build.STOCK.items()}, "result": hashlib.sha256(rom).hexdigest(),
            "to13": [{"at": at, "now": f"{new:02x}"} for at, (_, new) in build.TO_13.items()], "edits": edits}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    made = recipe(pathlib.Path(sys.argv[1]).read_bytes())
    lines = json.dumps(made, separators=(",", ":")).replace('},{"at"', '},\n{"at"').replace('"edits":[', '"edits":[\n')
    (ROOT / "src" / "firmware" / "recipe.json").write_text(lines + "\n", encoding="utf-8")
    print(f"{len(made['edits'])} edits, {sum(len(e['now']) for e in made['edits']) // 2} bytes")
