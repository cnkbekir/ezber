"""Ölçüm seti: açık hafız kayıtlarından (api.quran.com, kelime zamanlarıyla) temiz ve bilerek hatalı okumalar üretir.

Kullanım: npm run text && python3 scripts/bench-set.py [dev|held]    (ffmpeg ve curl gerekir)
Çıktı: e2e-wav/bench/<set>/*.pcm (16 kHz mono s16le) ve <set>.json. Sonraki adım: scripts/bench.mjs.
dev: eşikler buna bakılarak seçildi. held: başka sureler ve hafızlar; yalnız doğrulamak için, ayar yaparken bakma.
Türler: clean; omit (bir kelime kesildi); wrong (bir kelimenin yerine başka kelime); skip (bir ayet yok);
repeat (son kelimeler yinelendi, hata değildir).
"""
import array
import json
import random
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

RATE = 16000
SETS = {
    'dev': (
        {6: 'husary', 7: 'alafasy', 9: 'minshawi', 4: 'shatri', 3: 'sudais'},
        [(1, 1, 7), (104, 1, 9), (67, 1, 6), (78, 1, 16), (36, 1, 12), (112, 1, 4), (114, 1, 6), (18, 1, 5), (55, 1, 13), (93, 1, 11)],
        ('clean', 'skip', 'omit', 'wrong', 'repeat'),
    ),
    'held': (
        {5: 'rifai', 10: 'shuraym', 6: 'husary', 7: 'alafasy', 9: 'minshawi'},
        [(56, 1, 14), (87, 1, 10), (99, 1, 8), (101, 1, 11), (103, 1, 3), (91, 1, 15), (97, 1, 5), (2, 1, 5), (19, 1, 6), (88, 1, 12)],
        ('clean', 'omit', 'wrong'),
    ),
}
ROOT = Path(__file__).resolve().parent.parent
BENCH = ROOT / 'e2e-wav' / 'bench'


def fetch(url, path):
    if not path.exists():
        tmp = path.with_suffix('.part')
        subprocess.run(['curl', '-sfL', '--retry', '3', '-m', '60', '-o', tmp, url], check=True)
        tmp.rename(path)
    return path


def decode(path):
    cmd = ['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 's16le', '-']
    return array.array('h', subprocess.run(cmd, capture_output=True, check=True).stdout)


def faded(pcm, n=160):
    """Kesim yerlerinde tık sesi olmasın: 10 ms yumuşatma."""
    pcm = pcm[:]
    n = min(n, len(pcm) // 2)
    for i in range(n):
        pcm[i] = pcm[i] * i // n
        pcm[-1 - i] = pcm[-1 - i] * i // n
    return pcm


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else 'dev'
    reciters, passages, kinds = SETS[name]
    raw, out = BENCH / 'raw', BENCH / name
    raw.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    text = {s: json.loads((ROOT / f'public/text/{s}.json').read_text())['ayahs'] for s, _, _ in passages}
    manifest = []
    for rid, reciter in reciters.items():
        url, seg = {}, {}
        for s, _, _ in passages:
            api = f'https://api.quran.com/api/v4/recitations/{rid}/by_chapter/{s}?fields=segments&per_page=50'
            for f in json.loads(fetch(api, raw / f'{rid}-{s}.json').read_text())['audio_files']:
                key = (s, int(f['verse_key'].split(':')[1]))
                u = f['url']
                url[key] = 'https:' + u if u.startswith('//') else u if u.startswith('http') else f'https://verses.quran.com/{u}'
                seg[key] = {x[1]: (x[2], x[3]) for x in f['segments'] or [] if len(x) >= 4}
        need = [(s, a) for s, f, t in passages for a in range(f, t + 1)]
        with ThreadPoolExecutor(6) as pool:
            audio = dict(zip(need, pool.map(lambda k: decode(fetch(url[k], raw / f'{rid}-{k[0]}-{k[1]}.mp3')), need)))

        for s, first, last in passages:
            rnd = random.Random(f'{rid}-{s}')
            ayahs = range(first, last + 1)
            count = lambda a: len(text[s][a - 1])

            def emit(kind, parts, truth=None):
                if kind not in kinds:
                    return
                pcm = array.array('h', [0] * int(RATE * 0.6))
                word_end = {}
                for a, start, end, words in parts:
                    lo = start * RATE // 1000
                    piece = audio[s, a][lo:] if end is None else audio[s, a][lo : end * RATE // 1000]
                    for w in words:
                        if w in seg[s, a]:
                            word_end[f'{a}:{w}'] = round((len(pcm) + seg[s, a][w][1] * RATE / 1000 - lo) / RATE * 1000)
                    pcm.extend(faded(piece) if start or end is not None else piece)
                pcm.extend([0] * int(RATE * 1.5))
                file = out / f'{reciter}-{s}-{kind}.pcm'
                file.write_bytes(pcm.tobytes())
                manifest.append({'id': file.stem, 'kind': kind, 'surah': s, 'fromAyah': first, 'toAyah': last,
                                 'truth': truth, 'wordEnd': word_end, 'sec': len(pcm) / RATE})  # fmt: skip

            full = lambda a: (a, 0, None, range(1, count(a) + 1))
            swap = lambda ayah, parts: [p for a in ayahs for p in (parts if a == ayah else [full(a)])]
            emit('clean', [full(a) for a in ayahs])
            if last - first >= 3:
                gone = rnd.choice(ayahs[1:-1])
                emit('skip', [full(a) for a in ayahs if a != gone], {'ayah': gone, 'word': 1, 'to': count(gone)})
            # Kelime zamanları eksikse o pasajda kelime kesilmez.
            if any(set(seg[s, a]) != set(range(1, count(a) + 1)) for a in ayahs):
                continue
            cuts = [(a, w) for a in ayahs for w in range(2, count(a))
                    if len(text[s][a - 1][w - 1]) >= 6 and seg[s, a][w][1] - seg[s, a][w][0] > 350]  # fmt: skip
            if not cuts:
                continue
            a, w = rnd.choice(cuts)
            before = (a, 0, seg[s, a][w][0], range(1, w))
            after = (a, seg[s, a][w][1], None, range(w + 1, count(a) + 1))
            emit('omit', swap(a, [before, after]), {'ayah': a, 'word': w})
            others = [(b, v) for b, v in cuts if text[s][b - 1][v - 1] != text[s][a - 1][w - 1]]
            if others:
                b, v = rnd.choice(others)
                emit('wrong', swap(a, [before, (b, *seg[s, b][v], []), after]), {'ayah': a, 'word': w})
            back = (a, seg[s, a][max(1, w - 2)][0], None, range(w + 1, count(a) + 1))
            emit('repeat', swap(a, [(a, 0, seg[s, a][w][1], range(1, w + 1)), back]))
    (BENCH / f'{name}.json').write_text(json.dumps(manifest))
    print(f"{name}: {len(manifest)} kayıt, {sum(m['sec'] for m in manifest) / 60:.0f} dk → {out}")


main()
