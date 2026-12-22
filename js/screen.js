// 一台完整的顯示器。前台、後台預覽、畫面一覽都用這個。
//
// unit = { w, h, panels, face?, over? }   LED。w、h 以最細那塊面板的點為單位
//   panels[] = { x, y, w, h, pitch, look, window? }
//     pitch 是點距倍數；window(path) 是外框開口的形狀，沒給就是整塊面板
//   face(g) 畫箱體，over(g, ctx) 畫不是點陣的發光部分（七段數字）
// unit = { w, h, lcd: true }              LCD。畫面直接用 2D 繪圖環境畫

import { Matrix } from './led/matrix.js';
import { Painter } from './led/painter.js';

/** LCD 的畫布，介面和 Matrix 對齊，registry 才能用同一套流程 */
export class LcdSurface {
  constructor(g, w, h) {
    Object.assign(this, { g, w, h, k: 1 });
  }
  clear() {
    this.g.setTransform(this.k, 0, 0, this.k, 0, 0);
  }
  noClip() {}
}

export function createScreen(canvas, unit) {
  const g = canvas.getContext('2d');
  const panels = unit.panels ?? [];
  const surfaces = unit.lcd ? [new LcdSurface(g, unit.w, unit.h)] : panels.map((p) => new Matrix(p.w, p.h));
  const painters = panels.map((p, i) => new Painter(surfaces[i], p.look));
  const box = document.createElement('canvas'); // 箱體不會動，畫一次就好
  let s = 0;

  function resizeTo(room, dpr) {
    // LED 用整數像素才不會糊；有 1.5 倍點距時再湊成偶數。高解析度螢幕看不出差別，就不湊
    if (!unit.lcd) {
      room = Math.max(1, Math.floor(room));
      if (dpr < 2 && room > 3 && panels.some((p) => p.pitch % 1)) room -= room % 2;
    }
    if (room === s) return;
    s = room;
    canvas.width = box.width = Math.round(unit.w * s);
    canvas.height = box.height = Math.round(unit.h * s);
    panels.forEach((p, i) => painters[i].resize(Math.max(1, Math.round(p.pitch * s))));
    if (unit.lcd) surfaces[0].k = s;
    if (!unit.face) return;
    const b = box.getContext('2d');
    b.scale(s, s);
    unit.face(b);
  }

  return {
    unit,
    surfaces,
    /** 在給定的 CSS 尺寸內盡量放大。回傳實際尺寸 */
    resize(maxW, maxH = Infinity, dpr = globalThis.devicePixelRatio || 1) {
      resizeTo(Math.min((maxW * dpr) / unit.w, (maxH * dpr) / unit.h), dpr);
      const k = Math.min(1 / dpr, maxW / canvas.width, maxH / canvas.height);
      canvas.style.width = `${canvas.width * k}px`;
      canvas.style.height = `${canvas.height * k}px`;
      return { w: canvas.width * k, h: canvas.height * k };
    },
    /** surfaces 的內容 → 畫面。LCD 在畫內容時就已經畫上去了 */
    paint(ctx) {
      if (unit.lcd) return;
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (unit.face) g.drawImage(box, 0, 0);
      panels.forEach((p, i) => {
        const [x, y, w, h] = [p.x * s, p.y * s, p.w * p.pitch * s, p.h * p.pitch * s];
        g.save();
        if (p.window) {
          g.scale(s, s);
          g.beginPath();
          p.window(g);
          g.clip();
          g.setTransform(1, 0, 0, 1, 0, 0);
          g.fillStyle = p.look.panel;
          g.fillRect(0, 0, canvas.width, canvas.height);
        }
        g.drawImage(painters[i].paint(), Math.round(x), Math.round(y), Math.round(w), Math.round(h));
        g.restore();
      });
      if (!unit.over) return;
      g.save();
      g.scale(s, s);
      unit.over(g, ctx);
      g.restore();
    },
  };
}
