; note.asm - a first program: a sine wave that plays the note you hold. Firmware 1.4p2.
; It replaces the stock mixing loop, so the drums are silent while it runs.

.equ NOTE  $3DE0        ; the CPU writes note * 256 + velocity here (velocity 0 = released)
.equ LEAVE $2002        ; the loader sets this to ask the program to go
.equ READY $3DF1        ; the sound chip's timer sets this once a sample
.equ LEFT  $3FCE        ; the two main mix words, zeroed every sample
.equ RIGHT $3FCC
.equ PHASE $2010        ; our own words
.equ STEP  $2011
.equ LEVEL $2012
.equ CUR   $2013
.equ TOPS  $2100        ; 12 words: phase steps for notes 120-131

.org $1000
start:
        AX0 = $0000
        DM(PHASE) = AX0
        DM(STEP) = AX0
        DM(LEVEL) = AX0
        AX0 = $FFFF
        DM(NOTE) = AX0          ; FFFF = nothing new
        AX0 = 12441             ; C of the top octave: 8372 Hz * 65536 / 44100
        DM($2100) = AX0
        AX0 = 13181
        DM($2101) = AX0
        AX0 = 13965
        DM($2102) = AX0
        AX0 = 14795
        DM($2103) = AX0
        AX0 = 15675
        DM($2104) = AX0
        AX0 = 16607
        DM($2105) = AX0
        AX0 = 17595
        DM($2106) = AX0
        AX0 = 18641
        DM($2107) = AX0
        AX0 = 19749
        DM($2108) = AX0
        AX0 = 20924
        DM($2109) = AX0
        AX0 = 22168
        DM($210A) = AX0
        AX0 = 23486
        DM($210B) = AX0

main:
        AX0 = DM(READY)         ; wait for the next sample
        AR = AX0                ; "pass": sets the flags
        IF EQ JUMP main
        AX0 = $0000
        DM(READY) = AX0

        AX0 = DM(NOTE)          ; anything new?
        AY0 = $FFFF
        AR = AX0 - AY0
        IF EQ JUMP sound
        DM(NOTE) = AY0          ; taken
        SI = AX0
        SR = LSHIFT SI BY -8 (LO)       ; SR0 = the note
        AY0 = $00FF
        AR = AX0 AND AY0        ; the velocity
        IF EQ JUMP release

        DM(CUR) = SR0
        AX0 = SR0               ; what is left of the note
        MR0 = $FFF6             ; shift of -10: the lowest octave
octave:
        AY0 = $000C
        AR = AX0 - AY0
        IF LT JUMP found
        AX0 = AR
        AY1 = MR0
        AR = AY1 + 1
        MR0 = AR
        JUMP octave
found:
        AY0 = TOPS
        AR = AX0 + AY0
        I4 = AR
        SI = DM(I4,M4)
        SE = MR0
        SR = LSHIFT SI (LO)     ; down by as many octaves as SE says
        DM(STEP) = SR0
        AX0 = $2000
        DM(LEVEL) = AX0
        JUMP sound

release:
        AY0 = DM(CUR)
        AR = SR0 - AY0
        IF NE JUMP sound        ; a release of some other note
        AX0 = $0000
        DM(LEVEL) = AX0

sound:
        AX0 = DM(PHASE)
        AY0 = DM(STEP)
        AR = AX0 + AY0
        DM(PHASE) = AR
        SR = LSHIFT AR BY -8 (LO)
        AY0 = $0500             ; the unit's own sine table, 256 words
        AR = SR0 + AY0
        I4 = AR
        MX0 = DM(I4,M4)
        MY0 = DM(LEVEL)
        MR = MX0 * MY0 (SS)
        AX0 = MR1
        AY0 = DM(LEFT)
        AR = AX0 + AY0
        DM(LEFT) = AR
        AY0 = DM(RIGHT)
        AR = AX0 + AY0
        DM(RIGHT) = AR

        AX0 = DM(LEAVE)
        AR = AX0
        IF EQ JUMP main
        JUMP $0069              ; back to the stock program
