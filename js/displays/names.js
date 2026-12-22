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
 * 每項是 [中文, 英文, 完整路線名?, 完整英文?]。版面小的車型用第一個，跑馬燈用完整路線名。
 * 英文拍到過「…line MRT or Circula…」（板橋）、「…MRT, Tamsui-Xinyi line…」（台北）、
 * 「…Line to Taiwan High Sp…」（新竹）、「…n Rail, please transfer…」（豐富），寫法照這些。
 */
const HSR = ['高鐵', 'HSR', '高鐵', 'Taiwan High Speed Rail'];
const mrt = (full, en) => ['捷運', 'MRT', full, en];
const LRT = ['輕軌', 'Light Rail', '高雄輕軌', 'Kaohsiung Light Rail'];
const line = (zh, en) => [zh, en];
const TAIPEI = [HSR, mrt('捷運淡水信義線或板南線', 'MRT, Tamsui-Xinyi line or Bannan line')];
const KAOHSIUNG = mrt('高雄捷運紅線', 'Kaohsiung MRT, Red line');
const TAICHUNG = mrt('台中捷運綠線', 'Taichung MRT, Green line');
export const TRANSFERS = {
  '0920': [line('宜蘭線', 'Yilan Line')],
  '0980': [HSR, mrt('捷運板南線', 'Bannan line MRT')],
  '0990': [mrt('捷運松山新店線', 'Songshan-Xindian line MRT')],
  1000: TAIPEI,
  1001: TAIPEI, // 環島班次第二次停靠臺北用的代碼
  1020: [HSR, mrt('捷運板南線或環狀線', 'Bannan line MRT or Circular line')],
  1070: [mrt('捷運三鶯線', 'Sanying line MRT')],
  1193: [line('六家線', 'Liujia Line')],
  1194: [HSR],
  1210: [line('內灣線', 'Neiwan Line'), ['六家線', 'Liujia Line', '六家線', 'Liujia Line to Taiwan High Speed Rail']],
  1250: [line('海線', 'Coast Line')],
  3150: [HSR],
  3270: [TAICHUNG],
  3320: [TAICHUNG],
  3340: [HSR, TAICHUNG],
  3360: [line('海線', 'Coast Line')],
  3430: [line('集集線', 'Jiji Line')],
  4270: [line('沙崙線', 'Shalun Line')],
  4272: [HSR],
  4310: [KAOHSIUNG],
  4320: [KAOHSIUNG],
  4340: [HSR, KAOHSIUNG],
  4370: [LRT],
  4380: [LRT],
  4400: [KAOHSIUNG],
  4420: [LRT],
  7130: [line('往蘇澳', 'For Su\'ao')],
  7330: [line('平溪線', 'Pingxi Line')],
  7360: [line('平溪線', 'Pingxi Line'), line('深澳線', 'Shen\'ao Line')],
};
