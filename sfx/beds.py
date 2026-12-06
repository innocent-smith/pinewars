"""Seamless loops for the beds under play (wind, rain, river, evening insects), cut from recordings.

python3 beds.py [out] [only ...]   # out: beds_1 unless told otherwise; only: beds (river) or loops (river_wyre) to cut

The sources are listed in sources/freesound.tsv (bed, Freesound id, user id, key, title, author) and sit in
sources/freesound/ as Freesound's high-quality previews (OGG), all CC0. Each becomes <out>/<bed>_<key>.wav: one channel
(the runtime spreads it into stereo by playing it twice, half a loop apart), its rumble below the bed's floor taken off,
the steadiest stretch of the recording (fewest sudden events: a bird, a knock, a voice) LOOP seconds long, with the
FADE seconds after it crossfaded over its start so the end runs into the beginning, its thumps pressed down, and its
peak at -1 dBFS. Loudness is set later, in floating point: the lab's Match (and tools/ship-sounds.mjs) bring every bed
to one ear-weighted level (client/src/lab-picks.js bedLoudness), which the game scales to where the noise version sat.
The sound lab's Load a folder puts each on its bed as an option named for the key.
"""
import csv, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfiltfilt, lfilter

HERE = os.path.dirname(os.path.abspath(__file__))
SR = 44100
LOOP = {'wind': 40, 'rain': 30, 'river': 30, 'evening': 30}
FADE = 3.0
FLOOR = {'wind': 60, 'rain': 90, 'river': 50, 'evening': 250}  # Hz: below this is rumble, traffic, handling
BED_LOUD = 0.025  # (client/src/lab-picks.js: only for the report, how much Match will raise each)
TAME_DB = 12  # thumps more than this over the loop's level are pressed down (wind buffeting the microphone)
CLICK_DB = 18  # clicks (a drop right on the microphone, a twig) more than this over the moment around them come down to it


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def weighted(x):
    """The lab's ear weighting: a gentle high-pass at 110 Hz, and the top above 1500 Hz lifted."""
    k1 = 1 - np.exp(-2 * np.pi * 110 / SR); k2 = 1 - np.exp(-2 * np.pi * 1500 / SR)
    hp = lfilter([k1], [1, -(1 - k1)], x); y = x - hp
    lo = lfilter([k2], [1, -(1 - k2)], y)
    return y + (y - lo) * 0.6


def loudness(x):
    return float(np.sqrt(np.mean(weighted(x) ** 2)))


def frames_db(x, secs):
    n = int(SR * secs); m = len(x) // n
    f = x[: m * n].reshape(m, n)
    return 20 * np.log10(np.sqrt(np.mean(f ** 2, axis=1)) + 1e-9), 20 * np.log10(np.max(np.abs(f), axis=1) + 1e-9)


def best_window(x, length, bed):
    """Where a stretch `length` seconds long is steadiest: few sudden events, not much swing in level."""
    w = weighted(x)
    rms, _ = frames_db(w, 0.4)
    burst, _ = frames_db(w, 0.02)
    margin = 2.0  # the previews fade in and out
    starts = np.arange(margin, len(x) / SR - length - margin, 0.5)
    if not len(starts):
        return margin, {}
    best = None
    for s in starts:
        r = rms[int(s / 0.4): int((s + length) / 0.4)]
        p = burst[int(s / 0.02): int((s + length) / 0.02)]
        med = np.median(r)
        events = int(np.sum(p - med > 10))
        swing = float(np.percentile(r, 95) - np.percentile(r, 5))
        score = events + swing * (0.3 if bed == 'wind' else 1.0)
        if best is None or score < best[0]:
            best = (score, s, {'events': events, 'swing_db': round(swing, 1)})
    return best[1], best[2]


