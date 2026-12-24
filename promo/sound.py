#!/usr/bin/env python3
"""The soundtrack, synthesized from the same timeline as the picture: python3 sound.py out.wav (needs numpy and node)."""
import json, subprocess, sys, os, wave
import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
B, T, FOUND = json.loads(subprocess.check_output(['node', '--no-warnings', '--input-type=module', '-e', f"import('file://{here}/timeline.js').then(m=>console.log(JSON.stringify([m.B,m.T,m.FOUND])))"]))
SR, END = 48000, T['stop']
N = int((END + 3) * SR); rng = np.random.default_rng(7)
bus = {k: np.zeros((N, 2)) for k in ('music', 'heart', 'fx', 'send')}

def tt(d): return np.arange(int(d * SR)) / SR
def put(name, t, x, amp=1.0, pan=0.0, send=0.0):
    i = int(round(t * SR)); x = x[: max(0, N - i)]
    if i < 0 or not len(x): return
    s = np.stack([x * np.sqrt((1 - pan) / 2), x * np.sqrt((1 + pan) / 2)], 1) * amp * 1.414
    bus[name][i:i + len(x)] += s
    if send: bus['send'][i:i + len(x)] += s * send
def sweep(f0, f1, d, tau): t = tt(d); return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / tau)) / SR)
def dec(d, tau, a=.002): t = tt(d); return np.minimum(1, t / a) * np.exp(-t / tau) * np.minimum(1, (d - t) / .01)
def band(x, lo, hi):
    X = np.fft.rfft(x, axis=0); f = np.fft.rfftfreq(len(x), 1 / SR); g = 1 / (1 + (f / hi) ** 4) * (1 - 1 / (1 + (f / max(lo, 1)) ** 4))
    return np.fft.irfft(X * (g[:, None] if x.ndim > 1 else g), len(x), axis=0)
def noise(d, lo=20, hi=16000): return band(rng.standard_normal(int(d * SR)), lo, hi)
def saw(f, d, cut0, cut1, tau, det=.004):
    t = tt(d); x = np.zeros(len(t)); cut = cut1 + (cut0 - cut1) * np.exp(-t / tau)
    for q in (1 - det, 1 + det):
        ph = rng.random() * 6.28
        for k in range(1, int(min(40, 9000 / f)) + 1): x += np.sin(2 * np.pi * f * q * k * t + ph * k) / k / (1 + (f * k / cut) ** 4)
    return x * .5
hz = lambda n: 440 * 2 ** ((n - 69) / 12)

def heart(t, a=1.0):
    put('heart', t, sweep(110, 44, .34, .035) * dec(.34, .10), .95 * a); put('heart', t, noise(.03, 60, 900) * dec(.03, .008), .25 * a)
    put('heart', t + .235, sweep(88, 48, .26, .03) * dec(.26, .07), .55 * a)
def slam(t, a=1.0):
    put('fx', t, sweep(150, 33, .9, .07) * dec(.9, .26), .95 * a, send=.12); put('fx', t, noise(.5, 60, 2600) * dec(.5, .07), .55 * a, send=.35); put('fx', t, noise(.12, 2500, 11000) * dec(.12, .02), .25 * a, send=.3)
def bell(t, a=1.0, bend=1.0, pan=.25):
    for f, g, tau in ((1174.7, 1, .32), (1760, .7, .26), (2793, .35, .14), (3951, .2, .08)): put('fx', t, sweep(f, f * bend, .9, .10) * dec(.9, tau), .15 * a * g, pan, .45)
def ping(t, n, a=1.0, pan=0.0):
    x = tt(1.0); f = hz(n); put('fx', t, np.sin(2 * np.pi * f * x + 2.6 * np.exp(-x / .09) * np.sin(2 * np.pi * f * 2.76 * x)) * dec(1.0, .20), .26 * a, pan, .5); put('fx', t, noise(.05, 1500, 9000) * dec(.05, .012), .22 * a, pan, .2)
