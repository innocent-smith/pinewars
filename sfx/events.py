"""The battle's event sounds (round start, countdown, drums, banners, spawning, endings) played on recorded instruments.

python3 events.py [out] [only ...]   # out: events_1 unless told otherwise; only: sounds to make (horn, capTick, ...)

Each sound is a few notes on real instruments, placed in time like the game's synthesized one and tuned to D, the key of
the menu music (client/src/audio.js SCALE: D dorian over a D and A drone). Every option is written as
<out>/<sound>_<option>_NN.wav (count_tick_frame_01.wav is a take of countTick, option "frame"), so the sound lab's
**Load a folder** puts each on its sound, and tools/ship-sounds.mjs can ship a pick.

The instruments are CC0 samples, kept out of git (sources/instruments.tsv lists them, from github.com/sgossner):
- VSCO 2 CE (Versilian Studios Chamber Orchestra 2, Community Edition): French horn, trumpet, bass drum.
- VCSL (Versilian Community Sample Library): frame drums, timpani, plucked psaltery, folk harp, hand chimes, tubular
  bells, Nepalese hand bells.
- Four Freesound horn recordings (sources/horns.tsv): a distant war horn, a birch-bark horn, a fox-hunt horn, a cow horn.

A pitched note is played from the instrument's nearest sample, resampled to the note: each sample's own pitch is
measured, not read from its name (the libraries' octave numbers differ). A sustained note is cut to its length with a
short release. The mix gets a little outdoor space (a short, dark reverb), is trimmed, and peaks at -1 dBFS: loudness is
set later, in floating point, by the lab's Match and by ship-sounds.mjs.
"""
import csv, glob, os, re, subprocess, sys
from fractions import Fraction
import numpy as np
from scipy.signal import fftconvolve, resample_poly, butter, sosfilt

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'sources')
SR = 44100
NOTE = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}


def midi(name):
    m = re.fullmatch(r'([A-G]#?)(-?\d)', name)
    return 12 * (int(m.group(2)) + 1) + NOTE[m.group(1)]


def hz(m):
    return 440 * 2 ** ((m - 69) / 12)


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                         check=True, capture_output=True).stdout
    x = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
    # From its onset: the first moment within 40 dB of its peak, less 2 ms.
    on = int(np.argmax(np.abs(x) > np.abs(x).max() * 0.01))
    return x[max(0, on - int(0.002 * SR)):]


def pitch(x):
    """The fundamental of the steady part (from 80 ms to 500 ms after the onset), by autocorrelation."""
    seg = x[int(0.08 * SR): int(0.5 * SR)]
    seg = seg - seg.mean()
    if len(seg) < 2048:
        return None
    ac = np.fft.irfft(np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 2 * len(seg))) ** 2)[: len(seg)]
    lo, hi = int(SR / 1500), int(SR / 40)
    k = lo + int(np.argmax(ac[lo:hi]))
    # The first peak nearly as strong as the best one is the period (not a multiple of it).
    for j in range(lo, k):
        if ac[j] > 0.9 * ac[k] and ac[j] >= ac[j - 1] and ac[j] >= ac[j + 1]:
            k = j
            break
    a, b, c = ac[k - 1], ac[k], ac[k + 1]
    k = k + 0.5 * (a - c) / (a - 2 * b + c)
    return 69 + 12 * np.log2(SR / k / 440)


class Instrument:
    """Samples of one instrument: pitched (each with its measured note) or not (hits, chosen by index)."""

    def __init__(self, pattern, pitched=True, named=False):
        self.files = sorted(glob.glob(os.path.join(SRC, pattern)))
        if not self.files:
            raise SystemExit(f'no samples for {pattern}: run the downloads in sources/ (see the README)')
        self.x = [decode(f) for f in self.files]
        self.notes = []
        for f, x in zip(self.files, self.x):
            if not pitched:
                self.notes.append(None)
                continue
            m = re.search(r'_([A-G]#?)(-?\d)(?=[_.])', os.path.basename(f))
            said = midi(m.group(1) + m.group(2)) if m else None
            got = pitch(x)
            if named or got is None:
                n = said + 12  # Versilian's names put middle C at C3
            elif said is not None:
                # Trust the name's pitch class, the measurement's octave.
                n = said + 12 * round((got - said) / 12)
            else:
                n = float(got)
            self.notes.append(n)

    def pick(self, note=None, k=0):
        if note is None:
            return self.x[k % len(self.x)], 0.0
        best = min(abs(n - note) for n in self.notes)
        near = [i for i, n in enumerate(self.notes) if abs(n - note) == best]
        i = near[k % len(near)]
        return self.x[i], note - self.notes[i]


