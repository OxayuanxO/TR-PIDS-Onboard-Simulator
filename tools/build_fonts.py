#!/usr/bin/env python3
"""產生模擬器用的點陣字型檔 data/fonts/*.json。

平常不需要執行；只有要換字型或加字時才用。需要 Pillow。

    python3 tools/build_fonts.py --src <放來源字型的資料夾>

來源（授權見 data/fonts/LICENSES.md）：
    unifont-16.0.02.hex.gz    https://unifoundry.com/pub/unifont/
    u_vga16.bdf               Debian console-setup 原始碼 Fonts/bdf/
    NotoSansTC-Medium.ttf / NotoSerifTC-SemiBold.ttf     Google Fonts
    LiberationSans-Regular.ttf / -Bold.ttf / LiberationMono-Bold.ttf / LiberationSerif-Bold.ttf
    DejaVuSans.ttf
    oled-font-5x7.js          npm 套件 oled-font-5x7
"""
import argparse, base64, gzip, json, pathlib, re
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
ap = argparse.ArgumentParser()
ap.add_argument('--src', required=True, type=pathlib.Path)
ap.add_argument('--only', nargs='*', help='只重建這些字型，例如 --only mini carpp')
args = ap.parse_args()
SRC = args.src
OUT = ROOT / 'data' / 'fonts'
OUT.mkdir(parents=True, exist_ok=True)

ASCII = [chr(c) for c in range(0x20, 0x7F)]


def big5_level1():
    """Big5 符號區＋常用字（5401 字），再加上所有車站用字。"""
    out = []
    for hi in range(0xA1, 0xC7):
        for lo in [*range(0x40, 0x7F), *range(0xA1, 0xFF)]:
            try:
                ch = bytes([hi, lo]).decode('big5')
            except UnicodeDecodeError:
                continue
            if ch.strip() and ord(ch) > 0x7F:
                out.append(ch)
    names = json.loads((ROOT / 'data' / 'stations.json').read_text('utf-8'))
    out += [c for s in names for c in s['zh'] if ord(c) > 0x7F]
    return list(dict.fromkeys(out + list('台館鐵')))


def pack(rows, w):
    """rows: 每列一個 int，最高位在最左"""
    nb = (w + 7) // 8
    return b''.join((r << (nb * 8 - w)).to_bytes(nb, 'big') for r in rows)


def save(name, h, glyphs, note):
    """glyphs: {char: (width, [row ints])}，或回傳它的函式（大字庫要跑十幾秒，用不到就不算）"""
    if args.only and name not in args.only:
        return
    if callable(glyphs):
        glyphs = glyphs()
    chars = list(glyphs)
    widths = [glyphs[c][0] for c in chars]
    same = len(set(widths)) == 1
    data = b''.join(pack(glyphs[c][1], glyphs[c][0]) for c in chars)
    doc = {'name': name, 'note': note, 'h': h, 'w': widths[0] if same else widths,
           'chars': ''.join(chars), 'data': base64.b64encode(data).decode()}
    p = OUT / f'{name}.json'
    p.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf-8')
    print(f'{name:8s} {len(chars):5d} 字  {p.stat().st_size // 1024} KB')


def to_rows(im):
    w, h = im.size
    px = im.load()
    return [sum(1 << (w - 1 - x) for x in range(w) if px[x, y]) for y in range(h)]


def hinted(ttf, size, h, baseline, chars, spacing=0):
    """用字型內建的 hinting 直接點陣化，效果接近 Windows 的小字點陣。"""
    f = ImageFont.truetype(str(SRC / ttf), size)
    out = {}
    for c in chars:
        adv = max(1, round(f.getlength(c))) + spacing
        im = Image.new('1', (adv, h))
        d = ImageDraw.Draw(im)
        d.fontmode = '1'
        d.text((0, baseline), c, font=f, fill=1, anchor='ls')
        out[c] = (adv, to_rows(im))
    return out


