"""
Every sound in game.py, synthesised with numpy (nothing recorded, nothing licensed).

    python3 sounds.py      # (re)build all the .wav files next to this script

Ingredients, in case you want to tweak them:
  - filters are done in the frequency domain (rfft -> multiply -> irfft), so no scipy needed
  - the "electric piano" is two-operator FM: a sine whose phase is wobbled by another sine,
    with the wobble fading out -- bright attack, mellow tail, like a Rhodes
  - sleigh bells are clusters of high, slightly detuned sines with very fast decays
  - "lofi" comes from: slow swung tempo, jazzy 7th/9th chords, a low-passed mix,
    a little pitch wow, and vinyl crackle
"""
import os, wave
import numpy as np

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
rng = np.random.default_rng(11)

def m(k): return 440.0 * 2 ** ((k - 69) / 12)
def tt(d): return np.arange(int(SR * d)) / SR

def filt(x, lo=None, hi=None, order=2):
    """Smooth band filter in the frequency domain: lo = high-pass corner, hi = low-pass corner."""
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    g = np.ones_like(f)
    if hi: g /= np.sqrt(1 + (f / hi) ** (2 * order))
    if lo: g /= np.sqrt(1 + (lo / f) ** (2 * order))
    return np.fft.irfft(X * g, len(x))

def noise(d): return rng.standard_normal(int(SR * d))

def add(buf, x, at, gain=1.0):
    i = int(at * SR)
    if i >= len(buf): return
    n = min(len(x), len(buf) - i); buf[i:i + n] += gain * x[:n]

def save(name, buf, peak=0.7):
    buf = np.asarray(buf, np.float64)
    buf = buf / max(np.abs(buf).max(), 1e-9) * peak
    fade = min(len(buf) // 4, int(0.004 * SR))
    if fade: buf[-fade:] *= np.linspace(1, 0, fade)
    with wave.open(os.path.join(HERE, name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((buf * 32767).astype(np.int16).tobytes())

# ------------------------------------------------------------------ instruments
def epiano(f, d=2.6, vel=1.0):
    t = tt(d)
    index = 1.1 * np.exp(-t / 0.35) + 0.15                     # FM brightness fades -> mellow tail
    x = np.sin(2 * np.pi * f * t + index * np.sin(2 * np.pi * f * t))
    env = (1 - np.exp(-t / 0.006)) * np.exp(-t / 1.6)
    return vel * x * env * (1 + 0.12 * np.sin(2 * np.pi * 4.2 * t))   # gentle tremolo

def bell(f, d=2.0, vel=1.0, dec=0.9):
    t = tt(d)
    x = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2.76 * f * t) * np.exp(-t / 0.25) \
        + 0.15 * np.sin(2 * np.pi * 5.4 * f * t) * np.exp(-t / 0.08)
    return vel * x * np.exp(-t / dec) * (1 - np.exp(-t / 0.002))

def kick():
    t = tt(0.4); f = 48 + 75 * np.exp(-t / 0.035)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.22)

def snare():
    t = tt(0.3)
    return filt(noise(0.3), 900, 5000) * np.exp(-t / 0.09) * 0.5 + np.sin(2 * np.pi * 185 * t) * np.exp(-t / 0.06) * 0.5

def hat():
    t = tt(0.08); return filt(noise(0.08), 7000) * np.exp(-t / 0.018)

def sleigh(d=0.18):
    t = tt(d); x = np.zeros_like(t)
    for f in rng.uniform(4200, 9000, 7):
        x += np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / rng.uniform(0.03, 0.08))
    return x / 7 + 0.3 * filt(noise(d), 6000) * np.exp(-t / 0.03)

def brass(f, d, vel=1.0):
    t = tt(d); x = np.zeros_like(t)
    for n in range(1, 9): x += np.sin(2 * np.pi * f * n * t) / n ** 1.3
    env = np.minimum(1, t / 0.04) * np.exp(-t / (d * 0.9))
    return vel * x * env