def shift(x, semis):
    if abs(semis) < 0.01:
        return x
    r = Fraction(2 ** (-semis / 12)).limit_denominator(400)
    return resample_poly(x, r.numerator, r.denominator)


class Mix:
    def __init__(self, secs):
        self.y = np.zeros(int(secs * SR) + SR * 4)

    def add(self, ins, note=None, t=0.0, v=1.0, d=None, rel=0.12, k=0, semis=0.0, cents=0.0):
        x, s = ins.pick(note if note is None or isinstance(note, (int, float)) else midi(note), k)
        x = shift(x, s + semis + cents / 100)
        if d is not None:
            n, r = int(d * SR), int(rel * SR)
            x = x[: n + r].copy()
            if len(x) > n:
                x[n:] *= np.linspace(1, 0, len(x) - n) ** 2
        a = int(t * SR)
        end = min(len(self.y), a + len(x))
        self.y[a:end] += v * x[: end - a]
        return self


def space(y, wet, rt=1.2, dark=3500):
    """A short outdoor tail: a few early reflections and decaying noise, darkened."""
    rng = np.random.default_rng(7)
    n = int(rt * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal(n) * np.exp(-6.9 * t / rt)
    ir = sosfilt(butter(1, dark, 'lowpass', fs=SR, output='sos'), ir)
    ir[: int(0.012 * SR)] = 0
    for d, g in [(0.017, 0.5), (0.031, 0.35), (0.047, 0.25)]:
        ir[int(d * SR)] += g * np.sqrt(np.mean(ir ** 2)) * 40
    ir /= np.sqrt(np.sum(ir ** 2))
    tail = fftconvolve(y, ir)[: len(y)]
    return y + wet * tail * (np.sqrt(np.sum(y ** 2)) / (np.sqrt(np.sum(tail ** 2)) + 1e-12))


def finish(y, wet=0.2, rt=1.2, dark=3500, hp=40, most=None):
    """Space, then trimmed: to `most` seconds at the longest (faded over its last 40%), and the silence after it."""
    y = sosfilt(butter(2, hp, 'highpass', fs=SR, output='sos'), y)
    if wet:
        y = space(y, wet, rt, dark)
    if most:
        n, f = int(most * SR), int(most * 0.4 * SR)
        y = y[:n].copy()
        y[n - f:] *= np.linspace(1, 0, f) ** 2
    # Trim the silence after it (60 dB down) with a short fade.
    env = np.abs(y)
    last = len(y) - int(np.argmax(env[::-1] > env.max() * 0.001))
    y = y[: min(len(y), last + int(0.05 * SR))]
    f = min(len(y), int(0.05 * SR))
    y[-f:] *= np.linspace(1, 0, f)
    return y * (10 ** (-1 / 20) / np.max(np.abs(y)))


def write(path, y):
    import wave
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


# ---------- the instruments ----------
_cache = {}


def I(key):
    if key not in _cache:
        V, C = 'instruments/VSCO-2-CE/', 'instruments/VCSL/'
        spec = {
            'horn': (V + 'Brass/F Horn/sus/*.wav', True),
            'hornStac': (V + 'Brass/F Horn/stac/*.wav', True),
            'trumpet': (V + 'Brass/Trumpet/sus/*.wav', True),
            'trumpetStac': (V + 'Brass/Trumpet/stac/*.wav', True),
            'bassDrum': (V + 'Percussion/BDrumNewhit_*.wav', False),
            'frameL': (C + 'Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_*.wav', False),
            'frameLMuted': (C + 'Membranophones/Struck Membranophones/Frame Drum/HDrumL_HitMuted_*.wav', False),
            'frameS': (C + 'Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_*.wav', False),
            'frameSMuted': (C + 'Membranophones/Struck Membranophones/Frame Drum/HDrumS_HitMuted_*.wav', False),
            'timpani': (C + 'Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani[35]_*.wav', True),
            'psaltery': (C + 'Chordophones/Zithers/Psaltery, Bowed and Plucked/Pluck/*.wav', True),
            'harp': (C + 'Chordophones/Composite Chordophones/Folk Harp/*.wav', True),
            'chime': (C + 'Idiophones/Struck Idiophones/Hand Chimes/*.wav', 'named'),
            'tubular': (C + 'Idiophones/Struck Idiophones/Tubular Bells 1/*.wav', 'named'),
            'handbell': (C + 'Idiophones/Struck Idiophones/Hand Bells, Nepalese/*.wav', False),
        }
        if key.startswith('fs:'):
            ins = Instrument(f'freesound/horn_{key[3:]}_*.ogg', pitched=False)
        else:
            pat, p = spec[key]
            ins = Instrument(pat, pitched=bool(p), named=p == 'named')
        _cache[key] = ins
    return _cache[key]


def recorded(key, start, length, semis=0.0, fade=0.3):
    """A stretch of a horn recording, from `start` seconds, `length` long (as it sounds, after any shift), faded out."""
    x = I('fs:' + key).x[0]
    a, r = int(start * SR), 2 ** (-semis / 12)
    y = shift(x[a: a + int((length + fade) * SR / r) + 1].copy(), semis)
    n = int(length * SR)
    if len(y) > n:
        y[n:] *= np.linspace(1, 0, len(y) - n) ** 2
    f = int(0.01 * SR)
    y[:f] *= np.linspace(0, 1, f)
    return y


# ---------- the sounds: name -> option -> (takes, make(k) -> samples) ----------
def horn_call(k):
    m = Mix(3)
    m.add(I('horn'), 'D3', 0.0, 0.8, d=0.32, rel=0.1)
    m.add(I('horn'), 'A3', 0.36, 0.8, d=0.32, rel=0.1)
    m.add(I('horn'), 'D4', 0.72, 1.0, d=1.5, rel=0.5)
    m.add(I('horn'), 'A3', 0.74, 0.45, d=1.48, rel=0.5, cents=-6)  # a second horn under it
    return finish(m.y, wet=0.35, rt=1.8)


def horn_swell(k):
    m = Mix(3)
    m.add(I('horn'), 'D3', 0.0, 1.0, d=2.2, rel=0.5)
    m.add(I('horn'), 'D3', 0.03, 0.7, d=2.17, rel=0.5, cents=9)
    m.add(I('horn'), 'A3', 0.05, 0.5, d=2.1, rel=0.5, cents=-5)
    return finish(m.y, wet=0.35, rt=1.8)


def horn_recorded(key, start, length, semis=0.0):
    return lambda k: finish(recorded(key, start, length, semis), wet=0.15, rt=1.4)


def valley(y, echoes=((0.62, 0.32, 2600), (1.25, 0.18, 1900), (1.9, 0.09, 1300))):
    """The blast coming back off the far side of the valley: a few later, darker, quieter copies."""
    out = np.concatenate([y, np.zeros(int(2.5 * SR))])
    for d, g, lp in echoes:
        e = sosfilt(butter(2, lp, 'lowpass', fs=SR, output='sos'), y)
        a = int(d * SR); out[a: a + len(e)] += g * e
    return out


def blast(key, start, length, semis=0.0, fade=0.8, wet=0.3):
    """One long horn blast from a recording, with the valley's echo and a long, dark tail."""
    return lambda k: finish(valley(recorded(key, start, length, semis, fade)), wet=wet, rt=2.6, dark=2400, hp=50)


def drum_hit(ins, note=None, wet=0.12, most=1.3):
    return lambda k: finish(Mix(2).add(I(ins), note, 0, 1, k=k).y, wet=wet, rt=0.9, most=most)


def contested_drums(k):
    m = Mix(1.2)
    m.add(I('frameL'), None, 0.0, 1.0, k=0)
    m.add(I('frameL'), None, 0.16, 0.75, k=1)
    return finish(m.y, wet=0.15, rt=0.9)


def contested_horn(k):
    m = Mix(1.2)
    m.add(I('frameL'), None, 0.0, 0.9, k=0)
    m.add(I('frameL'), None, 0.16, 0.7, k=1)
    m.add(I('hornStac'), 'A3', 0.02, 0.8)
    m.add(I('hornStac'), 'E4', 0.02, 0.5)
    m.add(I('hornStac'), 'A3', 0.18, 0.7)
    m.add(I('hornStac'), 'E4', 0.18, 0.45)
    return finish(m.y, wet=0.25, rt=1.2)


def plucks(ins, notes, gap, v=1.0, d=None, wet=0.18, extra=None, most=2.0):
    def make(k):
        m = Mix(3)
        for i, n in enumerate(notes):
            m.add(I(ins), n, i * gap, v * (1 - 0.08 * i), d=d, rel=0.3, k=k)
        if extra:
            extra(m, k)
        return finish(m.y, wet=wet, rt=1.2, most=most)
    return make


def cap(ins, note, d=None):
    return lambda k: finish(Mix(2).add(I(ins), note, 0, 1, d=d, rel=0.25, k=k).y, wet=0.12, rt=0.9, most=0.9)


def takedown(ins):
    def make(k):
        m = Mix(2)
        m.add(I(ins), 'C5', 0.0, 1.0)
        m.add(I(ins), 'G5', 0.08, 0.95)
        m.add(I('frameSMuted'), None, 0.0, 0.6, k=k)
        return finish(m.y, wet=0.15, most=1.6)
    return make


def cheer_horn(k):
    m = Mix(3)
    m.add(I('horn'), 'D3', 0.0, 0.8, d=0.18, rel=0.08)
    m.add(I('horn'), 'F#3', 0.2, 0.85, d=0.18, rel=0.08)
    m.add(I('horn'), 'A3', 0.4, 1.0, d=0.9, rel=0.4)
    m.add(I('horn'), 'F#3', 0.42, 0.5, d=0.88, rel=0.4, cents=-6)
    m.add(I('frameL'), None, 0.4, 0.6)
    for i, n in enumerate(['D5', 'F#5', 'A5']):
        m.add(I('harp'), n, 0.42 + i * 0.07, 0.45)
    return finish(m.y, wet=0.3, rt=1.6, most=2.4)


def cheer_trumpet(k):
    m = Mix(3)
    m.add(I('trumpetStac'), 'A4', 0.0, 0.8)
    m.add(I('trumpetStac'), 'D5', 0.2, 0.85)
    m.add(I('trumpet'), 'F#5', 0.4, 1.0, d=0.8, rel=0.35)
    m.add(I('frameL'), None, 0.4, 0.6)
    for i, n in enumerate(['D5', 'F#5', 'A5']):
        m.add(I('harp'), n, 0.42 + i * 0.07, 0.45)
    return finish(m.y, wet=0.3, rt=1.6, most=2.4)


def lose(ins, o=0):
    def make(k):
        m = Mix(4)
        for i, n in enumerate([n[:-1] + str(int(n[-1]) + o) for n in ['A4', 'G4', 'F4', 'D4']]):
            m.add(I(ins), n, i * 0.26, 0.9)
        m.add(I('horn'), 'D3', 0.8, 0.45, d=1.2, rel=0.6)
        m.add(I('timpani'), 'D2', 0.8, 0.35)
        return finish(m.y, wet=0.3, rt=1.6, most=3.2)
    return make


def fanfare(brass):
    def make(k):
        m = Mix(4)
        st, su = (I('trumpetStac'), I('trumpet')) if brass == 'trumpet' else (I('hornStac'), I('horn'))
        o = 1 if brass == 'trumpet' else -1  # the trumpet an octave up, the horn one down: where each plays well
        up = lambda n: n[:-1] + str(int(n[-1]) + o)
        for t, n in [(0, 'D4'), (0.18, 'D4'), (0.36, 'F#4'), (0.6, 'A4')]:
            m.add(st, up(n), t, 0.85)
        m.add(su, up('D5'), 0.84, 1.0, d=1.5, rel=0.6)
        for n, v in [('D3', 0.5), ('F#3', 0.4), ('A3', 0.4)]:
            m.add(I('horn'), n, 0.84, v, d=1.5, rel=0.6)
        for t in [0, 0.36, 0.84]:
            m.add(I('timpani'), 'D2' if t != 0.36 else 'A2', t, 0.6 if t else 0.45)
        for i, n in enumerate(['D5', 'F#5', 'A5']):
            m.add(I('harp'), n, 0.86 + i * 0.1, 0.4)
        return finish(m.y, wet=0.3, rt=1.8, most=3.6)
    return make


def alarm(ins, note=None):
    def make(k):
        m = Mix(3)
        for i, t in enumerate([0, 0.36, 0.72]):
            m.add(I(ins), note, t, 1.0 - 0.1 * i, d=0.9 if note else None, rel=0.6, k=i)
        return finish(m.y, wet=0.25, rt=1.6)
    return make


def got_up(ins, o=0):
    return plucks(ins, [n[:-1] + str(int(n[-1]) + o) for n in ['G4', 'C5', 'E5']], 0.09)


LIBRARY = os.path.expanduser('~/.sfx-skill/library')
_clips = {}


def clip(src, at, pre=0.03, post=0.5, semis=0.0, hp=110, win=0.06):
    """One moment of a cloth recording: from `pre` before its loudest instant within `win` of `at` seconds to `post` after it,
    the rumble under `hp` taken off. `src` is a key of sources/cloth.tsv, or library:<pack>/<file> (the sfx-skill's)."""
    if src not in _clips:
        path = (os.path.join(LIBRARY, src[8:] + '.wav') if src.startswith('library:')
                else glob.glob(os.path.join(SRC, 'freesound', f'cloth_{src}_*.ogg'))[0])
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
                             check=True, capture_output=True).stdout
        _clips[src] = sosfilt(butter(2, hp, 'highpass', fs=SR, output='sos'), np.frombuffer(raw, np.float32).astype(np.float64))
    x = _clips[src]
    a, b = max(0, int((at - win) * SR)), int((at + win) * SR)
    pk = a + int(np.argmax(np.abs(x[a:b])))
    y = x[max(0, pk - int(pre * SR)): pk + int(post * SR)].copy()
    y = shift(y, semis)
    f = int(0.003 * SR); y[:f] *= np.linspace(0, 1, f)
    n = int(len(y) * 0.45); y[-n:] *= np.linspace(1, 0, n) ** 2
    return y