def sampled(ttf, size, w, h, baseline, chars, sx=1.0, cut=0.5, center=False):
    """放大 8 倍再縮小取樣，適合大字與沒有 hinting 的字型。w=None 表示用字寬。"""
    K = 8
    f = ImageFont.truetype(str(SRC / ttf), size * K)
    out = {}
    for c in chars:
        adv = f.getlength(c) / K * sx
        gw = w or max(1, round(adv))
        big = Image.new('L', (int(max(gw / sx, adv / sx) * K) + 1, h * K))
        x0 = (gw / sx - adv / sx) / 2 * K if center else 0
        ImageDraw.Draw(big).text((x0, baseline * K), c, font=f, fill=255, anchor='ls')
        small = big.resize((round(big.size[0] / K * sx), h), Image.BOX).crop((0, 0, gw, h))
        out[c] = (gw, to_rows(small.point(lambda v: 255 if v >= cut * 255 else 0)))
    return out


# --- 16 點 --------------------------------------------------------------
zh_chars = big5_level1()
uni = {}
with gzip.open(SRC / 'unifont-16.0.02.hex.gz', 'rt') as fh:
    for line in fh:
        cp, bits = line.strip().split(':')
        uni[int(cp, 16)] = bits


def from_uni(ch):
    bits = uni[ord(ch)]
    w = len(bits) * 4 // 16
    n = w // 4
    return w, [int(bits[i * n:(i + 1) * n], 16) for i in range(16)]


def full(ch):
    w, rows = from_uni(ch)
    return (16, rows) if w == 16 else (16, [r << 4 for r in rows])


save('zh16', 16, {c: full(c) for c in zh_chars if ord(c) in uni}, 'GNU Unifont 16.0.02')
save('uni16', 16, {c: from_uni(c) for c in ASCII}, 'GNU Unifont 16.0.02')

vga, cp, rows = {}, None, None
for line in (SRC / 'u_vga16.bdf').read_text('latin-1').splitlines():
    if line.startswith('ENCODING'):
        cp = int(line.split()[1])
    elif line == 'BITMAP':
        rows = []
    elif line == 'ENDCHAR':
        if 0x20 <= cp < 0x7F and len(rows) == 16:
            vga[chr(cp)] = (8, rows)
        rows = None
    elif rows is not None:
        rows.append(int(line[:2], 16))
assert len(vga) == 95, len(vga)
save('vga16', 16, vga, 'UNI-VGA by Dmitry Bolkhovityanov')

# --- 比例字與大字 --------------------------------------------------------
# EMU900 站名。寬度對照實車畫面：Qingshui 約 55、Shalu 約 37、Xinwuri 約 51 點
for name, sx in (('slot', 0.95), ('slotn', 0.75)):
    save(name, 16, sampled('LiberationSans-Bold.ttf', 14, None, 16, 12, ASCII, sx=sx, cut=0.42), f'Liberation Sans Bold 14px，寬 {sx}')
save('sans14', 16, hinted('LiberationSans-Regular.ttf', 14, 16, 12, ASCII), 'Liberation Sans 14px')
save('sans10', 9, hinted('LiberationSans-Regular.ttf', 10, 9, 7, ASCII), 'Liberation Sans 10px')
DIG = list('0123456789')
save('car1', 24, sampled('LiberationSans-Bold.ttf', 30, None, 24, 23, DIG, sx=1.0, cut=0.62), '車廂號，一位數')
save('car2', 24, sampled('LiberationSans-Bold.ttf', 30, None, 24, 23, DIG, sx=0.75, cut=0.62), '車廂號，兩位數')
save('car8', 24, hinted('LiberationSans-Regular.ttf', 25, 24, 21, DIG), 'EMU800 車廂號')
save('clock', 14, hinted('DejaVuSans.ttf', 18, 14, 13, DIG + [':']), 'DejaVu Sans 18px')

