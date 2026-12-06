"""The game's weapon sounds made from recorded clips, eight takes each, for the sound lab's Load a folder:
python3 weapons.py [folder] writes weapons_1/ (or the folder) as <sound>_clips_NN.wav, so swing_light_clips_03.wav is
swingLight's third take in the option "clips" (a recipe named knockHeavy:debris makes the option "debris").

The clips are in weapon_clips/ (copied from Downloads/Weapon SFX clips) and impact_clips/ (from Downloads/Impacts), kept
out of git like the other recordings here. Each take starts from one of a sound's clips and changes it the way another
blow would change it:
- pitch and length together, since a faster blade sounds higher and shorter,
- through a swing, the pitch rising and falling with the blade's speed,
- under a blow, another of the sound's clips mixed in quietly,
- the tone tilted brighter or duller,
- the tail cut at a different point.
Each sound's random seed comes from its name, so a run writes the same files every time."""
import numpy as np, os, sys, wave, zlib
from scipy.signal import butter, fftconvolve, sosfilt

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'measure'))
from spec import rd

FOLDERS = [os.path.join(HERE, 'weapon_clips'), os.path.join(HERE, 'impact_clips')]
TAKES = 8

# src: the clips each take is built from, in turn ("name@0:0.16" keeps only that stretch, in seconds).
# st: the range of pitch, in semitones. most: the longest a take runs, in seconds. pre: how much to keep before the
# sound starts, in ms, where it starts being the first moment within `at` dB of its loudest (a blow starts at the
# blow itself, not at whatever comes before it). sweep: how far a swing's pitch follows the blade, in semitones.
# under: the level of a second clip mixed under each take, in dB, taken from `with` or else from the other clips.
# seed: the name whose takes these are, when the sound has moved (the same takes, on another sound). drop: takes left
# out, the rest kept as they were and numbered on from 1. trail: a clip's own tail, laid after a hit cut short from it
# (it starts `trail_at` seconds after the hit). body: dB more in the low middle, drive: how hard it's pushed into soft
# saturation, room: the level of a short dark resonance after it, in dB, tilt: the range of brighter or duller, in dB
# (together they make a blow chunkier and fuller).
BOARD, DEBRIS = 'Impact Board Wood Hit By ', 'Impact Wood Hits And Debris 01'
OUT = {'clip-28'}  # sounds liquid: a take that would use it gets another clip, and the takes that didn't stay as they were
SWINGS = {  # these start at their first sound (at=-30)
    'swing': dict(src=['Sword swing 1', 'Sword swing 2', 'clip-06', 'clip-04', 'clip-08'], st=(-1.5, 2), most=0.42, pre=10, sweep=1.5),
    'swingLight': dict(src=['dagger swing 1', 'clip-09', 'Sword swing 2'], st=(2, 5), most=0.27, pre=6, sweep=2),
    'heavySwing': dict(src=['Axe swing 1', 'Bomb throw'], st=(-5, -2), most=0.62, pre=15, sweep=1.2),
    'pickSwing': dict(src=['Axe swing 1', 'clip-06', 'clip-04'], st=(-2.5, 0.5), most=0.45, pre=10, sweep=1.2),
}
BLOWS = {
    'hit': dict(src=['General impact', 'clip-18', 'clip-28', 'clip-23'], st=(-2, 2), most=0.36, under=-9),
    'hitKnife': dict(src=['clip-27', 'clip-11', 'General impact'], st=(1, 4), most=0.24, under=-10),
    'hitHeavy': dict(src=['Axe impact', 'General impact', 'clip-28'], drop=(2, 6), st=(-5, -2), most=0.55, under=-7),  # 2 and 6: liquid
    'hitPick': dict(src=['clip-15', 'clip-19', 'Axe impact'], st=(-1, 2), most=0.4, under=-10),
    'clang': dict(src=['Sword clash 1', 'Sword clash 3', 'Sword clash 5', 'clip-16', 'Sword hit 1'], st=(-3, 0.5), most=0.75, under=-11),
    'ting': dict(src=['Sword clash 4', 'Sword clash 1', 'Sword clash 3', 'clip-34@0.155:', 'Sword hit 1'], st=(2, 5), most=0.6, under=-12),
    'tock': dict(src=['clip-19'], with_=['General impact'], st=(-2, 2), most=0.4, under=-8),
    'guardBreak': dict(src=['Sword clash 5', 'Sword clash 1', 'clip-16'], with_=['Axe impact', 'General impact'], st=(-5, -2), most=0.8, under=-2),
    'creak': dict(src=['Bow draw'], st=(-2.5, 2), most=0.68, pre=5, at=-30),
    # An arrow sticking in wood (a fort, a tree, a shield): not into an enemy (hitArrow) or the dirt.
    'thunk': dict(src=['Arrow impact 1', 'Arrow impact 2'], seed='hitArrow', st=(-2, 2), most=0.42),
    # The badger's maul on a wooden wall. clips: your board clip, with the same board hit by duller things under it.
    'knockHeavy': dict(src=[BOARD + 'Solid Metal Pole 01'], with_=[BOARD + 'Plastic Tube 01', BOARD + 'Small Metal Pole 01'],
                       st=(-3, -0.5), most=0.7, under=-7, body=(4, 7), room=(-13, -8), drive=(1.5, 2.5), tilt=(-3, -0.5)),
    # debris: the separate hits in one recording (the thin third one, at 0.53 s, left out), each cut just before the next.
    'knockHeavy:debris': dict(src=[DEBRIS + '@0:0.285', DEBRIS + '@0.29:0.52', DEBRIS + '@0.635:1.5'], trail=DEBRIS + '@0.76:1.6', trail_at=0.11,
                              with_=[BOARD + 'Plastic Tube 01'], st=(-3, 0), most=0.75, under=-10, body=(3, 6), drive=(1.2, 2.2), tilt=(-2.5, 0.5)),
    # A blade biting into a wooden wall (the wolf's sword, the hare's knives): the same hits, the thin third one too,
    # a little quicker and brighter (the hare plays it faster still), with a little of the splinters after them, and a
    # board's thump under each (a duller hit, loud, and a boost at 80-400 Hz) so it lands with some weight.
    'chop:debris': dict(src=[DEBRIS + '@0:0.285', DEBRIS + '@0.29:0.52', DEBRIS + '@0.525:0.63', DEBRIS + '@0.635:1.5'], trail=DEBRIS + '@0.76:1.6', trail_at=0.11,
                        with_=[BOARD + 'Plastic Tube 01', BOARD + 'Small Metal Pole 01'], under=-2, body=(3, 6), st=(0, 2.5), most=0.36, tilt=(-0.5, 2.5)),
}
RECIPES = {**SWINGS, **BLOWS}


