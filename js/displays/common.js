// 各車型共用的工具。

import { measure } from '../led/font.js';
import { displayEn, displayZh, TRANSFERS } from './names.js';

/** 依據等級，和 docs/research/onboard-pids.md 相同 */
export const EVIDENCE = {
  A: ['實車畫面', '照片或影片中直接看到這個版面'],
  B: ['文字紀錄', '有人記錄過這個畫面，但沒有看到實際版面'],
  C: ['推測', '沒有找到資料，比照其他畫面補上'],
};

export const nameOf = (stop) => ({ zh: displayZh(stop.zh), en: displayEn(stop.code, stop.en) });
export const transfersOf = (stop) => TRANSFERS[stop.code] ?? [];

export const blink = (ms, period = 1000, duty = 0.6) => ms % period < period * duty;

/** 只有一塊面板、沒有箱體的顯示器 */
export const strip = (w, h, look) => ({ w, h, panels: [{ x: 0, y: 0, w, h, pitch: 1, look }] });

/**
 * 跑馬燈：從右端捲入，到完全捲出為一輪。
 * 有些車型兩句之間不等前一句捲完：before 是前一句，還在畫面上往左走；
 * joined 表示下一句緊接著進來，這一頁就提早結束。gap 是兩句的間隔。
 */
export function ticker(font, text, x0, x1, speed, { before = '', joined = false, gap = 0 } = {}) {
  const w = measure(font, text);
  const lead = before && measure(font, before) + gap;
  return {
    ms: ((joined ? w + gap : x1 - x0 + w) / speed) * 1000,
    draw(m, y, pt, color, h = font.h) {
      const x = x1 - Math.floor((pt / 1000) * speed);
      m.clip(x0, y, x1, y + h);
      if (before) m.text(font, before, x - lead, y, color);
      m.text(font, text, x, y, color);
      m.noClip();
    },
  };
}

/** 水平箭頭。w 為總長，barb 為箭羽長，thick 為桿粗。(x, cy) 是左端與中線。 */
export function arrow(m, x, cy, w, barb, color, left, thick = 1) {
  for (let i = 0; i < w; i++) for (let k = 0; k < thick; k++) m.set(x + i, cy + k, color);
  const tip = left ? x : x + w - 1;
  const step = left ? 1 : -1;
  for (let i = 0; i <= barb; i++) {
    for (let k = 0; k < thick; k++) {
      m.set(tip + step * (i + k), cy - i, color);
      m.set(tip + step * (i + k), cy + thick - 1 + i, color);
    }
  }
}

/** 旅客看到的行進方向：面向左側車門時，車頭在右手邊 */
export const movesLeft = (cfg) => cfg.side === 'R';

/** 這一側會不會開門 */
export const opensHere = (ctx) => ctx.trip.stops[ctx.phase.i].door === ctx.cfg.side;
