// 車型登記處。新增車型：寫一個模組，加進這個陣列就好。
//
// 每個車型：{ type, service, cars, panel, fonts, size, frame?, versions[] }
// 每個版本：{ id, name, about, plan(ctx) → pages, patch?(trip) → trip }
// 每一頁：  { label, ev, note?, ms, fixed?, draw(matrix, ctx, pageMs, animMs) }
//            fixed 表示長度由跑馬燈決定，不受「每頁停留」設定影響

import { EMU900 } from './emu900.js';
import { EMU3000 } from './emu3000.js';
import { EMU800 } from './emu800.js';

export const DISPLAYS = [EMU900, EMU3000, EMU800];

export const displayOf = (type) => DISPLAYS.find((d) => d.type === type) ?? DISPLAYS[0];
export const versionOf = (display, id) => display.versions.find((v) => v.id === id) ?? display.versions[0];

/** 依階段內經過的時間挑出目前這一頁；所有頁播完就從頭循環 */
export function pageAt(pages, ms) {
  const total = pages.reduce((s, p) => s + p.ms, 0);
  let t = total > 0 ? ms % total : 0;
  for (const page of pages) {
    if (t < page.ms) return { page, pt: t };
    t -= page.ms;
  }
  return { page: pages[pages.length - 1], pt: 0 };
}

/** 畫一格 */
export function renderFrame(matrix, display, ctx, pages, ms, animMs) {
  const { page, pt } = pageAt(pages, ms);
  matrix.clear();
  page.draw(matrix, ctx, pt, animMs);
  matrix.noClip();
  display.frame?.(matrix, ctx, animMs);
  return page;
}
