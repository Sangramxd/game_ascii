# DATE: an ASCII love story (interactive)

## Setup (once)
    pip install numpy opencv-python cairocffi pygame
    # cairocffi also needs the cairo library:
    #   macOS:          brew install cairo
    #   Ubuntu/Debian:  sudo apt install libcairo2
    #   Windows:        pip install pycairo  (then change "import cairocffi as cairo" to "import cairo" in render.py and screens.py)

## Play
    python3 game.py
    python3 game.py --date 2026-12-19 --time 17:00 --boy Sangram --girl Ankita

Flow: loading screen -> choose your character -> POV -> the film -> yes / no -> calendar, clock, celebration.
Controls: arrows/tab = move, enter/space = choose, mouse works too,
S = skip ahead, R = replay, Q/Esc = quit.

## Sounds
All sounds are synthesised by sounds.py (no recordings, nothing licensed).
The .wav files are included; `python3 sounds.py` rebuilds them after you tweak it.

## Make the video again (no window needed)
    python3 render.py video out.mp4                # the 16 s film, needs ffmpeg

## Files
- game.py       window, input, phases, sound cues
- screens.py    loading screen, character select, POV
- render.py     the film, the letter, the calendar, clock and celebration
- sounds.py     the Christmas lofi loop and every sound effect
- shown_code.py the short code shown scrolling under the animation
