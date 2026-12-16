#!/usr/bin/env python3
"""
game.py -- the ASCII date proposal, live and interactive.

    python3 game.py                       # the date is this coming Saturday, 5:00 PM
    python3 game.py --date 2026-12-19     # or pick the day yourself
    python3 game.py --time 19:30          # ...and the time (24-hour)
    python3 game.py --boy Sangram --girl Ankita

The flow
    LOADING  ->  SELECT YOUR CHARACTER  ->  POV (he runs at you)  ->  the film  ->  yes / no
    -> calendar + clock + celebration

Controls
    left / right / tab   move (characters, or yes / no)
    enter / space        choose          mouse: hover + click work everywhere
    S                    skip ahead (loading, POV, or to the question)
    R                    replay from the loading screen
    Q / Esc              quit

How it fits together
    screens.py draws the loading, select and POV screens; render.py draws the film
    and everything after "yes". This file owns time, input and sound: each loop it
    reads events, advances the current phase, fires sound cues whose moment has just
    passed, and shows the frame in a pygame window.
"""
import os, sys, time, random, datetime, argparse, math
import pygame

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render as R
import screens as S
import sounds
from render import clamp

T_WAIT = R.T_TXT0 + sum(len(l) for l in R.LINES) / 9.0 + 1.0   # the film pauses here for an answer

# sound cues on the film's clock (seconds from the start)
FILM_CUES = [(R.T_KNEEL1 - 0.35, "kneel"), (R.T_FLAP0, "open"), (R.T_FLAP1, "slide"), (R.T_TXT0, "question")]
# sound cues after "yes" (seconds after the click)
YES_CUES = [(0.0, "yes"), (R.T_DROP0, "drop"), (R.T_MARK0, "scribble"), (R.T_SPIN0, "ticks"),
            (R.T_CELEBRATE, "ding"), (R.T_CELEBRATE + 0.05, "celebrate")]

NO_CAPTIONS = ["are you sure? :(", "pretty please?", "think about the moon...",
               "the no button seems broken  :)"]

class Choice:
    """Everything render.py needs to know about the question."""
    def __init__(self):
        self.sel = 0                    # 0 = yes, 1 = no
        self.no_pos = (R.CHOICE_ROW, R.NO_COL)
        self.no_label = "no"
        self.tries = 0
        self.caption, self.cap_at = "", 0.0
        self.yes_at = None              # wall time when yes was chosen
        self.chosen = None
        self.status = "running · 30"

    def options(self):
        return [(R.CHOICE_ROW, R.YES_COL, "yes"), (self.no_pos[0], self.no_pos[1], self.no_label)]

    def say(self, text, wall): self.caption, self.cap_at = text, wall

    def dodge(self, wall):
        """'no' jumps somewhere else on the letter. After a few tries it gives up and becomes 'yes'."""
        self.tries += 1
        self.say(NO_CAPTIONS[min(self.tries, len(NO_CAPTIONS)) - 1], wall)
        if self.tries >= len(NO_CAPTIONS):
            self.no_label = "yes"
            self.no_pos = (R.CHOICE_ROW, R.NO_COL)
            return
        while True:   # anywhere on the paper, but not on top of the yes box
            r, c = random.randint(4, R.CHOICE_ROW), random.randint(6, R.COLS - 14)
            if not (abs(r - R.CHOICE_ROW) <= 1 and c < R.YES_COL + 12):
                self.no_pos = (r, c); return

    def move_to(self, i):
        if i == self.sel: return None
        self.sel = i
        return "happy" if (i == 0 or self.no_label == "yes") else "sad"

    def choose(self, i, wall):
        if self.yes_at is not None: return None
        if i == 1 and self.no_label == "no":
            self.dodge(wall); self.sel = 0
            return "dodge"
        self.yes_at, self.chosen = wall, i
        day = R.the_date().strftime("%A").lower()
        self.say(f"see you {day} <3       R replay  .  Q quit", wall + R.T_CELEBRATE + 1.5)
        self.status = "it's a date <3"
        return "yes"

    def hit(self, row, col):
        """Which option (if any) is under a grid cell."""
        for i, (r, c, label) in enumerate(self.options()):
            if abs(row - r) <= 1 and c - 2 <= col <= c + 4 + len(label):
                return i
        return None


class Status:
    """What render.py's status bar reads while we're in the menus."""
    def __init__(self, text): self.status, self.yes_at = text, None


