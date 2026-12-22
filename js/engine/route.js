// 自訂路線：在真實路網上找路，並用真實站間時間估算時刻。

export function buildGraph(segments) {
  const g = new Map();
  const add = (a, b, w) => {
    if (!g.has(a)) g.set(a, new Map());
    g.get(a).set(b, w);
  };
  for (const [a, b, halfMin] of segments) {
    add(a, b, halfMin * 30);
    add(b, a, halfMin * 30);
  }
  return g;
}

/** Dijkstra。回傳站碼陣列；不通時回傳 null。`avoid` 內的站不能經過。 */
export function findPath(graph, from, to, avoid = new Set()) {
  if (!graph.has(from) || !graph.has(to)) return null;
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const open = new Set([from]);
  while (open.size) {
    let cur = null;
    for (const c of open) if (cur === null || dist.get(c) < dist.get(cur)) cur = c;
    if (cur === to) break;
    open.delete(cur);
    for (const [next, w] of graph.get(cur)) {
      if (avoid.has(next)) continue;
      const d = dist.get(cur) + w;
      if (d < (dist.get(next) ?? Infinity)) {
        dist.set(next, d);
        prev.set(next, cur);
        open.add(next);
      }
    }
  }
  if (!dist.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}

/** 依序經過各指定站。已走過的站不再重複，避免經由站造成折返；只有終點可以回到起站（環島）。 */
export function findRoute(graph, points) {
  let path = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (points[i] === points[i - 1]) continue;
    const used = new Set(path.slice(0, -1));
    if (i === points.length - 1) used.delete(points[0]);
    const leg = findPath(graph, points[i - 1], points[i], used);
    if (!leg) return null;
    path = path.concat(leg.slice(1));
  }
  return path.length > 1 ? path : null;
}

const RAD = Math.PI / 180;
/** 兩站之間沿線的里程（公里）。把沿途各站的座標連起來算，彎道會略短；找不到路就是 0 */
export function legKm(graph, stations, from, to) {
  const path = findPath(graph, from, to) ?? [];
  let km = 0;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [stations.get(path[i - 1]), stations.get(path[i])];
    const x = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * RAD);
    km += Math.hypot(x, b.lat - a.lat) * RAD * 6371;
  }
  return km;
}

const round30 = (s) => Math.round(s / 30) * 30;

/** 對號車比區間車快的比例，用官方班次校正過（見 tests/route.test.mjs） */
export const SPEED_FACTOR = { '110G': 0.86, 1107: 0.83, 1101: 0.83 };

/**
 * 產生停靠站時刻。站間時間取官方班次的中位數，含起停；
 * 通過不停的站每站扣掉 `skipSaving` 秒，再乘上車種的速度比例。
 */
export function buildCustomStops(graph, path, stopCodes, { depart, dwell = 60, skipSaving = 45, factor = 1 }) {
  const wanted = new Set([path[0], ...stopCodes, path[path.length - 1]]);
  const out = [{ code: path[0], arr: depart, dep: depart }];
  let t = depart;
  let leg = 0;
  let base = 0;
  for (let i = 1; i < path.length; i++) {
    const w = graph.get(path[i - 1]).get(path[i]);
    base += w;
    leg += w;
    if (!wanted.has(path[i])) {
      leg -= skipSaving;
      continue;
    }
    const arr = t + Math.max(60, round30(Math.max(leg, base * 0.45) * factor));
    const last = i === path.length - 1;
    t = last ? arr : arr + dwell;
    out.push({ code: path[i], arr, dep: t });
    leg = 0;
    base = 0;
  }
  return out;
}
