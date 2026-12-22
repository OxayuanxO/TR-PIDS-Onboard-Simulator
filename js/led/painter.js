// 把 Matrix 畫成一顆顆圓形 LED，畫在自己的畫布上，再由 screen.js 貼到面板的位置。
//
// 先把點陣當成 w×h 的小圖放大，再用圓點遮罩切出形狀，
// 比逐點呼叫 arc() 快很多，手機也能每幀更新。

const canvas = () => document.createElement('canvas');

export class Painter {
  constructor(matrix, look) {
    this.m = matrix;
    this.look = look; // { panel, off, dot, glow? }
    this.out = canvas();
    this.g = this.out.getContext('2d');
    this.src = canvas();
    this.src.width = matrix.w;
    this.src.height = matrix.h;
    this.srcG = this.src.getContext('2d');
    this.img = new ImageData(matrix.data, matrix.w, matrix.h);
    this.tmp = canvas();
    this.tmpG = this.tmp.getContext('2d');
  }

  /** s：一顆 LED 佔幾個實體像素，用整數邊緣才不會糊 */
  resize(s) {
    if (s === this.s) return;
    this.s = s;
    for (const c of [this.out, this.tmp]) {
      c.width = this.m.w * s;
      c.height = this.m.h * s;
    }
    this.mask = this.#dots('#000');
    this.off = this.#dots(this.look.off);
  }

  #dots(color) {
    const { s } = this;
    const c = canvas();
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
    const { g, tmpG, look } = this;
    const { width: w, height: h } = this.out;
    this.srcG.putImageData(this.img, 0, 0);

    tmpG.globalCompositeOperation = 'copy';
    tmpG.imageSmoothingEnabled = false;
    tmpG.drawImage(this.src, 0, 0, w, h);
    tmpG.globalCompositeOperation = 'destination-in';
    tmpG.fillStyle = this.mask;
    tmpG.fillRect(0, 0, w, h);

    g.globalCompositeOperation = 'source-over';
    g.fillStyle = look.panel;
    g.fillRect(0, 0, w, h);
    g.fillStyle = this.off;
    g.fillRect(0, 0, w, h);
    // 光暈：用雙線性放大當作便宜的模糊
    g.globalAlpha = look.glow ?? 0.3;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.src, 0, 0, w, h);
    g.globalAlpha = 1;
    g.drawImage(this.tmp, 0, 0);
    return this.out;
  }
}