def zap(t, a=1.0): put('fx', t, sweep(2600, 90, .32, .05) * dec(.32, .09) + .5 * noise(.32, 900, 7000) * dec(.32, .04), .34 * a, .2, .3)
def whoosh(t0, t1, a=1.0, lo=200, hi=5000):
    d = t1 - t0; x = tt(d) / d; put('fx', t0, (noise(d, lo, hi * .35) * (1 - x) + noise(d, lo * 2, hi) * x) * x ** 2.4 * np.minimum(1, (1 - x) * 40), .5 * a, send=.25)
def ticks(t0, chars, rate, a=1.0):
    for i in range(chars):
        if i % 2 == 0 or rate < 45: put('fx', t0 + i / rate, noise(.014, 1400, 6500) * dec(.014, .003), (.075 + .05 * rng.random()) * a, .3 * (rng.random() - .5))

# --- heartbeat: the pulse of the whole film ---
for n in range(int(round(END / B))):
    t = n * B
    if T['freeze'] <= t < T['lie']: continue            # it stops when the program does
    if T['report'] <= t < T['rewound']: continue
    heart(t, .75 if t < T['drop'] else .95 if t < T['end'] else .85)

# --- bass line and drone ---
def pad(t, d, notes, a, cut=500):
    for n in notes:
        x = saw(hz(n), d, cut, cut, 1, .006); u = tt(d); put('music', t, x * np.minimum(1, u / .5) * np.minimum(1, (d - u) / .35), a, .5 * (rng.random() - .5), .25)
def line(t0, t1, pat, cut, a, step=B / 4):
    n = int(round((t1 - t0) / step))
    for i in range(n):
        p = pat[i % len(pat)]
        if p is None: continue
        k = i / max(1, n - 1); c = cut[0] + (cut[1] - cut[0]) * k; g = a[0] + (a[1] - a[0]) * k
        put('music', t0 + i * step, saw(hz(p), .22, c * 2.2, c * .5, .05) * dec(.22, .085, .003), g * (1.15 if i % 4 == 2 else 1), .18 * (-1) ** i, .08)
D = [38, 38, 50, 38, 41, 38, 50, 48]; Bb = [34, 34, 46, 34, 38, 34, 46, 45]; C = [36, 36, 48, 36, 40, 36, 48, 43]; MAJ = [38, 38, 50, 45, 42, 38, 54, 50]; G = [43, 43, 55, 50, 47, 43, 59, 55]
pad(0, T['drop'], [26, 38, 45], .12, 260); pad(T['drop'], T['refuse'] - T['drop'], [26, 38, 41, 45], .12, 480)
line(T['drop'], T['refuse'], D, (180, 1300), (.10, .30))
line(T['refuse'], T['repeat'], D, (900, 1300), (.36, .36)); line(T['repeat'], T['outage'], Bb, (1000, 1700), (.36, .38)); line(T['outage'], T['crash'], C, (1700, 200), (.38, .30)); line(T['crash'], T['freeze'], D, (1500, 2600), (.36, .42))
pad(T['refuse'], T['repeat'] - T['refuse'], [38, 45, 53], .08, 700); pad(T['repeat'], T['outage'] - T['repeat'], [34, 46, 53], .08, 800)
pad(T['lie'], T['report'] - T['lie'], [26, 38, 39, 45], .11, 380)                    # a semitone apart: something's off
line(T['ok'], T['flip'], [38, None, None, None, 50, None, None, None], (600, 700), (.26, .28)); line(T['flip'], T['again'], [38, None, 39, None], (700, 900), (.28, .30)); line(T['again'], T['report'], [38, 39, 50, 39], (800, 2600), (.28, .44))
pad(T['report'], T['fix'] - T['report'], [26, 33, 38], .13, 240)
line(T['key'] + B / 2, T['zero'], MAJ, (400, 1900), (.16, .38)); line(T['zero'], T['found'], G, (1900, 2200), (.38, .38)); half = (T['found'] + T['mended']) / 2; line(T['found'], half, [35, 35, 47, 42, 38, 35, 47, 45], (1000, 1500), (.34, .35)); line(half, T['mended'], [40, 40, 52, 47, 43, 40, 52, 50], (1300, 1900), (.35, .37)); line(T['mended'], T['end'], [45, 45, 57, 52, 49, 45, 61, 57], (1500, 2400), (.35, .38)); pad(T['key'], T['zero'] - T['key'], [38, 45, 54], .08, 700); pad(T['zero'], T['found'] - T['zero'], [43, 50, 59], .09, 1000); pad(T['found'], half - T['found'], [35, 42, 50], .09, 700); pad(half, T['mended'] - half, [40, 47, 55], .09, 800); pad(T['mended'], T['end'] - T['mended'], [33, 45, 52, 61], .09, 1000)
line(T['end'], T['formed'], MAJ, (900, 3000), (.28, .42)); line(T['formed'], T['stop'] - B * 1.0, MAJ, (1900, 500), (.32, .12)); pad(T['formed'], T['stop'] - T['formed'] + .8, [38, 45, 50, 54, 57, 64], .085, 1300)
for a, b, g in ((T['refuse'], T['crash'], 1), (T['bounces'][0], T['formed'], .9)):    # hats and claps
    for i in range(int(round((b - a) / (B / 2)))):
        put('music', a + (i + .5) * B / 2, noise(.05, 6000, 15000) * dec(.05, .014), .16 * g, .3)
        if i % 4 == 2: put('music', a + i * B / 2, noise(.18, 900, 6000) * dec(.18, .045), .26 * g, -.1, .3)

