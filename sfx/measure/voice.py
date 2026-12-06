"""How organic a voice is, by the numbers: python3 sfx/measure/voice.py <folder or files...>

For the loud, voiced stretch of each file (frames within 25 dB of its loudest whose pitch is clear):
- f0: median pitch, and its range over the call
- jitter: how much the pitch wanders from one 5 ms frame to the next (median %), after taking out the slow contour
- hnr: harmonics to noise (dB); synthetic voices sit high and steady, real throats lower and changing
- stall: share of the call where the pitch holds still (under 2% a tenth of a second); a contour that parks on set points
- am: how regular the loudness flutter is between 15 and 90 Hz (peak over median of the envelope's spectrum); a sine
  growl stands out as one sharp line
- hi: share of energy above 3 kHz
Folder arguments are grouped by sound (the name before _NN) and averaged over takes.
"""
import glob, os, re, sys, wave
import numpy as np


def read(p):
    with wave.open(p) as w:
        n, ch, sw, sr = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate(); b = w.readframes(n)
    if sw == 2: x = np.frombuffer(b, '<i2') / 32768
    else:
        a = np.frombuffer(b, np.uint8).reshape(-1, sw).astype(np.int32); x = a[:, -3] | (a[:, -2] << 8) | (a[:, -1] << 16)
        x = np.where(x >= 1 << 23, x - (1 << 24), x) / float(1 << 23)
    return x.reshape(-1, ch).mean(1), sr


def measure(x, sr, lo=60, hi=1500):
    win, hop = int(0.03 * sr), int(0.005 * sr)
    frames = range(0, len(x) - win, hop)
    rms = np.array([np.sqrt(np.mean(x[i:i + win] ** 2)) + 1e-9 for i in frames])
    loud = 20 * np.log10(rms / rms.max()) > -25
    f0, r = np.full(len(rms), np.nan), np.zeros(len(rms))
    tmin, tmax = int(sr / hi), int(sr / lo)
    for j, i in enumerate(frames):
        if not loud[j] or i + win + tmax >= len(x): continue
        s = x[i:i + win + tmax]                          # YIN: the difference of the frame with itself, delayed
        d = np.array([np.sum((s[:win] - s[t:t + win]) ** 2) for t in range(tmax)])
        cm = d[1:] * np.arange(1, tmax) / (np.cumsum(d[1:]) + 1e-12); cm = np.concatenate([[1], cm])
        below = np.nonzero(cm[tmin:] < 0.2)[0]
        k = tmin + (below[0] if len(below) else int(np.argmin(cm[tmin:])))
        while k + 1 < tmax and cm[k + 1] < cm[k]: k += 1
        r[j] = 1 - min(cm[k], 1)
        if cm[k] < 0.35:
            y0, y1, y2 = cm[k - 1], cm[k], cm[k + 1] if k + 1 < tmax else cm[k]; dd = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2 + 1e-12)
            f0[j] = sr / (k + max(-1, min(1, dd)))
    v = ~np.isnan(f0)
    out = {'voiced': v.mean() / max(loud.mean(), 1e-9)}
    if v.sum() >= 6:
        lf = np.log(f0[v]); w9 = min(9, len(lf) - (1 - len(lf) % 2)); smooth = np.convolve(lf, np.ones(w9) / w9, 'same')
        out['f0'] = float(np.median(f0[v])); out['range'] = float(np.exp(lf.max() - lf.min()))
        out['jitter'] = float(100 * np.median(np.abs(np.diff(lf - smooth))))
        rr = np.clip(r[v], 1e-3, 0.999); out['hnr'] = float(np.median(10 * np.log10(rr / (1 - rr))))
        step = int(0.1 / 0.005); still = [abs(lf[i + step] - lf[i]) < 0.02 for i in range(len(lf) - step)]
        out['stall'] = float(np.mean(still)) if still else np.nan
    seg = x[np.repeat(loud, hop)[:len(x)].nonzero()[0]] if loud.any() else x
    env = np.abs(seg); k = int(sr / 300); env = np.convolve(env, np.ones(k) / k, 'same')[::k // 2 or 1]
    esr = sr / (k // 2 or 1); env = env - env.mean()
    if len(env) > 32:
        E = np.abs(np.fft.rfft(env * np.hanning(len(env)))); fr = np.fft.rfftfreq(len(env), 1 / esr); band = (fr > 15) & (fr < 90)
        out['am'] = float(E[band].max() / (np.median(E[band]) + 1e-12)) if band.sum() > 4 else np.nan
    X = np.abs(np.fft.rfft(seg)) ** 2; fr = np.fft.rfftfreq(len(seg), 1 / sr); out['hi'] = float(100 * X[fr > 3000].sum() / X.sum())
    return out


def row(name, ms):
    keys = ['f0', 'range', 'jitter', 'hnr', 'stall', 'am', 'hi', 'voiced']
    m = {k: np.nanmean([d.get(k, np.nan) for d in ms]) for k in keys}
    print('%-30s f0 %5.0f  range %4.2f  jitter %4.2f%%  hnr %5.1f  stall %4.2f  am %5.1f  hi %4.1f%%  voiced %4.2f  (%d)' % (
        name, m['f0'], m['range'], m['jitter'], m['hnr'], m['stall'], m['am'], m['hi'], m['voiced'], len(ms)))


groups = {}
for a in sys.argv[1:]:
    files = sorted(glob.glob(a + '/*.wav')) if os.path.isdir(a) else [a]
    for f in files:
        spec = None
        if ':' in os.path.basename(f): f, spec = f.rsplit(':', 1)
        x, sr = read(f)
        if spec: s, e = map(float, spec.split('-')); x = x[int(s * sr):int(e * sr)]
        key = re.sub(r'_\d+$', '', os.path.splitext(os.path.basename(f))[0]) if os.path.isdir(a) else os.path.basename(f) + (':' + spec if spec else '')
        groups.setdefault(key, []).append(measure(x, sr))
for k, ms in groups.items(): row(k, ms)
