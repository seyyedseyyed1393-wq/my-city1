import os
import wave
import numpy as np

OUT_DIR = "/workspace/assets/audio"
os.makedirs(OUT_DIR, exist_ok=True)
SR = 44100


def write_wav(name, samples):
    samples = np.clip(samples, -1.0, 1.0)
    data = (samples * 32767.0).astype(np.int16)
    path = os.path.join(OUT_DIR, name)
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(data.tobytes())
    print(f"Wrote {path} ({len(samples)/SR:.2f}s)")


def tone(freq, dur, wave_type="sine", decay=8.0, start_freq=None):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    if start_freq is not None:
        freqs = np.linspace(start_freq, freq, len(t))
        phase = 2 * np.pi * np.cumsum(freqs) / SR
    else:
        phase = 2 * np.pi * freq * t
    if wave_type == "sine":
        s = np.sin(phase)
    elif wave_type == "tri":
        s = 2 * np.abs(2 * (phase / (2 * np.pi) - np.floor(phase / (2 * np.pi) + 0.5))) - 1
    elif wave_type == "square":
        s = np.sign(np.sin(phase)) * 0.6
    else:
        s = np.sin(phase)
    env = np.exp(-decay * t) * np.minimum(1.0, t / 0.004)
    return s * env


def noise(dur, decay=10.0, lp_alpha=0.25):
    n = int(SR * dur)
    rng = np.random.default_rng(42)
    raw = rng.uniform(-1.0, 1.0, n)
    out = np.zeros(n)
    acc = 0.0
    for i in range(n):
        acc += lp_alpha * (raw[i] - acc)
        out[i] = acc
    t = np.linspace(0, dur, n, endpoint=False)
    return out * np.exp(-decay * t)


def main():
    # UI click
    write_wav("click.wav", 0.35 * tone(880, 0.06, "tri", decay=45, start_freq=1100))

    # Place building: woody thud + bright confirmation chime
    thud = 0.55 * tone(95, 0.18, "sine", decay=16, start_freq=170) + 0.25 * noise(0.18, decay=18, lp_alpha=0.18)
    chime = np.concatenate([np.zeros(int(SR * 0.04)), 0.35 * tone(523.25, 0.14, "tri", decay=14)])
    n = max(len(thud), len(chime))
    mix = np.zeros(n)
    mix[:len(thud)] += thud
    mix[:len(chime)] += chime
    write_wav("place.wav", mix)

    # Upgrade / unlock fanfare (rising triad)
    u1 = tone(523.25, 0.18, "tri", decay=10)
    u2 = tone(659.25, 0.18, "tri", decay=10)
    u3 = tone(783.99, 0.28, "tri", decay=8)
    u4 = tone(1046.5, 0.36, "sine", decay=6)
    upg = np.zeros(int(SR * 0.55))
    for idx, seg in enumerate([u1, u2, u3, u4]):
        st = int(idx * 0.075 * SR)
        end = min(len(upg), st + len(seg))
        upg[st:end] += 0.35 * seg[:end - st]
    write_wav("upgrade.wav", upg)

    # Collect coins/resources
    c1 = tone(987.77, 0.12, "sine", decay=16)
    c2 = tone(1318.51, 0.22, "sine", decay=10)
    col = np.zeros(int(SR * 0.30))
    col[:len(c1)] += 0.38 * c1
    st = int(0.065 * SR)
    col[st:st + len(c2)] += 0.42 * c2
    write_wav("collect.wav", col)

    # Train soldier
    tr = 0.4 * tone(330, 0.12, "square", decay=14)
    tr2 = 0.4 * tone(440, 0.18, "tri", decay=10)
    train = np.zeros(int(SR * 0.28))
    train[:len(tr)] += tr
    st = int(0.08 * SR)
    train[st:st + len(tr2)] += tr2
    write_wav("train.wav", train)

    # Cannon / shot
    shot = 0.65 * tone(75, 0.22, "sine", decay=14, start_freq=240) + 0.50 * noise(0.22, decay=15, lp_alpha=0.35)
    write_wav("cannon.wav", shot)

    # Hit impact
    hit = 0.45 * tone(140, 0.10, "tri", decay=28, start_freq=320) + 0.35 * noise(0.10, decay=26, lp_alpha=0.4)
    write_wav("hit.wav", hit)

    # Building explode / destroy
    exp = 0.70 * tone(52, 0.55, "sine", decay=5.5, start_freq=140) + 0.65 * noise(0.55, decay=4.5, lp_alpha=0.22)
    write_wav("explode.wav", exp)

    # Victory chord
    notes = [523.25, 659.25, 783.99, 1046.5]
    vic = np.zeros(int(SR * 0.95))
    for i, f in enumerate(notes):
        seg = tone(f, 0.55, "tri", decay=4.0)
        st = int(i * 0.11 * SR)
        end = min(len(vic), st + len(seg))
        vic[st:end] += 0.30 * seg[:end - st]
    write_wav("victory.wav", vic)

    # Defeat chord
    dnotes = [392.0, 349.23, 311.13, 261.63]
    dfn = np.zeros(int(SR * 0.85))
    for i, f in enumerate(dnotes):
        seg = tone(f, 0.45, "tri", decay=4.5)
        st = int(i * 0.13 * SR)
        end = min(len(dfn), st + len(seg))
        dfn[st:end] += 0.30 * seg[:end - st]
    write_wav("defeat.wav", dfn)

    # Coin transfer chime
    tnotes = [783.99, 987.77, 1174.66, 1567.98]
    trn = np.zeros(int(SR * 0.50))
    for i, f in enumerate(tnotes):
        seg = tone(f, 0.24, "sine", decay=10.0)
        st = int(i * 0.055 * SR)
        end = min(len(trn), st + len(seg))
        trn[st:end] += 0.28 * seg[:end - st]
    write_wav("coin_transfer.wav", trn)


if __name__ == "__main__":
    main()
