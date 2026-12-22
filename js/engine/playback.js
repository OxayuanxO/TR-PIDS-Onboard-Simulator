// 看板現在該停在哪個階段。全部是純函式：由設定加上現在時間算出來，
// 所以前台和後台、不同視窗之間不必互相回報，各自算就會一致。
//
// 位置 = { n: 階段序號, ms: 這個階段的畫面已經播了多久 }
// 三種模式各有一個算法：
//   時刻表 scheduledPosition   依現在時刻對照表定時刻
//   TDX    reportedPosition    同上，但不超出最近一次回報的範圍
//   手動   manualPosition      停在原地，等使用者按下一步

import { phaseIndexAt } from './trip.js';

const DAY = 86400;

/** 起步與接近是過場：手動模式下播完會自己接到下一個階段 */
const PASSING = new Set(['depart', 'approach']);

/** 跨日班次：把今天 0 時起的秒數，換到這班車自己的時間軸上 */
export function onAxis(phases, sec) {
  return sec < phases[0].start && sec + DAY < phases.at(-1).end ? sec + DAY : sec;
}

/** 這班車現在的狀況：before 還沒開、running 行駛中、after 已收班 */
export function serviceState(phases, sec) {
  const t = onAxis(phases, sec);
  return t < phases[0].start ? 'before' : t >= phases.at(-1).end ? 'after' : 'running';
}

/** 沒在跑的時候停在起站或終點的畫面，畫面照常輪播 */
export function scheduledPosition(phases, sec) {
  const t = onAxis(phases, sec);
  if (t < phases[0].start) return { n: 0, ms: sec * 1000 };
  const n = phaseIndexAt(phases, t);
  return { n, ms: (t - phases[n].start) * 1000 };
}

/**
 * @param play { n, ms, wall }：wall 是記下位置的時間（Date.now()）
 * @param lengthOf 階段序號 → 所有畫面播一輪的毫秒數，只用在過場
 */
export function manualPosition(play, phases, lengthOf, now) {
  let n = Math.min(Math.max(0, play.n), phases.length - 1);
  let ms = play.ms + Math.max(0, now - play.wall);
  while (PASSING.has(phases[n].kind)) {
    const length = lengthOf(n);
    if (ms < length) break;
    ms -= length;
    n++; // 過場後面一定還有階段
  }
  return { n, ms };
}

/** 手動模式按一下會去的階段：停站 → 開車，行駛 → 進站，終點 → 回起站 */
export function nextStep(phases, n) {
  const { kind } = phases[n];
  if (kind === 'terminal') return 0;
  return kind === 'depart' ? n + 2 : n + 1;
}

/** 退回前一個會停住的階段 */
export function previousStep(phases, n) {
  let k = n - 1;
  while (k > 0 && PASSING.has(phases[k].kind)) k--;
  return Math.max(0, k);
}

/**
 * TDX 回報的車站 → 列車可能所在的階段範圍。
 *
 * 回報多半是「剛離開某站」，那一站可能只是通過，所以也要比對兩個停靠站之間的路線。
 * @param report { code, status }：status 0 進站中、1 在站上、2 已離站
 * @param same (code, stop) → 是不是同一站
 * @param passes (i) → 第 i−1 站到第 i 站之間的站碼
 * @param guess 依時刻推估的階段。環島班次會經過同一站兩次，取最接近的
 * @returns {{ lo, hi } | null} 對不上路線時為 null
 */
export function boundsOf(report, phases, stops, { same, passes, guess }) {
  const find = (i, ...kinds) => phases.findIndex((p) => p.i === i && kinds.includes(p.kind));
  const standing = (i) => find(i, 'origin', 'stop', 'terminal');
  const last = stops.length - 1;
  const found = [];
  stops.forEach((stop, i) => {
    if (!same(report.code, stop)) return;
    if (report.status === 2 && i < last) found.push({ lo: find(i + 1, 'depart'), hi: standing(i + 1) });
    else if (report.status === 0 && i > 0) found.push({ lo: find(i, 'approach'), hi: standing(i) });
    else found.push({ lo: standing(i), hi: standing(i) });
  });
  if (!found.length) {
    for (let i = 1; i <= last; i++) if (passes(i).includes(report.code)) found.push({ lo: find(i, 'run'), hi: standing(i) });
  }
  const away = ({ lo, hi }) => Math.max(lo - guess, guess - hi, 0);
  return found.sort((a, b) => away(a) - away(b))[0] ?? null;
}

/**
 * 依誤點後的時刻推估，但不超出回報的範圍。
 * @param held 收到這次回報後過了幾毫秒，位置被拉到範圍開頭時用
 */
export function reportedPosition(phases, bounds, sec, held) {
  const pos = scheduledPosition(phases, sec);
  if (!bounds) return pos;
  if (pos.n < bounds.lo) return { n: bounds.lo, ms: Math.max(0, held) };
  if (pos.n > bounds.hi) return { n: bounds.hi, ms: (onAxis(phases, sec) - phases[bounds.hi].start) * 1000 };
  return pos;
}

/** 行程改了以後，找回同一站、同一階段。找不到就退到同一站，再不行就從頭。 */
export function samePlace(before, stopsBefore, phases, stops) {
  const code = stopsBefore[before.i]?.code;
  let near = -1;
  for (const [n, p] of phases.entries()) {
    if (stops[p.i].code !== code) continue;
    if (p.kind === before.kind && (p.i === before.i || stops[before.i]?.code !== code)) return { n, same: true };
    if (near < 0) near = n;
  }
  return { n: Math.max(0, near), same: false };
}
