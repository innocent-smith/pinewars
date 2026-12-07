# How much room the beds (wind, rain, the river, the evening's insects) leave the sounds you play by, as the game mixes
# them: for each cue, its loudest moment in each third-octave band over the bed's level in that band, ten meters off.
# python3 tools/scratch/bed-room.py [--raw]   (--raw: without the beds' EQ and with the rain at its old 0.07)
# Reads the levels and the EQ from client/src/audio.js; needs ffmpeg, numpy and scipy.
import json, re, subprocess, sys
from pathlib import Path
import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
RAW = '--raw' in sys.argv
SR = 48000
src = (ROOT / 'client/src/audio.js').read_text()
num = lambda pat: float(re.search(pat, src).group(1))
BED = {k: float(v) for k, v in re.findall(r'(\w+): ([\d.]+)', re.search(r'const BED = \{([^}]*)\}', src).group(1))}
RAIN = 0.07 if RAW else num(r'const rainLevel = \(k\) => ([\d.]+)')
AMB = num(r'amb\.gain\.value = ([\d.]+)')
HP = num(r"bedBus\.frequency\.value = ([\d.]+)"), num(r"bedBus\.Q\.value = (-?[\d.]+)")
PK = num(r"pocket\.frequency\.value = ([\d.]+)"), num(r"pocket\.Q\.value = ([\d.]+)"), num(r"pocket\.gain\.value = (-?[\d.]+)")
idx = json.loads((ROOT / 'client/sounds/sounds.json').read_text())
LEVEL = {m.group(1).strip("'"): float(m.group(2)) for m in re.finditer(r"^\s+('?[\w.]+'?): ([\d.]+),", (ROOT / 'client/src/sound-levels.js').read_text(), re.M)}

def load(name):
    out = []
    for f in idx[name]['files']:
        b = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(ROOT / 'client/sounds' / f), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
        out.append(np.frombuffer(b, dtype=np.float32).astype(np.float64) * idx[name]['gain'])
    return out

def biquad(kind, f0, q=0.7071, db=0.0):  # Web Audio's biquads (the Audio EQ Cookbook; a lowpass or highpass's Q is in dB)
    if kind in ('lowpass', 'highpass'): q = 10 ** (q / 20)
    A, w = 10 ** (db / 40), 2 * np.pi * f0 / SR; c, s = np.cos(w), np.sin(w); al = s / (2 * q)
    if kind == 'peaking': b, a = [1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A]
    elif kind == 'highpass': b, a = [(1 + c) / 2, -(1 + c), (1 + c) / 2], [1 + al, -2 * c, 1 - al]
    elif kind == 'lowpass': b, a = [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + al, -2 * c, 1 - al]
    else:  # shelves, slope 1
        sA = 2 * np.sqrt(A) * s / 2 * np.sqrt(2); sg = 1 if kind == 'highshelf' else -1
        b = [A * ((A + 1) + sg * (A - 1) * c + sA), -2 * sg * A * ((A - 1) + sg * (A + 1) * c), A * ((A + 1) + sg * (A - 1) * c - sA)]
        a = [(A + 1) - sg * (A - 1) * c + sA, 2 * sg * ((A - 1) - sg * (A + 1) * c), (A + 1) - sg * (A - 1) * c - sA]
    return np.array(b) / a[0], np.array(a) / a[0]

def chain(x, fs):
    for f in fs: x = signal.lfilter(*biquad(*f), x)
    return x

SFX_EQ = [('highshelf', 2600, 0.7071, 3), ('lowshelf', 105, 0.7071, -2)]  # audio.js initAudio, the effects bus
BED_EQ = [] if RAW else [('highpass', HP[0], HP[1]), ('peaking', PK[0], PK[1], PK[2])]
CENTERS = [100 * 2 ** (i / 3) for i in range(22)]  # 100 Hz .. 12.5 kHz
BANDS = [signal.butter(3, [fc * 2 ** (-1 / 6), min(fc * 2 ** (1 / 6), SR * 0.47)], 'bandpass', fs=SR, output='sos') for fc in CENTERS]
db = lambda p: 10 * np.log10(p + 1e-20)

def bed(x):
    return np.array([db(np.mean(signal.sosfilt(s, x)[SR:] ** 2)) for s in BANDS])
def cue(xs):  # each band's loudest 43 ms, averaged over the takes
    n = int(0.043 * SR)
    return np.array([np.mean([db(np.convolve(signal.sosfilt(s, np.concatenate([x, np.zeros(SR // 10)])) ** 2, np.ones(n) / n, 'valid').max()) for x in xs]) for s in BANDS])

beds = {  # each at the level audio.js plays it: rain in the open, wind in a light gust (0.3), the river from its bank
    'rain': load('rain')[0] * RAIN * BED['rain'] * AMB,
    'wind': load('wind')[0] * (0.06 + 0.11 * 0.3) * BED['wind'] * AMB,
    'river': load('river')[0] * 0.16 * BED['river'] * AMB,
    'evening': load('evening')[0] * 0.1 * BED['evening'] * AMB,
}
bl = {k: bed(chain(v, BED_EQ)) for k, v in beds.items()}
print(('without the beds\' EQ, rain at 0.07' if RAW else 'as audio.js mixes them') + '; each bed, all bands (dB): ' + ', '.join(f'{k} {db(np.sum(10 ** (v / 10))):.1f}' for k, v in bl.items()))
print('a cue 10 m off: over each bed in its six loudest bands, the median and the least (dB; under 0 is buried there)')
d = 10; g, lp = 1 / (1 + d * 0.085), 16000 / (1 + (d - 6) * 0.12)  # audio.js out(): quieter, and duller past 6 m
for name in ['stepGrass', 'stepWet', 'step', 'jingle', 'swing', 'heavySwing', 'hit', 'clang', 'wolf.attack', 'hare.hurt']:
    cb = cue([chain(x * LEVEL.get(name, 0.5) * g, SFX_EQ + [('lowpass', lp, 1)]) for x in load(name)])
    top = np.argsort(cb)[-6:]
    print(f'  {name:11s} ' + '  '.join(f'{k} {np.median(cb[top] - v[top]):+5.1f} / {np.min(cb[top] - v[top]):+5.1f}' for k, v in bl.items()))
