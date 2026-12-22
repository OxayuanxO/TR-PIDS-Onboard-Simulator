// E1000 型推拉式自強號（PP）：2015 年更換後的版本。
//
// 米白色箱體上有兩塊點距不同的面板：左上是車廂號，點比較粗；下面是一行文字。
// 比例來自拉正後的正面照片，以文字面板的一點為單位。

import { bold, measure, mix } from '../led/font.js';
import { nameOf, ticker } from './common.js';
import { ppTicker, transferText } from './messages.js';
import { noticeMeta, runNotices, wholeText } from './notices.js';

const ORANGE = [255, 176, 40];
const RED = [255, 60, 84];
const W = 144;
const LOOK = { panel: '#131316', off: '#45454b', dot: 0.8 };

/** 這台顯示器的全形標點比字庫的大，而且置中。照實車照片逐點描 */
const MARKS = {
  '、': ['', '', '', '', '', '', '......##', '......####', '.......####', '........####', '.........###', '..........##'],
  '，': ['', '', '', '', '', '', '........##', '.......####', '.......####', '........###', '........##', '.......##'],
  '：': ['', '', '', '', '.......###', '.......###', '.......###', '', '', '.......###', '.......###', '.......###'],
};
const marks = {
  h: 16,
  glyphs: new Map(Object.keys(MARKS).map((ch, i) => [ch, { w: 16, off: i * 32, nb: 2 }])),
  bits: Uint8Array.from(
    Object.values(MARKS).flatMap((rows) =>
      Array.from({ length: 16 }, (_, y) => {
        const v = [...(rows[y] ?? '').padEnd(16, '.')].reduce((n, c) => n * 2 + (c === '#'), 0);
        return [v >> 8, v & 255];
      }).flat(),
    ),
  ),
};

const thick = new WeakMap();
function fontOf({ zh16, vga16 }) {
  if (!thick.has(zh16)) {
    const zh = bold(zh16);
    const glyphs = mix(vga16, zh);
    const own = mix(marks);
    thick.set(zh16, { h: 16, glyph: (ch) => (marks.glyphs.has(ch) ? own.glyph(ch) : glyphs.glyph(ch)) });
  }
  return thick.get(zh16);
}

/** 置中的一行字。放不下就靠左 */
function centered(m, ctx, text, y) {
  const f = fontOf(ctx.fonts);
  m.text(f, text, Math.max(0, Math.floor((W - measure(f, text)) / 2)), y, ORANGE);
}

/** 中文停一下，往上捲出去，換成英文 */
function flip(label, zh, en, extra) {
  const [hold, turn] = [3600, 640];
  return {
    label,
    ms: (hold + turn) * 2,
    fixed: true,
    draw(m, ctx, pt) {
      const half = hold + turn;
      const [a, b] = pt < half ? [zh, en] : [en, zh];
      const up = Math.round((Math.max(0, (pt % half) - hold) / turn) * 16);
      centered(m, ctx, a, -up);
      if (up) centered(m, ctx, b, 16 - up);
    },
    ...extra,
  };
}

function scroll(ctx, text, extra) {
  const tk = ticker(fontOf(ctx.fonts), text, 0, W, 48 * ctx.cfg.scroll);
  return { ms: tk.ms, fixed: true, draw: (m, c, pt) => tk.draw(m, 0, pt, ORANGE), ...extra };
}

function carBox(m, ctx, at, car) {
  car.center(mix(ctx.fonts.carpp), String(ctx.cfg.car), 0, 24, 0, RED);
}

function plan(ctx) {
  const { phase, trip } = ctx;
  const { zh, en } = nameOf(trip.stops[phase.i]);
  const here = flip('本站', `本站：${zh}`, `This stop:${en}`, { ev: 'A' });
  const next = flip('下一站', `下一站：${zh}`, `Next stop:${en}`, { ev: 'A', note: '中文是實車畫面；英文沒拍到，依「This stop:Taoyuan」的寫法補上。' });
  const info = [
    scroll(ctx, ppTicker(ctx, 'zh'), { label: '中文跑馬燈', ev: 'A', note: '用不同班次拍到的片段拼成。' }),
    scroll(ctx, ppTicker(ctx, 'en'), { label: '英文跑馬燈', ev: 'A', note: '用不同班次拍到的片段拼成，中間幾個字是補的。' }),
  ];
  const text = transferText(trip.stops[phase.i]);
  const change = text ? [scroll(ctx, text, { label: '轉乘', ev: 'A', note: '實車拍到「…竹，往內灣線或六家線…」，後半句比照 EMU3000。' })] : [];
  switch (phase.kind) {
    case 'origin':
      return [here, ...info];
    case 'depart':
      return [next];
    case 'run':
      return [...info, next, ...runNotices(ctx, 'PP', 2).flatMap((n) => [scroll(ctx, wholeText(n), noticeMeta(n, 'PP')), next])];
    case 'approach':
      return [next, ...change];
    default:
      return [here];
  }
}

const time = {
  every: 1800,
  page: {
    label: '報時',
    ev: 'B',
    note: '有紀錄寫每半小時會閃爍報時一次，沒有看到畫面，字樣比照太魯閣號。',
    ms: 10_000,
    sample: 100,
    draw(m, ctx, pt) {
      if (pt % 1000 < 650) centered(m, ctx, `現在時刻 ${ctx.clock}`, 0);
    },
  },
};

const CAR = { x: 5, y: 2, pitch: 1.5 };
const TEXT = { x: 2, y: 31, pitch: 1 };

function face(g) {
  const plate = g.createLinearGradient(0, 0, 0, 54);
  plate.addColorStop(0, '#d9d8d2');
  plate.addColorStop(0.85, '#cfcec7');
  plate.addColorStop(0.86, '#b7b6ae');
  plate.addColorStop(1, '#a3a29a');
  g.fillStyle = plate;
  g.fillRect(0, 0, 148, 54);
  // 右邊的空白蓋板
  g.strokeStyle = '#b4b3ab';
  g.lineWidth = 0.3;
  g.strokeRect(107, 4, 39, 21);
  for (const [y, color] of [[20.5, '#53e06a'], [24.5, '#26272a']]) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(46.5, y, 0.8, 0, 7);
    g.fill();
  }
  g.fillStyle = '#0a0a0c';
  g.fillRect(CAR.x - 0.5, CAR.y - 0.5, 37, 25);
  g.fillRect(TEXT.x - 0.5, TEXT.y - 0.5, W + 1, 17);
}

export const PP = {
  type: 'PP',
  name: 'PP 自強',
  classes: ['1108', '1109', '110A'],
  cars: [...Array.from({ length: 15 }, (_, i) => i + 1), '1A'],
  unit: {
    w: 148,
    h: 54,
    face,
    panels: [
      { ...TEXT, w: W, h: 16, look: LOOK },
      { ...CAR, w: 24, h: 16, look: LOOK },
    ],
  },
  fonts: ['zh16', 'vga16', 'carpp'],
  size: '文字 144×16 點橘色，車廂號 24×16 點紅色，點距約 1.5 倍',
  frame: carBox,
  versions: [
    {
      id: 'current',
      name: '現行版',
      about: '2015 年起陸續更換的版本，2026 年 7 月的影片仍是這樣。只有一行字，所以中文和英文輪流出現，換頁時往上捲。',
      plan,
      alert: time,
    },
  ],
};
