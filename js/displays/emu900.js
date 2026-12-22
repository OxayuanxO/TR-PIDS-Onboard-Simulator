// EMU900 門楣顯示器：288×32 全彩 LED。
// 座標來自把實車影片畫面拉正到點格後的量測：
//   車廂號框 0–32｜站名 32–96｜圖示 96–128｜站名 128–192｜圖示 192–224｜站名 224–288

import { mix, measure } from '../led/font.js';
import { arrow, blink, movesLeft, nameOf, opensHere, ticker, transfersOf, strip } from './common.js';
import { terminalTicker, transferText } from './messages.js';
import { doorNotices, noticeMeta, runNotices } from './notices.js';
import { DOOR_BEAR, LOCO, SMOKE } from './icons.js';

const WHITE = [255, 244, 255];
const YELLOW = [255, 222, 0];
const ORANGE = [255, 128, 24];
const RED = [255, 44, 36];
const VERMILION = [255, 84, 40];
const BLUE = [16, 58, 240];
const TEAL = [96, 214, 224];

const FONTS = ['zh16', 'vga16', 'slot', 'slotn', 'sans14', 'sans10', 'car1', 'car2', 'clock'];

function carBox(m, ctx) {
  const { car1, car2 } = ctx.fonts;
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const corner = Math.min(x, 31 - x) + Math.min(y, 31 - y); // 切角
      if (corner < 4) continue;
      const edge = Math.min(x, 31 - x, y, 31 - y) < 2 || corner < 7;
      m.set(x, y, edge ? WHITE : BLUE);
    }
  }
  const text = String(ctx.cfg.car);
  m.center(mix(text.length > 1 ? car2 : car1), text, 0, 32, 4, WHITE);
}

/** 一般站名用標準寬度，Sanxingqiao 這種放不下的用窄版 */
export function fitSlot({ slot, slotn }, text) {
  const normal = mix(slot);
  return measure(normal, text) <= 64 ? normal : mix(slotn);
}

/** 站名：中文在上、英文在下。太長時，多個字的疊兩行，單一個字的用窄版。 */
function station(m, ctx, stop, x, color) {
  const { zh16, slot, sans10 } = ctx.fonts;
  const { zh, en } = nameOf(stop);
  const W = 64;
  m.clip(x, 0, x + W, 32);
  m.center(mix(null, zh16), zh, x, W, 1, color);
  const small = mix(sans10);
  const words = en.split(' ');
  if (measure(mix(slot), en) > W && words.length > 1) {
    // 找最平均的斷行位置，實車的 North／Hsinchu 就是這樣疊
    const lines = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    const widest = (pair) => Math.max(...pair.map((t) => measure(small, t)));
    const [top, bottom] = lines.reduce((a, b) => (widest(b) < widest(a) ? b : a));
    m.center(small, top, x, W, 17, color);
    m.center(small, bottom, x, W, 24, color);
  } else m.center(fitSlot(ctx.fonts, en), en, x, W, 17, color);
  m.noClip();
}

function doubleArrow(m, x, left) {
  // 前小後大，箭頭朝行進方向
  if (left) {
    arrow(m, x + 1, 15, 15, 5, WHITE, true, 2);
    arrow(m, x + 19, 15, 11, 4, WHITE, true, 2);
  } else {
    arrow(m, x + 2, 15, 11, 4, WHITE, false, 2);
    arrow(m, x + 16, 15, 15, 5, WHITE, false, 2);
  }
}

function movingArrow(m, x, left, pt) {
  const travel = Math.floor(pt / 110) % 16;
  arrow(m, left ? x + 17 - travel : x + travel, 15, 15, 5, YELLOW, left, 2);
}

function loco(m, x, left, pt) {
  const p = { '#': WHITE };
  m.icon(SMOKE[Math.floor(pt / 500) % SMOKE.length], x, 2, p, left);
  m.icon(LOCO, x, 11, p, left);
}

/** 三站式。mode：run 行駛、approach 接近、stop 停站（沒有前一站） */
function threeStations(m, ctx, pt, mode) {
  const { stops } = ctx.trip;
  const { i } = ctx.phase;
  const left = movesLeft(ctx.cfg);
  const slot = (n) => 32 + (left ? 2 - n : n) * 96; // n：0 前一站、1 焦點、2 再下一站
  const gap = (n) => (left ? 192 - n * 96 : 96 + n * 96);
  if (mode !== 'stop') station(m, ctx, stops[i - 1], slot(0), WHITE);
  if (mode !== 'approach' || blink(pt)) station(m, ctx, stops[i], slot(1), YELLOW);
  if (stops[i + 1]) {
    station(m, ctx, stops[i + 1], slot(2), WHITE);
    doubleArrow(m, gap(1), left);
  }
  if (mode === 'approach' || (mode === 'run' && pt % 8000 >= 4000)) movingArrow(m, gap(0), left, pt);
  else if (mode === 'run') loco(m, gap(0), left, pt);
}

