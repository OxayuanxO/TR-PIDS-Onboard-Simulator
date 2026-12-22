# TR-PIDS-Onboard-Simulator

台鐵各車種**車廂內**顯示器（PIDS）模擬器。選一班真實列車，或自己排一條路線，看車門上方的 LED 從起站跑到終點。

鐵道迷自製，和國營臺灣鐵路股份有限公司無關，請勿當作乘車資訊使用。

## 目前收錄

| 車型 | 面板 | 版本 |
|---|---|---|
| EMU900 | 288×32 全彩 LED | 現行版、試運轉版 |
| EMU3000 | 288×32 白色 LED | 現行版 |
| EMU800 | 240×32 紅綠橘三色 LED | 現行版 |

收錄範圍是現役、還在行駛的列車，含觀光列車。其他車型的規格見 [研究文件](docs/research/onboard-pids.md)。

每一頁畫面都標了依據：**實車畫面**（照片或影片看得到）、**文字紀錄**（有人記錄過，沒看到版面）、**推測**。頁面停留秒數與捲動速度沒有公開數值，都做成可調的設定。

## 執行

需要 Node.js 22 以上，沒有其他相依套件。

```sh
npm start        # http://localhost:8080
npm test
npm run data     # 重新抓官方時刻表，約 3–4 分鐘
```

網站是純靜態檔，放到任何靜態空間都能用。

## 時刻表

資料來自[台鐵開放資料](https://ods.railway.gov.tw/)，不需要金鑰。該網站不允許網頁直接跨網域讀取，所以先抓下來整理成 `data/timetable.json`。目前這份涵蓋 2026-12-22 到 2027-02-19，過期後執行 `npm run data` 更新。

官方資料的限制：

- 區間車沒有註明實際車型，要由使用者自己選。
- 沒有各站的開門側，預設左側，可逐站改。
- 轉乘資訊是自行整理的，在 `js/displays/names.js`。

## 新增車型

1. 在 `js/displays/` 寫一個模組，匯出 `{ type, service, cars, panel, fonts, size, versions }`。每個版本的 `plan(ctx)` 依行車階段回傳要輪播的頁，每頁自己畫到點陣上。
2. 登記到 `js/displays/registry.js`。
3. 在 `js/scenes.js` 加上該車的車廂背景。

同一車型的不同顯示版本，加在 `versions` 陣列就會出現在「版本」選單。

| 位置 | 內容 |
|---|---|
| `js/engine/` | 行程階段、自訂路線找路與時刻估算 |
| `js/led/` | 點陣字型、LED 畫布與繪製 |
| `js/displays/` | 各車型的畫面 |
| `tools/` | 抓時刻表、產生字型、本機伺服器 |

點陣字型的來源與授權見 [data/fonts/LICENSES.md](data/fonts/LICENSES.md)。
