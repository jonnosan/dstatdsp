# Installing firmware 1.4p2

The page's **Firmware** tab takes you through these steps one at a time, with pictures of the board, and makes the image for you. You can practise them there on a
pretend unit first. Allow half an hour.

## Is it for my unit?

A Drum Station with OS **1.2 or 1.3** and socketed program chip. To see the version, hold **AUDITION** while switching
on (some units show nothing: the chip's label also says). It has been fitted to one 1.3 unit, on a 27C512; 1.2 has not been tried.
Other versions: the page refuses the file.

## You need

- a spare **27C512 or W27C512** (64 KB; a 27C512 is what we fitted), or a **27C256, W27C256 or SST27SF256** (32 KB; these
  should work, but we have not tried them). 150 ns or faster. **Not a 28C256**: its pins differ
- a chip programmer; for a plain 27C chip that isn't blank, a UV eraser too (W27C and SST27SF erase in the programmer)
- a screwdriver for the case, and a small flat one to lift the chip
- a MIDI interface with IN and OUT, and two cables. Many cheap USB-MIDI cables damage long messages
- Chrome or Edge

## Risks

Static, a bent pin or a chip fitted the wrong way round can destroy a chip. Unplug the unit before opening it. Your
original chip is the way back, so keep it safe. At your own risk.

## Steps

1. **Back up your programs.** Cable the interface's OUT to the unit's IN and the unit's OUT to its IN, and choose
   both ports on the page (that the unit *does not answer* is expected with the original firmware). In the step *Save your programs* press *Listen for a
   dump*. On the unit press MODE until the SAVE lamp lights, − until the display shows `SA`, then +. Press *Save what
   arrived* and check the file is there. We have saved a unit this way (with 1.4p2
   fitted); the page can put all programs back while 1.4 is fitted, not with the original firmware.
2. **Unplug, open the case, touch bare metal before the board, and find the 28-pin chip** labelled DRUM, in the middle of the board. The 32-pin one at the
   left end holds the samples: leave it. Photograph the chip in its socket, for the direction of the notch, then lift it out.
3. **Read it** twice in the programmer, as a 27C256. Both reads must match each other and the checksum below.
   If the unit already has 1.4, use the file from your **original** chip here, and a new or erased chip.
4. **Make the image** in the step *Make your image*: choose the chip you will burn, then your file. For a 27C512 you get the image
   twice over, to fill the chip.
5. **Burn it.** Blank check, load the image, compare its checksum, write, verify.
6. **Fit it**, notch the same way as the old one, no pin bent under, and close the case.
7. **Switch on**, volume low, Write switch on Protect. It should start on a program number as usual. If you hold AUDITION
   while switching on it may show 14; no 14 is not a failure.
8. **Check it**: connect on the page and press *Check the unit* (on another day: choose *The new chip is in: check it* in the first step). It reads the whole chip back and compares it (70 seconds).
9. **Listen**: play the drums on the Play tab, change program, turn a knob.

## Checksums

| Image | CRC32 | Sum of bytes |
|---|---|---|
| Original 1.3 | `37FAE871` | `003345B1` |
| Original 1.2 | `AB9A8654` | `003345B9` |
| 1.4p2 for a 27C256 (32 KB) | `4F98A4AD` | `00338495` |
| 1.4p2 for a 27C512 (64 KB) | `D24FCBDA` | `0067092A` |

The page's Firmware tab also lists 16-bit sums and SHA-256. A 27C512 showing `00B30495` holds the 32 KB image with half the chip blank: load the 64 KB one.

## If something is wrong

| You see | Do |
|---|---|
| Dark, garbled or stuck display | Unplug. Check the notch, every pin and the chip type. Still wrong: refit the old chip |
| The page says the unit did not answer | Both MIDI cables, the right way round; the right ports; nothing else using them |
| The check says it differs | Check again. Still differs: unplug, refit the old chip, and burn the new one again |
| The check says it is not this page's image | The chip holds another build of 1.4. It works; to move to this one, burn this page's image |
| Odd sounds or silence after loading a program | Switch off and on |

## Going back

On the Firmware tab, choose *Go back to the original firmware*. Unplug, take out the new chip, fit the original with the notch the same way. **We have not done this step on our own
unit.** The firmware writes nothing to the unit's memory by itself.
