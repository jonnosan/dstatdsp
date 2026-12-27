# Using the page

Open <https://dstatdsp.jamtronix.com>. **Start the demo unit** needs no hardware; its sounds are rough imitations. **Connect my Drum Station** needs Chrome or
Edge, firmware 1.4 ([INSTALL.md](INSTALL.md)) and both MIDI cables. A unit with its original firmware still
plays, changes program, and takes sounds and dumps from files, but the page can't read it or turn its knobs.

One tab uses the unit at a time. A second tab says so, and can take it over. The page remembers the two MIDI ports by name.

## The panel

It is whole on the Play tab, and small on the others. On a narrow screen it slides sideways in its own box. It shows the unit's own knobs, display and lamps, and is re-read every second or two. Drag a knob, or Tab to it and use the arrow
keys; click a switch or key, or press Enter on it. Shift-click AUDITION to hold it: it is let go when you
click it again, leave the window, or start something that takes the unit for a while. The Write switch here can turn Write on, but not off if the
unit's own switch is on Enable.

Level has no CC, so a sequencer can't move it. The page sets it through firmware 1.4.

## Tabs

| Tab | What it does |
|---|---|
| Play | the panel, and every drum of both kits, with a button to hear each |
| Programs | choose a program; save the playing sound as a file and put it back; save and send the unit's own dumps |
| Sound code | load things into the sound chip: see below |
| Firmware | make the image, fit it, check it, go back: step by step, also on a pretend unit |
| MIDI log | everything sent and received, in hex and in words; regular reading is counted |
| Help | cables, limits, what to try when nothing happens, credits |

Changes go to the sound being played. To keep one, store the program on the unit.

## Sound code

Everything here is gone when you switch off, and **Back to the stock sounds** undoes a program at once.

**Bass drum waves.** Replaces the one-cycle wave that the 909 bass drum is made from.

**606 kit.** Ten voices of our own, synthesised, in the style of a 606. Tune and Decay work, and Snappy on the snare; Tone
(except on the 808 cymbal, where it tunes), Attack, Dist and Front Cut do nothing. Level, pan, velocity and the outputs
work as usual. Cowbell, maracas and claves are silent. Loading it from the page puts those knobs in the middle, and going
back restores them. Loading the `.syx` from a librarian leaves them alone.

**Speech.** Type something and press *Say it*. The sounds it will play appear below, and you can change them. To play it
from a keyboard or sequencer, open *Which note makes which sound*: notes 36 to 80 are one English sound each. Hold a note
for as long as the sound should last; P, B, T, D, K, G, CH and JH time themselves. Velocity is stress.

| Controller | Speech |
|---|---|
| 1 | intonation (0 = robot) |
| 12 | volume |
| 14 | pitch |
| 15 | speed of the self-timed sounds |
| 16 | voice size |
| 123 | silence |

Pitch bend works too: an octave down, a fifth up.

**A .syx file.** Sends a wave or a program you made or were given. See [dsp/](dsp/). A `.syx` librarian or hardware
sequencer can send the same files; leave 0.1 s between messages. The page can't tell whether a loaded program is still
running: if you hear drums where you expected something else, load it again.
