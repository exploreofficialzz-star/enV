"""Creates the audio fixtures the browser scripts expect (run once, needs numpy)."""
import numpy as np, wave, os
os.makedirs('/tmp/browser', exist_ok=True); os.makedirs('/tmp/e2e/sep/models', exist_ok=True)
fs = 48000; n = fs * 12; f0 = 215.0
phase = 2*np.pi*np.cumsum(np.full(n, f0))/fs; v = np.zeros(n)
for h in range(1, 19):
    if f0*h > fs*0.45: break
    v += (1/h + 0.6*np.exp(-((f0*h-800)/300)**2))*np.sin(h*phase)
v = 0.25*v/3; x = v + 10**(-50/20)*np.random.default_rng(3).standard_normal(n)
w = wave.open('/tmp/browser/mic.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(fs); w.writeframes((np.clip(x, -1, 1)*32767).astype('<i2').tobytes()); w.close()
fs = 44100; t = np.arange(fs*24)/fs; b = np.zeros(len(t))
for i, f in enumerate([130.8, 164.8, 196.0, 146.8, 174.6, 220.0]):
    m = (t >= i*4) & (t < (i+1)*4)
    for h in (1, 2, 3): b[m] += 0.12/h*np.sin(2*np.pi*f*h*t[m])
w = wave.open('/tmp/browser/backing.wav', 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(fs); w.writeframes((np.clip(b*0.8, -1, 1)*32767).astype('<i2').tobytes()); w.close()
open('/tmp/e2e/sep/models/htdemucs_fp16weights.onnx', 'wb').write(np.random.default_rng(5).integers(0, 256, 5_000_000, dtype=np.uint8).tobytes())
print('fixtures written')
