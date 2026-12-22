// 前台：只有車廂和顯示器，沒有任何文字操作介面。
//
// 進後台的方式：長按顯示器 2 秒、按 Shift+S，或網址加上 #control。

import { Matrix } from './led/matrix.js';
import { Painter } from './led/painter.js';
import { doorLamp, movesLeft } from './displays/common.js';
import { SCENES } from './scenes.js';

const HOLD = 2000; // 長按多久進後台（毫秒）
const SLOP = 14; // 手指晃動容許範圍（像素）

export function createBoard(session, { enter, fail }) {
  const $ = (id) => document.getElementById(id);
  const root = $('view-board');
  const panel = $('panel');
  let visible = false;
  let matrix;
  let painter;
  let type;
  let lamp;
  let last = 0;

  function layout() {
    if (!visible || !session.fonts) return;
    const { display, state } = session;
    if (type !== display.type) {
      type = display.type;
      matrix = new Matrix(display.panel.w, display.panel.h);
      painter = new Painter($('led'), matrix, display.panel.look);
    }
    const { w, h } = display.panel;
    const { clientWidth: width, clientHeight: height } = root;
    const css = painter.resize(width < 760 ? width - 16 : Math.min(width * 0.78, 2400));
    const k = css / (w * 4); // 場景座標 → CSS 像素
    const cfg = session.cfg();
    const scene = SCENES[type](w * 4, h * 4, { car: state.car[type], left: movesLeft(cfg) });
    // 面板放在偏上三分之一。上方最多露出 800 單位，再高就只剩天花板
    const top = Math.min(800, Math.max(70 / k, (height / k) * 0.36));
    const vw = width / k;
    $('scene').innerHTML = `<svg viewBox="${w * 2 - vw / 2} ${-top} ${vw} ${height / k}" preserveAspectRatio="none" aria-hidden="true">${scene.svg}</svg>`;
    panel.style.top = `${top * k}px`;
    lamp = undefined;
  }

  function frame(now) {
    if (!visible) return;
    requestAnimationFrame(frame);
    if (now - last < 24) return; // 約 30–40 fps 就夠
    last = now;
    if (!session.fonts || type !== session.display.type) return;
    const { ctx, anim } = session.render(matrix);
    painter.paint();
    const lit = session.display.service === 'commuter' && doorLamp(ctx, anim);
    if (lit !== lamp) root.dataset.lamp = (lamp = lit) ? 'on' : 'off';
  }

  function update() {
    if (session.error) return fail(session.error);
    if (!session.fonts) return;
    $('loading').hidden = true;
    $('go').hidden = session.frozenAt === null;
    layout();
  }
  session.onChange(update);
  new ResizeObserver(layout).observe(root);
  $('go').onclick = () => session.play(true);

  // ---- 長按進後台 ----

  let press;
  const release = () => {
    clearTimeout(press?.timer);
    press = undefined;
    panel.classList.remove('holding');
  };
  panel.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    release();
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        release();
        enter();
      }, HOLD),
    };
    panel.classList.add('holding');
  });
  addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) release();
  });
  for (const name of ['pointerup', 'pointercancel', 'blur']) addEventListener(name, release);
  panel.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('keydown', (e) => {
    if (!visible || e.code !== 'KeyS' || !e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    enter();
  });

  // ---- 滑鼠閒置就藏起來 ----

  let idle;
  root.addEventListener('pointermove', () => {
    root.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => root.classList.add('idle'), 2500);
  });

  return {
    toggle(on) {
      if (on === visible) return;
      visible = on;
      release();
      if (!on) return;
      update();
      root.focus({ preventScroll: true });
      requestAnimationFrame(frame);
    },
  };
}
