// EMU800 門楣顯示器：240×32 紅綠橘三色 LED。
// 行駛版面 64＋16＋64＋32＋64；停站版面 64＋32＋80＋16＋48，都是由實車畫面量得。

import { mix, measure } from '../led/font.js';
import { arrow, blink, movesLeft, nameOf, ticker, transfersOf, strip } from './common.js';
import { commuterTicker } from './messages.js';
import { doorNotices, noticeMeta, runNotices, wholeText } from './notices.js';

const GREEN = [74, 240, 38];
const RED = [255, 46, 64];
const ORANGE = [255, 146, 58];

const W = 240;

/** 行駛中：單箭頭在 16 點寬的格子裡循環捲動，捲出去的部分從另一頭回來 */
function scrollingArrow(m, x, cy, left, pt) {
  const shift = Math.floor(pt / 90) % 16;
  m.clip(x, 0, x + 16, 32);
  for (const wrap of [-16, 0, 16]) arrow(m, x + 2 + wrap + (left ? -shift : shift), cy, 11, 4, RED, left);
  m.noClip();
}

function pair(m, x, cy, left, color) {
  arrow(m, x + 2, cy, 11, 4, color, left);
  arrow(m, x + 18, cy, 11, 4, color, left);
}

function en(m, ctx, text, x, w, color) {
  const { vga16, sans14, sans10 } = ctx.fonts;
  const f = [vga16, sans14, sans10].find((k) => measure(mix(k), text) <= w) ?? sans10;
  m.clip(x, 16, x + w, 32);
  m.center(mix(f), text, x, w, f === sans10 ? 20 : 16, color);
  m.noClip();
}

function runLayout(m, ctx, pt, { blinking }) {
  const { stops } = ctx.trip;
  const { i } = ctx.phase;
  const left = movesLeft(ctx.cfg);
  const zh = mix(null, ctx.fonts.zh16);
  const X = left ? { prev: 176, a1: 160, now: 96, a2: 64, far: 0 } : { prev: 0, a1: 64, now: 80, a2: 144, far: 176 };
  const put = (stop, x, color) => {
    const n = nameOf(stop);
    m.clip(x, 0, x + 64, 16);
    m.center(zh, n.zh, x, 64, 0, color);
    m.noClip();
    en(m, ctx, n.en, x, 64, color);
  };
  put(stops[i - 1], X.prev, GREEN);
  if (!blinking || blink(pt)) put(stops[i], X.now, RED);
  for (const cy of [7, 24]) scrollingArrow(m, X.a1, cy, left, pt);
  if (stops[i + 1]) {
    put(stops[i + 1], X.far, GREEN);
    for (const cy of [7, 24]) pair(m, X.a2, cy, left, GREEN);
  } else {
    m.clip(X.far - (left ? 0 : 16), 0, X.far + (left ? 80 : 64), 32);
    m.text(zh, '（終點站）', left ? X.far : X.far - 16, 0, GREEN);
    m.center(mix(ctx.fonts.vga16), '(Dest.)', X.far, 64, 16, GREEN);
    m.noClip();
  }
}

/** 停站中上排：本站紅字，往行進方向列出後兩站，只有中文 */
function stopRow(m, ctx) {
  const { stops } = ctx.trip;
  const { i } = ctx.phase;
  const left = movesLeft(ctx.cfg);
  const zh = mix(null, ctx.fonts.zh16);
  const at = (x, w) => (left ? x : W - x - w);
  const put = (stop, x, w, color) => stop && m.center(zh, nameOf(stop).zh, at(x, w), w, 0, color);
  put(stops[i], 192, 48, RED);
  put(stops[i + 1], 96, 80, GREEN);
  put(stops[i + 2], 0, 64, GREEN);
  if (stops[i + 1]) arrow(m, at(178, 11), 7, 11, 4, GREEN, left);
  if (stops[i + 2]) pair(m, at(64, 32), 7, left, GREEN);
}

function carBox(m, ctx) {
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const e = Math.min(x, 31 - x, y, 31 - y);
      const corner = Math.min(x, 31 - x) + Math.min(y, 31 - y);
      if (e < 2 && corner > 1) m.set(208 + x, y, RED);
    }
  }
  m.center(mix(ctx.fonts.car8), String(ctx.cfg.car), 208, 32, 4, RED);
}

function here(m, ctx) {
  const { zh16, vga16 } = ctx.fonts;
  const n = nameOf(ctx.trip.stops[ctx.phase.i]);
  const zh = mix(null, zh16);
  const v = mix(vga16);
  m.text(zh, '本站：', 32, 0, GREEN);
  m.text(v, 'This Stop:', 0, 16, GREEN);
  m.clip(80, 0, 208, 32);
  m.text(zh, `${n.zh}車站`, 80, 0, RED);
  // 「站名 Station」最多 16 個字母，再長就只留站名
  m.text(v, n.en.length <= 8 ? `${n.en} Station` : n.en, 80, 16, RED);
  m.noClip();
  carBox(m, ctx);
}

