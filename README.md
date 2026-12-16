# DATE: an ASCII love story (interactive)

**Play it in your browser:** https://sangramxd.github.io/game_ascii/

The browser version lives in `docs/` (plain HTML + JavaScript, no build step) and is a port of the
Python game below. You can set the date, time and names in the link:
`https://sangramxd.github.io/game_ascii/?date=2026-12-19&time=17:00&boy=Sangram&girl=Ankita`

To try the web version locally: `cd docs && python3 -m http.server`, then open http://localhost:8000
(opening index.html straight from disk works too, but browsers block the sounds that way).

## Python version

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
- docs/         the browser version (index.html, game.js, sounds/) served by GitHub Pages
