// 前台和後台共用的一份設定。
//
// 前台只讀，後台負責改。同一個瀏覽器開兩個視窗時，改動會立刻傳過去；
// 關掉再開也會留著。沒有儲存空間的環境就只在這次有效。

export const KEY = 'tr-pids-v1';

export const DEFAULTS = {
  type: 'EMU900',
  version: {},
  car: { EMU900: 7, EMU3000: 5, EMU800: 8 },
  side: 'L',
  seat: 'reserved',
  delay: 0,
  message: '',
  scroll: 1,
  pace: 1,
  approach: 60,
  speed: 'digest', // digest | 1 | 10 | live
  source: 'real', // real | custom
  train: null, // { n: 車次, date: YYYYMMDD, auto?: 系統代選 }，source 為 real 時有效
  play: null, // 播放位置，見 engine/playback.js
  doorDefault: 'L',
  doors: {},
  custom: { from: '新竹', to: '花蓮', via: '', time: '08:00', no: '8888', cls: '1131', skips: [] },
};

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const PLAY = { n: 'number', k: 'number', ms: 'number', wall: 'number', on: 'boolean' };

/** 補齊缺的欄位，丟掉型別不對的。舊版存下的資料也走這裡。 */
export function clean(saved) {
  const s = structuredClone(DEFAULTS);
  if (!isObject(saved)) return s;
  for (const key of Object.keys(s)) {
    const [was, now] = [s[key], saved[key]];
    if (key === 'train') s.train = isObject(now) && typeof now.n === 'string' && typeof now.date === 'string' ? now : null;
    else if (key === 'play') s.play = isObject(now) && Object.entries(PLAY).every(([k, type]) => typeof now[k] === type) ? now : null;
    else if (isObject(was)) s[key] = isObject(now) ? { ...was, ...now } : was;
    else if (typeof now === typeof was) s[key] = now;
  }
  if (!Array.isArray(s.custom.skips)) s.custom.skips = [];
  return s;
}

/** @param onRemote 另一個視窗改了設定時呼叫 */
export function openStore(onRemote) {
  let state;
  try {
    state = clean(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    state = clean(null);
  }

  const receive = (raw) => {
    Object.assign(state, clean(raw));
    onRemote();
  };
  let channel;
  try {
    channel = new BroadcastChannel(KEY);
    channel.onmessage = (e) => receive(e.data);
  } catch {
    // 沒有 BroadcastChannel 就靠 storage 事件，慢一點而已
    globalThis.addEventListener?.('storage', (e) => {
      if (e.key === KEY && e.newValue) receive(JSON.parse(e.newValue));
    });
  }

  let timer;
  const write = () => {
    clearTimeout(timer);
    timer = undefined;
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* 存不了就算了，這次仍然有效 */
    }
  };
  globalThis.addEventListener?.('pagehide', () => timer && write());

  return {
    state,
    push() {
      channel?.postMessage(structuredClone(state));
      clearTimeout(timer);
      timer = setTimeout(write, 200);
    },
  };
}