# ------------------------------------------------------------------ christmas lofi loop
def lofi_loop():
    beat = 60 / 80                               # 80 bpm
    bars = 8; L = bars * 4 * beat                # 24 s, loops seamlessly
    out = np.zeros(int(SR * (L + 3)))
    sw = 0.62                                    # swing: the off-beat eighth lands late
    chords = [  # (bass, voicing)   Cmaj9  Am9  Dm9  G13  Cmaj9  Am9  Dm9  G7
        (36, [64, 67, 71, 74]), (33, [60, 64, 67, 71]), (38, [60, 64, 65, 69]), (31, [59, 64, 65, 69]),
        (36, [64, 67, 71, 74]), (33, [60, 64, 67, 71]), (38, [60, 64, 65, 69]), (31, [59, 62, 65, 69])]
    keys = np.zeros_like(out)
    for b, (bass, notes) in enumerate(chords):
        t0 = b * 4 * beat
        for j, n in enumerate(notes):            # rolled chord on 1, a softer stab on the swung "and" of 2
            add(keys, epiano(m(n), 4.5, 0.55), t0 + j * 0.018)
            add(keys, epiano(m(n), 2.2, 0.25), t0 + (1 + sw) * beat + j * 0.012)
        tb = tt(3.5)
        bs = np.sin(2 * np.pi * m(bass) * tb) * np.exp(-tb / 1.4) * np.minimum(1, tb / 0.01)
        add(out, bs, t0, 0.55); add(out, bs[: int(0.9 * SR)], t0 + (2 + sw) * beat, 0.35)
        for q in range(4):                       # drums
            tq = t0 + q * beat
            if q in (0,): add(out, kick(), tq, 0.75)
            if q == 1: add(out, kick(), tq + sw * beat, 0.45)
            if q in (1, 3): add(out, snare(), tq, 0.28)
            add(out, hat(), tq, 0.10); add(out, hat(), tq + sw * beat, 0.06)
            add(out, sleigh(), tq, 0.10); add(out, sleigh(0.12), tq + sw * beat, 0.05)   # jingle!
    keys = filt(keys, None, 3200)                # warm, low-passed keys
    out += keys
    melody = [  # (bar, beat, midi, dur) -- an original little celesta line
        (0, 0, 88, 1), (0, 1, 91, .5), (0, 1.5, 95, 1), (0, 2.5, 93, 1.5),
        (1, 0, 91, 1), (1, 1, 88, 1), (1, 2, 86, 2),
        (4, 0, 88, 1), (4, 1, 91, .5), (4, 1.5, 96, 1), (4, 2.5, 95, 1.5),
        (5, 0, 93, 1), (5, 1, 91, 1.5), (5, 2.5, 88, 1.5), (6, 2, 89, 1), (7, 0, 86, 2)]
    for b, bt, n, d in melody:
        add(out, bell(m(n - 12), 2.0, 0.22, 0.7), (b * 4 + bt) * beat)
    out[: len(out) - int(SR * L)] += out[int(SR * L):]          # wrap tails -> no seam at the loop point
    out = out[: int(SR * L)]
    t = np.arange(len(out)) / SR                                 # tape wow: tiny slow pitch drift
    warp = t + 0.0018 * np.sin(2 * np.pi * 0.45 * t) / (2 * np.pi * 0.45)
    out = np.interp(warp, t, out)
    crackle = np.zeros_like(out)                                 # vinyl
    for i in rng.integers(0, len(out), int(L * 9)): crackle[i] = rng.uniform(-1, 1)
    out += 0.25 * filt(crackle, 800, 6000) + 0.01 * filt(rng.standard_normal(len(out)), 300, 3000)
    return out

# ------------------------------------------------------------------ effects
def sfx_step(v):
    t = tt(0.16); f = 70 + 12 * v
    return np.sin(2 * np.pi * f * t) * np.exp(-t / 0.04) * 0.7 + filt(noise(0.16), 400, 2200) * np.exp(-t / 0.035) * 0.5

def sfx_kneel():
    t = tt(0.6)
    return np.sin(2 * np.pi * 58 * t) * np.exp(-t / 0.07) + filt(noise(0.6), 800, 3500) * np.exp(-t / 0.18) * 0.35

def sfx_open():
    out = np.zeros(int(SR * 1.0)); t = tt(0.06)
    add(out, np.sin(2 * np.pi * np.cumsum(700 - 8000 * t) / SR) * np.exp(-t / 0.02), 0, 0.6)   # seal pops
    for at in np.sort(rng.uniform(0.05, 0.75, 16)):                                           # paper crinkles
        d = rng.uniform(0.02, 0.06); tc = tt(d)
        add(out, filt(noise(d), 1800, 7000) * np.exp(-tc / (d / 3)), at, rng.uniform(0.3, 0.7))
    return out

