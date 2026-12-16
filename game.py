#!/usr/bin/env python3
"""
game.py -- the ASCII date proposal, live and interactive.

    python3 game.py                       # the date is this coming Saturday, 5:00 PM
    python3 game.py --date 2026-12-19     # or pick the day yourself
    python3 game.py --time 19:30          # ...and the time (24-hour)

Controls
    left / right / tab   move between  [ ] yes  and  [ ] no
    enter / space        choose
    mouse                hover and click work too ("no" may be hard to catch...)
    S                    skip to the question
    R                    replay from the start
    Q / Esc              quit

How it fits together
    render.py draws every frame (the same code that made the video).
    This file owns time, input and sound: each loop it works out the scene time,
    updates the Choice state, hands both to render.py through render.GAME /
    render.WALL, shows the frame in a pygame window, and fires any sound cues
    whose moment has just passed.
"""
import os, sys, time, random, datetime, argparse
import pygame

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import render as R
import sounds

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


class Game:
    def __init__(self):
        self.reset()

    def reset(self):
        self.start = time.time()
        self.offset = 0.0               # added by "skip"
        self.choice = Choice()
        self.frame = 0
        self.last_wall = -1.0
        self.last_step = 0

    def wall(self): return time.time() - self.start + self.offset

    def skip(self):
        target = R.T_TXT0 - 0.3
        if self.wall() < target:
            self.offset += target - self.wall()
            self.last_wall = target                 # cues we jumped over stay silent
            self.last_step = 10 ** 6

    def waiting(self, wall): return wall >= T_WAIT - 1.0 and self.choice.yes_at is None

    def handle(self, ev, wall, to_grid):
        """Turn one pygame event into an action; returns the name of a sound to play (or quit/reset)."""
        c = self.choice
        if ev.type == pygame.KEYDOWN:
            k = ev.key
            if k in (pygame.K_q, pygame.K_ESCAPE): return "quit"
            if k == pygame.K_r: self.reset(); return "reset"
            if k == pygame.K_s: self.skip(); return None
            if not self.waiting(wall): return None
            if k in (pygame.K_LEFT, pygame.K_UP, pygame.K_RIGHT, pygame.K_DOWN, pygame.K_TAB):
                return c.move_to(1 - c.sel)
            if k in (pygame.K_RETURN, pygame.K_SPACE, pygame.K_KP_ENTER):
                return c.choose(c.sel, wall)
        if not self.waiting(wall): return None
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

    def cues(self, wall):
        """Sounds whose moment fell between the previous frame and this one."""
        a, b, out = self.last_wall, wall, []
        out += [name for t, name in FILM_CUES if a < t <= b]
        if b < R.T_RUN1:                                        # footsteps: one every half stride
            step = int(R.stride_phase(b) // 3.14159)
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

    def render(self, wall):
        c = self.choice
        if self.waiting(wall) and c.status.startswith("running"):
            c.status = "waiting for your answer_"
        R.GAME, R.WALL = c, wall
        img = R.frame_at(min(wall, T_WAIT), self.frame)        # BGR, 1080 x 1920
        self.frame += 1
        return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="YYYY-MM-DD (default: this coming Saturday)")
    ap.add_argument("--time", default="17:00", help="HH:MM, 24-hour (default 17:00)")
    args = ap.parse_args()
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
    def play(name):
        if snd and name in snd: snd[name].play()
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
        wall = game.wall()
        for ev in pygame.event.get():
            if ev.type == pygame.QUIT: running = False; break
            out = game.handle(ev, wall, to_grid)
            if out == "quit": running = False
            elif out == "reset": start_music(); wall = game.wall()
            elif out: play(out)
        for name in game.cues(wall): play(name)
        img = game.render(wall)
        surf = pygame.image.frombuffer(img[..., ::-1].tobytes(), (R.W, R.H), "RGB")
        screen.blit(pygame.transform.smoothscale(surf, (ww, wh)), (0, 0))
        pygame.display.flip()
        # no fixed sleep: drawing a frame already takes a few tens of ms, and all timing
        # comes from the clock, so a slow machine drops frames instead of slowing down
    pygame.quit()

if __name__ == "__main__":
    main()