def load(spec):
    name, _, win = spec.partition('@')
    x, sr = rd(next(p for p in (os.path.join(d, name + '.wav') for d in FOLDERS) if os.path.exists(p)))
    if win:
        a, _, b = win.partition(':')
        x = x[int(float(a or 0) * sr):int(float(b) * sr) if b else None]
    x = x - x.mean()
    if win and b:  # a stretch cut short ends in a quick fade, not a click
        f = int(0.015 * sr); x[-f:] *= np.linspace(1, 0, f)
    return x, sr


def env_db(x, sr, ms=1):
    F = max(1, int(sr * ms / 1000)); n = -(-len(x) // F)
    e = np.sqrt((np.pad(x, (0, n * F - len(x))).reshape(n, F) ** 2).mean(1)) + 1e-9
    return 20 * np.log10(e / e.max()), F


def start(x, sr, pre_ms, at=-9):
    """From pre_ms before it first comes within `at` dB of its loudest."""
    db, F = env_db(x, sr)
    return x[max(0, int(np.argmax(db > at)) * F - int(pre_ms * sr / 1000)):]


def warp(x, sr, st, sweep=0.0):
    """Faster (st semitones up) or slower, shorter or longer with it. With sweep the rate swells around the loudest
    moment and eases off either side, as a blade speeds up and slows through a swing."""
    n = len(x); t = np.arange(n) / sr
    if sweep:
        db, F = env_db(x, sr, 5); tp = np.argmax(db) * F / sr; w = 0.03 + 0.35 * tp
        r = 2 ** ((st + sweep * (np.exp(-((t - tp) / w) ** 2) - 0.5)) / 12)
    else:
        r = np.full(n, 2 ** (st / 12))
    if r.max() > 1.01:  # nothing above the new top end folds back down
        x = sosfilt(butter(8, min(0.95, 0.92 / r.max()), output='sos'), x)
    T = np.concatenate([[0.0], np.cumsum(1 / r[:-1])])  # where each input sample lands in the output
    return np.interp(np.interp(np.arange(int(T[-1])), T, np.arange(n, dtype=float)), np.arange(n), x)


def under(main, other, db):
    """other mixed into main, their loudest moments lined up."""
    off = int(np.argmax(np.abs(main))) - int(np.argmax(np.abs(other)))
    y, g = main.copy(), 10 ** (db / 20) * np.abs(main).max() / max(1e-9, np.abs(other).max())
    seg = other[max(0, -off):][:len(y) - max(0, off)]
    y[max(0, off):max(0, off) + len(seg)] += g * seg
    return y


def tilt(x, sr, db):
    """Brighter (db above 0) or duller, above about 2 kHz."""
    return x + (10 ** (db / 20) - 1) * sosfilt(butter(1, 2000, 'hp', fs=sr, output='sos'), x)


def body(x, sr, db):
    """Fuller: db more in the low middle, about 80 to 400 Hz, where a blow's weight is."""
    return x + (10 ** (db / 20) - 1) * sosfilt(butter(1, [80, 400], 'bandpass', fs=sr, output='sos'), x)


def room(x, sr, db, rng):
    """After it, a short dark resonance like the wall's own boom: noise dying away over about a third of a second,
    low-passed, at db below the blow's peak."""
    n = int(0.35 * sr); ir = rng.standard_normal(n) * np.exp(-np.arange(n) / (0.055 * sr))
    wet = fftconvolve(x, sosfilt(butter(2, 500, fs=sr, output='sos'), ir))
    out = np.zeros(len(wet)); out[:len(x)] = x
    return out + wet * 10 ** (db / 20) * np.abs(x).max() / (np.abs(wet).max() or 1)


def drive(x, a):
    """Chunkier: the loudest moments pushed into soft saturation, so the body behind them comes up."""
    p = np.abs(x).max() or 1
    return np.tanh(a * x / p) / np.tanh(a) * p


def trail(y, t, at):
    """t laid in from at samples on, fading in over 10 ms; longer if it runs past the end of y."""
    out = np.zeros(max(len(y), at + len(t))); out[:len(y)] += y
    f = min(len(t), 480); t = t.copy(); t[:f] *= np.linspace(0, 1, f); out[at:at + len(t)] += t
    return out


def fit(x, sr, most):
    """No longer than most seconds, no rumble, no click at either end, and no silence after it's died away."""
    x = sosfilt(butter(2, 35, 'hp', fs=sr, output='sos'), x[:int(most * sr)])
    db, F = env_db(x, sr, 5)
    quiet = np.nonzero(db[np.argmax(db):] < -48)[0]
    if len(quiet): x = x[:(np.argmax(db) + quiet[0] + 1) * F]
    fin, fout = int(0.001 * sr), max(int(0.02 * sr), int(len(x) * 0.3))
    x[:fin] *= np.linspace(0, 1, fin)
    x[-fout:] *= np.cos(np.linspace(0, np.pi / 2, fout)) ** 2
    return x


def loudness(x, sr):
    """RMS over the part of it within 20 dB of its loudest."""
    F = int(0.005 * sr); n = len(x) // F; e = (x[:n * F].reshape(n, F) ** 2).mean(1)
    return np.sqrt(e[e > e.max() / 100].mean())


def takes(name):
    R = RECIPES[name]; rng = np.random.default_rng(zlib.crc32(R.get('seed', name).encode()))
    srcs = [load(s) for s in R['src']]; sr = srcs[0][1]
    extra = [load(s)[0] for s in R.get('with_', [])]
    names = [s.partition('@')[0] for s in R['src']]; ok = [i for i, n in enumerate(names) if n not in OUT]
    tail = load(R['trail'])[0] if 'trail' in R else None
    lo, hi = R['st']; out = []
    for k in range(TAKES):
        i = k % len(srcs) if names[k % len(srcs)] not in OUT else ok[k % len(ok)]
        x = srcs[i][0]
        st = lo + (hi - lo) * ((k * 0.618 + rng.uniform(-0.12, 0.12)) % 1)  # spread over the range, never in step
        y = warp(start(x, sr, R.get('pre', 2), R.get('at', -30 if name in SWINGS else -9)), sr, st, R.get('sweep', 0) * rng.uniform(0.3, 1))
        if tail is not None and len(x) < 0.6 * R['most'] * sr:  # a hit cut short gets the recording's own tail back
            y = trail(y, warp(tail, sr, st), min(int(R.get('trail_at', 0.1) * sr / 2 ** (st / 12)), len(y) - int(0.01 * sr)))  # (no gap after a very short one)
        if 'under' in R:
            pool = list(zip(R['with_'], extra)) if extra else [(names[j], s[0]) for j, s in enumerate(srcs) if j != k % len(srcs)]
            if pool:
                d = rng.integers(len(pool)); o = pool[d][1]
                if pool[d][0] in OUT or pool[d][0] == names[i]:  # another, neither left out nor the take's own clip
                    fine = [p for p in pool if p[0] not in OUT and p[0] != names[i]] or [p for p in pool if p[0] not in OUT]
                    o = fine[d % len(fine)][1]
                y = under(y, warp(start(o, sr, 0), sr, st + rng.uniform(-3, 3)), R['under'] + rng.uniform(-3, 3))
        if 'body' in R: y = body(y, sr, rng.uniform(*R['body']))
        if 'room' in R: y = room(y, sr, rng.uniform(*R['room']), rng)
        if 'drive' in R: y = drive(y, rng.uniform(*R['drive']))
        out.append(fit(tilt(y, sr, rng.uniform(*R.get('tilt', (-2.5, 2.5)))), sr, R['most'] * rng.uniform(0.82, 1)))
    # the same loudness for every take, then one gain for all of them so the loudest peak sits at -1 dBFS
    out = [y / loudness(y, sr) for k, y in enumerate(out) if k + 1 not in R.get('drop', ())]
    g = 0.89 / max(np.abs(y).max() for y in out)
    return [y * g for y in out], sr


def write(path, x, sr):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((np.clip(x, -1, 1) * 32767).round().astype('<i2').tobytes())


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'weapons_1')
    os.makedirs(out, exist_ok=True)
    snake = lambda n: ''.join('_' + c.lower() if c.isupper() else c for c in n)
    made = set()
    for name in RECIPES:
        ys, sr = takes(name)
        sound, _, label = name.partition(':')
        for k, y in enumerate(ys):
            f = f'{snake(sound)}_{label or "clips"}_{k + 1:02d}.wav'; made.add(f); write(os.path.join(out, f), y, sr)
        print(f'{name:17s} {len(ys)} takes, {min(len(y) for y in ys) / sr:.2f}-{max(len(y) for y in ys) / sr:.2f} s')
    for f in sorted(os.listdir(out)):  # takes no recipe makes now, so Load a folder doesn't put them back on a sound
        if f.endswith('.wav') and f not in made:
            os.remove(os.path.join(out, f)); print('removed', f)