def sfx_slide():
    t = tt(0.8); env = np.sin(np.pi * t / 0.8) ** 2
    return filt(noise(0.8), 500, 4000) * env * 0.6

def sfx_question():
    out = np.zeros(int(SR * 3.2))
    for j, n in enumerate([72, 76, 79, 83, 86, 91]): add(out, bell(m(n), 3.0, 0.5, 1.4), j * 0.09)
    t = tt(3.2); pad = sum(np.sin(2 * np.pi * m(n) * t) for n in (60, 64, 67, 71))
    return out + 0.08 * pad * np.minimum(1, t / 0.6) * np.exp(-t / 1.5)

def sfx_happy():
    out = np.zeros(int(SR * 0.7))
    for j, n in enumerate([76, 79, 84, 88]): add(out, bell(m(n), 0.6, 0.6, 0.25), j * 0.055)
    return out

def sfx_sad():
    """A tiny 'wah wah waaah': three falling brassy notes, the last one wobbling."""
    out = np.zeros(int(SR * 1.2))
    for at, n, d in ((0.0, 55, 0.24), (0.24, 54, 0.24), (0.48, 53, 0.65)):
        t = tt(d); f = m(n) * (1 + (0.012 * np.sin(2 * np.pi * 6 * t) * (t > 0.12) if d > 0.5 else 0))
        ph = 2 * np.pi * np.cumsum(f) / SR
        x = sum(np.sin(ph * k) / k ** 1.4 for k in range(1, 8))
        wah = 0.55 + 0.45 * np.sin(np.pi * np.minimum(t / d, 1))
        add(out, x * wah * np.minimum(1, t / 0.03) * np.exp(-t / (d * 1.2)), at, 0.8)
    return filt(out, None, 2500)

def sfx_dodge():
    t = tt(0.3); f = 600 + 1400 * (t / 0.3) ** 1.5
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * t / 0.3) * 0.6

def sfx_yes():
    out = np.zeros(int(SR * 2.4))
    for j, n in enumerate([72, 76, 79, 84, 88, 91, 96]): add(out, bell(m(n), 2.0, 0.5, 1.0), j * 0.07)
    return out

def sfx_drop():
    out = np.zeros(int(SR * 1.3)); t = tt(0.36)
    add(out, filt(noise(0.36), 300, 2500) * (t / 0.36) ** 2, 0, 0.5)          # whoosh in
    for at, g in ((0.36, 1.0), (0.73, 0.45), (0.91, 0.2)):                    # land + bounces
        tb = tt(0.3)
        add(out, np.sin(2 * np.pi * 75 * tb) * np.exp(-tb / 0.06) + filt(noise(0.3), 200, 1500) * np.exp(-tb / 0.03) * 0.4, at, g)
    return out

def sfx_scribble():
    t = tt(0.85)
    strokes = np.abs(np.sin(2 * np.pi * 5.5 * t + 1.5 * np.sin(2 * np.pi * 1.3 * t))) ** 3
    return filt(noise(0.85), 1800, 6000) * strokes * np.minimum(1, (0.85 - t) / 0.1) * 0.6

def sfx_ticks():
    out = np.zeros(int(SR * 1.0)); tc = tt(0.012)
    click = np.sin(2 * np.pi * 3200 * tc) * np.exp(-tc / 0.002)
    u = np.linspace(0, 1, 15)
    for at in 0.9 * (u - 0.5 * np.sin(2 * np.pi * u) / (2 * np.pi)):   # speed up, then slow down
        add(out, click, at, 0.6)
    return out

def sfx_ding():
    return bell(m(91), 2.2, 1.0, 1.1) + 0.6 * bell(m(84), 2.2, 1.0, 1.3)

def sfx_celebrate():
    out = np.zeros(int(SR * 2.6))
    for j, n in enumerate([60, 64, 67]): add(out, brass(m(n), 0.18, 0.5), j * 0.12)
    for n in (60, 64, 67, 72): add(out, brass(m(n), 1.6, 0.35), 0.36)
    for j, n in enumerate([84, 88, 91, 96, 100]): add(out, bell(m(n), 1.6, 0.25, 0.7), 0.4 + j * 0.06)
    return filt(out, None, 5000)

