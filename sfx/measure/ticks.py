"""Count distinct ticks in each option of one or more renders (python3 measure/ticks.py jingle_4 jingle_5): local peaks of the high band's 1 ms level, at least GAP ms apart, within
30 dB of the file's loudest, that rise by RISE dB over the ms before them."""
import glob, os, sys, wave
import numpy as np
def read(p):
    with wave.open(p) as w:
        n, ch, sw = w.getnframes(), w.getnchannels(), w.getsampwidth(); sr = w.getframerate(); b = w.readframes(n)
    a = np.frombuffer(b, np.uint8).reshape(-1, sw).astype(np.int32)
    x = a[:, 0] | (a[:, 1] << 8) | (a[:, 2] << 16); x = np.where(x >= 1 << 23, x - (1 << 24), x) / float(1 << 23)
    return x.reshape(-1, ch).mean(1), sr
def ticks(x, sr, rise_db, gap_ms, back_ms):
    y = np.diff(x); f = int(0.001 * sr); e = np.sqrt(np.convolve(y * y, np.ones(f) / f, 'same'))
    thr, gap, back, k, n, last = e.max() * 10 ** (-30 / 20), int(gap_ms * sr / 1000), int(back_ms * sr / 1000), 10 ** (rise_db / 20), 0, -10**9
    for i in range(1, len(e) - 1):
        if e[i] > thr and e[i] >= e[i - 1] and e[i] > e[i + 1] and i - last >= gap and e[i] > k * e[max(0, i - back)]:
            n += 1; last = i
    return n
for folder in sys.argv[1:]:
    for opt in sorted({os.path.basename(f).rsplit('_', 1)[0] for d in sys.argv[1:] for f in glob.glob(d + '/master/*.wav')}):
        fs = sorted(glob.glob(f'{folder}/master/{opt}_0*.wav'))
        strict = [ticks(*read(p), 6, 4, 3) for p in fs]; loose = [ticks(*read(p), 3, 3, 2) for p in fs]
        print(f'{folder} {opt:18s} strict {strict} mean {np.mean(strict):4.1f} | loose {loose} mean {np.mean(loose):4.1f}')
