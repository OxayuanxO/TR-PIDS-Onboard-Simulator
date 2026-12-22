// 車型登記處。新增車型：寫一個模組，加進這個陣列就好。
//
// 每個車型：{ type, name, classes[], cars, unit, fonts, size, frame?, versions[], facing?, doors?, carNote? }
//            classes 是這個車型跑的車種代碼；cars 是車廂號清單或節數
//            facing 表示裝在車門上方（分左右側），doors 表示畫面會用到開門側
//            carNote(trip, car) 是車廂選單裡的補充說明
// 每個版本：{ id, name, about, plan(ctx) → pages, patch?(trip) → trip, unit?, free?, alert? }
//            free 表示輪播不隨階段重來；alert = { every: 秒, page } 是定時插播
// 每一頁：  { label, ev, note?, ms, fixed?, sample?, draw(surface, ctx, pageMs, animMs) }
//            fixed 表示長度由跑馬燈或換頁動作決定，不受「每頁停留」設定影響
//            sample 是畫面一覽要取第幾毫秒

import { EMU900 } from './emu900.js';
import { EMU3000 } from './emu3000.js';
import { EMU800 } from './emu800.js';
import { PP } from './pp.js';
import { CK } from './chukuang.js';
import { TEMU1000 } from './temu1000.js';
import { TEMU2000 } from './temu2000.js';

export const DISPLAYS = [EMU900, EMU800, EMU3000, PP, CK, TEMU1000, TEMU2000];

export const displayOf = (type) => DISPLAYS.find((d) => d.type === type) ?? DISPLAYS[0];
export const versionOf = (display, id) => display.versions.find((v) => v.id === id) ?? display.versions[0];
export const unitOf = (display, version) => version.unit ?? display.unit;
export const carsOf = ({ cars }) => (Array.isArray(cars) ? cars : Array.from({ length: cars }, (_, i) => i + 1));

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

/** 畫一格。surfaces 的第一個是主面板，其餘依 unit.panels 的順序 */
export function renderFrame(surfaces, display, ctx, pages, ms, animMs) {
  const { page, pt } = pageAt(pages, ms);
  for (const f of surfaces) f.clear();
  const [main, ...rest] = surfaces;
  page.draw(main, ctx, pt, animMs);
  main.noClip();
  display.frame?.(main, ctx, animMs, ...rest);
  return page;
}

/** 畫面一覽要取第幾毫秒。自訂訊息很短時，不能超過一輪的長度 */
export const sampleOf = (page) => Math.min(page.ms * 0.5, page.sample ?? (page.fixed ? 4600 : 2500));
