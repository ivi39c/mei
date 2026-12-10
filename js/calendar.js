// 可預約時段模組（第二批修復）：不再嵌入 Google Calendar iframe。
// 改讀 availability.json 的忙碌時段，渲染「接下來 7 天」文字清單。
// 取捨：靜態站沒有後端，無法即時讀私人日曆；這份清單與預約表單
// 共用同一個 availability.json，所以兩邊看到的忙碌時段一致。
// 公開程式碼裡不再出現任何日曆帳號 email。
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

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

function renderAvailability(busyByDate, updated) {
  const list = document.getElementById("availabilityList");
  const updatedEl = document.getElementById("availabilityUpdated");
  if (!list) return;

  const today = new Date();
  const items = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const key = localDateString(date);
    const busy = busyByDate.get(key) || [];
    const label = (date.getMonth() + 1) + "/" + date.getDate() + "（" + WEEKDAYS[date.getDay()] + "）";
    if (!busy.length) {
      items.push("<li><strong>" + label + "</strong> — 目前沒有已知的安排，可先詢問。</li>");
      continue;
    }
    const busyText = busy
      .map((item) => formatTime(item.start) + "～" + formatTime(item.end) + "（" + item.title + "）")
      .join("、");
    items.push("<li><strong>" + label + "</strong> — 已有安排 " + busyText + "，其餘時段可先詢問。</li>");
  }
  list.innerHTML = items.join("");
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
      const items = busyByDate.get(item.date) || [];
      items.push({
        start: parseMinutes(item.start),
        end: parseMinutes(item.end),
        title: item.title || "已有安排",
      });
      busyByDate.set(item.date, items);
    }
    renderAvailability(busyByDate, data.updated || "");
  } catch (error) {
    // 讀不到時段檔時不留空白，改請客人直接用 LINE 詢問。
    list.innerHTML = "<li>目前無法載入時段，請直接用 LINE 詢問小梅。</li>";
  }
}
