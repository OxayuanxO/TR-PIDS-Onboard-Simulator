// 向交通部 TDX 查一班車的即時位置。
//
// 由瀏覽器直接連線，用使用者自己的 Client ID 與 Client Secret。
// 金鑰只存在這個瀏覽器，除了 TDX 的登入網址以外不會送到任何地方。
//
// 官方說明：這份資料在列車「離站時」更新，車站可能是停靠站，也可能只是通過的站。

const TOKEN = 'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token';
const DATA = 'https://tdx.transportdata.tw/api/basic/v3/Rail/TRA/TrainLiveBoard/TrainNo/';

/** 查詢間隔（毫秒）。來源每 30 秒更新；抓慢一點，免費額度才夠用 */
export const EVERY = 60_000;
const WAIT = { busy: 300_000, quota: 1800_000 };

/** code：key 金鑰不對、busy 查太快、quota 沒有權限或額度用完、network 連不上、server TDX 出錯 */
export class TdxError extends Error {
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}

export function createTdx({ fetch = globalThis.fetch.bind(globalThis), clock = Date.now } = {}) {
  let token; // { value, until, id }

  async function call(url, options) {
    try {
      return await fetch(url, { ...options, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new TdxError('network');
    }
  }
  async function login({ id, secret }) {
    const res = await call(TOKEN, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }),
    });
    if (res.status === 429) throw new TdxError('busy');
    if (res.status >= 500) throw new TdxError('server', String(res.status));
    if (!res.ok) throw new TdxError('key');
    const body = await res.json();
    token = { value: body.access_token, until: clock() + (body.expires_in - 60) * 1000, id };
  }

  /** @returns {Promise<{ code, name, status, delay, updated } | null>} null 表示 TDX 現在沒有這班車 */
  return async function locate(no, keys, retry = true) {
    if (!token || token.id !== keys.id || clock() >= token.until) await login(keys);
    const res = await call(`${DATA}${encodeURIComponent(no)}?$format=JSON`, { headers: { authorization: `Bearer ${token.value}` } });
    if (res.status === 401) {
      token = undefined;
      if (retry) return locate(no, keys, false);
      throw new TdxError('key');
    }
    if (res.status === 429) throw new TdxError('busy');
    if (res.status === 403) throw new TdxError('quota');
    if (!res.ok) throw new TdxError('server', String(res.status));
    return pick(await res.json(), no);
  };
}

/** 取最新的一筆 */
export function pick(body, no) {
  const rows = (body.TrainLiveBoards ?? []).filter((r) => r.TrainNo === no && r.StationID);
  const row = rows.sort((a, b) => Date.parse(b.UpdateTime) - Date.parse(a.UpdateTime))[0];
  if (!row) return null;
  return {
    code: row.StationID,
    name: row.StationName?.Zh_tw ?? '',
    status: row.TrainStationStatus ?? 2,
    delay: Math.max(0, row.DelayTime ?? 0),
    updated: Date.parse(row.UpdateTime) || Date.parse(body.UpdateTime) || 0,
  };
}

/** 上次查詢之後要等多久。金鑰不對就不再自動重試，等使用者改 */
const waitAfter = ({ error }) => (error === 'key' ? Infinity : WAIT[error] ?? EVERY);

/**
 * 需要時查詢，結果寫進共用設定。兩個視窗同時開著時，先寫下 tried 的那個負責查，另一個用現成的。
 * @param keys () → { id, secret } | null
 */
export function createSync(session, { keys, locate = createTdx(), clock = Date.now }) {
  const { state } = session;
  let busy = false;

  async function poll() {
    if (busy || state.mode !== 'tdx' || state.source !== 'real') return;
    const pair = keys();
    if (!pair) return;
    const no = session.trip.number;
    const was = state.live?.no === no ? state.live : null;
    if (was && clock() - was.tried < waitAfter(was)) return;
    busy = true;
    const write = (live) => session.change(() => (state.live = { no, tried: clock(), ...live }));
    try {
      await write({ error: was?.error ?? null, got: was?.got ?? null, report: was?.report ?? null });
      const report = await locate(no, pair);
      if (session.trip.number === no) await write({ error: null, got: clock(), report });
    } catch (err) {
      if (session.trip.number === no) await write({ error: err.code ?? 'server', got: was?.got ?? null, report: was?.report ?? null });
    } finally {
      busy = false;
    }
  }
  return {
    poll,
    start: () => setInterval(poll, 3000),
    /** 換了金鑰，或使用者要求再試一次 */
    retry() {
      if (state.live) session.change(() => (state.live = null));
      return poll();
    },
  };
}
