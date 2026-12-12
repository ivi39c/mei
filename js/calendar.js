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
  dateEl.textContent = (date.getMonth() + 1) + "/" + date.getDate() + "（" + WEEKDAYS[date.getDay()] + "）";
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

function renderAvailability(busyByDate) {
  const list = document.getElementById("availabilityList");
  const updatedEl = document.getElementById("availabilityUpdated");
  if (!list) return;

  list.replaceChildren();
  const today = new Date();
  // 今天只顯示還沒過去的時間：現在時刻進位到下一個半小時。
  const nowMinutes = today.getHours() * 60 + today.getMinutes();
  const todayEarliest = Math.ceil(nowMinutes / 30) * 30;
  for (let offset = 0; offset < DAYS_TO_SHOW; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateString(date);
    const busy = (busyByDate.get(key) || []).slice().sort((a, b) => a.start - b.start);
    const slots = computeAvailableSlots(busy, offset === 0 ? todayEarliest : WINDOW_START);
    list.appendChild(buildDayRow(date, slots));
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
