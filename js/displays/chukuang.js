// 莒光號。現存客車有兩種外觀，同一列車可能混用，做成兩個版本。
//
// 所有影片都只看到同一組跑馬燈從頭輪到尾，沒有下一站或本站畫面，
// 所以輪播不隨車站重來（free）。

import { mix } from '../led/font.js';
import { ticker } from './common.js';
import { ckTicker } from './messages.js';
import { allNotices, noticeMeta, wholeText } from './notices.js';

const RED = [255, 62, 58];
const LOOK = { panel: '#0b0708', off: '#1c1112', dot: 0.82, glow: 0.36 };
/** 兩種外觀拍到的安全宣導不一樣 */
const FIRE =
  '本車廂設置有滅火器,緊急時請依標示位置取用。This car is equipped with a fire extinguisher. ' +
  '緊急時請拉下車門旁把手,以人力開啟車門逃生。In case of emergency, pull the handle beside the door to escape from the train.';

const HELP =
  '警鈴響起或需要服務時，敬請旅客撥打02-2314-7808，以轉通知列車長處理。緊急時可開啟車門逃生（列車停止後，依車門旁標示操作），感謝您的配合。';
const FIRE_NOTE = '拍到「…設置有滅火器,緊急時…標示位置取用。This …d with a fire exti…」和「…ape from the train…」，其餘是補的。';
const HELP_NOTE = '拍到「…808，以轉通知列車長…」「…逃生（列車停止後，…」和「…的配合。」，其餘是補的。電話照車廂內的告示。';

function scroll(ctx, text, extra) {
  const w = ctx.unitW ?? 160;
  const tk = ticker(mix(ctx.fonts.vga16, ctx.fonts.zh16), text, 0, w, 44 * ctx.cfg.scroll);
  return { ms: tk.ms, fixed: true, draw: (m, c, pt) => tk.draw(m, 0, pt, RED), ...extra };
}

const planFor = (w, safety, note) => (c) => {
  const ctx = { ...c, unitW: w };
  const loop = [
    scroll(ctx, ckTicker(ctx), { label: '列車資訊', ev: 'A', note: '「沿途停靠」列出全部的站。途中會不會拿掉已經過的站，還沒有看到。', sample: 5200 }),
    scroll(ctx, safety, { label: '安全宣導', ev: 'A', note, sample: 6400 }),
  ];
  // 每輪完一次列車資訊，插一則共用的宣導
  const extra = allNotices(ctx, 'CK').map((n) => scroll(ctx, wholeText(n), noticeMeta(n, 'CK')));
  return extra.length ? extra.flatMap((page) => [...loop, page]) : loop;
};

function lamps(g, x) {
  for (const [dx, color] of [[0, '#6d6b60'], [2.2, '#c9c08a']]) {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x + dx, 2.4, 0.7, 0, 7);
    g.fill();
  }
  g.fillStyle = '#17150f';
  g.fillRect(x - 0.6, 4.6, 3.6, 3.6);
}

// ---- 箱型：圓窗、倒梯形窗 ----

const BOX = { w: 168, h: 68 };
const ROUND = { cx: 24, cy: 21, r: 12.6 };
const trapezoid = (g) => {
  g.moveTo(5, 42);
  g.lineTo(163, 42);
  g.lineTo(159, 62);
  g.lineTo(9, 62);
  g.closePath();
};
const boxUnit = {
  ...BOX,
  face(g) {
    const plate = g.createLinearGradient(0, 0, 0, BOX.h);
    plate.addColorStop(0, '#d8cfae');
    plate.addColorStop(0.92, '#cbc19d');
    plate.addColorStop(1, '#a89e7c');
    g.fillStyle = plate;
    g.fillRect(0, 0, BOX.w, BOX.h);
    lamps(g, 163);
  },
  panels: [
    { x: 4, y: 44, pitch: 1, w: 160, h: 16, look: LOOK, window: trapezoid },
    { x: ROUND.cx - 13, y: ROUND.cy - 13, pitch: 1, w: 26, h: 26, look: LOOK, window: (g) => g.arc(ROUND.cx, ROUND.cy, ROUND.r, 0, 7) },
  ],
};