def make(row, out):
    bed, key = row['bed'], row['key']
    src = os.path.join(HERE, 'sources', 'freesound', f"{bed}_{key}_{row['id']}.ogg")
    if not os.path.exists(src):
        print(f'  missing {src}')
        return
    st = decode(src)
    sos = butter(4, FLOOR[bed], 'highpass', fs=SR, output='sos')
    # One channel: the one with less rumble (wind on the microphone, traffic), so nothing comb-filters in a mix-down.
    lows = [np.mean(sosfiltfilt(butter(4, 150, 'lowpass', fs=SR, output='sos'), st[:, c]) ** 2) / (np.mean(st[:, c] ** 2) + 1e-12) for c in (0, 1)]
    x = sosfiltfilt(sos, st[:, int(np.argmin(lows))])
    x -= x.mean()
    length = min(LOOP[bed], len(x) / SR - FADE - 4.5)
    s, info = best_window(x, length + FADE, bed)
    a, n, f = int(s * SR), int(length * SR), int(FADE * SR)
    seg = x[a: a + n + f]
    y = seg[:n].copy()
    t = np.arange(f) / f
    # Equal power: the two are unrelated noise, so their powers add.
    y[:f] = seg[:f] * np.sin(t * np.pi / 2) + seg[n: n + f] * np.cos(t * np.pi / 2)
    y = declick(tame(y))
    crest = 20 * np.log10(np.max(np.abs(y)) / loudness(y))
    y *= 10 ** (-1 / 20) / np.max(np.abs(y))
    match = 20 * np.log10(BED_LOUD / loudness(y))
    seam = np.concatenate([y[-int(0.05 * SR):], y[: int(0.05 * SR)]])
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2')
    path = os.path.join(out, f'{bed}_{key}.wav')
    write_wav(path, pcm)
    cen = spectral_centroid(y)
    print(f"  {bed}_{key}.wav  {length:4.1f} s from {s:5.1f} s of {len(x) / SR:5.0f} s  events {info.get('events')}  swing {info.get('swing_db')} dB  "
          f"crest {crest:4.1f} dB  match {match:+5.1f} dB  centre {cen:5.0f} Hz  seam {20 * np.log10(np.sqrt(np.mean(seam ** 2)) / np.sqrt(np.mean(y ** 2))):+.1f} dB")


def tame(y):
    """A slow, soft compressor over the loop's own level: thumps come down, the texture stays. (Run round the loop,
    so the seam gets the same treatment as the rest.)"""
    env = np.abs(np.concatenate([y[-SR:], y]))
    att, rel = np.exp(-1 / (0.005 * SR)), np.exp(-1 / (0.25 * SR))
    e = np.empty_like(env); v = 0.0
    for i, a in enumerate(env):
        v = a + (v - a) * (att if a > v else rel); e[i] = v
    e = e[SR:]
    thr = np.sqrt(np.mean(y ** 2)) * 1.4 * 10 ** (TAME_DB / 20)
    g = np.where(e > thr, (thr / np.maximum(e, 1e-12)) ** 0.75, 1.0)
    return y * g


def declick(y):
    """Spikes a few samples long, far above the 50 ms around them, brought down to CLICK_DB over it. Only the spike is
    touched (a 3 ms window), so nothing ducks after it. Run round the loop."""
    from scipy.ndimage import uniform_filter1d, minimum_filter1d
    loc = np.sqrt(uniform_filter1d(y ** 2, int(0.05 * SR), mode='wrap')) + 1e-9
    g = np.minimum(1.0, 10 ** (CLICK_DB / 20) * loc / (np.abs(y) + 1e-12))
    g = minimum_filter1d(g, int(0.003 * SR), mode='wrap')
    g = uniform_filter1d(g, int(0.0015 * SR), mode='wrap')
    return y * g


def spectral_centroid(y):
    X = np.abs(np.fft.rfft(y)) ** 2; fr = np.fft.rfftfreq(len(y), 1 / SR)
    return float((fr * X).sum() / X.sum())


def write_wav(path, pcm):
    import wave
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())


if __name__ == '__main__':
    args = sys.argv[1:]
    with open(os.path.join(HERE, 'sources', 'freesound.tsv')) as fh:
        rows = list(csv.DictReader(fh, delimiter='\t'))
    names = {r['bed'] for r in rows} | {f"{r['bed']}_{r['key']}" for r in rows}
    out = os.path.join(HERE, args.pop(0) if args and args[0] not in names else 'beds_1')
    os.makedirs(out, exist_ok=True)
    for row in rows:
        if not args or row['bed'] in args or f"{row['bed']}_{row['key']}" in args:
            make(row, out)
