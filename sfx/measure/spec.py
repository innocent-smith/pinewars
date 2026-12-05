"""Each variant's peak, spectral centroid, share of energy below 1 kHz and above 5 kHz, and when it peaks:
python3 measure/spec.py jingle_5. Or how two files differ: python3 measure/spec.py cmp a.wav b.wav (a pure gain
change shows a tiny residual)."""
import numpy as np, wave, glob, os, sys
def rd(f):
    w=wave.open(f); n=w.getnframes(); sw=w.getsampwidth(); sr=w.getframerate(); raw=w.readframes(n)
    if sw==2: x=np.frombuffer(raw,'<i2')/32768
    elif sw==3:
        b=np.frombuffer(raw,np.uint8).reshape(-1,3); x=(b[:,0].astype(np.int32)|(b[:,1].astype(np.int32)<<8)|(b[:,2].astype(np.int32)<<16)); x=np.where(x>=1<<23,x-(1<<24),x)/2**23
    else: x=np.frombuffer(raw,'<i4')/2**31
    return x.reshape(-1,w.getnchannels()).mean(1), sr
if __name__ == '__main__' and sys.argv[1]=='cmp':
    a,_=rd(sys.argv[2]); b,_=rd(sys.argv[3]); n=min(len(a),len(b)); r=np.dot(a[:n],b[:n])/np.dot(a[:n],a[:n])
    print('len',len(a),len(b),'gain ratio %.4f'%r,'residual %.2e'%np.abs(b[:n]-r*a[:n]).max()); sys.exit()
for d in (sys.argv[1:] if __name__ == '__main__' else []):
    for f in sorted(glob.glob(d+'/master/*.wav')):
        x,sr=rd(f); X=np.abs(np.fft.rfft(x))**2; fr=np.fft.rfftfreq(len(x),1/sr)
        c=(X*fr).sum()/X.sum(); lo=X[fr<1000].sum()/X.sum(); hi=X[fr>5000].sum()/X.sum()
        print('%-28s peak %5.1f dBFS  centroid %5.0f  <1k %4.1f%%  >5k %4.1f%%  peak at %3.0f ms'%(os.path.basename(f),20*np.log10(np.abs(x).max()),c,100*lo,100*hi,1000*np.abs(x).argmax()/sr))
