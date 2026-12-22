// LED 畫布：以「一點 = 一個元素」記錄顏色，和螢幕解析度無關。

import { measure } from './font.js';

export class Matrix {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4); // RGBA；A=0 表示不亮
    this.noClip();
  }

  clear() {
    this.data.fill(0);
    this.noClip();
  }

  clip(x0, y0, x1, y1) {
    this.c = [Math.max(0, x0), Math.max(0, y0), Math.min(this.w, x1), Math.min(this.h, y1)];
  }

  noClip() {
    this.c = [0, 0, this.w, this.h];
  }

  set(x, y, color) {
    const [x0, y0, x1, y1] = this.c;
    if (x < x0 || y < y0 || x >= x1 || y >= y1) return;
    const o = (y * this.w + x) * 4;
    if (!color) {
      this.data[o + 3] = 0;
      return;
    }
    this.data[o] = color[0];
    this.data[o + 1] = color[1];
    this.data[o + 2] = color[2];
    this.data[o + 3] = 255;
  }

  lit(x, y) {
    return this.data[(y * this.w + x) * 4 + 3] > 0;
  }

  rect(x, y, w, h, color) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, color);
  }

  text(font, str, x, y, color) {
    x = Math.round(x);
    for (const ch of str) {
      const g = font.glyph(ch);
      if (x + g.w > this.c[0] && x < this.c[2]) {
        for (let r = 0; r < g.h; r++) {
          for (let i = 0; i < g.w; i++) {
            if ((g.bits[g.off + r * g.nb + (i >> 3)] >> (7 - (i & 7))) & 1) this.set(x + i, y + g.dy + r, color);
          }
        }
      }
      x += g.w;
      if (x >= this.c[2]) break;
    }
    return x;
  }

  /** 在 [x, x+w) 內置中 */
  center(font, str, x, w, y, color) {
    return this.text(font, str, x + Math.floor((w - measure(font, str)) / 2), y, color);
  }

  /** rows：字串陣列，palette 把字元對應到顏色，沒對應到的不畫 */
  icon(rows, x, y, palette, flip = false) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const color = palette[row[flip ? row.length - 1 - i : i]];
        if (color) this.set(x + i, y + j, color);
      }
    });
  }

  /** 把亮點轉成文字，測試與除錯用 */
  dump() {
    const out = [];
    for (let y = 0; y < this.h; y++) {
      let s = '';
      for (let x = 0; x < this.w; x++) s += this.lit(x, y) ? '#' : '.';
      out.push(s);
    }
    return out.join('\n');
  }
}
