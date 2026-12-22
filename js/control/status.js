// 播放列的說明文字：現在依什麼在走、為什麼停住、怎麼解決。純函式。

import { hhmm } from '../engine/trip.js';
import { nameOf } from '../displays/common.js';
import { taipeiSec } from '../session.js';

const FAILED = {
  key: 'TDX 不接受這組金鑰。請按「更改金鑰」，重新貼上 Client ID 和 Client Secret。',
  busy: 'TDX 說查詢太頻繁，5 分鐘後再試。',
  quota: 'TDX 拒絕了這次查詢，可能是這組金鑰沒有權限，或本月額度用完了。30 分鐘後再試。',
  network: '連不上 TDX。請確認網路。有些網頁環境不准連到外面，要把這個專案放到自己的網站或電腦上才能同步。',
  server: 'TDX 暫時沒有回應，1 分鐘後再試。',
};
const DOING = ['正要進', '停在', '已離開'];
const clockOf = (ms) => hhmm(taipeiSec(ms));

function bySchedule(session) {
  const { trip, record, state } = session;
  const [first, last] = [trip.stops[0], trip.stops.at(-1)];
  const idle = record && !session.runsOn(record, session.today()) ? '這班車今天沒有開。' : '';
  switch (session.service()) {
    case 'before':
      return `${idle}${hhmm(first.dep)} 才從${nameOf(first).zh}開車，看板先停在起站畫面。想馬上看，可以改用「手動」。`;
    case 'after':
      return `${idle}${hhmm(last.arr)} 已經到${nameOf(last).zh}，看板停在終點畫面。想從頭看，可以改用「手動」。`;
    default:
      return `${idle}依表定時刻行駛中${state.mode === 'timetable' && state.delay ? `，加上誤點 ${state.delay} 分` : ''}。`;
  }
}

/** @returns {{ text, bad }} bad 表示需要使用者處理 */
export function statusOf(session, hasKeys) {
  const { state } = session;
  if (state.mode === 'manual') return { text: '看板停在這裡，按了才前進。也可以在看板上點一下，或按鍵盤的 →，← 是退回。' };
  if (state.mode === 'timetable') return { text: bySchedule(session) };
  if (state.source === 'custom') return { text: `自訂路線沒有即時資料，先依時刻表走。${bySchedule(session)}` };
  if (!hasKeys) return { text: '填入 TDX 金鑰才會同步，現在先依時刻表走。', bad: true };

  const live = state.live?.no === session.trip.number ? state.live : null;
  const now = session.live;
  if (now) {
    const late = now.delay ? `誤點 ${now.delay} 分` : '準點';
    const again = live.error ? '剛才一次查詢沒有成功，會再試。' : '';
    return { text: `TDX ${clockOf(now.updated)} 回報：${DOING[now.status] ?? '在'}${now.name.replaceAll('臺', '台')}，${late}。${again}` };
  }
  if (live?.error) return { text: `${FAILED[live.error] ?? FAILED.server}現在先依時刻表走。`, bad: true };
  if (!live?.got) return { text: '正在向 TDX 查詢這班車…' };
  if (live.report) return { text: `TDX 上次回報是 ${clockOf(live.report.updated)}，太久沒有更新，先依時刻表走。` };
  return { text: `TDX 現在沒有這班車的位置，可能還沒開車或已經收班。${bySchedule(session)}` };
}

/** 手動按鈕上的字：按下去會發生的事 */
export function actionOf({ kind, stop }) {
  const { zh } = nameOf(stop);
  return {
    origin: `回到起站${zh}`,
    depart: `開車，下一站${zh}`,
    approach: `進站，${zh}`,
    stop: `到站，${zh}`,
    terminal: `到站，終點${zh}`,
  }[kind];
}