class Game:
    """Four phases: loading -> select -> pov -> film (the film ends in the yes/no question)."""
    def __init__(self):
        self.reset()

    def reset(self):
        self.t0 = time.time()
        self.phase, self.phase_at = "loading", 0.0
        self.select = S.Select()
        self.choice = Choice()
        self.frame = 0
        self.film_start, self.offset = None, 0.0
        self.last_wall, self.last_step = -1.0, 0
        self.load_stage, self.loaded = 0, False
        self.pov_step, self.boy_moved = 0, False

    # clocks
    def gt(self): return time.time() - self.t0                 # since the game opened
    def u(self): return self.gt() - self.phase_at                # since this phase began
    def wall(self): return 0.0 if self.film_start is None else self.gt() - self.film_start + self.offset

    def go(self, phase):
        self.phase, self.phase_at = phase, self.gt()
        if phase == "film": self.film_start, self.offset, self.last_wall, self.last_step = self.gt(), 0.0, -1.0, 0

    def skip(self):
        if self.phase == "loading": self.phase_at = min(self.phase_at, self.gt() - S.LOAD_DONE); self.load_stage = 99
        elif self.phase == "pov": self.go("film")
        elif self.phase == "film":
            target = R.T_TXT0 - 0.3
            if self.wall() < target:
                self.offset += target - self.wall()
                self.last_wall, self.last_step = target, 10 ** 6   # cues we jumped over stay silent

    def waiting(self, wall): return self.phase == "film" and wall >= T_WAIT - 1.0 and self.choice.yes_at is None

    # ------------------------------------------------------------ input
    def handle(self, ev, to_grid):
        """Turn one pygame event into an action; returns the name of a sound to play (or quit/reset)."""
        if ev.type == pygame.KEYDOWN:
            if ev.key in (pygame.K_q, pygame.K_ESCAPE): return "quit"
            if ev.key == pygame.K_r: self.reset(); return "reset"
            if ev.key == pygame.K_s: self.skip(); return None
        confirm = (ev.type == pygame.KEYDOWN and ev.key in (pygame.K_RETURN, pygame.K_SPACE, pygame.K_KP_ENTER)) or \
                  (ev.type == pygame.MOUSEBUTTONDOWN and ev.button == 1)
        if self.phase == "loading":
            if confirm and self.u() >= S.LOAD_DONE: self.go("select"); return "coin"
            return None
        if self.phase == "select": return self.handle_select(ev, to_grid, confirm)
        if self.phase == "film": return self.handle_film(ev, self.wall(), to_grid)
        return None

    def handle_select(self, ev, to_grid, confirm):
        s, gt = self.select, self.gt()
        if s.chosen_at is not None or (s.err_at is not None and gt - s.err_at < S.popup_dur()): return None
        new = None
        if ev.type == pygame.KEYDOWN and ev.key in (pygame.K_LEFT, pygame.K_RIGHT, pygame.K_TAB, pygame.K_UP, pygame.K_DOWN):
            new = 1 - s.sel
        if ev.type in (pygame.MOUSEMOTION, pygame.MOUSEBUTTONDOWN):
            g = to_grid(ev.pos)
            if g is None: return None
            x, y = g[1] * R.CW, g[0] * R.CH
            hit = [i for i, (x0, x1) in S.PANELS.items() if x0 <= x <= x1 and S.PANEL_Y0 <= y <= S.PANEL_Y1]
            if not hit: return None
            if hit[0] != s.sel: new = hit[0]
        if new is not None:
            s.sel = new
            if not confirm: return "blip"
        if confirm:
            if s.sel == 0:                                   # sangram: not available, in a funny way
                if not s.boy_locked:
                    s.err_at, s.boy_locked = gt, True
                else:
                    s.nag, s.nag_at = S.locked_lines()[s.tries % 4], gt; s.tries += 1
                return "buzzer"
            s.chosen_at = gt
            return "coin"
        return None

    def handle_film(self, ev, wall, to_grid):
        c = self.choice
        if not self.waiting(wall): return None
        if ev.type == pygame.KEYDOWN:
            k = ev.key
            if k in (pygame.K_LEFT, pygame.K_UP, pygame.K_RIGHT, pygame.K_DOWN, pygame.K_TAB):
                return c.move_to(1 - c.sel)
            if k in (pygame.K_RETURN, pygame.K_SPACE, pygame.K_KP_ENTER):
                return c.choose(c.sel, wall)
        if ev.type == pygame.MOUSEMOTION:
            g = to_grid(ev.pos)
            if g:
                i = c.hit(*g)
                if i == 1 and c.no_label == "no":      # the classic: "no" runs away from the mouse
                    c.dodge(wall); c.sel = 0; return "sad"
                if i is not None: return c.move_to(i)
        if ev.type == pygame.MOUSEBUTTONDOWN and ev.button == 1:
            g = to_grid(ev.pos)
            if g:
                i = c.hit(*g)
                if i is not None: return c.choose(i, wall)
        return None

    # ------------------------------------------------------------ time-driven events and sounds
    def update(self):
        """Advance anything that happens on its own; returns sounds to play as (name, volume)."""
        out, u, gt = [], self.u(), self.gt()
        if self.phase == "loading":
            st = S.load_stage(u)
            if st > self.load_stage and self.load_stage < 99: out.append(("blip", 0.6))
            self.load_stage = max(self.load_stage, st)
            if u >= S.LOAD_DONE and not self.loaded: self.loaded = True; out.append(("loaded", 1.0))
        elif self.phase == "select":
            s = self.select
            if s.err_at is not None and gt - s.err_at >= S.popup_dur() and not self.boy_moved:
                self.boy_moved = True; s.sel = 1; out.append(("blip", 1.0))   # nudge the cursor to her
            if s.chosen_at is not None and gt - s.chosen_at >= 2.0:
                self.go("pov"); out.append(("whoosh", 1.0))
        elif self.phase == "pov":
            step = int(S.pov_step_phase(u) // math.pi)
            if step > self.pov_step and u < 4.3:              # footsteps get louder as he gets closer
                out.append(("step%d" % (step % 2), clamp(0.15 + 0.85 * (1 - S.pov_z(u) / 33))))
            self.pov_step = max(self.pov_step, step)
            if u >= S.POV_DUR: self.go("film")
        else:
            out += [(n, 1.0) for n in self.film_cues(self.wall())]
        return out

    def film_cues(self, wall):
        a, b, out = self.last_wall, wall, []
        out += [name for t, name in FILM_CUES if a < t <= b]
        if b < R.T_RUN1:                                        # footsteps: one every half stride
            step = int(R.stride_phase(b) // math.pi)
            if step > self.last_step and b > R.T_RUN0:
                out.append("step%d" % (step % 2))
            self.last_step = max(self.last_step, step)
        y = self.choice.yes_at
        if y is not None:
            out += [name for t, name in YES_CUES if t > 0 and a - y < t <= b - y]
            ca, cb = a - y - R.T_CELEBRATE, b - y - R.T_CELEBRATE
            if cb > 0 and R.burst_times(ca, cb): out.append("pop")
        self.last_wall = wall
        return out

    # ------------------------------------------------------------ drawing
    def render(self):
        gt, u = self.gt(), self.u()
        self.frame += 1
        if self.phase != "film":
            status = {"loading": "loading_", "select": "choose your character_", "pov": "running · 30"}[self.phase]
            R.GAME, R.WALL = Status(status), gt
            if self.phase == "loading": scene = S.loading_frame(u, gt)
            elif self.phase == "select": scene = S.select_frame(self.select, u, gt)
            else: scene = S.pov_frame(u, gt)
            return R.compose(scene, 0.0, self.frame, 0.0)
        wall, c = self.wall(), self.choice
        if self.waiting(wall) and c.status.startswith("running"):
            c.status = "waiting for your answer_"
        R.GAME, R.WALL = c, wall
        return R.frame_at(min(wall, T_WAIT), self.frame)        # BGR, 1080 x 1920


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="YYYY-MM-DD (default: this coming Saturday)")
    ap.add_argument("--time", default="17:00", help="HH:MM, 24-hour (default 17:00)")
    ap.add_argument("--boy", default="Sangram"); ap.add_argument("--girl", default="Ankita")
    args = ap.parse_args()
    S.BOY_NAME, S.GIRL_NAME = args.boy.upper(), args.girl.upper()
    R.DEAR = args.girl.lower()
    if args.date: R.DATE = datetime.date.fromisoformat(args.date)
    R.HOUR, R.MINUTE = map(int, args.time.split(":"))

    pygame.mixer.pre_init(44100, -16, 1, 512)
    pygame.init()
    pygame.mixer.set_num_channels(16)
    info = pygame.display.Info()
    wh = min(info.current_h - 100, 1000) if info.current_h > 0 else 900
    ww = int(wh * R.W / R.H)
    screen = pygame.display.set_mode((ww, wh))
    pygame.display.set_caption("date_proposal.py")
    snd = sounds.load()
    def play(name, vol=1.0):
        if snd and name in snd:
            ch = snd[name].play()
            if ch: ch.set_volume(vol)
    def start_music():
        if snd: snd["music"].stop(); snd["music"].set_volume(0.7); snd["music"].play(loops=-1)
    start_music()
    game = Game()

    def to_grid(pos):
        fx, fy = pos[0] * R.W / ww, pos[1] * R.H / wh
        if fy >= R.SH: return None
        return int(fy // R.CH), int(fx // R.CW)

    running = True
    while running:
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT: running = False; break
            out = game.handle(ev, to_grid)
            if out == "quit": running = False
            elif out == "reset": start_music()
            elif out: play(out)
        for name, vol in game.update(): play(name, vol)
        img = game.render()
        surf = pygame.image.frombuffer(img[..., ::-1].tobytes(), (R.W, R.H), "RGB")
        screen.blit(pygame.transform.smoothscale(surf, (ww, wh)), (0, 0))
        pygame.display.flip()
        # no fixed sleep: drawing a frame already takes a few tens of ms, and all timing
        # comes from the clock, so a slow machine drops frames instead of slowing down
    pygame.quit()

if __name__ == "__main__":
    main()
