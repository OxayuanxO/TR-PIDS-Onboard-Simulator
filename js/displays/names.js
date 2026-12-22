// 車內畫面用的站名與轉乘。官方資料寫「臺北」，車內顯示「台北」。

/** 官方英文太長或拼法和車內不同的站。seen=true 表示實車畫面看過，其餘是比照推測。 */
const EN = {
  4420: { en: 'N.S.T.M', seen: true }, // 科工館，EMU800 畫面
  4440: { en: 'Fengshan', seen: true }, // 官方資料寫 Fongshan
  4271: { en: 'C.J.C.U' }, // 長榮大學，比照科工館縮寫
};

export const displayZh = (zh) => zh.replaceAll('臺', '台');
export const displayEn = (code, en) => EN[code]?.en ?? en;

/**
 * 轉乘資訊，自行整理，不是官方資料。
 * 每項是 [中文, 英文]。
 */
const HSR = ['高鐵', 'HSR'];
const MRT = ['捷運', 'MRT'];
const line = (zh, en) => [zh, en];
export const TRANSFERS = {
  '0920': [line('宜蘭線', 'Yilan Line')],
  '0980': [HSR, MRT],
  '0990': [MRT],
  1000: [HSR, MRT],
  1001: [HSR, MRT], // 環島班次第二次停靠臺北用的代碼
  1020: [HSR, MRT],
  1193: [line('六家線', 'Liujia Line')],
  1194: [HSR],
  1210: [line('內灣線', 'Neiwan Line')],
  1250: [line('海線', 'Coastal Line')],
  3150: [HSR],
  3270: [MRT],
  3320: [MRT],
  3340: [HSR, MRT],
  3360: [line('海線', 'Coastal Line')],
  3430: [line('集集線', 'Jiji Line')],
  4270: [line('沙崙線', 'Shalun Line')],
  4272: [HSR],
  4310: [MRT],
  4320: [MRT],
  4340: [HSR, MRT],
  4400: [MRT],
  7130: [line('往蘇澳', 'For Su’ao')],
  7330: [line('平溪線', 'Pingxi Line')],
  7360: [line('平溪線', 'Pingxi Line'), line('深澳線', 'Shen’ao Line')],
};
for (const list of Object.values(TRANSFERS)) for (const t of list) t[1] = t[1].replace('’', "'");