/** 標籤在左、站名接在後面。中英文的站名對齊同一個 x */
function labelled(m, ctx, zhLabel, enLabel, zh, en, y = 1) {
  const { zh16, vga16 } = ctx.fonts;
  const f = mix(vga16, zh16);
  const v = mix(vga16);
  const x = Math.max(measure(f, zhLabel), measure(v, enLabel)) + 40;
  m.text(f, zhLabel, x - measure(f, zhLabel), y, WHITE);
  m.text(f, zh, x, y, YELLOW);
  m.text(v, enLabel, x - measure(v, enLabel), 16, WHITE);
  m.text(v, en, x, 16, YELLOW);
}

function clock(m, ctx, at) {
  const f = mix(ctx.fonts.clock);
  const [h, min] = ctx.clock.split(':');
  let x = m.text(f, h, 229, 9, WHITE);
  if (blink(at, 1000, 0.5)) m.text(f, ':', x, 9, WHITE);
  x += f.glyph(':').w;
  m.text(f, min, x, 9, WHITE);
}

function exitThisSide(m, ctx, pt) {
  const { zh16, sans14 } = ctx.fonts;
  for (const x of [33, 193]) {
    const w = 94;
    for (let i = 0; i < w; i++) for (const y of [0, 31]) m.set(x + i, y, YELLOW);
    for (let y = 0; y < 32; y++) for (const i of [0, w - 1]) m.set(x + i, y, YELLOW);
    for (let a = 0; a < 5; a++) {
      for (let b = 0; b < 5 - a; b++) {
        for (const [cx, sx] of [[x, 1], [x + w - 1, -1]]) for (const [cy, sy] of [[0, 1], [31, -1]]) m.set(cx + sx * a, cy + sy * b, YELLOW);
      }
    }
    m.center(mix(null, zh16), '本側開門', x, w, 1, WHITE);
    m.center(mix(sans14), 'Exit this side', x, w, 16, WHITE);
  }
  // 車門往兩側滑開，露出後面的熊
  const cycle = pt % 3200;
  const open = Math.round(Math.max(0, Math.min(1, (cycle - 600) / 1200)) * 13);
  m.icon(DOOR_BEAR, 149, 3, { '#': WHITE, o: [40, 40, 52] });
  for (const [dir, x0] of [[-1, 144], [1, 160]]) {
    const x = x0 + dir * open;
    m.rect(x, 1, 16, 30, WHITE);
    m.rect(x + 3, 4, 10, 11, TEAL);
    arrow(m, x + 3, 21, 10, 3, RED, dir < 0, 2);
  }
  if (open > 0) m.rect(160 - open, 1, 0, 30, null);
}

const PAGES = {
  dest: {
    label: '本列車終點站',
    ev: 'A',
    ms: 6000,
    draw(m, ctx) {
      const { zh, en } = nameOf(ctx.trip.stops.at(-1));
      const { zh16, vga16 } = ctx.fonts;
      const f = mix(vga16, zh16);
      m.text(f, zh, m.text(f, '本列車終點站：', 34, 1, WHITE), 1, YELLOW);
      m.text(mix(vga16), en, m.text(mix(vga16), 'To ', 34, 16, WHITE), 16, YELLOW);
    },
  },
  three: { label: '三站', ev: 'A', ms: 32000, draw: (m, ctx, pt) => threeStations(m, ctx, pt, 'run') },
  approach: { label: '三站，下一站閃爍', ev: 'A', ms: 5000, draw: (m, ctx, pt) => threeStations(m, ctx, pt, 'approach') },
  here: {
    label: '本站與時鐘',
    ev: 'A',
    ms: 6000,
    draw(m, ctx, pt, at) {
      const { zh, en } = nameOf(ctx.trip.stops[ctx.phase.i]);
      labelled(m, ctx, '本站:', 'This Stop:', zh, en);
      if (40 + 80 + en.length * 8 <= 226) clock(m, ctx, at);
    },
  },
  ahead: { label: '本站與下一站', ev: 'A', ms: 5000, draw: (m, ctx, pt) => threeStations(m, ctx, pt, 'stop') },
  door: { label: '本側開門', ev: 'A', ms: 6400, draw: exitThisSide },
  trialNext: {
    label: '下一站與時鐘',
    ev: 'A',
    note: '紅字「下一站／Next」和時鐘的位置照畫面；左側站名沒有拍到，是推測。',
    ms: 5000,
    draw(m, ctx, pt, at) {
      const { zh16, vga16 } = ctx.fonts;
      station(m, ctx, ctx.trip.stops[ctx.phase.i], 66, YELLOW);
      m.text(mix(null, zh16), '下一站', 164, 0, RED);
      m.text(mix(vga16), 'Next', 172, 16, RED);
      clock(m, ctx, at);
    },
  },
};

