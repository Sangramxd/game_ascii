# ASCII date proposal: interactive

## Setup (once)
    pip install numpy opencv-python cairocffi pygame
    # cairocffi also needs the cairo library:
    #   macOS:          brew install cairo
    #   Ubuntu/Debian:  sudo apt install libcairo2
    #   Windows:        pip install pycairo  (then change "import cairocffi as cairo" to "import cairo" in render.py)

## Play
    python3 game.py                        # date = this coming Saturday, 5:00 PM
    python3 game.py --date 2026-12-19 --time 17:00

Controls: left/right or tab = move, enter/space = choose, mouse works too,
S = skip to the question, R = replay, Q/Esc = quit.

## Sounds
All sounds are synthesised by sounds.py (no recordings, nothing licensed).
The .wav files are included; `python3 sounds.py` rebuilds them after you tweak it.

## Make the video again (no window needed)
    python3 render.py video out.mp4                # 16 s film, needs ffmpeg
    python3 render.py stills 3.0 8.5 13.0          # a few frames as .jpg

## Files
- render.py     draws every frame: the film, the letter, the calendar, clock and celebration
- game.py       window, input, the yes/no logic, sound cues; drives render.py
- sounds.py     makes the Christmas lofi loop and every sound effect
- shown_code.py the short code shown scrolling under the animation
