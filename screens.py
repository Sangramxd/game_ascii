"""
screens.py -- everything that comes before the film:

    1. LOADING   a game-style title screen: big "DATE", a loading bar that gets stuck on courage
    2. SELECT    choose your character: SANGRAM (busy, sorry) or ANKITA
    3. POV       through Ankita's eyes: he runs straight at you, letter in hand

Each screen draws a colour scene with cairo, turns it into characters with the same
recipe as render.py, then writes crisp text straight onto the character grid.
"""
import math
import numpy as np, cv2, cairocffi as cairo
import render as R
from render import rgba, line, heart, clamp, seg, ease, lerp

BOY_NAME, GIRL_NAME = "SANGRAM", "ANKITA"

# ------------------------------------------------------------------ shared helpers
def to_ascii(draw, wt, overlay=None, star_rows=None, star_k=1.0, reveal=None):
    """draw(cx) paints in 1080x1240 'world pixels'; returns the ASCII scene as an RGB image."""
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, R.W // R.SUB, R.SH // R.SUB)
    cx = cairo.Context(surf); cx.scale(1 / R.SUB, 1 / R.SUB)
    draw(cx)
    surf.flush()
    a = np.frombuffer(surf.get_data(), np.uint8).reshape(R.SH // R.SUB, surf.get_stride() // 4, 4)[:, :R.W // R.SUB]
    small = cv2.resize(a, (R.COLS, R.ROWS), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    alpha = small[..., 3]
    rgb = np.clip(small[..., [2, 1, 0]] / np.maximum(alpha[..., None], 1e-3), 0, 1)
    lum = rgb @ np.array([0.3, 0.55, 0.15])
    d = np.power(alpha, 1.25) * (0.72 + 0.28 * lum)
    d = np.clip(d + 0.05 * np.sin(R.SHIM + wt * 5) * (d > 0.06), 0, 1)
    idx = R.RAMP[np.clip(np.searchsorted(R.RD, d), 0, len(R.RAMP) - 1)]
    idx = np.where(d < 0.05, 32, idx)
    col = (np.power(rgb, 0.85) * 255 * (0.3 + 0.7 * np.clip(alpha * 1.15, 0, 1))[..., None]).astype(np.float32)
    for r, c, ch, ph, sp in R.STARS:
        if (star_rows is None or r < star_rows) and idx[r, c] == 32:
            b = (0.45 + 0.55 * (0.5 + 0.5 * math.sin(wt * sp + ph))) * star_k
            idx[r, c] = ord(ch); col[r, c] = (200 * b, 205 * b, 255 * b)
    if overlay: overlay(idx, col)
    if reveal is not None and reveal < 1.15:                 # cells appear / vanish in random order
        hidden = R.THRESH > reveal
        edge = (R.THRESH > reveal - 0.12) & ~hidden & (idx != 32)
        idx = np.where(hidden, 32, idx); col[edge] = (140, 255, 170)
    m = R.ATLAS[idx]
    out = (m[..., None].astype(np.float32) / 255) * col[:, :, None, None, :]
    out = out.transpose(0, 2, 1, 3, 4).reshape(R.SH, R.W, 3)
    return np.clip(out + R.BG, 0, 255).astype(np.uint8)

def put(idx, col, row, c0, text, colour):
    if 0 <= row < R.ROWS: R.overlay_text(idx, col, row, c0, text, colour)

def put_c(idx, col, row, text, colour, shift=0):            # centred
    put(idx, col, row, (R.COLS - len(text)) // 2 + shift, text, colour)

def block_text(idx, col, text, row0, sx=1, sy=1, colour=(255, 255, 255), shift=0):
    """Big letters from the 5x7 block font; each font pixel becomes sx x sy solid cells."""
    width = sum((4 if ch == " " else 6) * sx for ch in text) - sx
    c0 = (R.COLS - width) // 2 + shift
    for ch in text:
        for fr, bits in enumerate(R.BLOCK_FONT.get(ch, R.BLOCK_FONT[" "]).split()):
            for fc, bit in enumerate(bits):
                if bit != "1": continue
                for rr in range(row0 + fr * sy, row0 + (fr + 1) * sy):
                    for cc in range(c0 + fc * sx, c0 + (fc + 1) * sx):
                        if 0 <= rr < R.ROWS and 0 <= cc < R.COLS:
                            idx[rr, cc] = ord("#@&$%W"[(rr * 7 + cc * 3) % 6])
                            col[rr, cc] = colour(rr, cc) if callable(colour) else colour
        c0 += (4 if ch == " " else 6) * sx

rng = np.random.default_rng(21)
DRIFT = [(rng.uniform(40, 1040), rng.uniform(0, 1400), rng.uniform(14, 34), rng.uniform(25, 60), rng.uniform(0, 6.28),
          int(rng.integers(0, 3))) for _ in range(18)]

def drifting_hearts(cx, wt, alpha=0.8):
    for x, y0, sz, v, ph, c in DRIFT:
        y = 1300 - (y0 + v * wt) % 1450
        rgba(cx, R.HEART_COLS[c], alpha); heart(cx, x + 25 * math.sin(wt * 0.8 + ph), y, sz); cx.fill()

# ------------------------------------------------------------------ 1. loading screen
LOAD_STAGES = [   # (until time, progress at that time, message)
    (1.2, 0.35, "loading butterflies..."),
    (2.0, 0.60, "ironing the good shirt..."),
    (2.9, 0.87, "writing the letter (draft #14)..."),
    (4.6, 0.87, "gathering courage... (this may take a while)"),
    (4.9, 1.00, "courage found!"),
]
LOAD_DONE = LOAD_STAGES[-1][0]

def load_progress(u):
    t0, p0 = 0.0, 0.0
    for t1, p1, msg in LOAD_STAGES:
        if u <= t1: return lerp(p0, p1, ease(seg(u, t0, t1))), msg
        t0, p0 = t1, p1
    return 1.0, "ready!"

def load_stage(u): return sum(1 for t1, _, _ in LOAD_STAGES if u > t1)

def loading_frame(u, wt):
    def draw(cx):
        g = cairo.RadialGradient(540, 420, 40, 540, 420, 420)
        g.add_color_stop_rgba(0, 1, .4, .6, .28); g.add_color_stop_rgba(1, 1, .4, .6, 0)
        cx.set_source(g); cx.paint()
        drifting_hearts(cx, wt, 0.75)
        beat = 1 + 0.07 * max(0, math.sin(wt * 6)) ** 8
        rgba(cx, (1, .25, .42), 0.9); heart(cx, 540, 250, 70 * beat); cx.fill()
    def overlay(idx, col):
        block_text(idx, col, "DATE", 17, 2, 2,
                   colour=lambda r, c: (255, int(90 + 110 * (r - 17) / 14), int(140 - 60 * (r - 17) / 14)))
        put_c(idx, col, 34, "~ a love story, rendered in ascii ~", (255, 190, 210))
        p, msg = load_progress(u)
        n = 40; filled = int(round(p * n))
        bar = "[" + "#" * filled + "." * (n - filled) + "]" + f" {int(p * 100):3d}%"
        put_c(idx, col, 42, bar, (255, 120, 160) if p < 1 else (140, 255, 170))
        stuck = 2.9 < u < 4.6
        put_c(idx, col, 44, msg + ("." * (int(wt * 3) % 4) if stuck else ""), (230, 220, 210))
        if u >= LOAD_DONE + 0.2 and int(wt * 2) % 2 == 0:
            put_c(idx, col, 50, ">>  press ENTER to start  <<", (255, 220, 120))
        put_c(idx, col, 58, "tip: the 'no' button is very shy.", (120, 115, 140))
    return to_ascii(draw, wt, overlay, reveal=ease(seg(u, 0, 1.0)) * 1.15)

# ------------------------------------------------------------------ 2. character select
PANELS = {0: (90, 510), 1: (570, 990)}                 # x ranges, 0 = boy, 1 = girl
PANEL_Y0, PANEL_Y1 = 190, 1180
def locked_lines():
    return ["nice try.", "still no. he's busy.", f"{BOY_NAME.lower()}.exe has stopped responding",
            f"ok seriously, pick {GIRL_NAME.lower()} :)"]

def popup_lines():
    return [(22, "!!  CHARACTER UNAVAILABLE  !!"), (25, f"{BOY_NAME.lower()} is currently busy:"),
            (27, "  - being extremely nervous"), (28, "  - holding a very important letter"),
            (29, "  - practising the one-knee pose"), (31, "he can't ask AND answer the question."),
            (34, "please change your character  :)")]
TYPE_CPS = 60                                   # popup typing speed, characters per second
READ_HOLD = 5.0                                 # seconds the finished popup stays up to be read
def popup_type_time(): return 0.15 + sum(len(t) for _, t in popup_lines()) / TYPE_CPS
def popup_dur(): return popup_type_time() + READ_HOLD

class Select:
    def __init__(self):
        self.sel = 0
        self.boy_locked = False
        self.err_at = None          # when the big "please change your character" popup opened
        self.nag, self.nag_at = "", -10.0
        self.tries = 0
        self.chosen_at = None       # when ankita was picked

def standing(x, hip_y, d, k=1.0, wave=0.0):
    return R.pose((x, hip_y), 0.0, 0.0, 0.0, 0.06, 0.06, 0.12 + wave, 0.08 + wave * 1.6, -0.1, 0.0, d=d, k=k)

def select_frame(s, u, wt):
    shake = 0.0
    if s.err_at is not None and wt - s.err_at < 0.5: shake = 18 * math.sin((wt - s.err_at) * 60) * (1 - (wt - s.err_at) / 0.5)
    if wt - s.nag_at < 0.4: shake = 12 * math.sin((wt - s.nag_at) * 60) * (1 - (wt - s.nag_at) / 0.4)
    popup = s.err_at is not None and 0 <= wt - s.err_at < popup_dur()
    def draw(cx):
        drifting_hearts(cx, wt, 0.35)
        for i, (x0, x1) in PANELS.items():
            dx = shake if i == 0 else 0
            on = (s.sel == i)
            rgba(cx, (1, .5, .7), 0.10 if not on else 0.16); cx.rectangle(x0 + dx, PANEL_Y0, x1 - x0, PANEL_Y1 - PANEL_Y0); cx.fill()
            line(cx, [(x0 + dx, PANEL_Y0), (x1 + dx, PANEL_Y0), (x1 + dx, PANEL_Y1), (x0 + dx, PANEL_Y1), (x0 + dx, PANEL_Y0)],
                 14 if on else 6, (1, .35, .55) if on else (.55, .5, .65))
            bob = 12 * abs(math.sin(wt * 5)) if on and not (i == 0 and s.boy_locked) else 0
            xc = (x0 + x1) / 2 + dx
            cx.push_group()
            if i == 0:
                R.draw_boy(cx, standing(xc - 10, 720 - bob, 1, wave=(0.6 + 0.5 * math.sin(wt * 8)) if on and not s.boy_locked else 0))
                if s.boy_locked or popup:                         # nervous sweat drops
                    for j in range(3):
                        ph = (wt * 1.3 + j / 3) % 1
                        rgba(cx, (.5, .8, 1), 1 - ph); cx.arc(xc + 50 + 12 * j, 470 + ph * 90, 9, 0, 6.3); cx.fill()
            else:
                R.draw_girl(cx, standing(xc + 10, 731 - bob, -1, 0.95, wave=(0.6 + 0.5 * math.sin(wt * 8)) if on else 0),
                            sway=6 * math.sin(wt * 1.7))
            cx.pop_group_to_source(); cx.paint_with_alpha(0.35 if (i == 0 and s.boy_locked) else 1.0)
            if i == 0 and s.boy_locked:                           # big red X
                line(cx, [(x0 + 40 + dx, PANEL_Y0 + 60), (x1 - 40 + dx, PANEL_Y1 - 260)], 18, (1, .15, .25), 0.9)
                line(cx, [(x1 - 40 + dx, PANEL_Y0 + 60), (x0 + 40 + dx, PANEL_Y1 - 260)], 18, (1, .15, .25), 0.9)
        if s.chosen_at is not None:
            f = 1 - seg(wt, s.chosen_at, s.chosen_at + 0.6)
            if f > 0: rgba(cx, (1, 1, 1), 0.6 * f); cx.rectangle(*PANELS[1][:1], PANEL_Y0, 420, PANEL_Y1 - PANEL_Y0); cx.fill()
        if popup:
            k = ease(seg(wt, s.err_at, s.err_at + 0.2))
            px0, px1, py0, py1 = 100 + shake, 980 + shake, 420, 820
            rgba(cx, (0, 0, 0), k); cx.rectangle(px0, py0, px1 - px0, py1 - py0); cx.fill()   # opaque black = blank box
            line(cx, [(px0, py0), (px1, py0), (px1, py1), (px0, py1), (px0, py0)], 14, (1, .2, .3), k)
    def overlay(idx, col):
        put_c(idx, col, 3, "C H O O S E    Y O U R    C H A R A C T E R", (255, 220, 120))
        put_c(idx, col, 5, "<- ->  to choose     ENTER to confirm", (130, 125, 150))
        sh = int(round(shake / R.CW))
        stats = {0: [BOY_NAME, "class:  nervous romantic", "courage:  ##.......", "letter:   1 (very important)"],
                 1: [GIRL_NAME, "class:  the one being asked", "patience: #########", "smile:    #########"]}
        for i, (x0, x1) in PANELS.items():
            c0 = int(x0 / R.CW) + 3 + (sh if i == 0 else 0)
            name, *rest = stats[i]
            on = s.sel == i
            put(idx, col, 51, c0, ("> " if on and int(wt * 3) % 2 == 0 else "  ") + " ".join(name),
                (255, 150, 185) if on else (190, 180, 200))
            for j, txt in enumerate(rest):
                put(idx, col, 53 + j, c0, txt, (200, 190, 205) if on else (120, 115, 135))
            if i == 0 and s.boy_locked: put(idx, col, 49, c0 + 4, "[ LOCKED ]", (255, 60, 80))
        if popup:
            colours = [(255, 70, 90) if int(wt * 4) % 2 == 0 else (255, 180, 190), (235, 225, 215),
                       (200, 190, 200), (200, 190, 200), (200, 190, 200), (235, 225, 215), (255, 220, 120)]
            n = (wt - s.err_at - 0.15) * TYPE_CPS
            for (r, txt), colr in zip(popup_lines(), colours):
                put_c(idx, col, r, txt[:max(0, int(n))], colr, sh); n -= len(txt)
            left = popup_dur() - (wt - s.err_at)
            if left < READ_HOLD:                                  # all typed: count down the reading time
                put_c(idx, col, 37, f"(continuing in {math.ceil(left)}...)", (120, 115, 140), sh)
        elif s.boy_locked and s.chosen_at is None:
            if wt - s.nag_at < 2.0: put_c(idx, col, 58, s.nag, (255, 120, 140))
            elif int(wt * 2.5) % 2 == 0: put_c(idx, col, 58, f">>  select {GIRL_NAME} to continue  <<", (255, 220, 120))
        if s.chosen_at is not None and wt - s.chosen_at > 0.25:
            put_c(idx, col, 15, "P L A Y E R   1", (255, 220, 120))
            block_text(idx, col, GIRL_NAME, 18, 2, 2, colour=(255, 130, 170))
    return to_ascii(draw, wt, overlay, reveal=ease(seg(u, 0, 0.8)) * 1.15)

# ------------------------------------------------------------------ 3. POV: he runs at you
POV_DUR = 4.8
HORIZON = 560
FLOWERS = [(rng.uniform(-1600, 1600), rng.uniform(2.5, 40), int(rng.integers(0, 3))) for _ in range(90)]
TUFTS = [(rng.uniform(-1800, 1800), rng.uniform(2.5, 40)) for _ in range(120)]

def proj_s(z): return 6.6 / z                              # perspective: things shrink with distance
def proj(X, z): s = proj_s(z); return 540 + X * s, HORIZON + 400 * s, s

def pov_z(u): return 6.6 / lerp(0.2, 2.4, min(u, 4.25) / 4.25)   # he grows steadily as he gets closer

def pov_step_phase(u): return u * 2 * math.pi * 1.45        # front-view stride (a footstep every pi)

def draw_runner_front(cx, x, feet_y, s, u):
    """The boy seen from the front, running towards the camera. All sizes scale with s."""
    shirt, pants, shoe, hair = (0.30, 0.58, 1.0), (0.30, 0.36, 0.72), (0.95, 0.95, 0.95), (0.42, 0.24, 0.12)
    ph = pov_step_phase(u)
    liftL, liftR = max(0, math.sin(ph)), max(0, -math.sin(ph))
    bob = 14 * s * abs(math.cos(ph))
    hip_y = feet_y - 220 * s - bob
    neck_y = hip_y - 150 * s
    for side, lift, dim_ in ((-1, liftR, 0.8), (1, liftL, 0.8)):            # legs: a lifted knee comes up and out
        kx, ky = x + side * 26 * s, hip_y + 110 * s * (1 - 0.55 * lift)
        fx, fy = x + side * 30 * s, hip_y + 220 * s * (1 - 0.42 * lift)
        line(cx, [(x + side * 22 * s, hip_y), (kx, ky), (fx, fy)], 34 * s, R.dim(pants, dim_ + 0.2 * lift))
        cx.save(); cx.translate(fx, fy + 6 * s); cx.scale(26 * s, 13 * s); cx.arc(0, 0, 1, 0, 6.3); cx.restore()
        rgba(cx, shoe); cx.fill()
    line(cx, [(x, hip_y), (x, neck_y)], 84 * s, shirt)                       # body
    hx, hy = x, neck_y - 55 * s
    for side, swing in ((-1, liftR), (1, liftL)):                            # arms swing opposite the legs
        sx_, sy_ = x + side * 44 * s, neck_y + 16 * s
        ex, ey = sx_ + side * 22 * s, sy_ + 80 * s * (1 - 0.3 * swing)
        wx, wy = ex - side * 6 * s, ey + 78 * s * (1 - 0.55 * swing)
        line(cx, [(sx_, sy_), (ex, ey), (wx, wy)], 28 * s, shirt)
        rgba(cx, R.SKIN); cx.arc(wx, wy, 15 * s, 0, 6.3); cx.fill()
        if side == 1:                                                        # the letter, held up a little
            rgba(cx, R.FRONT_ENV); cx.rectangle(wx - 20 * s, wy - 52 * s, 78 * s, 52 * s); cx.fill()
            line(cx, [(wx - 20 * s, wy - 52 * s), (wx + 19 * s, wy - 28 * s), (wx + 58 * s, wy - 52 * s)], 4 * s, R.dim(R.PINK_ENV, .7))
            rgba(cx, R.RED); heart(cx, wx + 19 * s, wy - 26 * s, 7 * s); cx.fill()
    rgba(cx, R.SKIN); cx.arc(hx, hy, 42 * s, 0, 6.3); cx.fill()              # head
    rgba(cx, hair); cx.arc(hx, hy - 8 * s, 45 * s, math.pi, 2 * math.pi); cx.fill()
    rgba(cx, (0.15, 0.1, 0.12))
    for side in (-1, 1): cx.arc(hx + side * 15 * s, hy + 2 * s, 5.5 * s, 0, 6.3); cx.fill()   # eyes
    cx.set_line_width(4.5 * s); cx.arc(hx, hy + 12 * s, 14 * s, 0.2 * math.pi, 0.8 * math.pi); cx.stroke()   # smile

def pov_frame(u, wt):
    z = pov_z(u)
    def draw(cx):
        g = cairo.RadialGradient(860, 170, 50, 860, 170, 200)
        g.add_color_stop_rgba(0, 1, .95, .8, .3); g.add_color_stop_rgba(1, 1, .95, .8, 0)
        cx.set_source(g); cx.paint()
        rgba(cx, (1, .96, .82)); cx.arc(860, 170, 60, 0, 6.3); cx.fill()
        gr = cairo.LinearGradient(0, HORIZON, 0, 1240)
        gr.add_color_stop_rgba(0, .2, .6, .28, .12); gr.add_color_stop_rgba(1, .25, .8, .32, .42)
        cx.set_source(gr); cx.rectangle(0, HORIZON, 1080, 1240 - HORIZON); cx.fill()
        rgba(cx, (.95, .8, .7), .16)                                            # the path he runs along
        cx.move_to(525, HORIZON); cx.line_to(555, HORIZON); cx.line_to(1000, 1240); cx.line_to(80, 1240); cx.close_path(); cx.fill()
        for X, zz in TUFTS:
            x, y, s = proj(X, zz)
            if -50 < x < 1130: line(cx, [(x - 8 * s, y), (x, y - 28 * s), (x + 8 * s, y)], max(2, 5 * s), (.35, .9, .4), .9)
        far, near = [], []
        for X, zz, c in FLOWERS: (far if zz > z else near).append((X, zz, c))
        def flowers(lst):
            for X, zz, c in lst:
                x, y, s = proj(X, zz)
                if -50 < x < 1130: rgba(cx, [(1, .5, .7), (1, .9, .35), (.7, .7, 1)][c]); cx.arc(x, y, max(3, 9 * s), 0, 6.3); cx.fill()
        flowers(far)
        x, feet, s = proj(18 * math.sin(u * 2.3), z)
        draw_runner_front(cx, x, feet, s, u)
        flowers(near)
    def overlay(idx, col):
        tag = f"[ POV: you are {GIRL_NAME} ]"
        put_c(idx, col, 2, tag[:int(u * 30)], (255, 220, 120))
        if 0.9 < u < 3.4:
            msg = f"a wild {BOY_NAME} appears!"
            put_c(idx, col, 7, msg[:int((u - 0.9) * 30)], (255, 150, 185) if int(wt * 3) % 2 == 0 else (255, 220, 230))
        if 2.4 < u < 4.2:
            msg = "...and he's holding something?"
            put_c(idx, col, 9, msg[:int((u - 2.4) * 30)], (200, 190, 205))
    reveal = ease(seg(u, 0, 0.8)) * 1.15
    if u > POV_DUR - 0.6: reveal = 1.15 * (1 - ease(seg(u, POV_DUR - 0.6, POV_DUR)))
    return to_ascii(draw, wt, overlay, star_rows=int(HORIZON / R.CH), reveal=reveal)