/** 上排中文、下排英文，同時往左捲，右邊留時鐘 */
function twoRows(ctx, zh, en, meta) {
  const speed = 60 * ctx.cfg.scroll;
  const f = mix(ctx.fonts.vga16, ctx.fonts.zh16);
  const rows = [ticker(f, zh, 33, 210, speed), ticker(f, en, 33, 210, speed)];
  return {
    ...meta,
    ms: Math.max(...rows.map((r) => r.ms)),
    fixed: true,
    draw(m, c, pt, at) {
      rows.forEach((r, k) => r.draw(m, k * 16, pt, VERMILION));
      clock(m, c, at);
    },
  };
}
function transfer(ctx) {
  const stop = ctx.trip.stops[ctx.phase.i];
  const names = transfersOf(stop).map((t) => t[1].replace(/^For /, ''));
  if (!names.length) return [];
  const en = `For ${names.join(' or ')}, please transfer at ${nameOf(stop).en} station.`;
  return [twoRows(ctx, transferText(stop), en, { label: '轉乘', ev: 'A', note: '實車在接近彰化時拍到「…。」和「…t Line, please transfe…」，中文比照 EMU3000，其餘是補的。' })];
}
const notices = (ctx, list) => list.map((n) => twoRows(ctx, n.zh, n.en, noticeMeta(n, 'EMU900')));

const terminal = (ctx) => {
  const tk = ticker(mix(ctx.fonts.vga16), terminalTicker(ctx), 34, 288, 60 * ctx.cfg.scroll);
  return {
    label: '終點站到了',
    ev: 'A',
    note: '畫面出自 2020–21 年影片；現行版到終點時是否相同還沒有看到。英文句子只拍到片段，其餘補齊。',
    ms: tk.ms,
    fixed: true,
    draw(m, c, pt) {
      const { zh16, vga16 } = c.fonts;
      const f = mix(vga16, zh16);
      m.text(f, nameOf(c.trip.stops.at(-1)).zh, m.text(f, '終點站到了：', 34, 1, WHITE), 1, YELLOW);
      tk.draw(m, 16, pt, ORANGE);
    },
  };
};

function plan(ctx) {
  const { kind } = ctx.phase;
  const P = PAGES;
  const door = opensHere(ctx) ? [P.door] : [];
  switch (kind) {
    case 'origin':
      return [P.here, P.dest, ...door, ...notices(ctx, doorNotices(ctx, 'EMU900'))];
    case 'depart':
      return [P.dest];
    case 'run':
      return [P.three, ...notices(ctx, runNotices(ctx, 'EMU900', 1))];
    case 'approach':
      return [P.approach, ...transfer(ctx), ...door];
    case 'stop':
      return [P.here, P.ahead, ...door, ...notices(ctx, doorNotices(ctx, 'EMU900'))];
    default:
      return [terminal(ctx), ...door];
  }
}

const TRIAL_NAMES = { 1020: 'Banquai' };

export const EMU900 = {
  type: 'EMU900',
  name: 'EMU900',
  classes: ['1131', '1132'],
  facing: true,
  doors: true,
  cars: 10,
  unit: strip(288, 32, { panel: '#07080c', off: '#191b22', dot: 0.86 }),
  fonts: FONTS,
  size: '288×32 全彩 LED',
  frame: carBox,
  versions: [
    { id: 'current', name: '現行版', about: '依 2020 到 2026 年的影片重繪。車頭圖示和黃色箭頭輪流出現，接近時站名閃爍，並顯示本側開門動畫。', plan },
    {
      id: 'trial',
      name: '試運轉版',
      about: '早期影片中的版本。多一頁紅字「下一站／Next」加時鐘，而且板橋拼成 Banquai。',
      patch: (trip) => ({
        ...trip,
        stops: trip.stops.map((s) => (TRIAL_NAMES[s.code] ? { ...s, en: TRIAL_NAMES[s.code] } : s)),
      }),
      plan: (ctx) => (ctx.phase.kind === 'run' ? [PAGES.trialNext, PAGES.three] : plan(ctx)),
    },
  ],
};
