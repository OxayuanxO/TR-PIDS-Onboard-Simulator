// TEMU2000 普悠瑪號：約 16:10 的 LCD。
//
// 座標以 1600×1000 為準，比例來自四張拉正後的實車畫面。
// 頁首、站名、跑馬燈的語言各自輪換，所以畫面由三個獨立的部分組成。

import { blink, nameOf } from './common.js';
import { puyumaTicker } from './messages.js';
import { doorNotices, noticeMeta, runNotices, wholeText } from './notices.js';

const W = 1600;
const H = 1000;
const NAVY = '#201f5e';
const WHITE = '#f1f5ff';
const SIGN = '#ff8a52';
const GREEN = '#33f05a';
const LIME = '#d9f23a';
const RED = '#f0402f';
const FONT = "Arial, 'Liberation Sans', Helvetica, 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif";
/** 英文跑馬燈是另一種字，比較寬鬆 */
const LOOSE = "'Noto Sans', 'Open Sans', Verdana, 'DejaVu Sans', 'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif";

/** 在 [x0, x1] 內畫一行字，太寬就橫向壓窄 */
function line(g, text, x0, x1, baseline, size, color, { align = 'center', weight = 400, font = FONT, gap = 0 } = {}) {
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${font}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  const chars = gap ? [...text] : [text];
  const widths = chars.map((c) => g.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
  const k = Math.min(1, (x1 - x0) / total);
  let x = align === 'left' ? x0 : align === 'right' ? x1 - total * k : (x0 + x1 - total * k) / 2;
  chars.forEach((c, i) => {
    g.save();
    g.translate(x, baseline);
    g.scale(k, 1);
    g.fillText(c, 0, 0);
    g.restore();
    x += (widths[i] + gap) * k;
  });
}

const box = (g, x, y, w, h, r, color) => {
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};

/** 廁所圖示：白色可用，使用中變紅。模擬時一律可用 */
function toilet(g) {
  box(g, 1337, 24, 238, 188, 14, WHITE);
  box(g, 1343, 30, 226, 176, 10, '#0c0c12');
  g.fillStyle = WHITE;
  g.strokeStyle = WHITE;
  g.lineCap = g.lineJoin = 'round';
  const limb = (w, ...pts) => {
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  for (const x of [1400, 1512]) {
    g.beginPath();
    g.arc(x, 58, 14, 0, 7);
    g.fill();
  }
  g.beginPath(); // 裙子
  g.moveTo(1388, 80);
  g.lineTo(1412, 80);
  g.lineTo(1436, 146);
  g.lineTo(1364, 146);
  g.fill();
  limb(11, [1386, 84], [1364, 124]);
  limb(11, [1414, 84], [1436, 124]);
  limb(13, [1391, 146], [1391, 190]);
  limb(13, [1409, 146], [1409, 190]);
  g.fillRect(1494, 80, 36, 60);
  limb(11, [1494, 85], [1474, 128]);
  limb(11, [1530, 85], [1550, 128]);
  limb(15, [1503, 136], [1488, 188]);
  limb(15, [1521, 136], [1536, 188]);
}

/** 頁首：車廂號、終點、廁所 */
function header(g, ctx, at) {
  g.fillStyle = NAVY;
  g.fillRect(0, 0, W, H);
  g.fillStyle = WHITE;
  g.fillRect(0, 230, W, 6);
  box(g, 22, 24, 248, 188, 12, '#dfe6f4');
  line(g, String(ctx.cfg.car), 30, 262, 196, 218, '#1c1b3c', { weight: 700 });
  const { zh, en } = nameOf(ctx.trip.stops.at(-1));
  if (at % 14_000 < 8000) line(g, `往${zh}`, 290, 1320, 182, 214, WHITE);
  else line(g, en, 290, 1320, 170, 190, WHITE);
  toilet(g);
}

function clock(g, ctx, at) {
  const [h, m] = ctx.clock.split(':');
  const o = { weight: 700 };
  line(g, h, 1040, 1270, 412, 168, GREEN, { ...o, align: 'right' });
  if (blink(at, 1000, 0.5)) line(g, ':', 1270, 1332, 406, 168, GREEN, o);
  line(g, m, 1332, 1562, 412, 168, GREEN, { ...o, align: 'left' });
}

/** 標籤、時鐘、站名 */
function station(g, ctx, at, labels, zhNow) {
  const { zh, en } = nameOf(ctx.trip.stops[ctx.phase.i]);
  line(g, labels[zhNow ? 0 : 1], 28, 960, zhNow ? 416 : 414, zhNow ? 186 : 178, SIGN, { align: 'left' });
  clock(g, ctx, at);
  if (zhNow) line(g, zh, 60, 1540, 752, 330, WHITE, { gap: zh.length === 2 ? 150 : 24 });
  else line(g, en, 60, 1540, 716, 310, WHITE);
}

// ---- 跑馬燈 ----

const SIZE = 178;
/** 各台電腦的字型不同，用估的寬度決定一輪多久，兩個視窗才會同步 */
const guess = (text) => [...text].reduce((n, c) => n + (c > '\u2e7f' ? 1 : /[ilj.,:;'!|]/.test(c) ? 0.36 : /[mwMW]/.test(c) ? 0.95 : 0.64), 0) * SIZE;

function ticker(ctx, lang, text = puyumaTicker(ctx, lang)) {
  const speed = 420 * ctx.cfg.scroll;
  return {
    ms: ((W + guess(text)) / speed + 2.5) * 1000, // 捲完會空白一下
    draw(g, pt) {
      g.save();
      g.beginPath();
      g.rect(0, 790, W, 210);
      g.clip();
      g.font = `400 ${SIZE}px ${lang === 'en' ? LOOSE : FONT}`;
      g.textAlign = 'left';
      g.textBaseline = 'alphabetic';
      g.fillStyle = LIME;
      g.fillText(text, W - (pt / 1000) * speed, 954);
      g.restore();
    },
  };
}

/** 底列：本側開門，箭頭指向開門的那一側 */
function openSide(g, ctx, pt, zhNow) {
  const left = ctx.trip.stops[ctx.phase.i].door === 'L';
  const count = 1 + (Math.floor(pt / 400) % 5);
  g.fillStyle = LIME;
  for (let i = 0; i < count; i++) {
    // 從靠字的那一端往外一個一個出現
    const x = left ? 520 - i * 108 : W - 520 + i * 108;
    const d = left ? 1 : -1;
    g.beginPath();
    [[-46, 0], [2, -46], [2, -19], [48, -19], [48, 19], [2, 19], [2, 46]].forEach(([dx, dy], k) => (k ? g.lineTo(x + dx * d, 896 + dy) : g.moveTo(x + dx * d, 896 + dy)));
    g.fill();
  }
  const [x0, x1] = left ? [590, 1560] : [40, W - 590];
  line(g, zhNow ? '本側開門' : 'OpenSide', x0, x1, zhNow ? 954 : 948, zhNow ? 170 : 160, RED);
}

// ---- 列車照片 ----

/** 實車播的是普悠瑪號照片，這裡改用重畫的插圖 */
function picture(g) {
  const [top, bottom] = [240, 762];
  const at = (color, ...pts) => {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach((p, i) => (p.length === 6 ? g.bezierCurveTo(...p) : i ? g.lineTo(...p) : g.moveTo(...p)));
    g.closePath();
    g.fill();
  };
  g.save();
  g.beginPath();
  g.rect(0, top, W, bottom - top);
  g.clip();
  const sky = g.createLinearGradient(0, top, 0, 560);
  sky.addColorStop(0, '#4d93c4');
  sky.addColorStop(1, '#b9dbe8');
  g.fillStyle = sky;
  g.fillRect(0, top, W, bottom - top);
  at('#33502f', [0, 470], [220, 420, 420, 455, 600, 430], [900, 380, 1200, 330, W, 380], [W, 640], [0, 640]);
  at('#6f675c', [0, 560], [W, 600], [W, bottom], [0, bottom]); // 道碴
  g.strokeStyle = '#3c3f45';
  g.lineWidth = 7;
  for (const [x, y] of [[90, 300], [330, 280], [640, 262]]) {
    g.beginPath();
    g.moveTo(x, 560);
    g.lineTo(x, y);
    g.lineTo(x + 230, y - 8);
    g.stroke();
  }
  g.lineWidth = 3;
  for (const y of [318, 336]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y - 74);
    g.stroke();
  }
  for (const [a, b] of [[60, 560], [330, 980]]) at('#a7a49d', [a, 570], [a + 10, 570], [b + 26, bottom], [b, bottom]); // 鋼軌
  // 車身：遠端在左，車頭在右
  at('#f4f6f8', [150, 478], [800, 380], [1080, 306], [1230, 300], [1230, 690], [700, 640], [150, 552]);
  at('#c9ced4', [150, 536], [700, 604], [1200, 664], [1200, 700], [700, 646], [150, 556]);
  at('#d3202c', [150, 528], [700, 590], [1190, 646], [1190, 664], [700, 604], [150, 537]);
  for (let i = 0; i < 12; i++) {
    const t = i / 12;
    const x = 190 + t * 780;
    const y = 484 - t * 74;
    const h = 26 + t * 52;
    at('#28303a', [x, y + 4], [x + 22 + t * 34, y - t * 6], [x + 22 + t * 34, y + h], [x, y + h - 1]);
  }
  // 車頭：紅色罩子、黑色擋風玻璃、白色鼻頭
  at('#d81f2b', [1040, 318], [1120, 262, 1330, 256, 1420, 330], [1500, 400, 1530, 520, 1524, 600], [1400, 640], [1180, 700], [1090, 560], [1040, 430]);
  at('#f4f6f8', [1150, 640], [1260, 560, 1420, 540, 1526, 566], [1536, 640, 1510, 700, 1440, 722], [1320, 742, 1220, 730, 1160, 706]);
  at('#12151b', [1150, 372], [1200, 300, 1330, 296, 1396, 352], [1440, 400, 1460, 440, 1462, 470], [1370, 430, 1260, 420, 1172, 456]);
  at('rgba(255,255,255,.22)', [1190, 368], [1230, 322, 1300, 316, 1350, 336], [1290, 350, 1230, 372, 1196, 402]);
  for (const x of [1216, 1452]) at('#1a1d23', [x, 520], [x + 10, 490, x + 60, 486, x + 70, 512], [x + 64, 540, x + 20, 548, x, 520]);
  for (const x of [1238, 1474]) {
    g.fillStyle = '#fff7d6';
    g.beginPath();
    g.arc(x, 517, 13, 0, 7);
    g.fill();
  }
  g.restore();
}

/** 前方展望：畫面比面板窄，左右留邊。實車播車頭攝影機的即時影像，這裡改用重畫的插圖 */
function frontView(g, pt) {
  const [x0, x1, top, horizon] = [150, 1450, 240, 520];
  const cx = (x0 + x1) / 2;
  g.save();
  g.beginPath();
  g.rect(x0, top, x1 - x0, H - top);
  g.clip();
  const sky = g.createLinearGradient(0, top, 0, horizon);
  sky.addColorStop(0, '#8fb4cc');
  sky.addColorStop(1, '#dfe7e6');
  g.fillStyle = sky;
  g.fillRect(x0, top, x1 - x0, horizon - top);
  g.fillStyle = '#5b6f4a';
  g.fillRect(x0, horizon, x1 - x0, H - horizon);
  const quad = (color, ...pts) => {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.fill();
  };
  quad('#42603f', [x0, horizon], [x0, 440], [430, 470], [620, horizon]);
  quad('#4a6946', [x1, horizon], [x1, 410], [1160, 460], [930, horizon]);
  quad('#8b8378', [cx - 14, horizon], [cx + 14, horizon], [cx + 620, H], [cx - 620, H]);
  // 深度 d 處的物件，畫面上離地平線 480/d
  const move = (pt / 1000) * 5;
  const depth = (k, step) => 1 + k * step - (move % step);
  for (let k = 26; k >= 0; k--) {
    const d = depth(k, 0.5);
    if (d < 0.9) continue;
    const [y, h] = [horizon + 480 / d, 26 / d];
    quad('#5e574e', [cx - 380 / d, y], [cx + 380 / d, y], [cx + 396 / d, y + h], [cx - 396 / d, y + h]);
  }
  for (const s of [-1, 1]) quad('#d5d6d3', [cx + s * 2, horizon], [cx + s * 4, horizon], [cx + s * 262, H], [cx + s * 236, H]);
  g.strokeStyle = '#4b5057';
  for (let k = 6; k >= 0; k--) {
    const d = depth(k, 5);
    if (d < 0.7) continue;
    const [x, y] = [cx - 640 / d, horizon + 480 / d];
    g.lineWidth = 26 / d;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - 1100 / d);
    g.lineTo(cx, y - 1040 / d);
    g.stroke();
  }
  g.restore();
}

// ---- 頁面 ----

const TURN = 6000;
function page(ctx, body, lang, extra, text) {
  const tk = ticker(ctx, lang, text);
  return {
    ms: tk.ms,
    fixed: true,
    draw({ g }, c, pt, at) {
      header(g, c, at);
      body(g, c, at, pt);
      tk.draw(g, pt);
    },
    ...extra,
  };
}
const next = (g, ctx, at, pt) => station(g, ctx, at, ['下一站:', 'Next:'], pt % (TURN * 2) < TURN);

const arrival = {
  label: '本站、本側開門',
  ev: 'A',
  note: '實車的箭頭指向左邊。開右側時箭頭改朝右是推測。',
  ms: TURN * 2,
  fixed: true,
  sample: 1900,
  draw({ g }, ctx, pt, at) {
    const zhNow = pt < TURN;
    header(g, ctx, at);
    station(g, ctx, at, ['本站:', 'Arrival:'], zhNow);
    openSide(g, ctx, pt, zhNow);
  },
};

const facility = {
  label: '設施說明',
  ev: 'A',
  note: '實車拍到黑底綠字「本列車於第3車位／設…及自動／販賣機，歡迎多加利用」，「設」後面約五個字被蓋住，這裡略過。',
  ms: 7000,
  draw({ g }) {
    g.fillStyle = '#04060a';
    g.fillRect(0, 0, W, H);
    ['本列車於第3車位', '設有自動', '販賣機，歡迎多加利用'].forEach((text, i) => line(g, text, 90, 1510, 310 + i * 260, 196, GREEN, { align: 'left' }));
  },
};

/** 停站時的整頁提醒：頁首照舊，下面全是紅字 */
const boarding = (n) => ({
  ...noticeMeta(n, 'TEMU2000'),
  ms: 8000,
  draw({ g }, ctx, pt, at) {
    header(g, ctx, at);
    ['非持有本班車車票或', '使用電子票證的旅客，', '請勿上車，以免被加收票價，', '謝謝您的配合。'].forEach((text, i) => line(g, text, 24, 1576, 384 + i * 180, 132, RED, { weight: 700 }));
  },
});

const front = {
  label: '前方展望',
  ev: 'A',
  note: '實車播的是車頭攝影機的即時影像，拍到的是夜間。這裡是重畫的插圖。',
  ms: 9000,
  draw({ g }, ctx, pt, at) {
    header(g, ctx, at);
    frontView(g, pt);
  },
};

function plan(ctx) {
  switch (ctx.phase.kind) {
    case 'run':
      return [
        page(ctx, next, 'zh', { label: '下一站', ev: 'A', sample: 5200 }),
        page(ctx, (g) => picture(g), 'en', { label: '列車照片', ev: 'A', note: '實車播放照片，這裡是重畫的插圖。', sample: 5200 }),
        page(ctx, next, 'en', { label: '下一站（英文）', ev: 'A', sample: 8600 }),
        front,
        facility,
        ...runNotices(ctx, 'TEMU2000', 2).map((n) => page(ctx, next, 'zh', noticeMeta(n, 'TEMU2000'), wholeText(n))),
      ];
    case 'depart':
    case 'approach':
      return [{ ...page(ctx, next, 'zh', { label: '下一站', ev: 'A', sample: 5200 }) }];
    case 'origin':
    case 'stop':
      return [arrival, ...doorNotices(ctx, 'TEMU2000').map(boarding)];
    default:
      return [arrival];
  }
}

export const TEMU2000 = {
  type: 'TEMU2000',
  name: '普悠瑪號',
  classes: ['1107'],
  cars: 8,
  doors: true,
  unit: { w: W, h: H, lcd: true },
  fonts: [],
  size: '約 16:10 彩色 LCD',
  versions: [
    {
      id: 'current',
      name: '現行版',
      about: '依 2026 年 8 月前後的影片重繪。站名、時鐘和跑馬燈的語言各自輪換。文字用這台裝置內建的字型，會和實車略有不同。',
      plan,
    },
  ],
};
