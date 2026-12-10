// 可預約時段模組（第七批修復）：不再嵌入 Google Calendar iframe，
// 改讀 availability.json 的忙碌時段，渲染「接下來 7 天」純文字列表。
// 顯示邏輯（使用者 2026-12-10 修正）：忙碌時段不再寫任何標籤，
// 直接在當天那一行列出已預約的時間，例如「12/12（六）15:30-17:30、19:00-21:00」；
// 一整天其他時間都可以先詢問。沒有預約的日子顯示「可先詢問」。
// 第七批（使用者 2026-12-10）：月曆格子拿掉，改回 7 天純文字列表，
// 一天一行，同一天多段寫在同一行、用頓號隔開，太長就自動換行、不截斷。
// 不特別標示今天：沒有「今天」標籤、沒有深綠邊框、沒有特殊底色。
// 隱私原則：這裡刻意不讀 item.title，即使 JSON 裡不小心有 title 也會忽略，
// 避免行程名稱從日曆一路漏到公開網站上。
// 取捨：靜態站沒有後端，無法即時讀私人日曆；這份清單與預約表單
// 共用同一個 availability.json，所以兩邊看到的忙碌時段一致。
// 公開程式碼裡不再出現任何日曆帳號 email。
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

// 使用者 2026-12-10：七天就好了，先這樣試試看；
// 等真的行程多到爆的時候再來調整。
const DAYS_TO_SHOW = 7;

function parseMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function formatTime(minutes) {
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  return hour + ":" + minute;
}

function localDateString(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// 列表下方「資料更新於 YYYY-MM-DD HH:mm」用的當下時間，
// 用 Asia/Taipei 時區產生。注意：這是頁面渲染當下的時間，
// 不是 availability.json 的真正更新時間；等之後 GitHub Action
// 自動同步上線、availability.json 帶上更新時間戳後，
// 再改成顯示 JSON 裡的真正更新時間。
function formatTaipeiNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type) => parts.find((part) => part.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day") + " " + get("hour") + ":" + get("minute");
}

// 用 DOM 方法建立一天的列表行，不用 innerHTML 拼字串，
// 避免任何外部資料（即使只是時間）被當成 HTML 執行。
// 一天一行：左邊是「12/10（四）」，右邊是時間或「可先詢問」。
// 同一天多段寫在同一行、用頓號隔開，按開始時間排序，
// 例如「15:30-17:30、19:00-21:00」，太長就自動換行、不截斷。
function buildDayRow(date, busy) {
  const row = document.createElement("li");
  row.className = "availability-row" + (busy.length ? " is-busy" : " is-free");

  const dateEl = document.createElement("span");
  dateEl.className = "availability-date";
  dateEl.textContent = (date.getMonth() + 1) + "/" + date.getDate() + "（" + WEEKDAYS[date.getDay()] + "）";
  row.appendChild(dateEl);

  const timeEl = document.createElement("span");
  timeEl.className = "availability-time";
  if (!busy.length) {
    timeEl.textContent = "可先詢問";
  } else {
    timeEl.textContent = busy
      .map((item) => formatTime(item.start) + "-" + formatTime(item.end))
      .join("、");
  }
  row.appendChild(timeEl);
  return row;
}

function renderAvailability(busyByDate) {
  const list = document.getElementById("availabilityList");
  const updatedEl = document.getElementById("availabilityUpdated");
  if (!list) return;

  list.replaceChildren();
  const today = new Date();
  for (let offset = 0; offset < DAYS_TO_SHOW; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateString(date);
    const busy = (busyByDate.get(key) || []).slice().sort((a, b) => a.start - b.start);
    list.appendChild(buildDayRow(date, busy));
  }
  if (updatedEl) {
    updatedEl.textContent = "資料更新於 " + formatTaipeiNow();
  }
}

export async function initCalendar() {
  const list = document.getElementById("availabilityList");
  if (!list) return;

  try {
    const response = await fetch("availability.json", { cache: "no-store" });
    if (!response.ok) throw new Error("availability.json unavailable");
    const data = await response.json();
    const busyByDate = new Map();
    for (const item of data.busy || []) {
      if (!item.date || !item.start || !item.end) continue;
      // 注意：這裡刻意不讀 item.title，忙碌時段只用時間判斷。
      const items = busyByDate.get(item.date) || [];
      items.push({
        start: parseMinutes(item.start),
        end: parseMinutes(item.end),
      });
      busyByDate.set(item.date, items);
    }
    renderAvailability(busyByDate);
  } catch (error) {
    // 讀不到時段檔時不留空白，改請客人直接用 LINE 詢問。
    list.replaceChildren();
    const fallback = document.createElement("li");
    fallback.className = "availability-fallback";
    fallback.textContent = "目前無法載入時段，請直接用 LINE 詢問小梅。";
    list.appendChild(fallback);
  }
}
