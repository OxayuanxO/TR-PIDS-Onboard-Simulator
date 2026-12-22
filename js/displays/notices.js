// 各車型共用的宣導。只收長期有效的乘車提醒，不收廣告、活動和有期限的公告。
//
// 每一則：{ id, name, zh, en, note, seen?, ev?, doors?, types?, except? }
//   seen    在哪些車型的這塊顯示器上拍到過，其他車型標為推測
//   ev      沒拍到畫面、但有人記錄過的，寫 'B'
//   doors   停站開門時才出現；沒寫的只在行駛中輪流出現
//   types   只有這些車型會播；except 是不播的車型

/** 不能用電子票證搭乘的車種 */
const TICKETED = ['TEMU1000', 'TEMU2000', 'EMU3000'];

export const NOTICES = [
  {
    id: 'smoke',
    name: '禁菸',
    zh: '※依據菸害防制法，本列車全面禁止吸菸。',
    en: '※Smoking is prohibited on the train.',
    seen: ['EMU3000'],
    note: 'EMU3000 拍到「※Smoking is proh…」，中文照車內廣播。',
  },
  {
    id: 'quiet',
    name: '輕聲通話',
    zh: '※為維護車廂安寧，請將手機及電子用品轉為震動或靜音模式，使用手機請輕聲通話。',
    en: '※Please switch any phone electronic devices to vibrate or silent mode and speak softly.',
    seen: ['EMU3000'],
    note: 'EMU3000 拍到「…或靜音模式，使用手機…」「…請輕聲通話。」和「…witch any phone ele…」，其餘照台鐵對外說明補上。',
  },
  {
    id: 'steady',
    name: '停穩再下車',
    zh: '※列車未停穩請勿下車。',
    en: '※Please do not get off before the train comes to a complete stop.',
    seen: ['PP'],
    note: 'PP 自強拍到「…車未停穩請勿下…」，英文是推測。',
  },
  {
    id: 'clean',
    name: '清潔寧靜',
    zh: '※請維持車廂清潔寧靜!',
    en: '※Please keep the train clean and quiet.',
    note: 'EMU800 車廂中間的液晶螢幕拍到「請維持車廂清潔寧靜!」，英文是推測。',
  },
  {
    id: 'gap',
    name: '月台縫隙',
    zh: '※下車時請注意月台與車廂間的縫隙。',
    en: '※Please mind the gap between the train and the platform.',
    note: '車內廣播有這句，沒有看到顯示器播，英文是推測。',
  },
  {
    id: 'battery',
    name: '行動電源',
    zh: '※行動電源請隨身保管，放在看得到的地方，並請勿邊充電邊使用。',
    en: '※Please keep power banks with you and in sight at all times.',
    note: '照台鐵公司的乘車提醒改寫，沒有看到顯示器播。',
  },
  {
    id: 'help',
    name: '聯絡列車長',
    zh: '※如需協助，請洽列車長，或傳簡訊0921-765-125、撥打02-2191-0096。',
    en: '※For assistance, please contact the conductor or call 02-2191-0096.',
    except: ['CK'], // 莒光號有自己的一則
    note: '號碼照台鐵公司對外說明，沒有看到顯示器播。',
  },
  {
    id: 'ticket',
    name: '請勿上車',
    zh: '※非持有本班車車票或使用電子票證的旅客，請勿上車，以免被加收票價，謝謝您的配合。',
    en: '※Electronic ticketing is not available for this train. If you do not have a ticket for this train, please do not board the train.',
    doors: true,
    types: TICKETED,
    seen: ['EMU3000'],
    ev: 'B',
    note: '停站開門時才出現。EMU3000 拍到「…票證的旅客，請勿上…」，其餘中文照搭乘者的紀錄，英文只知道「…is not available for this train」和「please do not board the train」兩段。',
  },
  {
    id: 'visitor',
    name: '請儘速下車',
    zh: '※非搭乘本列車的旅客，請儘速下車。',
    en: '※If you are not waiting for this train, please exit the train.',
    doors: true,
    types: ['EMU800', 'EMU900'],
    seen: ['EMU800'],
    note: 'EMU800 停站時拍到「…or this train, please exit the…」，中文沒拍到，是推測。',
  },
];

/** 這個車型會播的宣導 */
export const noticesFor = (type) => NOTICES.filter((n) => (!n.types || n.types.includes(type)) && !n.except?.includes(type));

const on = (ctx, type, doors) => noticesFor(type).filter((n) => !!n.doors === doors && !ctx.cfg.mute.includes(n.id));

/** 中英文連成一句，中間隔一個字 */
export const wholeText = (n) => `${n.zh}　${n.en}`;

/** 頁面的名稱與依據 */
export function noticeMeta(n, type) {
  const seen = !!n.seen?.includes(type);
  return { notice: true, label: `宣導：${n.name}`, ev: seen ? 'A' : n.ev ?? 'C', note: seen || n.ev ? n.note : `這個車型沒有拍到。${n.note}` };
}

/** 行駛中要播的。每一段路輪到不同的 count 則，走完幾站就全部看過一遍 */
export function runNotices(ctx, type, count) {
  const list = on(ctx, type, false);
  const from = Math.max(0, ctx.phase.i - 1) * count;
  return Array.from({ length: Math.min(count, list.length) }, (_, k) => list[(from + k) % list.length]);
}

/** 停站開門時要播的。有自由座的班次可以用電子票證，不播「請勿上車」 */
export const doorNotices = (ctx, type) => on(ctx, type, true).filter((n) => n.id !== 'ticket' || !ctx.trip.free);

/** 全部，給輪播不隨車站重來的車型 */
export const allNotices = (ctx, type) => on(ctx, type, false);