# --- 24 點（EMU3000） ----------------------------------------------------
save('zh24', 24, lambda: sampled('NotoSansTC-Medium.ttf', 24, 24, 24, 21, zh_chars, cut=0.46), 'Noto Sans TC Medium 24px')
en24 = sampled('LiberationMono-Bold.ttf', 22, 12, 24, 19, ASCII, sx=20 / 22, cut=0.62)


def hollow(rows, w):
    """拿掉 0 中間的點：每列只留最左與最右一段。"""
    out = []
    for r in rows:
        runs = [p for p in f'{r:0{w}b}'.replace('01', '0 1').replace('10', '1 0').split(' ')]
        ones = [i for i, p in enumerate(runs) if '1' in p]
        out.append(int(''.join(p if i in (ones[:1] + ones[-1:]) else '0' * len(p) for i, p in enumerate(runs)), 2))
    return out


en24['0'] = (12, hollow(en24['0'][1], 12))
save('en24', 24, en24, 'Liberation Mono Bold 22px，字寬 12')

# --- 24 點明體（TEMU1000 單列大字） ----------------------------------------


def ming(ttf, size, w, h, baseline, chars, sx=1.0, cut=0.5):
    """明體的橫筆比一點還細，直接取樣會斷掉。落在兩列之間的橫筆，歸到比較濃的那一列。"""
    K = 8
    f = ImageFont.truetype(str(SRC / ttf), size * K)
    out = {}
    for c in chars:
        adv = f.getlength(c) / K
        k = min(sx, (w - 0.5) / adv) if adv * sx > w else sx
        big = Image.new('L', (round(w / k * K), h * K))
        ImageDraw.Draw(big).text(((w / k - adv) / 2 * K, baseline * K), c, font=f, fill=255, anchor='ls')
        small = big.resize((w, h), Image.BOX)
        v = [[small.getpixel((x, y)) / 255 for x in range(w)] for y in range(h)]
        lit = [[v[y][x] >= cut for x in range(w)] for y in range(h)]
        for y in range(h - 1):
            for x in range(w):
                a, b = v[y][x], v[y + 1][x]
                above = y > 0 and v[y - 1][x] >= cut
                below = y + 2 < h and v[y + 2][x] >= cut
                if a < cut and b < cut and not above and not below and a + b >= cut + 0.06:
                    lit[y if a >= b else y + 1][x] = True
        out[c] = (w, [sum(1 << (w - 1 - x) for x in range(w) if row[x]) for row in lit])
    return out


save('ming24', 24, lambda: ming('NotoSerifTC-SemiBold.ttf', 24, 24, 24, 21, zh_chars, cut=0.5), 'Noto Serif TC SemiBold 24px')
save('mingen24', 24, ming('LiberationSerif-Bold.ttf', 27, 12, 24, 20, ASCII, sx=0.8, cut=0.5), 'Liberation Serif Bold 27px，壓成 12 點寬')

# --- 小字與車廂號 --------------------------------------------------------

mini = {}
for line in (SRC / 'oled-font-5x7.js').read_text('utf-8').splitlines():
    # 每行是五個直行的位元，註解寫著是哪個字
    m = re.match(r'\s*((?:0x[0-9A-Fa-f]{2},?\s*){5})//\s*(\S+)', line)
    if not m:
        continue
    c = {'(space)': ' ', '"\\"': '\\'}.get(m[2], m[2])
    if c not in ASCII:
        continue
    five = [int(v, 16) for v in re.findall(r'0x(..)', m[1])]
    # 5×7 的字放在 8×8 的格子裡，左邊空一點
    mini[c] = (8, [sum((five[x] >> y & 1) << (6 - x) for x in range(5)) for y in range(8)])
mini['~'] = (8, [0, 0, 0x34, 0x58, 0, 0, 0, 0])  # 來源沒有這個字
assert sorted(mini) == ASCII
save('mini', 8, mini, 'oled-font-5x7 by Suz Hinton')

save('carpp', 16, sampled('DejaVuSans.ttf', 19, 12, 16, 15, '0123456789AB', cut=0.46, center=True), 'DejaVu Sans')
