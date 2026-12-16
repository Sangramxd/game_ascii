import math, sys, subprocess, random, calendar, datetime
import numpy as np, cairocffi as cairo, cv2

W, H, FPS, DUR = 1080, 1920, 30, 16.0
CW, CH = 12, 20                  # character cell (px)
SH = 1240                        # scene height (px)
COLS, ROWS = W // CW, SH // CH   # 90 x 62
SUB = 4                          # cairo scene drawn at 1/4 size -> 3x5 px per cell
BG = np.array([10, 9, 16], np.uint8)

def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def seg(t, a, b): return clamp((t - a) / (b - a))
def ease(x): return x * x * (3 - 2 * x)
def lerp(a, b, k): return a + (b - a) * k

# ---------------------------------------------------------------- glyph atlas
def build_atlas():
    atlas = np.zeros((128, CH, CW), np.uint8)
    for c in range(32, 127):
        s = cairo.ImageSurface(cairo.FORMAT_A8, CW, CH)
        cx = cairo.Context(s)
        cx.select_font_face("DejaVu Sans Mono", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        cx.set_font_size(18); cx.move_to(0.6, 15); cx.show_text(chr(c))
        s.flush()
        a = np.frombuffer(s.get_data(), np.uint8).reshape(CH, s.get_stride())[:, :CW]
        atlas[c] = a
    return atlas
ATLAS = build_atlas()
RAMP_CH = " .'`,:;-~=+*ixoa%#&$@WM"
dens = np.array([ATLAS[ord(c)].mean() for c in RAMP_CH])
order = np.argsort(dens)
RAMP = np.array([ord(RAMP_CH[i]) for i in order])
RD = dens[order] / dens.max()

# ---------------------------------------------------------------- drawing helpers
def heart(cx, x, y, s):
    cx.move_to(x, y + s * 0.35)
    cx.curve_to(x - s * 1.1, y - s * 0.45, x - s * 0.45, y - s * 1.15, x, y - s * 0.45)
    cx.curve_to(x + s * 0.45, y - s * 1.15, x + s * 1.1, y - s * 0.45, x, y + s * 0.35)
    cx.close_path()

def rgba(cx, c, a=1.0): cx.set_source_rgba(c[0], c[1], c[2], a)

def vec(a, L, d): return (d * L * math.sin(a), L * math.cos(a))

def pose(hip, lean, tF, sF, tB, sB, uF, fF, uB, fB, d, k=1.0):
    T, TH, SN, UA, FA = 150 * k, 110 * k, 110 * k, 90 * k, 85 * k
    hx, hy = hip
    neck = (hx + d * T * math.sin(lean), hy - T * math.cos(lean))
    head = (neck[0] + d * 55 * k * math.sin(lean), neck[1] - 55 * k * math.cos(lean))
    sh = (neck[0], neck[1] + 12 * k)
    J = dict(hip=hip, neck=neck, head=head, sh=sh)
    for tag, th, sn in (("F", tF, sF), ("B", tB, sB)):
        v = vec(th, TH, d); kn = (hx + v[0], hy + v[1])
        v = vec(sn, SN, d); ft = (kn[0] + v[0], kn[1] + v[1])
        J["knee" + tag], J["foot" + tag] = kn, ft
    for tag, ua, fa in (("F", uF, fF), ("B", uB, fB)):
        v = vec(ua, UA, d); el = (sh[0] + v[0], sh[1] + v[1])
        v = vec(fa, FA, d); hd = (el[0] + v[0], el[1] + v[1])
        J["elb" + tag], J["hand" + tag] = el, hd
    return J

def line(cx, pts, w, c, a=1.0):
    cx.set_line_width(w); cx.set_line_cap(cairo.LINE_CAP_ROUND); cx.set_line_join(cairo.LINE_JOIN_ROUND)
    cx.move_to(*pts[0])
    for p in pts[1:]: cx.line_to(*p)
    rgba(cx, c, a); cx.stroke()

SKIN = (0.95, 0.72, 0.55)
def dim(c, f=0.72): return tuple(x * f for x in c)

def draw_boy(cx, J, d=1):
    shirt, pants, shoe, hair = (0.30, 0.58, 1.0), (0.30, 0.36, 0.72), (0.95, 0.95, 0.95), (0.42, 0.24, 0.12)
    line(cx, [J["sh"], J["elbB"], J["handB"]], 28, dim(shirt))
    line(cx, [J["hip"], J["kneeB"], J["footB"]], 32, dim(pants))
    line(cx, [J["footB"], (J["footB"][0] + d * 22, J["footB"][1])], 22, dim(shoe))
    line(cx, [J["hip"], J["neck"]], 74, shirt)
    line(cx, [J["hip"], J["kneeF"], J["footF"]], 32, pants)
    line(cx, [J["footF"], (J["footF"][0] + d * 22, J["footF"][1])], 22, shoe)
    hx, hy = J["head"]
    rgba(cx, SKIN); cx.arc(hx, hy, 42, 0, 2 * math.pi); cx.fill()
    rgba(cx, hair); cx.arc(hx - d * 4, hy - 6, 44, math.pi * 1.0, math.pi * 2.0); cx.fill()
    line(cx, [J["sh"], J["elbF"], J["handF"]], 28, shirt)
    rgba(cx, SKIN); cx.arc(*J["handF"], 15, 0, 2 * math.pi); cx.fill()

def draw_girl(cx, J, d=-1, sway=0.0):
    dress, hair, shoe = (1.0, 0.36, 0.55), (0.70, 0.36, 0.16), (1.0, 0.85, 0.3)
    hx, hy = J["head"]
    rgba(cx, hair)                                     # long hair behind
    cx.arc(hx, hy - 4, 47, 0, 2 * math.pi); cx.fill()
    cx.move_to(hx - d * 10, hy); cx.line_to(hx - d * 52 + sway, hy); cx.line_to(hx - d * 46 + sway * 1.6, hy + 150)
    cx.line_to(hx - d * 4, hy + 130); cx.close_path(); cx.fill()
    line(cx, [J["sh"], J["elbB"], J["handB"]], 24, dim(SKIN))
    line(cx, [J["hip"], J["kneeB"], J["footB"]], 24, dim(SKIN))
    line(cx, [J["hip"], J["kneeF"], J["footF"]], 24, SKIN)
    for f in ("footB", "footF"): line(cx, [J[f], (J[f][0] + d * 18, J[f][1])], 20, shoe)
    x, y = J["hip"]                                    # dress
    rgba(cx, dress)
    cx.move_to(J["neck"][0] - 30, J["neck"][1] + 5); cx.line_to(J["neck"][0] + 30, J["neck"][1] + 5)
    cx.line_to(x + 32, y - 20); cx.line_to(x + 82, y + 115); cx.line_to(x - 82, y + 115)
    cx.line_to(x - 32, y - 20); cx.close_path(); cx.fill()
    rgba(cx, SKIN); cx.arc(hx, hy, 40, 0, 2 * math.pi); cx.fill()
    rgba(cx, hair); cx.arc(hx + d * 6, hy - 8, 42, math.pi * 1.05, math.pi * 1.95); cx.fill()   # fringe
    line(cx, [J["sh"], J["elbF"], J["handF"]], 24, SKIN)

PINK_ENV, FRONT_ENV, PAPER, RED = (1.0, 0.80, 0.86), (1.0, 0.90, 0.93), (1.0, 0.96, 0.86), (0.95, 0.12, 0.30)

def envelope(cx, x, y, w, h, flap=1.0, rise=0.0, seal=1.0, alpha=1.0, paper=True):
    x0, x1, top, bot = x - w / 2, x + w / 2, y - h / 2, y + h / 2
    rgba(cx, PINK_ENV, 0.85 * alpha); cx.rectangle(x0, top, w, h); cx.fill()
    if flap < 0:
        rgba(cx, dim(PINK_ENV, 0.85), 0.9 * alpha)
        cx.move_to(x0, top); cx.line_to(x1, top); cx.line_to(x, top + 0.55 * h * flap); cx.close_path(); cx.fill()
    if paper:
        pw, ph = 0.88 * w, 0.9 * h
        rgba(cx, PAPER, 0.3 * alpha); cx.rectangle(x - pw / 2, top + 0.06 * h - rise, pw, ph); cx.fill()
    rgba(cx, FRONT_ENV, alpha)
    cx.move_to(x0, top); cx.line_to(x, y + 0.08 * h); cx.line_to(x1, top); cx.line_to(x1, bot); cx.line_to(x0, bot); cx.close_path(); cx.fill()
    line(cx, [(x0, bot), (x, y + 0.08 * h), (x1, bot)], max(2, w * 0.018), dim(PINK_ENV, 0.7), alpha)
    if flap >= 0:
        rgba(cx, dim(PINK_ENV, 0.9), alpha)
        cx.move_to(x0, top); cx.line_to(x1, top); cx.line_to(x, top + 0.55 * h * flap); cx.close_path(); cx.fill()
    if seal > 0:
        rgba(cx, RED, seal * alpha); heart(cx, x, top + 0.52 * h * max(flap, 0) + 0.06 * h, w * 0.07); cx.fill()

rng = np.random.default_rng(7)
FLOWERS = [(rng.uniform(0, 1080), rng.uniform(1015, 1220), rng.integers(0, 3)) for _ in range(28)]
TUFTS = [(rng.uniform(0, 1080), rng.uniform(14, 34)) for _ in range(70)]
END_HEARTS = [(rng.uniform(40, 1040), rng.uniform(0, 2.2), rng.uniform(22, 70), rng.uniform(0, 6.28),
               rng.choice([0, 1, 2])) for _ in range(26)]
HEART_COLS = [(1.0, 0.25, 0.42), (1.0, 0.55, 0.70), (0.95, 0.15, 0.25)]

# ---------------------------------------------------------------- timeline
T_RUN0, T_RUN1, T_KNEEL1, T_ZOOM0, T_ZOOM1 = 0.5, 4.6, 5.8, 6.7, 8.3
T_FLAP0, T_FLAP1, T_RISE1, T_OUT1 = 8.3, 9.1, 9.9, 10.7
T_TXT0, T_HEARTS = 10.8, 13.4
X0, XK, GIRL_X = -140, 520, 900
LINES = ["WILL YOU", "GO ON A", "DATE", "WITH ME?"]
YES_LINES = ["YAY!", "IT'S A", "DATE!"]
CHOICE_ROW, YES_COL, NO_COL = 56, 16, 29
# Interactive mode: game.py sets GAME (the choice state) and WALL (seconds since start).
# Left as None, everything below plays the fixed 16 s film exactly as before.
GAME, WALL = None, None
DEAR = "you"                    # who the letter is addressed to (game.py sets her name)
def wall_t(t): return t if GAME is None else WALL
def hearts_t(t):
    if GAME is None: return t
    return -1 if GAME.yes_at is None else T_HEARTS + WALL - GAME.yes_at - T_CELEBRATE

def boy_pose(t):
    u = seg(t, T_RUN0, T_RUN1)
    x = lerp(X0, XK, 1 - (1 - u) ** 1.7)
    phi = 2 * math.pi * (x - X0) / 270
    def run(phi, x):
        s = math.sin(phi)
        bend = lambda p: 0.25 + 0.9 * max(0.0, -math.cos(p))
        return [(x, 785 - 16 * abs(math.cos(phi))), 0.18,
                0.65 * s, 0.65 * s - bend(phi), -0.65 * s, -0.65 * s - bend(phi + math.pi),
                -0.8 * s + 0.3, -0.8 * s + 1.6, 0.8 * s, 0.8 * s + 1.3]
    kneel = [(XK, 890), 0.04, math.pi / 2, 0.0, 0.0, -math.pi / 2, 1.95, 1.72, 0.3, 1.6]
    r = run(phi, x)
    k = ease(seg(t, T_RUN1 - 0.25, T_KNEEL1))
    p = [((lerp(r[0][0], kneel[0][0], k), lerp(r[0][1], kneel[0][1], k)))] + [lerp(a, b, k) for a, b in zip(r[1:], kneel[1:])]
    return pose(*p, d=1)

def girl_pose(t):
    k = ease(seg(t, 5.1, 5.9))
    bob = 3 * math.sin(t * 2.2)
    return pose((GIRL_X, 791 + bob), -0.02, 0.0, 0.0, 0.05, 0.05,
                lerp(0.12, 0.55, k), lerp(0.08, 2.75, k), lerp(-0.1, 0.5, k), lerp(0.0, 2.6, k), d=-1, k=0.95)

def letter_pos(J): return (J["handF"][0] + 30, J["handF"][1] - 18)

ENV_W, ENV_H = 92, 60
ZOOM_END = 760 / ENV_W
CENTER = (540, 600)
J_END = boy_pose(T_KNEEL1 + 1)
L_END = letter_pos(J_END)

def draw_scene(t):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W // SUB, SH // SUB)
    cx = cairo.Context(surf); cx.scale(1 / SUB, 1 / SUB)
    z = ease(seg(t, T_ZOOM0, T_ZOOM1))
    s = math.exp(lerp(0, math.log(ZOOM_END), z))
    px, py = lerp(L_END[0], CENTER[0], z), lerp(L_END[1], CENTER[1], z)
    world_a = 1 - ease(seg(z, 0.45, 0.9))
    cx.save(); cx.translate(px, py); cx.scale(s, s); cx.translate(-L_END[0], -L_END[1])
    if world_a > 0:
        cx.push_group()
        g = cairo.RadialGradient(230, 230, 60, 230, 230, 230)
        g.add_color_stop_rgba(0, 1, 0.95, 0.8, 0.35); g.add_color_stop_rgba(1, 1, 0.95, 0.8, 0)
        cx.set_source(g); cx.paint()
        cx.set_source_rgba(1, 0.96, 0.82, 1); cx.arc(230, 230, 72, 0, 2 * math.pi); cx.fill()
        cx.set_source_rgba(0.85, 0.8, 0.65, 1); cx.arc(205, 215, 14, 0, 6.3); cx.fill(); cx.arc(255, 255, 10, 0, 6.3); cx.fill()
        gr = cairo.LinearGradient(0, 995, 0, 1240)
        gr.add_color_stop_rgba(0, 0.25, 0.75, 0.3, 0.85); gr.add_color_stop_rgba(1, 0.15, 0.45, 0.2, 0.35)
        cx.set_source(gr); cx.rectangle(-2000, 1000, 5000, 600); cx.fill()
        for x, hgt in TUFTS:
            line(cx, [(x - 8, 1002), (x, 1002 - hgt), (x + 8, 1002)], 5, (0.35, 0.9, 0.4), 0.9)
        for x, y, c in FLOWERS:
            rgba(cx, [(1, 0.5, 0.7), (1, 0.9, 0.35), (0.7, 0.7, 1)][c]); cx.arc(x, y, 9, 0, 6.3); cx.fill()
        draw_girl(cx, girl_pose(t), sway=6 * math.sin(t * 1.7))
        J = boy_pose(t) if t >= 0.0 else None
        draw_boy(cx, J)
        # little hearts above the girl when he kneels
        for i in range(3):
            hp = seg(t, 5.7 + i * 0.25, 7.2 + i * 0.25)
            if 0 < hp < 1:
                rgba(cx, HEART_COLS[i], math.sin(hp * math.pi))
                heart(cx, GIRL_X - 40 + i * 40 + 12 * math.sin(hp * 7 + i), 520 - hp * 160, 16 + 4 * i); cx.fill()
        cx.pop_group_to_source(); cx.paint_with_alpha(world_a)
    J = boy_pose(t)
    lx, ly = letter_pos(J) if t < T_KNEEL1 + 0.5 else L_END
    if t < T_RISE1:
        flap = 1 - 2 * ease(seg(t, T_FLAP0, T_FLAP1))
        rise = ENV_H * 0.75 * ease(seg(t, T_FLAP1, T_RISE1))
        envelope(cx, lx, ly, ENV_W, ENV_H, flap=flap, rise=rise, seal=1 - seg(t, T_FLAP0, T_FLAP0 + 0.4))
    cx.restore()
    if t >= T_RISE1:                             # screen space: paper leaves the envelope
        ylap = yes_elapsed()
        cx.save(); cx.translate(0, -1450 * ease(seg(ylap, 2.2, 3.0)) if ylap is not None else 0)   # letter flies up after "yes"
        k = ease(seg(t, T_RISE1, T_OUT1))
        ew, eh = ENV_W * ZOOM_END, ENV_H * ZOOM_END
        ex, ey = CENTER[0], CENTER[1] + 1000 * k
        envelope(cx, ex, ey, ew, eh, flap=-1, seal=0, alpha=1 - k, paper=False)
        pw0, ph0 = 0.88 * ew, 0.9 * eh
        top0 = CENTER[1] - eh / 2 + 0.06 * eh - ENV_H * 0.75 * ZOOM_END
        x0 = lerp(CENTER[0] - pw0 / 2, 80, k); x1 = lerp(CENTER[0] + pw0 / 2, 1000, k)
        y0 = lerp(top0, 70, k); y1 = lerp(top0 + ph0, 1190, k)
        rgba(cx, PAPER, 0.24); cx.rectangle(x0, y0, x1 - x0, y1 - y0); cx.fill()
        line(cx, [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], 10, (1, 0.75, 0.8), 0.9)
        if t < T_OUT1:   # envelope pocket still in front of the paper while it rises
            pass
        # message
        cx.select_font_face("DejaVu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
        cx.set_font_size(158)
        total = sum(len(l) for l in LINES)
        lines, shown = LINES, (t - T_TXT0) * 9.0
        if GAME is not None and GAME.yes_at is not None:
            lines, shown = YES_LINES, (WALL - GAME.yes_at) * 9.0
        n = 0
        for i, txt in enumerate(lines):
            ext = cx.text_extents(txt)
            xs = 540 - (ext[4] + 8 * (len(txt) - 1)) / 2; yb = (300 + i * 258) / 1.55
            for ch in txt:
                a = clamp(shown - n); n += 1
                e = cx.text_extents(ch)
                if a > 0 and ch != " ":
                    rgba(cx, (1.0, 0.25, 0.42), a); cx.save(); cx.scale(1, 1.55)
                    cx.move_to(xs, yb + (1 - a) * 20); cx.show_text(ch); cx.restore()
                xs += e[4] + 8
        hp = seg(t, T_TXT0 + total / 9.0, T_TXT0 + total / 9.0 + 0.5)
        if hp > 0:
            wt = wall_t(t)
            beat = 1 + 0.08 * math.sin(max(0, wt - 12.5) * 7) * (wt > 12.5)
            rgba(cx, RED, hp); heart(cx, 905, 1100, 34 * ease(hp) * beat); cx.fill()
        cx.restore()
        if ylap is not None and ylap > 2.3:
            draw_calendar(cx, ylap); draw_clock(cx, ylap); draw_celebration(cx, ylap)
    ht = hearts_t(t)
    if ht > T_HEARTS:                              # hearts rising at the end
        for x, delay, sz, ph, c in END_HEARTS:
            u = (ht - T_HEARTS - delay) / 3.2
            if GAME is not None: u = ((ht - T_HEARTS - delay) % 5.4) / 3.2 if ht - T_HEARTS > delay else -1
            if 0 < u < 1:
                y = 1300 - u * 1450
                rgba(cx, HEART_COLS[c], 0.95); heart(cx, x + 30 * math.sin(u * 6 + ph), y, sz); cx.fill()
    surf.flush()
    a = np.frombuffer(surf.get_data(), np.uint8).reshape(SH // SUB, surf.get_stride() // 4, 4)[:, :W // SUB]
    small = cv2.resize(a, (COLS, ROWS), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    alpha = small[..., 3]
    rgb = small[..., [2, 1, 0]] / np.maximum(alpha[..., None], 1e-3)
    return np.clip(rgb, 0, 1), alpha

# ---------------------------------------------------------------- after "yes": calendar, clock, party
# Timeline, in seconds after "yes" is chosen:
#   0.0  letter retypes "YAY! IT'S A DATE!"      2.2  letter flies up
#   2.5  calendar drops in and bounces           3.3  dates pop in
#   4.6  the date gets circled, "5:00pm" written 5.8  clock pops in, hands spin to 5:00
#   7.0  ding! the celebration starts and keeps going
T_DROP0, T_DROP1, T_MARK0, T_MARK1, T_CLOCK0, T_SPIN0, T_CELEBRATE = 2.5, 3.5, 4.6, 5.4, 5.8, 6.1, 7.0
DATE = None                     # datetime.date for the date; None = this coming Saturday
HOUR, MINUTE = 17, 0            # 5:00 PM
CAL_X0, CAL_X1, CAL_Y0, CELL_H = 60, 1020, 60, 90
CELL_W = (CAL_X1 - CAL_X0) / 7
GRID_Y = CAL_Y0 + 240
CLOCK_C, CLOCK_R = (270, 1035), 150
DAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]
CONF_COLS = [(1, .3, .45), (1, .85, .3), (.4, .8, 1), (.5, 1, .6), (1, .6, .85), (1, 1, 1), (.75, .5, 1)]

BLOCK_FONT = {   # 5x7 pixel letters: every letter of every month name, plus digits
 " ": "000 000 000 000 000 000 000",
 "A": "01110 10001 10001 11111 10001 10001 10001", "B": "11110 10001 10001 11110 10001 10001 11110",
 "C": "01111 10000 10000 10000 10000 10000 01111", "D": "11110 10001 10001 10001 10001 10001 11110",
 "E": "11111 10000 10000 11110 10000 10000 11111", "F": "11111 10000 10000 11110 10000 10000 10000",
 "G": "01111 10000 10000 10111 10001 10001 01111", "H": "10001 10001 10001 11111 10001 10001 10001",
 "I": "11111 00100 00100 00100 00100 00100 11111", "J": "00111 00010 00010 00010 00010 10010 01100",
 "L": "10000 10000 10000 10000 10000 10000 11111", "M": "10001 11011 10101 10101 10001 10001 10001",
 "N": "10001 11001 10101 10011 10001 10001 10001", "O": "01110 10001 10001 10001 10001 10001 01110",
 "P": "11110 10001 10001 11110 10000 10000 10000", "R": "11110 10001 10001 11110 10100 10010 10001",
 "S": "01111 10000 10000 01110 00001 00001 11110", "T": "11111 00100 00100 00100 00100 00100 00100",
 "U": "10001 10001 10001 10001 10001 10001 01110", "V": "10001 10001 10001 10001 10001 01010 00100",
 "Y": "10001 10001 01010 00100 00100 00100 00100",
 "K": "10001 10010 10100 11000 10100 10010 10001", "Q": "01110 10001 10001 10001 10101 10010 01101",
 "W": "10001 10001 10001 10101 10101 10101 01010", "X": "10001 10001 01010 00100 01010 10001 10001",
 "Z": "11111 00001 00010 00100 01000 10000 11111", "!": "00100 00100 00100 00100 00100 00000 00100",
 "0": "01110 10001 10011 10101 11001 10001 01110", "1": "00100 01100 00100 00100 00100 00100 01110",
 "2": "01110 10001 00001 00010 00100 01000 11111", "3": "11110 00001 00001 01110 00001 00001 11110",
 "4": "00010 00110 01010 10010 11111 00010 00010", "5": "11111 10000 11110 00001 00001 10001 01110",
 "6": "00110 01000 10000 11110 10001 10001 01110", "7": "11111 00001 00010 00100 01000 01000 01000",
 "8": "01110 10001 10001 01110 10001 10001 01110", "9": "01110 10001 10001 01111 00001 00010 01100"}

def next_saturday(today=None):
    today = today or datetime.date.today()
    return today + datetime.timedelta((5 - today.weekday()) % 7)          # Mon=0 ... Sat=5

def the_date(): return DATE or next_saturday()
def time_text(): return f"{(HOUR - 1) % 12 + 1}:{MINUTE:02d} {'PM' if HOUR >= 12 else 'AM'}"
def yes_elapsed(): return None if GAME is None or GAME.yes_at is None else WALL - GAME.yes_at

def bounce(x):                       # the classic ease-out-bounce curve
    n, d = 7.5625, 2.75
    if x < 1 / d: return n * x * x
    if x < 2 / d: x -= 1.5 / d; return n * x * x + 0.75
    if x < 2.5 / d: x -= 2.25 / d; return n * x * x + 0.9375
    x -= 2.625 / d; return n * x * x + 0.984375

def cal_weeks():
    d = the_date()
    return d, calendar.Calendar(firstweekday=6).monthdayscalendar(d.year, d.month)   # weeks start Sunday

def cal_offset(y): return -1200 * (1 - bounce(seg(y, T_DROP0, T_DROP1)))

def target_cell():
    d, weeks = cal_weeks()
    for w, week in enumerate(weeks):
        if d.day in week: return w, week.index(d.day)

def draw_calendar(cx, y):
    d, weeks = cal_weeks()
    off = cal_offset(y)
    if off < -1150: return
    cx.save(); cx.translate(0, off)
    y1 = GRID_Y + len(weeks) * CELL_H + 15
    rgba(cx, PAPER, 0.2); cx.rectangle(CAL_X0, CAL_Y0, CAL_X1 - CAL_X0, y1 - CAL_Y0); cx.fill()
    rgba(cx, (0.95, 0.2, 0.32), 0.3); cx.rectangle(CAL_X0, CAL_Y0, CAL_X1 - CAL_X0, 165); cx.fill()
    line(cx, [(CAL_X0, CAL_Y0), (CAL_X1, CAL_Y0), (CAL_X1, y1), (CAL_X0, y1), (CAL_X0, CAL_Y0)], 8, (1, .75, .8), .9)
    for w in range(1, len(weeks)):
        line(cx, [(CAL_X0 + 10, GRID_Y + w * CELL_H - 8), (CAL_X1 - 10, GRID_Y + w * CELL_H - 8)], 3, (1, .7, .8), .45)
    for x in np.linspace(170, 910, 6):                                   # binder rings
        line(cx, [(x, CAL_Y0 - 30), (x, CAL_Y0 + 25)], 18, (0.78, 0.78, 0.86))
    w, i = target_cell()
    tx, ty = CAL_X0 + (i + 0.5) * CELL_W, GRID_Y + (w + 0.5) * CELL_H - 8
    hl = ease(seg(y, T_MARK0, T_MARK0 + 0.3))
    if hl > 0:
        rgba(cx, (1, .45, .6), 0.45 * hl); cx.rectangle(tx - CELL_W / 2 + 6, ty - CELL_H / 2 + 4, CELL_W - 12, CELL_H - 8); cx.fill()
    p = ease(seg(y, T_MARK0, T_MARK1))
    if p > 0:                                                             # hand-drawn marker circle
        cx.save(); cx.translate(tx, ty); cx.scale(CELL_W * 0.6, CELL_H * 0.66)
        a0 = -2.4; cx.arc(0, 0, 1, a0, a0 + 2.2 * math.pi * p); cx.restore()
        cx.set_line_width(13); cx.set_line_cap(cairo.LINE_CAP_ROUND); rgba(cx, (1, .15, .3)); cx.stroke()
    cx.restore()

def draw_clock(cx, y):
    if y < T_CLOCK0: return
    k = bounce(seg(y, T_CLOCK0, T_CLOCK0 + 0.6))
    (x, yc), r = CLOCK_C, CLOCK_R * k
    rgba(cx, PAPER, 0.1); cx.arc(x, yc, r, 0, 2 * math.pi); cx.fill()
    cx.set_line_width(12); rgba(cx, (1, .3, .45)); cx.arc(x, yc, r, 0, 2 * math.pi); cx.stroke()
    for h in range(12):
        a = h / 12 * 2 * math.pi
        wdt = 11 if h % 3 == 0 else 6
        line(cx, [(x + 0.78 * r * math.sin(a), yc - 0.78 * r * math.cos(a)), (x + 0.92 * r * math.sin(a), yc - 0.92 * r * math.cos(a))], wdt, (1, .9, .9))
    mins = ((HOUR % 12) * 60 + MINUTE) * ease(seg(y, T_SPIN0, T_CELEBRATE))   # hands sweep from 12:00
    am, ah = mins / 60 * 2 * math.pi, mins / 720 * 2 * math.pi
    line(cx, [(x, yc), (x + 0.78 * r * math.sin(am), yc - 0.78 * r * math.cos(am))], 16, (1, 1, 1))
    line(cx, [(x, yc), (x + 0.52 * r * math.sin(ah), yc - 0.52 * r * math.cos(ah))], 24, (1, .85, .3))
    rgba(cx, (1, .85, .3)); cx.arc(x, yc, 14 * k, 0, 2 * math.pi); cx.fill()
    q = seg(y, T_CELEBRATE, T_CELEBRATE + 0.8)
    if 0 < q < 1:                                                         # "ding" ring
        cx.set_line_width(8); rgba(cx, (1, .85, .3), 1 - q); cx.arc(x, yc, r * (1 + 0.6 * q), 0, 2 * math.pi); cx.stroke()
    n = int((y - T_CELEBRATE) * 12)                                       # big time, typed
    if n > 0:
        cx.select_font_face("DejaVu Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); cx.set_font_size(92)
        rgba(cx, (1, .3, .45)); cx.save(); cx.scale(1, 1.5); cx.move_to(480, 1100 / 1.5); cx.show_text(time_text()[:n]); cx.restore()

crng = np.random.default_rng(5)
CONFETTI = [(crng.uniform(0, 1080), crng.uniform(-1500, -40), crng.uniform(220, 420), crng.uniform(20, 60),
             crng.uniform(0, 6.28), crng.uniform(-6, 6), int(crng.integers(0, len(CONF_COLS)))) for _ in range(150)]
FW_PERIOD, FW_OFFSETS = 2.4, (0.0, 0.8, 1.6)

def burst_times(a, b):
    """Celebration-relative times of firework bursts in (a, b] -- game.py uses this to time the pops."""
    out = []
    for c in range(max(0, int(a // FW_PERIOD) - 1), int(b // FW_PERIOD) + 1):
        out += [c * FW_PERIOD + o for o in FW_OFFSETS if a < c * FW_PERIOD + o <= b]
    return out

def draw_celebration(cx, y):
    tc = y - T_CELEBRATE
    if tc < 0: return
    for x0, y0, v, sw, ph, rs, ci in CONFETTI:                          # falling confetti, looping
        yy = y0 + v * tc
        if yy > 1300: yy = (yy + 1500) % 2800 - 1500
        if yy < -40: continue
        xx = x0 + sw * math.sin(tc * 2 + ph); a = ph + rs * tc
        ca, sa = math.cos(a), math.sin(a)
        pts = [(xx + ca * dx - sa * dy, yy + sa * dx + ca * dy) for dx, dy in ((-13, -7), (13, -7), (13, 7), (-13, 7))]
        rgba(cx, CONF_COLS[ci]); cx.move_to(*pts[0]); [cx.line_to(*p) for p in pts[1:]]; cx.close_path(); cx.fill()
    for c in range(max(0, int(tc // FW_PERIOD) - 1), int(tc // FW_PERIOD) + 1):   # fireworks
        for j, o in enumerate(FW_OFFSETS):
            age = tc - (c * FW_PERIOD + o)
            if not 0 <= age < 1.3: continue
            r = np.random.default_rng(1000 + c * 3 + j)
            bx, by = r.uniform(140, 940), r.uniform(130, 480)
            col = CONF_COLS[int(r.integers(0, len(CONF_COLS)))]
            if age < 0.25: rgba(cx, (1, 1, .9), 1 - age * 4); cx.arc(bx, by, 45, 0, 2 * math.pi); cx.fill()
            fade = 1 - age / 1.3
            for i in range(28):
                ang = 2 * math.pi * i / 28 + r.uniform(-0.1, 0.1); sp = r.uniform(300, 430)
                pos = lambda a_: (bx + math.cos(ang) * sp * a_ * (1 - 0.3 * a_), by + math.sin(ang) * sp * a_ * (1 - 0.3 * a_) + 200 * a_ * a_)
                line(cx, [pos(max(0, age - 0.1)), pos(age)], 8, col, fade)

def after_yes_overlays(idx, col, y):
    """Crisp text drawn straight onto the character grid: weekdays, dates, labels."""
    d, weeks = cal_weeks()
    off = cal_offset(y)
    today = datetime.date.today()
    tw, ti = target_cell()
    def put(px, py, text, colour):
        r, c = int(py / CH), int(px / CW)
        if 0 <= r < ROWS: overlay_text(idx, col, r, c, text, colour)
    if y > T_DROP0:
        title = f"{calendar.month_name[d.month].upper()} {d.year}"
        tw = sum(4 if ch == " " else 6 for ch in title) - 1
        c0, r0 = (COLS - tw) // 2, int(round((CAL_Y0 + 42 + off) / CH))
        for ch in title:                                        # month title in solid 5x7 blocks
            for fr, bits in enumerate(BLOCK_FONT.get(ch, BLOCK_FONT[" "]).split()):
                for fc, bit in enumerate(bits):
                    rr, cc = r0 + fr, c0 + fc
                    if bit == "1" and 0 <= rr < ROWS and 0 <= cc < COLS:
                        idx[rr, cc] = ord("#@&$%W"[(rr * 7 + cc * 3) % 6]); col[rr, cc] = (255, 245, 235)
            c0 += 4 if ch == " " else 6
        for i, name in enumerate(DAY_NAMES):
            put(CAL_X0 + (i + 0.5) * CELL_W - 18, CAL_Y0 + 185 + off, name, (255, 215, 225))
        for w, week in enumerate(weeks):
            for i, day in enumerate(week):
                if not day or y < 3.0 + 0.015 * day: continue
                past = datetime.date(d.year, d.month, day) < today
                colour = (255, 255, 255) if (w, i) == (tw, ti) and y > T_MARK0 else \
                         (105, 100, 120) if past else (255, 165, 190) if i in (0, 6) else (235, 225, 215)
                put(CAL_X0 + i * CELL_W + 18, GRID_Y + w * CELL_H + 6 + off, f"{day:>2}", colour)
        n = int((y - T_MARK1) * 14)
        if n > 0:
            put(CAL_X0 + ti * CELL_W + 18, GRID_Y + tw * CELL_H + 46 + off, time_text().lower().replace(" ", "")[:n], (255, 80, 115))
    if y > T_CELEBRATE:
        k = (y - T_CELEBRATE) * 20
        lines = [(915, d.strftime("%A").upper(), (255, 215, 120)),
                 (955, f"{d.day} {calendar.month_name[d.month].upper()}", (255, 215, 120)),
                 (1150, "it's a date  <3", (255, 120, 160))]
        for yy, text, colour in lines:
            put(485, yy, text[:max(0, int(k))], colour); k -= len(text) + 3
    if GAME is not None and GAME.caption and WALL > GAME.cap_at:
        cap = GAME.caption[:int((WALL - GAME.cap_at) * 30)]
        overlay_text(idx, col, ROWS - 1, (COLS - len(GAME.caption)) // 2, cap, (255, 200, 120))

def stride_phase(t):
    """How far through his running stride the boy is (radians); a footstep every pi."""
    u = seg(t, T_RUN0, T_RUN1)
    x = lerp(X0, XK, 1 - (1 - u) ** 1.7)
    return 2 * math.pi * (x - X0) / 270

# ---------------------------------------------------------------- stars + noise
cell_rng = np.random.default_rng(3)
THRESH = cell_rng.random((ROWS, COLS))
SHIM = cell_rng.random((ROWS, COLS)) * 6.28
STARS = [(int(r), int(c), cell_rng.choice([".", "+", "*", "'", "."]), cell_rng.random() * 6.28, 1 + 2 * cell_rng.random())
         for r, c in zip(cell_rng.integers(0, 49, 230), cell_rng.integers(0, COLS, 230))]

def overlay_text(idx, col, row, c0, text, color):
    for i, ch in enumerate(text):
        if 0 <= c0 + i < COLS: idx[row, c0 + i] = ord(ch); col[row, c0 + i] = color

def draw_choices(idx, col, wt):
    blink = int(wt * 2.5) % 2 == 0
    for i, (r, c, label) in enumerate(GAME.options()):
        chosen = GAME.yes_at is not None and i == GAME.chosen
        sel = GAME.yes_at is None and i == GAME.sel
        txt = (">" if sel and blink else " ") + ("[x] " if chosen else "[ ] ") + label
        overlay_text(idx, col, r, c - 1, txt, (255, 150, 185) if (sel or chosen) else (200, 60, 100))
    if GAME.caption:
        n = int((wt - GAME.cap_at) * 30)
        cap = GAME.caption[:max(0, n)]
        overlay_text(idx, col, CHOICE_ROW + 2, (COLS - len(GAME.caption)) // 2, cap, (255, 200, 120))

def ascii_frame(t):
    rgb, alpha = draw_scene(t)
    wt = wall_t(t)
    lum = rgb @ np.array([0.3, 0.55, 0.15])
    d = np.power(alpha, 1.25) * (0.72 + 0.28 * lum)
    d = np.clip(d + 0.05 * np.sin(SHIM + wt * 5) * (d > 0.06), 0, 1)
    idx = RAMP[np.clip(np.searchsorted(RD, d), 0, len(RAMP) - 1)]
    idx = np.where(d < 0.05, 32, idx)
    col = (np.power(rgb, 0.85) * 255 * (0.3 + 0.7 * np.clip(alpha * 1.15, 0, 1))[..., None]).astype(np.float32)
    stars_on = 1 - ease(seg(t, T_ZOOM1 + 1.0, T_OUT1)) * 0.6
    for r, c, ch, ph, sp in STARS:
        if idx[r, c] == 32:
            b = (0.45 + 0.55 * (0.5 + 0.5 * math.sin(wt * sp + ph))) * stars_on
            idx[r, c] = ord(ch); col[r, c] = (200 * b, 205 * b, 255 * b)
    # assemble from noise at the start
    p = ease(seg(t, 0, 1.3)) * 1.15
    if p < 1.15:
        hidden = THRESH > p
        edge = (THRESH > p - 0.12) & ~hidden & (idx != 32)
        idx = np.where(hidden, 32, idx)
        col[edge] = (140, 255, 170)
    if t > T_TXT0 - 0.2:
        k = seg(t, T_TXT0 - 0.2, T_TXT0 + 0.5)
        ylap = yes_elapsed()
        if k > 0 and (ylap is None or ylap < 2.2):
            dear = f"dear {DEAR},"
            txt = dear[: int(k * len(dear) + 0.999)]
            overlay_text(idx, col, 6, 11, txt, (230, 80, 120))
        total = sum(len(l) for l in LINES)
        kk = seg(t, T_TXT0 + total / 9.0 + 0.1, T_TXT0 + total / 9.0 + 0.9)
        if GAME is not None and kk >= 1:
            if ylap is None or ylap < 2.2: draw_choices(idx, col, wt)
            else: after_yes_overlays(idx, col, ylap)
        elif kk > 0:
            s = "[ ] yes      [ ] no"
            overlay_text(idx, col, CHOICE_ROW, YES_COL, s[: int(kk * len(s) + 0.999)], (220, 60, 100))
            if int(t * 2.5) % 2 == 0 and kk >= 1: overlay_text(idx, col, CHOICE_ROW, YES_COL + 1, "_", (255, 120, 150))
    m = ATLAS[idx]                                            # (R,C,CH,CW)
    out = (m[..., None].astype(np.float32) / 255) * col[:, :, None, None, :]
    out = out.transpose(0, 2, 1, 3, 4).reshape(SH, W, 3)
    return np.clip(out + BG, 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- code panel
CODE = open(__file__.replace("render.py", "shown_code.py")).read().splitlines()
LH, FS = 30, 20
KW = {"def", "for", "in", "if", "else", "return", "import", "while", "and", "not", "lambda", "with", "as", "from"}
def code_image():
    h = LH * (len(CODE) + 4)
    s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, h)
    cx = cairo.Context(s); cx.set_source_rgb(BG[2] / 255, BG[1] / 255, BG[0] / 255); cx.paint()
    cx.select_font_face("DejaVu Sans Mono"); cx.set_font_size(FS)
    import re
    for i, ln in enumerate(CODE):
        x, y = 28, LH * (i + 1)
        if ln.strip().startswith("#"):
            cx.set_source_rgb(0.42, 0.45, 0.5); cx.move_to(x, y); cx.show_text(ln); continue
        for tok in re.findall(r"\s+|\"[^\"]*\"|'[^']*'|[A-Za-z_]\w*|\d+\.?\d*|.", ln):
            if tok in KW: c = (0.78, 0.5, 0.95)
            elif tok[0] in "\"'": c = (0.6, 0.85, 0.5)
            elif tok[0].isdigit(): c = (1.0, 0.65, 0.4)
            elif tok.isupper() and len(tok) > 1: c = (0.45, 0.8, 1.0)
            elif tok[0].isalpha() or tok[0] == "_": c = (0.85, 0.86, 0.9)
            else: c = (0.6, 0.63, 0.7)
            cx.set_source_rgb(*c); cx.move_to(x, y); cx.show_text(tok); x += cx.text_extents(tok)[4] if tok.strip() else 12 * len(tok)
    s.flush()
    return np.frombuffer(s.get_data(), np.uint8).reshape(h, s.get_stride() // 4, 4)[:, :W, :3].copy()  # BGR
CODE_IMG = code_image()
PANEL_Y, VIEW_Y = SH, SH + 96
VIEW_H = H - VIEW_Y - 20

def header(t, frame):
    s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, VIEW_Y - PANEL_Y)
    cx = cairo.Context(s); cx.set_source_rgb(BG[2] / 255, BG[1] / 255, BG[0] / 255); cx.paint()
    cx.select_font_face("DejaVu Sans Mono"); cx.set_font_size(17)
    cx.set_source_rgb(0.45, 0.47, 0.55); cx.move_to(28, 26)
    ht = hearts_t(t)
    hearts = 0 if ht < T_HEARTS else min(99, int((ht - T_HEARTS) * 9))
    cx.show_text(f"date.ascii    frame {frame:04d}    cells {COLS * ROWS:,}    <3 x{hearts:02d}")
    cx.set_source_rgb(0.25, 0.27, 0.33); cx.rectangle(0, 46, W, 2); cx.fill()
    cx.select_font_face("DejaVu Sans Mono", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD); cx.set_font_size(20)
    cx.set_source_rgb(0.92, 0.92, 0.95); cx.move_to(28, 80); cx.show_text("date_proposal.py")
    cx.set_source_rgb(0.35, 0.95, 0.5); status = "running · 30" if GAME is None else GAME.status
    if GAME is not None and status.endswith("_") and int(WALL * 2) % 2: status = status[:-1]
    cx.move_to(W - 28 - 12 * len(status), 80); cx.show_text(status)
    s.flush()
    return np.frombuffer(s.get_data(), np.uint8).reshape(s.get_height(), s.get_stride() // 4, 4)[:, :W, :3]

def frame_at(t, frame):
    return compose(ascii_frame(t), t, frame, t / DUR)

def compose(scene_rgb, t, frame, code_frac):
    """Full 1080x1920 BGR frame: an ASCII scene on top, status bar and scrolling code below."""
    img = np.empty((H, W, 3), np.uint8); img[:] = BG[::-1][::-1]
    img[:SH] = scene_rgb[..., ::-1]                        # RGB -> BGR
    img[PANEL_Y:VIEW_Y] = header(t, frame)
    maxoff = CODE_IMG.shape[0] - VIEW_H
    off = int(maxoff * clamp(code_frac))
    view = CODE_IMG[off:off + VIEW_H].copy()
    hl = int(VIEW_H * 0.55) // LH * LH - off % LH + 8
    if 0 <= hl < VIEW_H - LH:
        cv2.addWeighted(view[hl:hl + LH], 1.0, np.full_like(view[hl:hl + LH], (60, 40, 30)), 0.6, 0, view[hl:hl + LH])
    img[VIEW_Y:VIEW_Y + VIEW_H] = view
    # fade the top of the code panel into the header
    return img

if __name__ == "__main__":
    if sys.argv[1] == "stills":
        for tt in map(float, sys.argv[2:]):
            cv2.imwrite(f"still_{tt:05.2f}.jpg", frame_at(tt, int(tt * FPS)), [cv2.IMWRITE_JPEG_QUALITY, 88])
    else:
        out = sys.argv[2]
        n = int(DUR * FPS)
        p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}",
                              "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "18", "-preset", "veryfast",
                              "-pix_fmt", "yuv420p", out], stdin=subprocess.PIPE)
        for f in range(n):
            p.stdin.write(frame_at(f / FPS, f).tobytes())
        p.stdin.close(); sys.exit(p.wait())