def sfx_pop():
    out = np.zeros(int(SR * 1.1)); t = tt(0.4)
    add(out, np.sin(2 * np.pi * np.cumsum(40 + 60 * np.exp(-t / 0.05)) / SR) * np.exp(-t / 0.15), 0, 0.8)
    for at in rng.uniform(0.12, 0.9, 40):                                   # crackle
        add(out, filt(noise(0.01), 2000) * np.exp(-tt(0.01) / 0.002), at, rng.uniform(0.1, 0.4))
    return out

def sfx_blip():
    t = tt(0.07); return np.sign(np.sin(2 * np.pi * 880 * t)) * np.exp(-t / 0.025) * 0.5     # little square-wave menu blip

def sfx_coin():
    out = np.zeros(int(SR * 0.6))
    for at, f in ((0, m(83)), (0.08, m(88))):
        t = tt(0.5); add(out, np.sign(np.sin(2 * np.pi * f * t)) * np.exp(-t / 0.18) * 0.4, at)
    return filt(out, None, 6000)

def sfx_buzzer():
    """A cartoon 'nuh-uh': two low, buzzy, falling notes."""
    out = np.zeros(int(SR * 0.8))
    for at, f0 in ((0.0, 220), (0.25, 165)):
        t = tt(0.32); f = f0 * (1 - 0.08 * t / 0.32)
        ph = 2 * np.pi * np.cumsum(f) / SR
        saw = 2 * ((ph / (2 * np.pi)) % 1) - 1
        add(out, saw * np.minimum(1, t / 0.01) * np.minimum(1, (0.32 - t) / 0.04), at, 0.6)
    return filt(out, None, 2200)

def sfx_whoosh():
    t = tt(0.9); env = np.sin(np.pi * np.minimum(t / 0.9, 1)) ** 2
    lo = filt(noise(0.9), 200, 1200); hi = filt(noise(0.9), 1500, 6000)
    return (lo * (1 - t / 0.9) + hi * (t / 0.9)) * env * 0.7

def sfx_loaded():
    out = np.zeros(int(SR * 1.2))
    for j, n in enumerate([72, 76, 79, 84]): add(out, np.sign(np.sin(2 * np.pi * m(n) * tt(0.3))) * np.exp(-tt(0.3) / 0.1) * 0.3, j * 0.07)
    add(out, bell(m(96), 1.0, 0.5, 0.5), 0.3)
    return filt(out, None, 7000)

SOUNDS = {
    "music": ("music_lofi.wav", lofi_loop, 0.55), "step0": ("sfx_step0.wav", lambda: sfx_step(0), 0.5),
    "step1": ("sfx_step1.wav", lambda: sfx_step(1), 0.5), "kneel": ("sfx_kneel.wav", sfx_kneel, 0.55),
    "open": ("sfx_open.wav", sfx_open, 0.6), "slide": ("sfx_slide.wav", sfx_slide, 0.5),
    "question": ("sfx_question.wav", sfx_question, 0.6), "happy": ("sfx_happy.wav", sfx_happy, 0.5),
    "sad": ("sfx_sad.wav", sfx_sad, 0.6), "dodge": ("sfx_dodge.wav", sfx_dodge, 0.45),
    "yes": ("sfx_yes.wav", sfx_yes, 0.6), "drop": ("sfx_drop.wav", sfx_drop, 0.7),
    "scribble": ("sfx_scribble.wav", sfx_scribble, 0.55), "ticks": ("sfx_ticks.wav", sfx_ticks, 0.5),
    "ding": ("sfx_ding.wav", sfx_ding, 0.6), "celebrate": ("sfx_celebrate.wav", sfx_celebrate, 0.65),
    "pop": ("sfx_pop.wav", sfx_pop, 0.5), "blip": ("sfx_blip.wav", sfx_blip, 0.35),
    "coin": ("sfx_coin.wav", sfx_coin, 0.5), "buzzer": ("sfx_buzzer.wav", sfx_buzzer, 0.55),
    "whoosh": ("sfx_whoosh.wav", sfx_whoosh, 0.55), "loaded": ("sfx_loaded.wav", sfx_loaded, 0.5)}

def make(force=False):
    for name, (fn, gen, peak) in SOUNDS.items():
        if force or not os.path.exists(os.path.join(HERE, fn)):
            save(fn, gen(), peak)

def load():
    import pygame
    try:
        make()
        return {k: pygame.mixer.Sound(os.path.join(HERE, fn)) for k, (fn, _, _) in SOUNDS.items()}
    except Exception as err:                                   # no audio device: play silently
        print("sound off:", err)
        return None

if __name__ == "__main__":
    make(force=True)
