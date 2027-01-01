"""Normalize and loop the supplied Sound take. No additional music."""
import sys
from pathlib import Path
import numpy as np
from scipy.signal import butter,sosfilt,resample_poly
from scipy.io import wavfile
rate,take=wavfile.read(sys.argv[1])
signal=sosfilt(butter(3,32,fs=rate,btype='high',output='sos'),take.astype(float).mean(axis=1))
loops=[]
for start in [1,5,9]:
    data=resample_poly(signal[start*rate:(start+3)*rate],24000,rate)
    ramp=np.linspace(0,1,4800)
    data[:4800]=data[-4800:]*(1-ramp)+data[:4800]*ramp
    data=data[:-4800]
    loops.append(np.clip(data/np.std(data)*6000,-29500,29500).astype('<i2'))
wavfile.write(Path(__file__).resolve().parents[1]/'assets'/'motor.wav',24000,np.concatenate(loops))
