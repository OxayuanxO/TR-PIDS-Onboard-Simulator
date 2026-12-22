// 點陣字型：讀 data/fonts/*.json，提供逐點查詢。

const cache = new Map();

export function decodeFont(doc) {
  const raw = atob(doc.data);
  const glyphs = new Map();
  let off = 0;
  [...doc.chars].forEach((ch, i) => {
    const w = typeof doc.w === 'number' ? doc.w : doc.w[i];
    const nb = (w + 7) >> 3;
    glyphs.set(ch, { w, off, nb });
    off += nb * doc.h;
  });
  const bits = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  return { name: doc.name, h: doc.h, glyphs, bits };
}

export function loadFont(name, read = fetchJson) {
  if (!cache.has(name)) {
    const job = read(new URL(`../../data/fonts/${name}.json`, import.meta.url)).then(decodeFont);
    job.catch(() => cache.delete(name)); // 失敗的不留在快取，之後可以重試
    cache.set(name, job);
  }
  return cache.get(name);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname.split('/').pop()} 載入失敗（${res.status}）`);
  return res.json();
}

export async function loadFonts(names, read) {
  const list = await Promise.all(names.map((n) => loadFont(n, read)));
  return Object.fromEntries(names.map((n, i) => [n, list[i]]));
}

/** 字庫沒有的字（使用者自訂訊息可能出現）用系統字型臨時點陣化。 */
const extra = new Map();
function rasterize(ch, h) {
  const key = `${h}${ch}`;
  if (extra.has(key)) return extra.get(key);
  const nb = (h + 7) >> 3;
  const bits = new Uint8Array(nb * h);
  if (typeof document !== 'undefined') {
    const cv = document.createElement('canvas');
    cv.width = cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.font = `${h - 1}px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif`;
    g.textBaseline = 'alphabetic';
    g.fillText(ch, 0, Math.round(h * 0.86));
    const px = g.getImageData(0, 0, h, h).data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < h; x++) if (px[(y * h + x) * 4 + 3] > 110) bits[y * nb + (x >> 3)] |= 128 >> (x & 7);
    }
  }
  const g = { w: h, off: 0, nb, bits, h };
  extra.set(key, g);
  return g;
}

/**
 * 混排字型：ASCII 走英文字型，其餘走中文字型。
 * 兩者高度不同時，依 `dy` 對齊。
 */
export function mix(en, zh, { enDy = 0, zhDy = 0 } = {}) {
  return {
    h: Math.max(en?.h ?? 0, zh?.h ?? 0),
    glyph(ch) {
      const e = en?.glyphs.get(ch);
      if (e) return { ...e, bits: en.bits, h: en.h, dy: enDy };
      const z = zh?.glyphs.get(ch);
      if (z) return { ...z, bits: zh.bits, h: zh.h, dy: zhDy };
      return { ...rasterize(ch, zh?.h ?? en.h), dy: zh ? zhDy : enDy };
    },
  };
}

/** 每一筆橫向加粗一點。小面板的粗體字多半是這樣做出來的 */
export function bold(font) {
  const bits = new Uint8Array(font.bits);
  for (const { w, off, nb } of font.glyphs.values()) {
    for (let r = 0; r < font.h; r++) {
      for (let x = w - 1; x > 0; x--) {
        const at = off + r * nb;
        if ((font.bits[at + ((x - 1) >> 3)] >> (7 - ((x - 1) & 7))) & 1) bits[at + (x >> 3)] |= 128 >> (x & 7);
      }
    }
  }
  return { ...font, bits };
}

export function measure(font, text) {
  let w = 0;
  for (const ch of text) w += font.glyph(ch).w;
  return w;
}
