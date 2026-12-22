// 後台的版面。只有結構，行為都在 control.js。

export const VIEW = `
<header class="top">
  <h1 id="c-title" tabindex="-1">顯示器後台</h1>
  <div class="types" id="types" role="group" aria-label="車型"></div>
  <label class="ver">版本 <select id="ver"></select></label>
  <div class="leave">
    <button type="button" id="full">全螢幕看板</button>
    <button type="button" class="main" id="leave">回到看板</button>
  </div>
</header>

<section class="watch" aria-label="看板目前的畫面"><canvas id="led-live" role="img" aria-label="車內顯示器"></canvas></section>

<section class="deck" aria-label="看板怎麼走">
  <div class="modes" id="modes" role="group" aria-label="看板依什麼前進">
    <button type="button" data-mode="tdx">同步 TDX</button>
    <button type="button" data-mode="timetable">依時刻表</button>
    <button type="button" data-mode="manual">手動</button>
  </div>
  <div class="now">
    <p class="phase" id="phase"></p>
    <p class="page"><span id="page"></span> <button type="button" class="ev" id="ev" aria-expanded="false" aria-controls="ev-note"></button></p>
  </div>
  <output class="clock" id="clock">--:--</output>
  <p class="note" id="ev-note" hidden></p>
  <p class="note" id="status" role="status"></p>
  <div class="keys" id="manual" hidden>
    <button type="button" class="main" id="next"></button>
    <button type="button" id="prev">退回</button>
  </div>
  <button type="button" id="thaw" hidden>播放動畫</button>
  <button type="button" id="tdx-edit" hidden>更改金鑰</button>
  <form class="tdx" id="tdx" hidden>
    <label>Client ID <input id="tdx-id" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
    <label>Client Secret <input id="tdx-secret" type="password" autocomplete="off" required></label>
    <button type="submit" class="main">儲存並同步</button>
    <button type="button" id="tdx-clear">清除金鑰</button>
    <p class="note">到 <a href="https://tdx.transportdata.tw/" target="_blank" rel="noreferrer">TDX 運輸資料流通服務</a>註冊會員，在會員中心的 API 金鑰頁取得。金鑰只存在這個瀏覽器，也只會送到 TDX。同步時每分鐘查詢一次，會計入你的額度。</p>
  </form>
</section>

<main class="cols">
  <section class="pick" aria-labelledby="h-pick">
    <h2 id="h-pick">列車</h2>
    <div class="tabs" role="tablist" aria-label="列車來源">
      <button type="button" role="tab" id="tab-real" aria-controls="real">真實時刻表</button>
      <button type="button" role="tab" id="tab-custom" aria-controls="custom">自訂路線</button>
    </div>
    <div id="real" role="tabpanel" aria-labelledby="tab-real">
      <div class="row">
        <label>日期 <input type="date" id="date"></label>
        <label class="grow">車次或停靠站 <input type="search" id="q" placeholder="1222，或 樹林 基隆" autocomplete="off"></label>
      </div>
      <div class="row checks">
        <label><input type="checkbox" id="running"> 只看現在行駛中</label>
        <label><input type="checkbox" id="any"> 不限車種</label>
      </div>
      <p class="hint" id="class-hint"></p>
      <ul class="trains" id="trains"></ul>
      <p class="hint" id="count"></p>
    </div>
    <form id="custom" role="tabpanel" aria-labelledby="tab-custom" hidden>
      <div class="row">
        <label class="grow">起站 <input id="c-from" list="stations" autocomplete="off"></label>
        <label class="grow">終點站 <input id="c-to" list="stations" autocomplete="off"></label>
      </div>
      <div class="row">
        <label class="grow">經由（可不填） <input id="c-via" list="stations" autocomplete="off" placeholder="例如 大甲，走海線"></label>
        <label>發車（留空就是現在） <input type="time" id="c-time"></label>
      </div>
      <div class="row">
        <label>車次 <input id="c-no" maxlength="6" size="6" autocomplete="off"></label>
        <label class="grow">車種 <select id="c-cls"></select></label>
      </div>
      <p class="error" id="c-error" role="alert" hidden></p>
      <div class="row">
        <button type="submit" class="main">產生路線</button>
        <button type="button" id="c-swap">對調起訖</button>
      </div>
      <p class="hint">路線走真實路網，站間時間取官方班次的中位數，停站每站 1 分鐘。產生後可在停靠站清單取消不停的站。</p>
      <datalist id="stations"></datalist>
    </form>
  </section>

  <section class="line" aria-labelledby="h-line">
    <h2 id="h-line">停靠站</h2>
    <p class="hint" id="trip-title"></p>
    <div class="row tools">
      <button type="button" id="doors">開門側全部對調</button>
      <span id="custom-tools" hidden><button type="button" id="s-all">各站停靠</button> <button type="button" id="s-major">只停大站</button></span>
    </div>
    <ol class="stops" id="stops"></ol>
    <p class="hint">點站名可跳到該站，並改用手動。<span id="door-hint">開門側沒有公開資料，預設都在左側，點「左」「右」可改。</span></p>
  </section>

  <section class="set" aria-labelledby="h-set">
    <h2 id="h-set">顯示設定</h2>
    <label id="car-wrap">車廂號 <select id="car"></select></label>
    <fieldset id="side-wrap"><legend>面向哪一側的車門</legend>
      <label><input type="radio" name="side" value="L" id="side-L"> 左側，列車往右開</label>
      <label><input type="radio" name="side" value="R" id="side-R"> 右側，列車往左開</label>
    </fieldset>
    <label id="box-wrap">座席框 <select id="box"></select></label>
    <label>誤點 <span class="unit"><input type="number" id="delay" min="0" max="300" step="1" inputmode="numeric"> 分鐘</span></label>
    <label>自訂跑馬燈 <input id="message" maxlength="200" placeholder="留空就用列車資訊" autocomplete="off"></label>
    <fieldset id="notices"><legend>宣導</legend></fieldset>
    <label>捲動速度 <input type="range" id="scroll" min="0.4" max="2" step="0.1"></label>
    <label>每頁停留 <input type="range" id="pace" min="0.5" max="2.5" step="0.1"></label>
    <label>接近畫面提前 <span class="unit"><input type="number" id="approach" min="15" max="180" step="5" inputmode="numeric"> 秒</span></label>
    <p class="hint">捲動速度、停留秒數和提前秒數都沒有公開數值，預設值是估的。對照實車後可以自己調。</p>
    <button type="button" id="reset">恢復預設</button>
  </section>
</main>

<section class="gallery" aria-labelledby="h-gal">
  <h2 id="h-gal">這個版本的所有畫面</h2>
  <p id="about"></p>
  <ul id="pages"></ul>
</section>

<footer>
  <p>進後台的方式：在看板上長按 2 秒、按 Shift+S，或開啟網址後面加上 #control 的頁面。這不是密碼，知道方法的人都能進來。</p>
  <p>在同一個瀏覽器另開一個視窗放看板，這裡的改動會立刻同步過去。</p>
  <p id="source"></p>
  <p>畫面依實車照片與影片重繪，字型用授權開放的點陣字代替，和實車略有不同。</p>
  <p>鐵道迷自製，和國營臺灣鐵路股份有限公司無關，請勿當作乘車資訊使用。</p>
</footer>`;
