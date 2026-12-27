"""Goes through the built page as a visitor would, in Chrome, on the demo unit and on pretend MIDI ports: npm run build, then

    uv run --no-project --with playwright python tests/browser.py [stock-1.3.bin] [--shots FOLDER]

No real MIDI port is ever reached: requestMIDIAccess is replaced in every page that is opened here.
"""
import functools
import http.server
import json
import pathlib
import sys
import threading
import time

from playwright.sync_api import Error, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
args = sys.argv[1:]
SHOTS = pathlib.Path(args.pop(args.index("--shots") + 1)) if "--shots" in args else None
args = [a for a in args if a != "--shots"]
ROM = args[0] if args else None
fails = []

# a browser without a "where to save it" dialog, and with pretend ports. MODE: silent (a stock unit) or 1.4 (answers the ping and reads zeros)
FAKE = """(() => { delete window.showSaveFilePicker;
  const sent = window.__sent = [], ears = new Set(), HEAD = [0xF0, 0, 0x20, 0x29, 2, 0x7D], nib = (d) => d.flatMap((b) => [b >> 4, b & 15]);
  const port = (id, name, type, more = {}) => ({ id, name, type, state: 'connected', connection: 'closed', open: async () => {}, close: async () => {}, addEventListener() {}, removeEventListener() {}, ...more });
  const answer = (cmd, data) => setTimeout(() => ears.forEach((f) => f({ data: Uint8Array.from([...HEAD, cmd + 16, ...nib(data), 0xF7]) })), 3);
  const send = (bytes) => { const m = [...bytes]; sent.push(m); if (MODE !== '1.4' || m[0] !== 0xF0) return; const cmd = m[6], d = []; for (let i = 7; i + 1 < m.length - 1; i += 2) d.push(m[i] * 16 + m[i + 1]);
    if (cmd === 0x60) answer(cmd, [14, 2]); else if (cmd === 0x61) answer(cmd, [d[0], d[1], ...Array(d[2] || 256).fill(d[1] === 0x1E ? 10 : 0)]); else if (cmd === 0x66) answer(cmd, [d[0], d[1]]); };
  const access = { inputs: new Map([['i', port('i', 'Pretend in', 'input', { addEventListener: (_, f) => ears.add(f), removeEventListener: (_, f) => ears.delete(f) })], ['j', port('j', 'Other in', 'input')]]),
    outputs: new Map([['o', port('o', 'Pretend out', 'output', { send })], ['p', port('p', 'Other out', 'output', { send() {} })]]), addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access }); })()"""


def check(ok, what):
    print("ok  " if ok else "FAIL", what, flush=True)
    if not ok:
        fails.append(what)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def tools(page, size):
    def until(js, what, s=30):
        end = time.time() + s
        while time.time() < end:
            try:
                if page.evaluate(js):
                    return check(True, f"{size} {what}")
            except Error:  # on its way to another address
                pass
            page.wait_for_timeout(50)
        check(False, f"{size} {what}")

    def says(sel, words, what=None, s=30):
        until(f"(document.querySelector({sel!r})?.innerText ?? '').includes({words!r})", what or f"{sel} says {words!r}", s)

    def shot(name, full=True):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=SHOTS / f"{size}-{name}.png", full_page=full)

    return until, says, shot


