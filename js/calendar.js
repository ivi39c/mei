// 可預約時段模組（第六批修復，再簡化）：不再嵌入 Google Calendar iframe，
// 改讀 availability.json 的忙碌時段，渲染「接下來 14 天」迷你月曆。
// 顯示邏輯（使用者 2026-12-10 修正）：忙碌時段不再寫任何標籤，
// 直接在當天列出已預約的時間，例如「15:30」／「~17:30」兩行，
// 一整天其他時間都可以先詢問。沒有預約的日子顯示「可先詢問」。
// 再簡化（使用者 2026-12-10）：所有日期格子底色統一（白），時間是純文字，
// 不給時間加色塊、不給「可先詢問」加綠塊；「列出來的時間是已預約」的意思
// 改由 index.html 上方的圖例一句話講清楚，不要靠底色或色塊區分。
// 隱私原則：這裡刻意不讀 item.title，即使 JSON 裡不小心有 title 也會忽略，
// 避免行程名稱從日曆一路漏到公開網站上。
// 取捨：靜態站沒有後端，無法即時讀私人日曆；這份清單與預約表單
// 共用同一個 availability.json，所以兩邊看到的忙碌時段一致。
// 公開程式碼裡不再出現任何日曆帳號 email。
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

// 使用者習慣預先安排，周曆顯示今天起算 14 天（例如 12/10 到 12/23）。
const DAYS_TO_SHOW = 14;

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

// 用 DOM 方法建立一天的格子，不用 innerHTML 拼字串，
// 避免任何外部資料（即使只是時間）被當成 HTML 執行。
function buildDayCell(date, busy, isToday) {
  const cell = document.createElement("article");
  cell.className = "week-day" + (isToday ? " is-today" : "") + (busy.length ? " is-busy" : " is-free");

  const head = document.createElement("div");
  head.className = "week-day-head";

  const weekday = document.createElement("span");
  weekday.className = "week-day-weekday";
  weekday.textContent = "週" + WEEKDAYS[date.getDay()];
  head.appendChild(weekday);

  const dateEl = document.createElement("span");
  dateEl.className = "week-day-date";
  dateEl.textContent = (date.getMonth() + 1) + "/" + date.getDate();
  head.appendChild(dateEl);

  if (isToday) {
    const todayBadge = document.createElement("span");
    todayBadge.className = "week-day-today";
    todayBadge.textContent = "今天";
    head.appendChild(todayBadge);
  }
  cell.appendChild(head);

  const body = document.createElement("div");
  body.className = "week-day-body";
  if (!busy.length) {
    const free = document.createElement("span");
    free.className = "week-day-free";
    free.textContent = "可先詢問";
    body.appendChild(free);
  } else {
    // 已預約的時間直接以純文字列出來，不寫任何標籤、不加色塊。
    // 每段是一個 span.week-day-time，裡面用 <br> 拆成兩行：
    // 第一行開始時間、第二行「~結束時間」，例如「15:30」／「~17:30」，
    // 半點時間在迷你格子裡也放得下。同一天有多段就上下各列一個，
    // 按開始時間排序，段與段之間靠 .week-day-body 的 gap 分開。
    for (const item of busy) {
      const slot = document.createElement("span");
      slot.className = "week-day-time";
      slot.textContent = formatTime(item.start);
      slot.appendChild(document.createElement("br"));
      slot.appendChild(document.createTextNode("~" + formatTime(item.end)));
      body.appendChild(slot);
    }
  }
  cell.appendChild(body);
  return cell;
}

function renderAvailability(busyByDate, updated) {
  const list = document.getElementById("availabilityList");
  const updatedEl = document.getElementById("availabilityUpdated");
  if (!list) return;

  list.replaceChildren();
  const today = new Date();
  const todayKey = localDateString(today);
  for (let offset = 0; offset < DAYS_TO_SHOW; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateString(date);
    const busy = (busyByDate.get(key) || []).slice().sort((a, b) => a.start - b.start);
    list.appendChild(buildDayCell(date, busy, key === todayKey));
  }
  if (updatedEl && updated) {
    updatedEl.textContent = "時段資料更新於 " + updated + "，完整時段仍需小梅確認。";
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
    renderAvailability(busyByDate, data.updated || "");
  } catch (error) {
    // 讀不到時段檔時不留空白，改請客人直接用 LINE 詢問。
    list.replaceChildren();
    const fallback = document.createElement("p");
    fallback.className = "week-calendar-fallback";
    fallback.textContent = "目前無法載入時段，請直接用 LINE 詢問小梅。";
    list.appendChild(fallback);
  }
}
