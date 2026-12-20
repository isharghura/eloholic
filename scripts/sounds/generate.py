"""Generate Eloholic's sounds (public/sounds) from scratch: wooden knocks for moves, a sharp double
hit for check, and short marimba notes for promotion, game start and game end. No samples, no recordings.

usage: python3 scripts/sounds/generate.py           (writes public/sounds; needs ffmpeg with libmp3lame)
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from knock import SR, VARIANTS, add, biquad_bp, buf, knock, write

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'sounds')

G4, A4, C5, D5, E5, G5, A5, C6, E6 = 392.0, 440.0, 523.3, 587.3, 659.3, 784.0, 880.0, 1046.5, 1318.5


def struck(rng, f, timbre, gain=1.0):
    """A wooden bar or block struck with a mallet: a knock, then a pitched ring that fades fast.

    timbre: dict(partials=[(ratio, amp, decay ms)], knock=level of the mallet hit, knock_band=multiple of f)
    """
    longest = max(d for _, _, d in timbre['partials'])
    out = buf(longest * 6 + 30)
    for ratio, amp, dec in timbre['partials']:
        ff = f * ratio * rng.uniform(0.997, 1.003)
        ph = rng.uniform(0, 0.4)
        tau = dec / 1000
        for i in range(len(out)):
            t = i / SR
            out[i] += amp * math.sin(2 * math.pi * ff * t + ph) * math.exp(-t / tau) * min(1.0, t / 0.0008)
    # The mallet hitting the wood: a few ms of band-limited noise, so it reads as struck, not synthesized.
    n = int(SR * 0.004)
    burst = [rng.uniform(-1, 1) * math.sin(math.pi * i / n) ** 0.5 for i in range(n)] + [0.0] * (len(out) - n)
    hit = biquad_bp(burst, min(f * timbre['knock_band'], 5000), 0.7)
    pk = max(abs(v) for v in hit) or 1
    add(out, [v / pk for v in hit], gain=timbre['knock'])
    pk = max(abs(v) for v in out) or 1
    return [v / pk * gain for v in out]


# Warm and round: a rosewood bar and a soft mallet. The upper partial is tuned two octaves up, as a marimba's is.
MARIMBA = dict(octave=1.0, seed=5, knock=0.7, knock_band=2.2, partials=[(1, 1.0, 80), (3.98, 0.5, 28), (9.7, 0.16, 9)])


def tick(rng, f, gain=1.0):
    """A dry clock tick: a tiny woodblock."""
    return struck(rng, f, dict(knock=0.9, knock_band=1.5, partials=[(1, 1.0, 9), (1.6, 0.5, 6), (2.9, 0.25, 4)]), gain)


def seq(rng, timbre, notes, tail_ms=120):
    """notes: [(time ms, freq, gain)]"""
    o = timbre['octave']
    longest = max(d for _, _, d in timbre['partials'])
    out = buf(max(t for t, _, _ in notes) + longest * 6 + tail_ms)
    for t, f, g in notes:
        add(out, struck(rng, f * o, timbre, g), t)
    return out


def noise(rng, ms, tau_ms, attack_ms=0.3):
    """White noise that dies away: the raw material for cracks and snaps."""
    out = buf(ms)
    for i in range(len(out)):
        t = i / SR
        out[i] = rng.uniform(-1, 1) * math.exp(-t / (tau_ms / 1000)) * min(1, t / (attack_ms / 1000))
    return out


def check_hit(move_pcm):
    """Check, "ta-TAK": the piece lands lightly, then a loud, bright knock with a dry crack 70 ms behind it.
    Brightness and rhythm both set it apart from a move, so it reads even on phone and laptop speakers."""
    snap = biquad_bp(noise(random.Random(3), 60, 7), 3200, 1.1)
    pk = max(abs(v) for v in snap) or 1
    v = VARIANTS['classic']
    hi = knock(random.Random(9), [(f * 1.9, a) for f, a in v['cap']], click_ms=1.8, click_band=(1900, .9), ring_db=-3, tau_ms=10,
               thump=(0, 0, 0, 1), length_ms=200, air=1.2)
    out = buf(350)
    add(out, move_pcm, 0, 0.6)
    add(out, hi, 70)
    add(out, [x / pk for x in snap], 70, 0.4)
    return out


def with_clack(rng, move_pcm, timbre, notes, lead_gain=1.0):
    """The piece lands (the approved Classic knock), then the notes."""
    out = seq(rng, timbre, notes)
    add(out, move_pcm, 0, lead_gain)
    return out


def decode(path):
    import array, subprocess
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 's16le', '-'], capture_output=True, check=True).stdout
    a = array.array('h'); a.frombytes(raw)
    return [x / 32768 for x in a]


def pieces(out):
    """Move, capture and castle: the wooden knock."""
    v = VARIANTS['classic']
    rng = random.Random(v['seed'])
    mk_move = lambda shift=1.0, gain=1.0: [x * gain for x in knock(rng, [(f * shift, a) for f, a in v['move']], click_band=v['click'], ring_db=v['move_ring'], tau_ms=v['move_tau'], thump=v['move_thump'], length_ms=130)]
    mk_cap = lambda: knock(rng, v['cap'], click_ms=3.0, click_band=(v['click'][0] * 1.35, .8), ring_db=v['cap_ring'], tau_ms=v['cap_tau'], thump=v['cap_thump'], length_ms=220, air=0.6)
    write(mk_move(), f'{out}/move.mp3')
    # Capture: a hard, bright hit, then a lighter second knock right behind it.
    cap = buf(300)
    add(cap, mk_cap(), 0, 1.0)
    add(cap, mk_move(1.2), 36, 0.5)
    write(cap, f'{out}/capture.mp3')
    # Castle: king, then rook.
    cas = buf(280)
    add(cas, mk_move(1.0), 0, 0.95)
    add(cas, mk_move(0.9), 105, 1.0)
    write(cas, f'{out}/castle.mp3')


def build(out):
    os.makedirs(out, exist_ok=True)
    pieces(out)
    move = decode(f'{out}/move.mp3')
    tm = MARIMBA
    rng = random.Random(tm['seed'])
    # Check: ta-TAK.
    write(check_hit(move), f'{out}/check.mp3')
    # The old check note, made and thrown away: it keeps rng where it was, so the sounds below stay as approved.
    struck(rng, G5 * tm['octave'], tm)
    # Promote: the piece lands, then two quick notes up.
    write(with_clack(rng, move, tm, [(70, C5, 0.6), (150, G5, 0.75)], 0.9), f'{out}/promote.mp3')
    # Game start (also "review ready" and "puzzle solved"): two notes, stepping up.
    write(seq(rng, tm, [(0, G4, 0.85), (140, C5, 1.0)]), f'{out}/start.mp3', -5)
    # Checkmate / win: four quick notes climbing to the top.
    write(seq(rng, tm, [(0, C5, 0.75), (85, E5, 0.8), (170, G5, 0.9), (275, C6, 1.0)], 200), f'{out}/checkmate.mp3', -4)
    # Loss: three notes walking down, slower and softer.
    write(seq(rng, tm, [(0, E5, 0.8), (170, C5, 0.75), (360, A4, 0.8)], 200), f'{out}/defeat.mp3', -6)
    # Draw: the same note twice. Nobody went up or down.
    write(seq(rng, tm, [(0, D5, 0.9), (170, D5, 0.8)]), f'{out}/draw.mp3', -6)
    # Low time: a clock. Tick, tock, tick, tock.
    lt = buf(620)
    for k, (t, f) in enumerate(((0, 1900), (130, 1500), (300, 1900), (430, 1500))):
        add(lt, tick(rng, f, 0.95 if k % 2 == 0 else 0.8), t)
    write(lt, f'{out}/lowtime.mp3', -7)
    print('wrote', sorted(os.listdir(out)))


if __name__ == '__main__':
    build(sys.argv[1] if len(sys.argv) > 1 else OUT)