# --- the story, cue by cue ---
for k in T['oks']: bell(k, .55, pan=.4)
ticks(T['pass'], 16, 26); ticks(T['ours'], 12, 26); ticks(T['spawn'] + .1, 19, 26, 1.3); slam(T['spawn'] + .95, .35); ticks(T['spawn'] + 1.0, 22, 60); ticks(T['against'], 35, 45, .8)
put('fx', T['drop'] - .75, sweep(1500, 170, .75, .4) * np.linspace(0, 1, int(.75 * SR)) ** 2, .16, .2, .3)
put('fx', T['drop'], np.sin(2 * np.pi * np.cumsum(220 + 900 * (tt(.18) / .18) ** 2) / SR) * dec(.18, .07), .5, .2, .5); slam(T['drop'], .8); put('fx', T['drop'], noise(.9, 500, 6000) * dec(.9, .16), .22, .2, .5)
for g, t in enumerate(T['splits']):
    for j in range(min(2 ** g, 14)): d = .17; x = tt(d); f0 = 210 * 1.19 ** g * (1 + .25 * rng.random()); put('fx', t + (rng.random() * .13 if j else 0), np.sin(2 * np.pi * np.cumsum(f0 * (1 + 2.2 * (x / d) ** 2)) / SR) * dec(d, .055), .40 / (1 + j * .35), .25 + .7 * (rng.random() - .5), .3)
