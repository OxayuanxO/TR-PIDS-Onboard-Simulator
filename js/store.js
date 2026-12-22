// 前台和後台共用的一份設定。
//
// 前台只讀，後台負責改。同一個瀏覽器開兩個視窗時，改動會立刻傳過去；
// 關掉再開也會留著。沒有儲存空間的環境就只在這次有效。

export const KEY = 'tr-pids-v1';

export const DEFAULTS = {
  type: 'EMU900',
  version: {},
  mode: 'timetable', // tdx 即時位置 | timetable 依現在時刻對照表定時刻 | manual 手動按下一站
  car: { EMU900: 7, EMU3000: 5, EMU800: 8, PP: 10, CK: 4, TEMU1000: 8, TEMU2000: 1 },
  side: 'L',
  box: 'auto', // EMU3000 座席框：auto 依車廂，或指定 reserved | multi | business | free
  delay: 0,
  message: '',
  mute: [], // 不播的宣導，見 displays/notices.js
  scroll: 1,
  pace: 1,
  approach: 60,
  source: 'real', // real | custom
  train: null, // { n: 車次, date: YYYYMMDD, auto?: 系統代選 }，source 為 real 時有效
  play: null, // 手動模式的位置 { n, ms, wall }，見 engine/playback.js
  live: null, // 最近一次 TDX 查詢 { no, tried, got, error, report }，見 tdx.js
  doorDefault: 'L',
  doors: {},
  custom: { from: '新竹', to: '花蓮', via: '', time: '', no: '8888', cls: '1131', skips: [] },
};

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const MODES = ['tdx', 'timetable', 'manual'];
const PLAY = { n: 'number', ms: 'number', wall: 'number' };
const LIVE = { no: 'string', tried: 'number' };
const shaped = (v, shape) => (isObject(v) && Object.entries(shape).every(([k, type]) => typeof v[k] === type) ? v : null);

/** 補齊缺的欄位，丟掉型別不對的。舊版存下的資料也走這裡。 */
export function clean(saved) {
  const s = structuredClone(DEFAULTS);
  if (!isObject(saved)) return s;
  for (const key of Object.keys(s)) {
    const [was, now] = [s[key], saved[key]];
    if (key === 'train') s.train = shaped(now, { n: 'string', date: 'string' });
    else if (key === 'play') s.play = shaped(now, PLAY);
    else if (key === 'live') s.live = shaped(now, LIVE);
    else if (isObject(was)) s[key] = isObject(now) ? { ...was, ...now } : was;
    else if (typeof now === typeof was) s[key] = now;
  }
  if (!('box' in saved) && ['free', 'business'].includes(saved.seat)) s.box = saved.seat; // 舊版的欄位
  if (!MODES.includes(s.mode)) s.mode = DEFAULTS.mode;
  if (!Array.isArray(s.custom.skips)) s.custom.skips = [];
  if (!Array.isArray(s.mute)) s.mute = [];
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

const TDX_KEY = 'tr-pids-tdx';

/** TDX 金鑰另外存，不跟設定混在一起，也不會隨設定廣播出去。存不了就只在這次有效。 */
export function openKeys() {
  let held = null;
  return {
    get() {
      try {
        held = JSON.parse(localStorage.getItem(TDX_KEY));
      } catch {
        /* 沒有儲存空間 */
      }
      return shaped(held, { id: 'string', secret: 'string' });
    },
    set(pair) {
      held = pair;
      try {
        if (pair) localStorage.setItem(TDX_KEY, JSON.stringify(pair));
        else localStorage.removeItem(TDX_KEY);
      } catch {
        /* 同上 */
      }
    },
  };
}
