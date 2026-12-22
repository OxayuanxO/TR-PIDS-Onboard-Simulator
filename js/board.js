// 前台：只有顯示器本身，沒有任何文字操作介面。
//
// 進後台：長按 2 秒、按 Shift+S，或網址加上 #control。
// 手動模式：點一下、→、空白鍵或 Enter 前進，← 退回。

import { createScreen } from './screen.js';

const HOLD = 2000; // 長按多久進後台（毫秒）
const SLOP = 14; // 手指晃動容許範圍（像素）

export function createBoard(session, { enter, fail }) {
  const $ = (id) => document.getElementById(id);
  const root = $('view-board');
  const canvas = $('led');
  let visible = false;
  let screen;
  let last = 0;

  function layout() {
    if (!visible || !session.fonts) return;
    if (screen?.unit !== session.unit) screen = createScreen(canvas, session.unit);
    const { clientWidth: w, clientHeight: h } = root;
    const edge = w < 760 ? 8 : 24;
    screen.resize(w - edge * 2, h - edge * 2);
  }

  function frame(now) {
    if (!visible) return;
    requestAnimationFrame(frame);
    if (now - last < 24) return; // 約 30–40 fps 就夠
    last = now;
    if (!session.fonts || screen?.unit !== session.unit) return;
    const { ctx } = session.render(screen.surfaces);
    screen.paint(ctx);
  }

  function update() {
    if (session.error) return fail(session.error);
    if (!session.fonts) return;
    $('loading').hidden = true;
    // 手動模式按一下就會換畫面，不需要另外的播放按鈕
    $('go').hidden = session.frozenAt === null || session.state.mode === 'manual';
    layout();
  }
  session.onChange(update);
  new ResizeObserver(layout).observe(root);
  $('go').onclick = () => session.unfreeze();

  // ---- 短按前進，長按進後台 ----

  let press;
  const release = () => {
    clearTimeout(press?.timer);
    press = undefined;
    root.classList.remove('holding');
  };
  root.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0 || e.target === $('go')) return;
    release();
    press = {
      x: e.clientX,
      y: e.clientY,
      timer: setTimeout(() => {
        release();
        enter();
      }, HOLD),
    };
    root.classList.add('holding');
  });
  addEventListener('pointermove', (e) => {
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) release();
  });
  addEventListener('pointerup', () => {
    if (press) session.advance();
    release();
  });
  for (const name of ['pointercancel', 'blur']) addEventListener(name, release);
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  addEventListener('keydown', (e) => {
    if (!visible || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyS' && e.shiftKey) enter();
    else if (e.target === $('go') || e.repeat || session.state.mode !== 'manual') return;
    else if (['ArrowRight', ' ', 'Enter'].includes(e.key)) session.advance();
    else if (e.key === 'ArrowLeft') session.back();
    else return;
    e.preventDefault();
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