whoosh(T['refuse'] - .75, T['refuse'], 1.0)
slam(T['refuse'], .75); put('fx', T['block'], sweep(190, 52, .5, .05) * dec(.5, .12), .9, .2, .3); [ping(T['block'] + i * .012, n, .55, .3 * (i - 1)) for i, n in enumerate((62, 63, 69))]; zap(T['block'] + .75, .8)
slam(T['repeat'], .75); d = T['tear'] - T['repeat'] - .45; x = tt(d) / d; crack = (rng.random(len(x)) < .0004 + .006 * x ** 2) * rng.standard_normal(len(x)) * 6
put('fx', T['tear'] - d, band(crack, 500, 7000) * x + noise(d, 300, 2400) * x ** 3 * .5, .42, .25, .2); slam(T['tear'], .7); put('fx', T['tear'], noise(.22, 1200, 9000) * dec(.22, .04), .5, .2, .3); bell(T['tear'], .9); bell(T['tear'] + .16, .9, pan=-.2)
slam(T['outage'], .8); put('fx', T['outage'], sweep(520, 70, 1.5, .55) * dec(1.5, .7, .02), .24, 0, .4); put('fx', T['outage'] + .1, noise(1.3, 60, 420) * np.minimum(1, tt(1.3) / .4) * np.minimum(1, (1.3 - tt(1.3)) / .2), .5)
slam(T['crash'], .8); d = T['cut'] - T['freeze']; put('fx', T['freeze'], np.sin(2 * np.pi * 988 * tt(d)) * np.minimum(1, tt(d) / .004) * np.minimum(1, (d - tt(d)) / .004), .13)
for i in range(7): put('fx', T['freeze'] + i * .027, np.sign(np.sin(2 * np.pi * rng.uniform(90, 1800) * tt(.024))), .20 * (1 - i / 8), rng.uniform(-.6, .6), .15)
flick = [1, 1, .15, 1, .6, .1, .8, .2, .9, .05, .5, 1]; d = T['dark'] - T['cut']; x = tt(d); hum = sum(np.sin(2 * np.pi * 60 * k * x) / k for k in (1, 2, 3, 5, 7)) * np.array(flick)[np.minimum(11, (x * 30).astype(int) % 12)]
slam(T['cut'], .7); put('fx', T['cut'], hum, .30); put('fx', T['dark'], sweep(420, 26, 1.1, .22) * dec(1.1, .40), .75, 0, .5); put('fx', T['dark'], noise(.05, 300, 5000) * dec(.05, .01), .6, 0, .6)
slam(T['lie'], .85); put('fx', T['lie'], hum[: int(.29 * SR)], .22); [zap(T['lie'] + .36 + j * .11, .28) for j in range(5)]
bell(T['ok'], 1.0); ticks(T['ok'], 24, 48, .8); whoosh(T['flip'] - .5, T['flip'], .6); zap(T['flip'], 1.2); bell(T['flip'], .8, .70); put('fx', T['flip'], sweep(140, 45, .4, .05) * dec(.4, .11), .6); ticks(T['flip'], 20, 48, .8); ticks(T['again'], 20, 48, .8)
whoosh(T['again'] + .4, T['land'], .9); slam(T['land'], .9); bell(T['land'], 1.2)
whoosh(T['report'] - .6, T['report'], .8); slam(T['report'], 1.25); [put('fx', T['report'], saw(hz(n), 2.2, 1800, 120, .3) * dec(2.2, .7), .22, p, .5) for n, p in ((26, 0), (38, -.3), (39, .3))]
ticks(T['report'] + .3, 24, 60, 1.2); ticks(T['report'] + .8, 130, 110, .8)
ticks(T['fix'] + .1, 20, 40); ticks(T['fix'] + .4, 34, 60)
put('fx', T['key'], noise(.04, 1200, 8000) * dec(.04, .01), .5, -.3, .3); ping(T['key'], 74, .7, -.2); d = .9; x = tt(d); put('fx', T['key'], sum(np.sin(2 * np.pi * hz(n) * x) for n in (74, 78, 81, 86)) * x * np.exp(-x / .22) * 4, .10, .2, .6)
for t, n, p in zip(T['bounces'], (74, 78, 81, 86, 90), (.6, -.1, 0, .5, .2)): ping(t, n, 1.1, p); put('fx', t, sweep(170, 60, .25, .04) * dec(.25, .07), .55)
slam(T['zero'], 1.0); [ping(T['zero'], n, .5, p) for n, p in ((74, -.3), (78, .3), (81, 0), (62, 0))]
slam(T['found'], .8); ticks(T['found'], 20, 60, .8); n = FOUND['bugs']   # one blip for every bug, then one ping for every fix
for i in range(n): d = .10; x = tt(d); put('fx', T['found'] + i / n * T['tally'], np.sin(2 * np.pi * np.cumsum(260 * 1.045 ** i * (1 + 1.6 * (x / d) ** 2)) / SR) * dec(d, .035), .26, .2 + .5 * (i % 5 - 2) / 2, .25)
ticks(T['found'] + T['tally'] + .05, 24, 60); slam(T['mended'], .95)
for i, name in enumerate(FOUND['projects']): ping(T['names'] + i * B / 4, (71, 74, 78, 74, 76, 79, 83, 79, 78, 83)[i], .34, .3 * (-1) ** i); ticks(T['names'] + i * B / 4, len(name), 90, .8)
for j in range(FOUND['fixed']): ping(T['mended'] + j * .055, (69, 73, 76, 78, 81)[j % 5] + 12 * (j // 5), .42, .15 + .5 * (rng.random() - .5))
ticks(T['mended'] + .9, 14, 40)
whoosh(T['end'] - .1, T['formed'], 1.3, 250, 8000); slam(T['formed'], 1.2); [ping(T['formed'], n, .55, p) for n, p in ((62, 0), (69, -.4), (74, .4), (78, -.2), (86, .2))]; ticks(T['formed'], 38, 60, .8); ticks(T['install'], 39, 60, 1.1); ticks(T['install'] + .8, 23, 60, .5)

# --- mix ---
def hush(x, t0, t1, g=0.0, edge=.004):  # silence a bus between two moments
    e = int(edge * SR); a, b = int(t0 * SR), int(t1 * SR); x[a:b] *= g; x[a - e:a] *= np.linspace(1, g, e)[:, None]
hush(bus['music'], T['freeze'], T['lie']); hush(bus['send'], T['freeze'], T['freeze'] + .02)
duck = np.ones(N)
for n in range(int(round(END / B))): i = int(n * B * SR); m = min(N - i, int(.30 * SR)); duck[i:i + m] = np.minimum(duck[i:i + m], 1 - .55 * np.exp(-np.arange(m) / SR / .09))
bus['music'] *= duck[:, None]
L = int(2.4 * SR); ir = rng.standard_normal((L, 2)) * np.exp(-np.arange(L) / SR / .48)[:, None]; ir = band(ir, 220, 5200); ir /= np.sqrt((ir ** 2).sum(0)); n2 = N + L
wet = np.fft.irfft(np.fft.rfft(bus['send'], n2, axis=0) * np.fft.rfft(ir, n2, axis=0), n2, axis=0)[:N]
dry_cut = np.ones(N); a, b = int(T['freeze'] * SR), int(T['cut'] * SR); dry_cut[a:b] = .15  # the crash is dead air
mix = bus['heart'] * .95 + bus['music'] * .85 + bus['fx'] * .72 + wet * .55 * dry_cut[:, None]
# the rewind is the lie, played backwards and too fast
s0, s1 = int((T['ok'] - B) * SR), int(T['report'] * SR); r0, r1 = int(T['fix'] * SR), int(T['rewound'] * SR); src = mix[s0:s1][::-1]; m = r1 - r0; u = np.arange(m) / m; pos = (u * u * (3 - 2 * u)) * (len(src) - 2); k = pos.astype(int); f = (pos - k)[:, None]
tape = src[k] * (1 - f) + src[k + 1] * f; mix[r0:r1] = mix[r0:r1] * .6 + band(tape, 120, 7000) * .55 * np.minimum(1, np.minimum(u, 1 - u) * 25)[:, None]
mix = mix[: int(END * SR)]; tail = int(.9 * SR); mix[-tail:] *= (np.cos(np.linspace(0, np.pi, tail)) * .5 + .5)[:, None]
mix = band(mix, 24, 17500); mix = np.tanh(mix / np.percentile(np.abs(mix), 99.7) * 1.05) * .86
with wave.open(sys.argv[1], 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
print('%.2f s, peak %.2f' % (len(mix) / SR, np.abs(mix).max()))