def walk(page, url, size):
    until, says, shot = tools(page, size)

    def tab(name):
        page.click(f"#tab-{name}")
        page.wait_for_timeout(150)
        check(page.evaluate("document.documentElement.scrollWidth <= innerWidth && scrollX === 0"), f"{size} {name}: nothing sticks out sideways")
        check(page.locator("footer a[href*='issues/new']").is_visible() and page.locator("footer a[href$='/tree/main/patch']").is_visible(), f"{size} {name}: report a bug, the firmware's source")

    def give(sel, name, data):
        page.set_input_files(sel, {"name": name, "mimeType": "application/octet-stream", "buffer": data})

    def saved(click):
        with page.expect_download() as d:
            click()
        return d.value.suggested_filename, pathlib.Path(d.value.path()).read_bytes()

    lcd = lambda: page.locator("#lcd").inner_text()  # noqa: E731
    key = lambda k: page.locator(f"#front [data-b='{k}']")  # noqa: E731

    page.goto(url)
    check(all(page.locator(f"#card-{c}").is_visible() for c in ("mine", "stock", "demo")), f"{size} three ways in")
    shot("0-start")
    for name in ("play", "programs", "code"):
        tab(name)
        check(page.locator("#play-demo").is_visible(), f"{size} {name} without a unit leads to one")
    page.click("#load606")
    says("#said606", "Connect a unit", "a button without a unit says what it needs")
    # the demo unit
    tab("start")
    page.click("#demo")
    says("#status", "firmware 1.4p2, channel 10", "the demo unit answers")
    until("document.querySelectorAll('.drum').length === 6", "the six cards of the 909")
    tab("play")
    shot("1-play")
    check(page.locator("#front [data-k]").count() == 22 and page.locator("#front [data-b]").count() == 16 and page.locator("#front [data-s]").count() == 7, f"{size} every knob, key and switch is drawn")
    # the panel
    key("+").click()
    says("#lcd", "01", "a key on the panel presses the unit's")
    says("#readout", "+ pressed")
    key("1").click()
    until("[...document.querySelectorAll('[data-seg^=\"1\"]')].every((l) => l.getAttribute('stroke') === '#5c171a')", "half a number shows as on the unit")
    key("7").click()
    says("#lcd", "17", "two digits choose a program")
    until("[...document.querySelectorAll('[data-seg]')].filter((l) => l.getAttribute('stroke') === '#ff3b30').map((l) => l.dataset.seg).sort().join() === '0b,0c,1a,1b,1c,1f'", "the display draws 17")
    key("808").click()
    until("document.querySelectorAll('.drum').length === 7", "the 808 key: the cards follow the unit")
    key("909").click()
    until("document.querySelectorAll('.drum').length === 6", "and back")
    knob = page.locator("#front [data-k='bd.Tune']")
    knob.focus()
    was = int(knob.get_attribute("aria-valuenow"))
    page.keyboard.press("ArrowDown" if was > 100 else "ArrowUp")
    until(f"document.querySelector(\"[data-k='bd.Tune']\").getAttribute('aria-valuenow') !== '{was}'", "arrow keys turn a drawn knob")
    says("#readout", "Bass drum · Tune", "and it is said in words")
    knob.scroll_into_view_if_needed()
    box = knob.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y), page.mouse.down(), page.mouse.move(x, y + 200), page.mouse.up()
    check(knob.get_attribute("aria-valuenow") == "0", f"{size} dragging down turns it to the end")
    page.wait_for_timeout(1700)
    check(knob.get_attribute("aria-valuenow") == "0", f"{size} and it stays there when the unit is read again")
    dial = page.locator("[aria-label='Bass drum BD Tune']")
    check(dial.get_attribute("aria-valuenow") == "0", f"{size} the card shows the same")
    dial.focus()
    page.keyboard.press("PageUp")
    until("document.querySelector(\"[data-k='bd.Tune']\").getAttribute('aria-valuenow') !== '0'", "and the card turns it too")
    page.locator("#front [data-s='tom']").click()
    says("#readout", "Selected: Mid. The switch on the unit is still on Low", "a drawn switch chooses what is edited")
    check(page.locator("[aria-label='Show Toms Mid']").get_attribute("aria-pressed") == "true", f"{size} and the card follows it")
    page.locator("#front [data-k='vol']").focus()
    page.keyboard.press("ArrowUp")
    says("#readout", "starting low, at 40", "the volume is not touched before its owner knows where it starts")
    key("audition").click(modifiers=["Shift"])
    until("document.querySelector(\"[data-b='audition']\").getAttribute('aria-pressed') === 'true'", "Shift-click holds AUDITION")
    page.evaluate("dispatchEvent(new Event('blur'))")
    until("document.querySelector(\"[data-b='audition']\").getAttribute('aria-pressed') === 'false'", "and it is let go when the window is left")
    page.locator("#front [data-s='write']").click()
    says("#question", "Set Write to Enable?", "Write asks first")
    page.click("#answer-yes")
    until("document.querySelector(\"[data-l='write']\").getAttribute('fill') === '#ff3b30'", "Write on Enable lights its lamp")
    page.locator("#front [data-s='write']").click()
    until("document.querySelector(\"[data-l='write']\").getAttribute('fill') === '#5a1016'", "and back, without a question")
    page.evaluate("Math.random = () => 0.9")
    page.click("#demo-knob")
    says("#readout", "Turned on the unit: 909 Bass drum, Tune", "a knob turned on the unit is seen")
    page.click("#demo-program")
    says("#lcd", "12", "a program chosen on the unit is seen")
    page.click("#pup")
    says("#lcd", "13", "and one chosen here")
    page.locator("#pads button").first.click()
    page.locator("body").press("x")
    # the log
    tab("log")
    log = page.locator(".log").inner_text()
    check("unknown" not in log.lower() and "note 26 on" in log and "panel key" in log, f"{size} the log has every message in words")
    # programs and files
    tab("programs")
    check(page.locator("#strip .mini").evaluate("e => e.inert"), f"{size} on another tab a small panel follows, and can't be pressed")
    name, sound = saved(lambda: page.click("#save"))
    check(name == "demo-drumstation-program-13.json" and len(json.loads(sound)["buffer"]) == 140, f"{size} the sound as a file")
    page.select_option("#plist", "5")
    page.click("#pgo")
    says("#strip", "program 05", "a program from the list")
    give("#load", "x.json", b"{}")
    says("#filesaid", "not a sound file", "a wrong file is refused")
    give("#load", "x.json", sound)
    page.wait_for_timeout(300)
    check(page.locator("#save").is_disabled() and page.locator("#busy").is_visible(), f"{size} nothing else starts while it is sent")
    says("#filesaid", "Sent.", "a sound goes back")
    page.click("#listen")
    page.click("#demo-all")
    says("#dump-got", "all programs, complete", "the unit's own dump arrives")
    shot("2-programs")
    name, dump = saved(lambda: page.click("#keep"))
    check(name == "demo-drumstation-dump.syx" and len(dump) == 4104, f"{size} and is saved, marked as the demo unit's")
    give("#syx", "x.syx", dump[:-9])
    says("#dumpsaid", "not a complete Drum Station dump", "half a dump is refused")
    give("#syx", "x.syx", dump)
    page.click("#answer-yes")
    says("#dumpsaid", "already holds exactly this", "the same dump changes nothing")
    other = bytearray(dump)
    other[107] ^= 1
    give("#syx", "x.syx", bytes(other))
    page.click("#answer-yes")
    says("#question", "Is it there?", "what is stored now is saved first, and asked about")
    page.click("#answer-no")
    says("#dumpsaid", "Nothing was changed", "without that nothing is written")
    give("#syx", "x.syx", bytes(other))
    page.click("#answer-yes")
    says("#question", "Is it there?")
    page.click("#answer-yes")
    says("#dumpsaid", "every byte read back right", "all programs go back")
    page.click("#listen")
    page.click("#demo-one")
    says("#dump-got", "one program, complete")
    _, one = saved(lambda: page.click("#keep"))
    give("#syx", "x.syx", one)
    says("#question", "NOW (05)", "a one-program dump says where it goes")
    page.click("#answer-yes")
    says("#dumpsaid", "Sent 1 message")
    # sound code
    tab("code")
    page.click("#load606")
    page.wait_for_timeout(300)
    check(page.locator("#speak").is_disabled(), f"{size} one load at a time")
    says("#said606", "The 606 kit is running", s=60)
    page.locator("[data-hit='Crash']").click()
    shot("3-code")
    tab("play")
    says("#runs", "606 kit is running", "the Play tab says what runs")
    tab("code")
    page.click("#stock606")
    says("#said606", "The stock sounds are back", s=60)
    page.fill("#text", "Hello zzyzxq")
    page.click("#speak")
    says("#saidspeech", "Said. Not in the dictionary, so guessed: zzyzxq", "speech loads itself, and talks", 60)
    check(page.locator("#phones").input_value().startswith("HH AX L OW!"), f"{size} the sounds it plays are shown")
    page.fill("#phones", "HH XX")
    page.click("#speakphones")
    says("#saidspeech", "No such sound: XX")
    page.fill("#phones", "AA AA AA AA AA AA AA AA AA AA")
    page.click("#speakphones")
    says("#saidspeech", "Saying it")
    page.click("#hush")
    says("#saidspeech", "Stopped.")
    page.click("#stopspeech")
    says("#saidspeech", "The stock sounds are back", s=60)
    page.click("[data-shape='sine']")
    page.click("#send")
    says("#wsaid", "Sent. It lasts", "a wave")
    name, wave = saved(lambda: page.click("#export"))
    check(name == "kick-sine.syx" and len(wave) == 1072, f"{size} and as a file")
    give("#code", "x.syx", b"\x01\x02\x03")
    says("#codesaid", "Not used")
    give("#code", "wave.syx", wave)
    says("#codesaid", "256 words in 4 messages")
    page.click("#codesend")
    says("#codesaid", "Sent. It lasts")
    give("#code", "sh101.syx", (ROOT / "dsp" / "sh101.syx").read_bytes())
    says("#codesaid", "a sound chip program")
    page.click("#codesend")
    says("#codesaid", "The demo unit can’t run it", "a program from a file", 60)
    page.click("#stockfile")
    says("#codesaid", "The stock sounds are back", s=60)
    # the firmware steps, practised
    tab("firmware")
    shut = lambda: page.locator("#next").is_disabled()  # noqa: E731
    shot("4-choose")
    page.click("#fw-demo")
    says("#status", "original firmware, no answer", "practice starts with a stock unit")
    page.click("#next")
    check(shut(), f"{size} not before the risks are read")
    page.check("#risk")
    page.click("#next")
    check(shut(), f"{size} nor before the programs are saved, or it is said that they are not")
    page.click("#fw-listen")
    page.click("#fw-save")
    says("#fw-dump", "all programs, complete")
    saved(lambda: page.click("#fw-keep"))
    until("document.querySelector('#saved').checked", "the saved dump ticks the box")
    shot("5-backup")
    page.click("#next")
    page.wait_for_timeout(300)
    shot("6-board")
    page.check("#out")
    page.click("#next")
    page.click("#fw-pretend")
    page.click("#next")
    page.check("#verified"), page.check("#fitted")
    page.click("#next")
    page.click("#fw-on")
    says("#status", "firmware 1.4p2", "the pretend unit has the new chip")
    page.click("#next")
    page.click("#check")
    says("#checked", "holds no real chip", "the check says what a demo unit can't show")
    page.click("#next")
    check(page.locator("#next").count() == 0, f"{size} the last step")
    page.click(".steps > li:first-child .head")
    page.check("#way-back")
    page.click("#next"), page.check("#risk"), page.click("#next"), page.check("#refitted"), page.click("#next"), page.click("#fw-stock")
    says("#status", "original firmware, no answer", "and back to the old chip")
    # for real: the image
    page.click("#fw-mine")
    says("#status", "Not connected", "the pretend unit is not left there")
    page.check("#way-on")
    page.click("#next"), page.check("#risk"), page.click("#next"), page.check("#without"), page.click("#next"), page.check("#out"), page.click("#next")
    give("#stock", "x.bin", b"no")
    says("#result", "the file is 2 bytes", "a wrong file is refused")
    give("#stock", "x.bin", bytes(32768))
    says("#result", "not a known 1.2 or 1.3 program", "and one of the right length")
    check(shut(), f"{size} and there is no going on without an image")
    if ROM:
        page.set_input_files("#stock", ROM)
        says("#result", "Now choose the chip")
        page.select_option("#chip", "64")
        says("#result", "image is ready and checked")
        name, image = saved(lambda: page.click("#dl"))
        check(name == "drumstation-1.4p2-27C512.bin" and len(image) == 65536, f"{size} the image")
        shot("7-image")
        page.click("#next")
        shot("8-burn")
    page.reload()
    until("document.querySelector('#stock')", "after a reload the steps go on, and ask for the file again")
    # help, and the ways around
    tab("help")
    check(page.locator("table.claims").is_visible(), f"{size} Help says what was tried")
    shot("9-help")
    page.go_back()
    until("document.querySelector('#tab-firmware').ariaSelected === 'true'", "Back goes to the tab before")
    page.locator("#tab-firmware").focus()
    page.keyboard.press("ArrowRight")
    until("document.activeElement.id === 'tab-log'", "arrow keys move between the tabs")
    for old, new in (("Sounds", "play"), ("Programs", "programs"), ("Sound code", "code"), ("Sound%20code", "code"), ("MIDI log", "log"), ("Firmware", "firmware")):
        page.goto("about:blank")
        page.goto(f"{url}#{old}")
        until(f"document.querySelector('#tab-{new}')?.ariaSelected === 'true'", f"the old address #{old} leads to {new}")
    # a stock demo unit on the Play tab
    page.click("#hdr-demo")
    page.click("#demo-stock")
    says("#trouble", "Original firmware?", "a unit that does not answer: the likely causes")
    key("2").click(), key("9").click()
    says("#readout", "User program 29 chosen", "a number can still be typed")
    page.locator("#front [data-k='bd.Tune']").click()
    says("#readout", "needs firmware 1.4", "a knob says why it can't be turned")
    shot("10-stock")
    page.click("#disconnect")
    says("#status", "Not connected")


