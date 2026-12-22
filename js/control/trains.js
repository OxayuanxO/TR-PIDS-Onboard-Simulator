// 班次搜尋。純函式。

import { classesOf, norm, taipeiSec } from '../session.js';

const DAY = 2880; // 時刻以 30 秒為單位

/**
 * @param query 車次開頭數字，或依序停靠的站名，可混用
 * @returns {{ rec, time, board }[]} board 是搜尋的上車站（不是起站時才有）
 */
export function findTrains(session, { date, query, any, running, now = Date.now() }) {
  const { stations, timetable, display } = session;
  const words = query.split(/[\s,，、→>-]+/).filter(Boolean).map(norm);
  const first = words.find((w) => !/^\d/.test(w));
  const classes = any ? null : classesOf(display);
  const at = running ? taipeiSec(now) / 30 : null;
  const out = [];
  for (const rec of timetable.trains) {
    if (!session.runsOn(rec, date) || (classes && !classes.includes(rec.c))) continue;
    if (at !== null) {
      const [a, b] = [rec.s[0][2], rec.s.at(-1)[1]];
      if (!((at >= a && at < b) || (at + DAY >= a && at + DAY < b))) continue;
    }
    let from = 0;
    const ok = words.every((word) => {
      if (/^\d/.test(word)) return rec.n.startsWith(word);
      const i = rec.s.findIndex(([code], k) => k >= from && stations.get(code).zh === word);
      from = i;
      return i >= 0;
    });
    if (!ok) continue;
    const board = first ? rec.s.find(([code]) => stations.get(code).zh === first) : rec.s[0];
    out.push({ rec, time: board[2], board: board === rec.s[0] ? null : stations.get(board[0]) });
  }
  return out.sort((a, b) => (a.time % DAY) - (b.time % DAY));
}
