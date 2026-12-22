// 把 Matrix 畫成一顆顆圓形 LED。
//
// 先把點陣當成 w×h 的小圖放大，再用圓點遮罩切出形狀，
// 比逐點呼叫 arc() 快很多，手機也能每幀更新。

export class Painter {
  constructor(canvas, matrix, look) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.m = matrix;
    this.look = look; // { panel, off, dot }
    this.src = document.createElement('canvas');
    this.src.width = matrix.w;
    this.src.height = matrix.h;
    this.srcG = this.src.getContext('2d');
    this.img = new ImageData(matrix.data, matrix.w, matrix.h);
    this.tmp = document.createElement('canvas');
    this.tmpG = this.tmp.getContext('2d');
    this.s = 0;
  }

  /** cssWidth：面板可用寬度。每顆 LED 用整數個實體像素，邊緣才不會糊。回傳實際 CSS 寬度。 */
  resize(cssWidth, dpr = window.devicePixelRatio || 1) {
    const s = Math.max(2, Math.floor((cssWidth * dpr) / this.m.w));
    if (s !== this.s) {
      this.s = s;
      for (const c of [this.canvas, this.tmp]) {
        c.width = this.m.w * s;
        c.height = this.m.h * s;
      }
      this.mask = this.#dots('#000');
      this.off = this.#dots(this.look.off);
    }
    const css = Math.min((this.m.w * s) / dpr, cssWidth);
    this.canvas.style.width = `${css}px`;
    this.canvas.style.height = `${(css * this.m.h) / this.m.w}px`;
    return css;
  }

  #dots(color) {
    const { s } = this;
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.fillStyle = color;
    if (s < 4) g.fillRect(0, 0, s - (s > 2 ? 1 : 0), s - (s > 2 ? 1 : 0));
    else {
      g.beginPath();
      g.arc(s / 2, s / 2, (s / 2) * this.look.dot, 0, Math.PI * 2);
      g.fill();
    }
    return this.g.createPattern(c, 'repeat');
  }

  paint() {
    const { g, tmpG, canvas } = this;
    const { width: w, height: h } = canvas;
    this.srcG.putImageData(this.img, 0, 0);

    tmpG.globalCompositeOperation = 'copy';
    tmpG.imageSmoothingEnabled = false;
    tmpG.drawImage(this.src, 0, 0, w, h);
    tmpG.globalCompositeOperation = 'destination-in';
    tmpG.fillStyle = this.mask;
    tmpG.fillRect(0, 0, w, h);

    g.globalCompositeOperation = 'source-over';
    g.fillStyle = this.look.panel;
    g.fillRect(0, 0, w, h);
    g.fillStyle = this.off;
    g.fillRect(0, 0, w, h);
    // 光暈：用雙線性放大當作便宜的模糊
    g.globalAlpha = 0.3;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.src, 0, 0, w, h);
    g.globalAlpha = 1;
    g.drawImage(this.tmp, 0, 0);
  }
}