def ribbon(src, moments, post=0.45, wet=0.08, win=0.06):
    """A take per moment (at, semis)."""
    return lambda k: finish(clip(src, moments[k][0], post=post, semis=moments[k][1], win=win), wet=wet, rt=0.6, hp=60)


def parting(k):
    """A short rip (the ribbon giving way) and a small cloth snap just after it (its ends whipping back)."""
    rips, snaps = [(0.2, 0), (0.2, 1.5), (0.2, -1.5), (0.2, 0.8)], [(2.58, 5), (35.552, 5), (2.58, 3), (35.552, 6.5)]
    m = Mix(1)
    r = clip('library:fsd50k-dev/172622', rips[k][0], post=0.3, semis=rips[k][1])
    w = clip('shirt', snaps[k][0], post=0.3, semis=snaps[k][1])
    m.y[: len(r)] += r / np.abs(r).max()
    a = int(0.025 * SR); m.y[a: a + len(w)] += 0.7 * w / np.abs(w).max()
    return finish(m.y, wet=0.08, rt=0.6, hp=60)


SOUNDS = {
    # One deep blast across the valley (Erik, 2026-12-06), from recorded horns: the Viking horn plays a D; the
    # medieval one an A, a little sharp; the battle horn a D, sharp, with its own echo; the cinematic one a D#.
    'horn': {'viking': (1, blast('viking', 0.5, 4.6)), 'deep': (1, blast('viking', 0.5, 5.6, -12, fade=1.2)),
             'medieval': (1, blast('medieval', 5.0, 2.4, -0.7, fade=0.4)), 'lower': (1, blast('medieval', 5.0, 3.6, -7.7, fade=0.6)),
             'battle': (1, blast('battle', 0.0, 4.0, -0.6, fade=0.7, wet=0.15)), 'cinematic': (1, blast('cinematic', 0.3, 5.0, -1.0, fade=1.2))},
    # Earlier options, not kept: a French-horn call, two horns swelling, a distant war horn, birch-bark, fox-hunt, cow horns.
    'hornOld': {'call': (1, horn_call), 'swell': (1, horn_swell), 'war': (1, horn_recorded('war', 0.0, 4.6)),
                'birch': (1, horn_recorded('birch', 0.0, 5.0, -1.0)), 'hunt': (1, horn_recorded('hunt', 0.0, 3.2, -0.7)),
                'cow': (1, horn_recorded('cow', 0.0, 2.6, -0.4))},
    'countTick': {'frame': (2, drum_hit('frameL')), 'small': (2, drum_hit('frameS')), 'muted': (2, drum_hit('frameLMuted')),
                  'timpani': (2, drum_hit('timpani', 'A2'))},
    'drum': {'frame': (3, drum_hit('frameL', wet=0.2, most=1.6)), 'bass': (3, drum_hit('bassDrum', wet=0.2, most=1.6)),
             'timpani': (3, drum_hit('timpani', 'D2', wet=0.2, most=1.6))},
    'contested': {'drums': (1, contested_drums), 'horn': (1, contested_horn)},
    'capTick': {'harp': (1, cap('harp', 'E4', 0.5)), 'psaltery': (1, cap('psaltery', 'E5', 0.5)), 'chime': (1, cap('chime', 'E5', 0.45))},
    'spawn': {'harp': (1, plucks('harp', ['G4', 'B4', 'D5'], 0.07)), 'psaltery': (1, plucks('psaltery', ['G5', 'B5', 'D6'], 0.07))},
    'ready': {'harp': (1, plucks('harp', ['G5', 'D6'], 0.06)), 'chime': (1, plucks('chime', ['D5', 'A5'], 0.06, d=0.7))},
    'join': {'harp': (1, plucks('harp', ['D5', 'G5'], 0.09)), 'psaltery': (1, plucks('psaltery', ['D5', 'G5'], 0.09))},
    'takedown': {'psaltery': (1, takedown('psaltery')), 'harp': (1, takedown('harp'))},
    'gotUp': {'harp': (1, got_up('harp')), 'psaltery': (1, got_up('psaltery', 1))},
    'cheer': {'horn': (1, cheer_horn), 'trumpet': (1, cheer_trumpet)},
    'lose': {'harp': (1, lose('harp')), 'psaltery': (1, lose('psaltery', 1))},
    'fanfare': {'trumpet': (1, fanfare('trumpet')), 'horn': (1, fanfare('horn'))},
    # The ribbons across the camp's gate parting at the round's start (five at once), and one at a banner you come back at.
    'ribbon': {'parting': (4, parting),
               'snap': (4, ribbon('shirt', [(2.58, 3), (35.552, 3), (5.32, 4), (8.11, 2)], post=0.35, win=0.1)),
               'sheet': (4, ribbon('sheet', [(1.311, 5), (2.75, 5), (11.21, 6), (24.204, 4)], post=0.3)),
               'chute': (4, ribbon('chute', [(5.12, 0), (8.475, 0), (11.86, 0), (15.21, 0)], post=0.4, win=0.1)),
               'canvas': (4, ribbon('drop1', [(0.264, 2), (0.264, 3.5), (0.264, 1), (0.264, 4.5)], post=0.4)),
               'rip': (3, ribbon('library:fsd50k-dev/172622', [(0.2, 0), (0.2, 1.5), (0.2, -1.5)], post=0.35))},
    'alarm': {'bell': (1, alarm('tubular', 'D4')), 'handbell': (1, alarm('handbell')), 'chime': (1, alarm('chime', 'A5'))},
}


def snake(n):
    return re.sub(r'[A-Z]', lambda m: '_' + m.group(0).lower(), n)


if __name__ == '__main__':
    args = sys.argv[1:]
    out = os.path.join(HERE, args.pop(0) if args and args[0] not in SOUNDS else 'events_1')
    os.makedirs(out, exist_ok=True)
    for name, options in SOUNDS.items():
        if (args and name not in args) or (not args and name.endswith('Old')):
            continue
        for opt, (takes, make) in options.items():
            for k in range(takes):
                y = make(k)
                path = os.path.join(out, f'{snake(name)}_{opt}_{k + 1:02d}.wav')
                write(path, y)
            print(f'  {snake(name)}_{opt}: {takes} take{"s" if takes > 1 else ""}, {len(y) / SR:.2f} s')
    for key, ins in _cache.items():
        if any(n is not None for n in ins.notes):
            print(f'  {key}: ' + ' '.join(f'{os.path.basename(f)[:28]}={n}' for f, n in zip(ins.files, ins.notes)))