def ports(browser, url, errors):
    """Pretend ports: a unit that never answers, one that does, and two tabs."""
    def opened(context):
        p = context.new_page()
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda m: m.type == "error" and errors.append(m.text))
        p.goto(url)
        return p

    def until(page, words):
        for _ in range(200):
            if words in page.locator("#status").inner_text():
                return True
            page.wait_for_timeout(50)
        return False

    # the ports of the page before this one are taken over, by name
    context = browser.new_context()
    context.add_init_script(FAKE.replace("MODE", "'silent'"))
    a = opened(context)
    a.evaluate("localStorage.setItem('drumstation-ports', JSON.stringify({ out: { id: 'zz', name: 'Pretend out' }, inp: { id: 'zy', name: 'Pretend in' } }))")
    a.reload()
    a.click("#mine")
    a.wait_for_selector("#trouble")
    check("does not answer" in a.locator("#status").inner_text(), "the ports chosen on the old page are used, and a silent unit is said")
    sent = a.evaluate("__sent.map((m) => m.map((b) => b.toString(16).padStart(2, '0')).join(''))")
    check(sent == ["f0002029027d60f7"], f"nothing goes out but one question {sent[:4]}")
    a.wait_for_timeout(2500)
    check(a.evaluate("__sent.length") == 1, "and not again for some time")
    a.locator("#pads button").first.click()
    a.wait_for_timeout(400)
    check(a.evaluate("__sent.slice(1).map((m) => m.join())") == ["153,36,100", "137,36,0"], "a drum still plays, and is let go")
    b = opened(context)
    b.click("#mine")
    b.wait_for_selector("#unit-elsewhere")
    b.wait_for_timeout(500)
    check(b.evaluate("__sent.length") == 0, "a second tab sends nothing")
    b.click("#take-over")
    b.wait_for_selector("#trouble")
    a.wait_for_selector("#message")
    check("taken" in a.locator("#message").inner_text(), "it can take the unit over, and the first one says so")
    context.close()

    context = browser.new_context()
    context.add_init_script(FAKE.replace("MODE", "'1.4'"))
    a = opened(context)
    a.click("#mine")
    a.wait_for_selector("#port-output")
    check(a.locator("#port-output").input_value() == "" and a.evaluate("__sent.length") == 0, "no port is chosen for the owner, and nothing sent")
    a.select_option("#port-output", "o"), a.select_option("#port-input", "i")
    check(until(a, "firmware 1.4p2, channel 10"), "once both are chosen it is read")
    a.wait_for_selector(".drum")
    letgo = "f0002029027d66000000000000f7"
    hexes = "__sent.map((m) => m.map((b) => b.toString(16).padStart(2, '0')).join(''))"
    check(a.evaluate(hexes)[1] == letgo, "a unit that answers is first told to let go of all keys")
    a.locator("#front [data-b='audition']").click(modifiers=["Shift"])
    a.wait_for_timeout(200)
    a.click("#ports summary")
    a.select_option("#port-output", "p")
    a.wait_for_timeout(200)
    last = [h for h in a.evaluate(hexes) if not h.startswith("f0002029027d61")][-1]
    check(last == letgo, f"another unit is chosen: this one lets go first {last}")
    a.select_option("#port-output", "o")
    a.wait_for_selector(".drum")
    a.locator("#front [data-b='audition']").click(modifiers=["Shift"])
    a.wait_for_timeout(200)
    a.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))")
    check(a.evaluate(hexes)[-1] == letgo, "and so when the page goes")
    a.reload()
    a.click("#hdr-mine")
    check(until(a, "Pretend in / Pretend out"), "the ports are remembered")
    context.close()


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT / "dist"))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url, errors = f"http://127.0.0.1:{server.server_port}/", []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        for w, h in ((1280, 800), (390, 780)):
            context = browser.new_context(viewport={"width": w, "height": h}, accept_downloads=True)
            context.add_init_script(FAKE.replace("MODE", "'silent'"))
            page = context.new_page()
            page.on("console", lambda m: m.type == "error" and errors.append(m.text))
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(15_000)
            walk(page, url, w)
            context.close()
        ports(browser, url, errors)
        browser.close()
    check(not errors, f"no errors in the console {errors[:4]}")
    print("browser: FAILED" if fails else "browser: ok")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
