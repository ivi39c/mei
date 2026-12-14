// 可預約時段模組：讀 availability.json 的忙碌時段，
// 渲染「接下來 7 天」純文字列表。
// 顯示邏輯（使用者 2026-12-12 改版）：直接列可預約的時間，
// 不列已預約時間。可約範圍 09:00-23:00，扣除忙碌時段，
// 且委託前後各留 30 分鐘交通時間。
// 例：12/13 19:00-21:00 有委託，顯示 09:00-18:30、21:30-23:00。
// 例外：上班時段 08:00-17:00（實際 16:30 下班）後面不留緩衝，
// 最快 17:00 就可以開始約，所以上班日晚上顯示 17:00 起。
// 一小時的空檔也顯示（足以吃飯或線上陪聊）；
// 短於一小時的零碎空檔不顯示，避免客人誤會能約。
// 今天的時段會從現在時刻（進位到下一個半小時）起算，不顯示已過去的時間。
// 一天一行，同一天多段用頓號隔開，太長自動換行、不截斷。
// 不特別標示今天：沒有「今天」標籤、沒有特殊底色。
// 隱私原則：這裡刻意不讀 item.title，即使 JSON 裡不小心有 title 也會忽略，
// 避免行程名稱從日曆一路漏到公開網站上。
// 取捨：靜態站沒有後端，無法即時讀私人日曆；這份清單與預約表單
// 共用同一個 availability.json，所以兩邊看到的忙碌時段一致。
// 公開程式碼裡不再出現任何日曆帳號 email。
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

// 使用者 2026-12-10：七天就好了，先這樣試試看；
// 等真的行程多到爆的時候再來調整。
const DAYS_TO_SHOW = 7;

// 使用者 2026-12-12：可預約範圍 09:00-23:00，
// 委託前後各留 30 分鐘交通時間。
const WINDOW_START = 9 * 60;
const WINDOW_END = 23 * 60;
const TRAVEL_BUFFER_MINUTES = 30;
const MIN_SLOT_MINUTES = 60;

function parseMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function formatTime(minutes) {
  const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
  const minute = String(minutes % 60).padStart(2, "0");
  return hour + ":" + minute;
}

// 以台灣時區取得今天的年月日，避免海外訪客的裝置時區改變日期邊界。
function getTaipeiDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

// 日期鍵使用台灣當地年月日，並以 UTC 純日期運算逐日遞增。
function addTaipeiDays(parts, offset) {
  const date = new Date(Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day) + offset
  ));
  return date.toISOString().slice(0, 10);
}

// 將 availability.json 的真正更新時間轉成台灣時區顯示。
// 舊版資料若沒有 updatedAt，則退回顯示 updated 日期，避免顯示錯誤的「現在時間」。
function formatUpdatedAt(value) {
  if (!value) return "資料更新時間暫無";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "資料更新時間暫無";

  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

// 把忙碌時段換算成可預約空檔：
// 可約範圍扣掉「忙碌＋前後 30 分鐘交通」，
// 上班時段 08:00-17:00 後面不留緩衝（17:00 起可約）。
// earliestStart 是今天專用的下限（現在時刻進位到下一個半小時）。
function computeAvailableSlots(busy, earliestStart) {
  const blocked = busy
    .map((item) => {
      const isWorkBlock = item.start === 8 * 60 && item.end === 17 * 60;
      return {
        start: item.start - TRAVEL_BUFFER_MINUTES,
        end: isWorkBlock ? item.end : item.end + TRAVEL_BUFFER_MINUTES,
      };
    })
    .sort((a, b) => a.start - b.start);

  const slots = [];
  let cursor = Math.max(WINDOW_START, earliestStart || WINDOW_START);
  for (const block of blocked) {
    if (block.end <= cursor) continue;
    if (block.start > cursor) {
      slots.push({ start: cursor, end: Math.min(block.start, WINDOW_END) });
    }
    cursor = Math.max(cursor, block.end);
    if (cursor >= WINDOW_END) break;
  }
  if (cursor < WINDOW_END) {
    slots.push({ start: cursor, end: WINDOW_END });
  }
  return slots.filter((slot) => slot.end - slot.start >= MIN_SLOT_MINUTES);
}

// 用 DOM 方法建立一天的列表行，不用 innerHTML 拼字串，
// 避免任何外部資料（即使只是時間）被當成 HTML 執行。
// 一天一行：左邊是「12/13（日）」，右邊是可預約時間，
// 例如「09:00-18:30、21:30-23:00」；沒有空檔顯示「已約滿」。
function buildDayRow(date, slots) {
  const row = document.createElement("li");
  row.className = "availability-row" + (slots.length ? " is-free" : " is-busy");

  const dateEl = document.createElement("span");
  dateEl.className = "availability-date";
  dateEl.textContent = (date.getUTCMonth() + 1) + "/" + date.getUTCDate() + "（" + WEEKDAYS[date.getUTCDay()] + "）";
  row.appendChild(dateEl);

  const timeEl = document.createElement("span");
  timeEl.className = "availability-time";
  if (!slots.length) {
    timeEl.textContent = "已約滿";
  } else {
    timeEl.textContent = slots
      .map((slot) => formatTime(slot.start) + "-" + formatTime(slot.end))
      .join("、");
  }
  row.appendChild(timeEl);
  return row;
}

function renderAvailability(busyByDate, updatedAt) {
  const list = document.getElementById("availabilityList");
  const updatedEl = document.getElementById("availabilityUpdated");
  if (!list) return;

  list.replaceChildren();
  // 今天與當前時間一律依台灣時區計算，確保與預約表單的日期政策一致。
  const taipeiNow = getTaipeiDateParts();
  const todayEarliest = Math.ceil(
    (Number(taipeiNow.hour) * 60 + Number(taipeiNow.minute)) / 30
  ) * 30;

  for (let offset = 0; offset < DAYS_TO_SHOW; offset += 1) {
    const key = addTaipeiDays(taipeiNow, offset);
    // 用 UTC 建立純日期物件，避免瀏覽器時區影響日期標籤與星期。
    const [year, month, day] = key.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    const busy = (busyByDate.get(key) || []).slice().sort((a, b) => a.start - b.start);
    const slots = computeAvailableSlots(busy, offset === 0 ? todayEarliest : WINDOW_START);
    list.appendChild(buildDayRow(date, slots));
  }
  if (updatedEl) {
    updatedEl.textContent = "時段資料最後異動於 " + formatUpdatedAt(updatedAt);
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
    renderAvailability(busyByDate, data.updatedAt || data.updated);
  } catch (error) {
    // 讀不到時段檔時不留空白，改請客人直接用 LINE 詢問。
    list.replaceChildren();
    const fallback = document.createElement("li");
    fallback.className = "availability-fallback";
    fallback.textContent = "目前無法載入時段，請直接用 LINE 詢問小梅。";
    list.appendChild(fallback);
  }
}