// ---- 嵌入型：七段數字、矩形窗 ----

const SEGMENTS = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', A: 'abcefg' };
const WINDOW = { x: 2, y: 2, w: 29, h: 21 };
const frameAround = (g, x, y, w, h) => {
  g.fillStyle = '#e6decb';
  g.beginPath();
  g.roundRect(x - 1.4, y - 1.4, w + 2.8, h + 2.8, 1.6);
  g.fill();
  g.fillStyle = '#0b0708';
  g.beginPath();
  g.roundRect(x, y, w, h, 0.6);
  g.fill();
};

/** 往右斜的七段數字，貼著窗的右邊 */
function sevenSegment(g, ctx) {
  const text = String(ctx.cfg.car);
  const [w, h] = [9, 15];
  g.lineCap = 'round';
  g.shadowColor = '#ff2a4a';
  g.strokeStyle = '#ff5a6c';
  g.lineWidth = 1.5;
  [...text].reverse().forEach((ch, k) => {
    const left = WINDOW.x + WINDOW.w - 13.4 - k * 13;
    const at = (x, y) => [left + x * w + (1 - y) * 2.6, WINDOW.y + 3 + y * h];
    const line = { a: [0, 0, 1, 0], b: [1, 0, 1, 0.5], c: [1, 0.5, 1, 1], d: [0, 1, 1, 1], e: [0, 0.5, 0, 1], f: [0, 0, 0, 0.5], g: [0, 0.5, 1, 0.5] };
    for (const s of SEGMENTS[ch] ?? '') {
      const [x0, y0, x1, y1] = line[s];
      const [a, b] = [at(x0, y0), at(x1, y1)];
      const [dx, dy] = [(b[0] - a[0]) * 0.12, (b[1] - a[1]) * 0.12]; // 相鄰兩段之間留縫
      g.beginPath();
      g.moveTo(a[0] + dx, a[1] + dy);
      g.lineTo(b[0] - dx, b[1] - dy);
      g.stroke();
    }
  });
}
const flushUnit = {
  w: 150,
  h: 55,
  face(g) {
    g.fillStyle = '#c9bfa8';
    g.fillRect(0, 0, 150, 55);
    frameAround(g, WINDOW.x + 1, WINDOW.y + 1, WINDOW.w, WINDOW.h);
    frameAround(g, 2.5, 33, 145, 18);
  },
  panels: [{ x: 3, y: 34, pitch: 1, w: 144, h: 16, look: LOOK }],
  over(g, ctx) {
    g.translate(1, 1);
    sevenSegment(g, ctx);
  },
};

function roundNumber(m, ctx, at, car) {
  car?.center(mix(ctx.fonts.vga16), String(ctx.cfg.car), 0, 26, 5, RED);
}

export const CK = {
  type: 'CK',
  name: '莒光號',
  classes: ['1110', '1112'],
  cars: [...Array.from({ length: 12 }, (_, i) => i + 1), '1A'],
  unit: boxUnit,
  fonts: ['zh16', 'vga16'],
  size: '單列 16 點紅色 LED',
  frame: roundNumber,
  versions: [
    {
      id: 'box',
      name: '箱型，圓窗',
      about: 'FPK10400、10500 型客車。車廂號在圓窗裡，文字窗上寬下窄。只有跑馬燈，不會顯示下一站。',
      plan: planFor(160, FIRE, FIRE_NOTE),
      free: true,
    },
    {
      id: 'flush',
      name: '嵌入型，七段數字',
      about: 'FPK10600 型客車。直接嵌在牆板上，車廂號是七段數字，靠右。只有跑馬燈，不會顯示下一站。',
      plan: planFor(144, HELP, HELP_NOTE),
      unit: flushUnit,
      free: true,
    },
  ],
};
