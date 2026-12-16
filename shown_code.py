# date_proposal.py -- a little ascii story, one frame at a time
import numpy as np, cairo
from glyphs import RAMP, ATLAS, render_cells

COLS, ROWS, FPS = 90, 62, 30
GROUND = 1000
BOY, GIRL = Person(shirt=BLUE, pants=NAVY), Person(dress=ROSE, hair=AUBURN)

# the moon, the grass and a sky full of twinkling stars
moon = glow(centre=(230, 230), r=72, halo=230)
stars = [Star(rng.integers(ROWS), rng.integers(COLS)) for _ in range(230)]
grass = tufts(n=70) + flowers(n=28, palette=[PINK, GOLD, LILAC])

# act 1: he runs to her, letter in hand
def run_cycle(phi, x):
    s = np.sin(phi)
    thigh = 0.65 * s
    knee = 0.25 + 0.9 * max(0.0, -np.cos(phi))
    arm = -0.8 * s + 0.3
    return Pose(hip=(x, 785 - 16 * abs(np.cos(phi))), lean=0.18,
                legs=(thigh, thigh - knee), arms=(arm, arm + 1.6))

x = lerp(-140, 520, ease_out(t, 0.5, 4.6))
BOY.pose = run_cycle(2 * np.pi * (x + 140) / 270, x)

# act 2: he slows down and kneels on one knee
KNEEL = Pose(hip=(520, 890), lean=0.04,
             front_leg=(np.pi / 2, 0.0), back_leg=(0.0, -np.pi / 2),
             arm=(1.95, 1.72))                # arm out, offering the letter
BOY.pose = blend(BOY.pose, KNEEL, ease(t, 4.35, 5.8))
GIRL.hands = blend(SIDES, TO_CHIN, ease(t, 5.1, 5.9))
for i in range(3):
    float_heart(above=GIRL.head, delay=0.25 * i, colour=HEARTS[i])

# act 3: the camera falls into the letter
z = ease(t, 6.7, 8.3)
scale = np.exp(lerp(0, np.log(760 / 92), z))
camera.look_at(letter.centre, zoom=scale)
world.alpha = 1 - ease(z, 0.45, 0.9)        # everything else fades away

# act 4: the envelope opens
flap = 1 - 2 * ease(t, 8.3, 9.1)           # +1 closed .. -1 open
seal.alpha = 1 - ease(t, 8.3, 8.7)
paper.rise = 0.75 * envelope.h * ease(t, 9.1, 9.9)
envelope.y += 1000 * ease(t, 9.9, 10.7)      # envelope drops away
paper.rect = blend(paper.rect, (80, 70, 1000, 1190), ease(t, 9.9, 10.7))

# act 5: the question, one letter at a time
MESSAGE = ["WILL YOU", "GO ON A", "DATE", "WITH ME?"]
typed = (t - 10.8) * 9.0
for i, line in enumerate(MESSAGE):
    for ch in line:
        write(ch, colour=RED, alpha=clip(typed - n), drop=30)
        n += 1
caption(row=6, text="dear you,")
caption(row=52, text="[ ] yes      [ ] no")
heart(at=(905, 1060), beat=7.0)

# finale: hearts everywhere
for h in hearts(n=26, spread=2.2):
    h.y = 1300 - 1450 * (t - 13.4 - h.delay) / 3.2
    h.x += 30 * np.sin(6 * h.u + h.phase)

# scene -> cells -> glyphs
def to_ascii(rgb, alpha):
    lum = rgb @ [0.30, 0.55, 0.15]
    density = alpha * (0.55 + 0.45 * lum)
    density += 0.05 * np.sin(shimmer + 5 * t)
    glyph = RAMP[np.searchsorted(RAMP_DENSITY, density)]
    colour = rgb ** 0.85 * 255
    return render_cells(glyph, colour, ATLAS)

while t < 16.0:
    frame = to_ascii(*draw_scene(t))
    emit(frame); t += 1 / FPS
