// 播放位置。全部是純函式：由「何時、從哪裡開始播」加上現在時間算出來，
// 所以前台和後台、不同視窗之間不必互相回報，各自算就會一致。
//
// play = { n, k, ms, wall, on }
//   n    階段序號
//   k    這個階段走到幾成（0–1），決定模擬時刻
//   ms   這個階段的畫面已經播了多久，決定輪到哪一頁
//   wall 記下以上位置的時間（Date.now()）
//   on   是否往前走。暫停時列車停住，但看板照樣輪播

import { phaseIndexAt } from './trip.js';

/** 階段播放長度（毫秒）。濃縮模式每頁只播一次，但不會比真實時間還久。 */
export function phaseLength(phase, speed, pagesMs) {
  const real = (phase.end - phase.start) * 1000;
  if (speed === 'digest') return Math.min(real, pagesMs || real);
  return speed === 'live' ? real : real / Number(speed);
}

/**
 * @param lengthOf 階段序號 → 播放長度
 * 跑完最後一個階段就從頭再來。
 */
export function positionAt(play, count, lengthOf, now) {
  const passed = Math.max(0, now - play.wall);
  let n = Math.min(Math.max(0, play.n), count - 1);
  if (!play.on) return { n, k: play.k, ms: play.ms + passed };

  const rest = lengthOf(n) * (1 - play.k);
  if (passed < rest) return { n, k: play.k + passed / lengthOf(n), ms: play.ms + passed };

  let total = 0;
  for (let i = 0; i < count; i++) total += lengthOf(i);
  let left = (passed - rest) % total;
  n = (n + 1) % count;
  while (left >= lengthOf(n)) {
    left -= lengthOf(n);
    n = (n + 1) % count;
  }
  return { n, k: left / lengthOf(n), ms: left };
}

/** 跟著現在時刻：sec 是今天 0 時起的秒數，跨日班次自動加一天，超出範圍停在頭尾 */
export function livePosition(phases, sec) {
  const [start, end] = [phases[0].start, phases.at(-1).end];
  if (sec < start && sec + 86400 < end) sec += 86400;
  return positionOf(phases, sec);
}

/** 模擬時刻 → 位置 */
export function positionOf(phases, sec) {
  const t = Math.max(phases[0].start, Math.min(phases.at(-1).end - 0.01, sec));
  const n = phaseIndexAt(phases, t);
  const p = phases[n];
  return { n, k: (t - p.start) / (p.end - p.start), ms: (t - p.start) * 1000 };
}

/** 位置 → 模擬時刻（秒） */
export const timeOf = (phases, { n, k }) => phases[n].start + k * (phases[n].end - phases[n].start);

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