const PAGES = {
  dest: {
    label: '本列車終點站',
    ev: 'A',
    ms: 6000,
    draw(m, ctx) {
      const { zh16, vga16 } = ctx.fonts;
      const n = nameOf(ctx.trip.stops.at(-1));
      const zh = mix(null, zh16);
      const v = mix(vga16);
      // 中英文的站名對齊同一個 x，和「本站」頁一樣
      m.text(v, 'Destination:', 16, 16, GREEN);
      m.text(zh, '本列車終點站：', 0, 0, GREEN);
      m.clip(112, 0, 208, 32);
      m.text(zh, n.zh, 112, 0, RED);
      m.text(v, n.en, 112, 16, RED);
      m.noClip();
      carBox(m, ctx);
    },
  },
  run: { label: '三站', ev: 'A', ms: 24000, draw: (m, ctx, pt) => runLayout(m, ctx, pt, {}) },
  approach: {
    label: '三站，下一站閃爍',
    ev: 'B',
    note: '閃爍出自 EMU700 的文字紀錄，EMU800 的畫面沒有拍到這一刻。',
    ms: 6000,
    draw: (m, ctx, pt) => runLayout(m, ctx, pt, { blinking: true }),
  },
  here: { label: '本站', ev: 'A', ms: 5000, draw: here },
  transfer: {
    label: '轉乘',
    ev: 'B',
    note: '紀錄提到轉乘資訊會占用英文列，文字內容是自行整理的。',
    ms: 5000,
    draw(m, ctx) {
      const { zh16, vga16 } = ctx.fonts;
      const stop = ctx.trip.stops[ctx.phase.i];
      const f = mix(vga16, zh16);
      m.text(f, nameOf(stop).zh, m.text(f, '下一站：', 0, 0, GREEN), 0, RED);
      m.text(f, `轉乘${transfersOf(stop).map((t) => t[0]).join('、')}`, 0, 16, ORANGE);
    },
  },
};

/** 上排站名，下排跑馬燈 */
function twoRows(ctx, top, text, meta) {
  const tk = ticker(mix(ctx.fonts.vga16, ctx.fonts.zh16), text, 0, W, 60 * ctx.cfg.scroll);
  return {
    ...meta,
    ms: tk.ms,
    fixed: true,
    draw(m, c, pt) {
      top(m, c, pt);
      tk.draw(m, 16, pt, ORANGE);
    },
  };
}
const tickerPage = (ctx) =>
  twoRows(ctx, stopRow, commuterTicker(ctx), {
    label: '停靠站與跑馬燈',
    ev: 'A',
    note: '版面和句子出自影片，由不同班次拍到的片段接成。',
  });

/** 行駛中的上排：三站只留中文，下排讓給跑馬燈 */
function runRow(m, ctx, pt) {
  runLayout(m, ctx, pt, {});
  m.rect(0, 16, W, 16, null);
}
const notices = (ctx, top, list) => list.map((n) => twoRows(ctx, top, wholeText(n), noticeMeta(n, 'EMU800')));

export const EMU800 = {
  type: 'EMU800',
  name: 'EMU800',
  classes: ['1131', '1132'],
  facing: true,
  doors: true,
  cars: 8,
  unit: strip(W, 32, { panel: '#17150f', off: '#3a3731', dot: 0.78 }),
  fonts: ['zh16', 'vga16', 'sans14', 'sans10', 'car8'],
  size: '240×32 紅綠橘三色 LED',
  versions: [
    {
      id: 'current',
      name: '現行版',
      about: '紅字是焦點站：行駛中是下一站，停站時是本站。下一站前的紅色箭頭會在格子裡循環捲動。',
      plan(ctx) {
        switch (ctx.phase.kind) {
          case 'origin':
            return [tickerPage(ctx), PAGES.here, ...notices(ctx, stopRow, doorNotices(ctx, 'EMU800'))];
          case 'depart':
            return [PAGES.dest];
          case 'run':
            return [PAGES.run, ...notices(ctx, runRow, runNotices(ctx, 'EMU800', 1))];
          case 'approach':
            return [PAGES.approach, ...(transfersOf(ctx.trip.stops[ctx.phase.i]).length ? [PAGES.transfer] : [])];
          case 'stop':
            return [PAGES.here, tickerPage(ctx), ...notices(ctx, stopRow, doorNotices(ctx, 'EMU800'))];
          default:
            return [PAGES.here];
        }
      },
    },
  ],
};
