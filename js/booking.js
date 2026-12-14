// 預約模組：管理時間選項、費用試算、預約文字與剪貼簿。
// 修訂版（2026-12-10）：
// 1. 防衝突：載入 availability.json，擋掉已知忙碌時段的重疊開始時間。
// 2. 流程：表單不問稱呼與聯絡方式，客人複製預約資訊後自己選擇貼到 LINE 或 Threads 傳給小梅。
//    主按鈕「複製預約資訊」只複製不跳轉；次按鈕「LINE 詢問預約」先驗證＋複製，成功才跳去 LINE，驗證失敗不跳轉。
// 3. 報價：線下一律以 $450／小時中間價試算（線下 $300～600／小時，實際費用以討論後小梅確認為準），預估區即時顯示訂金 50% 與尾款 50%。
const LINE_OA_URL = "https://lin.ee/ZFw2hE7";
const $ = (id) => document.getElementById(id);

// 線下預估一律以 $450／小時中間價試算：線下三個級距為 $300、$400～500、$600，
// $450 既是一般協助 $400～500 的中間值，也是 $300 到 $600 的中間值；
// 級距是和小梅討論之後才確認的結果，不由客人在表單上自行選擇。
// 實際費用以討論後小梅確認為準。
const ONSITE_RATE = 450;

function formatMoney(value) {
  return "$" + Math.round(value).toLocaleString("zh-TW");
}

function parseMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

// 取得台灣當地日期字串，可選擇往後推移指定天數。
// 使用 UTC 做純日期運算，避免訪客裝置時區影響預約日期邊界。
function getTaipeiDateString(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = new Date(Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day) + offsetDays
  ));

  return date.toISOString().slice(0, 10);
}

// ---- 忙碌時段（availability.json）----
let busyByDate = new Map();

async function loadAvailability() {
  try {
    const response = await fetch("availability.json", { cache: "no-store" });
    if (!response.ok) return;
    const data = await response.json();
    busyByDate = new Map();
    for (const item of data.busy || []) {
      if (!item.date || !item.start || !item.end) continue;
      const list = busyByDate.get(item.date) || [];
      list.push({
        start: parseMinutes(item.start),
        end: parseMinutes(item.end),
      });
      busyByDate.set(item.date, list);
    }
  } catch (error) {
    // 讀不到 availability.json 時不擋住整個表單，改請客人用 LINE 詢問確認。
    busyByDate = new Map();
  }
}

// 判斷 [開始, 開始＋時數) 是否與任一忙碌時段重疊。
// 使用者 2026-12-12：委託前後各留 30 分鐘交通時間，
// 所以忙碌時段前後各擴大 30 分鐘再判斷。
// 例外：上班時段 08:00-17:00（實際 16:30 下班）後面不留緩衝，
// 最快 17:00 就可以開始約。
const TRAVEL_BUFFER_MINUTES = 30;
function findConflict(dateValue, startMinutes, durationMinutes) {
  const busy = busyByDate.get(dateValue) || [];
  const endMinutes = startMinutes + durationMinutes;
  for (const item of busy) {
    const isWorkBlock = item.start === 8 * 60 && item.end === 17 * 60;
    const blockedStart = item.start - TRAVEL_BUFFER_MINUTES;
    const blockedEnd = isWorkBlock ? item.end : item.end + TRAVEL_BUFFER_MINUTES;
    if (startMinutes < blockedEnd && endMinutes > blockedStart) return item;
  }
  return null;
}

// 尚未填時數時，先以 1 小時估算重疊範圍來擋開始時間。
function getDurationMinutesForBlocking() {
  const hours = Number.parseFloat($("hoursInput").value);
  if (Number.isFinite(hours) && hours >= 0.5) return Math.round(hours * 60);
  return 60;
}

// 初始化日期與時間欄位，時間選項固定為每小時的 00 與 30 分。
function initAppointmentPicker() {
  const dateInput = $("dateInput");
  const timeSelect = $("startTimeInput");
  if (!dateInput || !timeSelect) return;

  // 預約日期以台灣時區為準，僅開放今天至第 14 天（含當日）。
  // 同時設定 HTML 原生上下限，並於 validateBooking() 再做一次程式驗證。
  const localDate = getTaipeiDateString();
  const maxDate = getTaipeiDateString(14);
  dateInput.min = localDate;
  dateInput.max = maxDate;

  // 建立 00:00 至 23:30 的時間選項，分鐘只會出現 00 或 30。
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of ["00", "30"]) {
      const value = String(hour).padStart(2, "0") + ":" + minute;
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      timeSelect.appendChild(option);
    }
  }

  // 若選擇今天，只停用當下已經過去的時段；同時擋掉與忙碌時段重疊的時段。
  function refreshAvailableTimes() {
    const selectedDate = dateInput.value;

    // 日期尚未選定前，鎖定時間欄位，避免產生不完整的預約時段。
    if (!selectedDate) {
      timeSelect.value = "";
      timeSelect.disabled = true;
      timeSelect.options[0].textContent = "請先選擇日期";
      Array.from(timeSelect.options).forEach((option) => {
        if (option.value) option.disabled = true;
      });
      updateConflictWarning();
      return;
    }

    timeSelect.disabled = false;
    timeSelect.options[0].textContent = "選擇開始時間";

    // 以台灣時區的年月日與時分比較，避免海外瀏覽器把台灣預約時間誤當成當地時間。
    const taipeiNowParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date());
    const taipeiNow = Object.fromEntries(taipeiNowParts.map((part) => [part.type, part.value]));
    const taipeiToday = `${taipeiNow.year}-${taipeiNow.month}-${taipeiNow.day}`;
    const taipeiCurrentTime = `${taipeiNow.hour}:${taipeiNow.minute}`;
    const selectedIsToday = selectedDate === taipeiToday;
    const durationMinutes = getDurationMinutesForBlocking();

    Array.from(timeSelect.options).forEach((option) => {
      if (!option.value) return;
      // 日期與時間字串皆採固定補零格式，可直接按字典順序比較台灣當地時間。
      const isPast = selectedIsToday && option.value <= taipeiCurrentTime;
      const isBusy = findConflict(selectedDate, parseMinutes(option.value), durationMinutes) !== null;
      // 已過去或會與忙碌時段重疊的開始時間都不能選。
      option.disabled = isPast || isBusy;
    });

    // 不在這裡悄悄清除已選時間：若改時數／換日期後原本的時間變成衝突，
    // 留著它，讓下方的衝突警告與送出驗證直接說明原因。
    // 之前的做法是直接把值清空，警告又因時間為空而跟著消失，
    // 客人只會看到「請選擇開始時間」，以為明明選了時間卻被說沒選。
    updateConflictWarning();
  }

  dateInput.addEventListener("change", refreshAvailableTimes);
  $("hoursInput").addEventListener("input", refreshAvailableTimes);
  $("hoursInput").addEventListener("change", refreshAvailableTimes);
  refreshAvailableTimes();
  // 讓外部（載入 availability.json 後）可以重新整理時段。
  initAppointmentPicker.refresh = refreshAvailableTimes;
}

// 選到的時段若因改時數而變成重疊，在欄位下方顯示中文警告。
function updateConflictWarning() {
  const warning = $("conflictWarning");
  if (!warning) return;
  const dateValue = $("dateInput").value;
  const timeValue = $("startTimeInput").value;
  if (!dateValue || !timeValue) {
    warning.hidden = true;
    warning.textContent = "";
    return;
  }
  const conflict = findConflict(dateValue, parseMinutes(timeValue), getDurationMinutesForBlocking());
  if (conflict) {
    const startHour = String(Math.floor(conflict.start / 60)).padStart(2, "0");
    const startMinute = String(conflict.start % 60).padStart(2, "0");
    const endHour = String(Math.floor(conflict.end / 60)).padStart(2, "0");
    const endMinute = String(conflict.end % 60).padStart(2, "0");
    warning.textContent =
      startHour + ":" + startMinute + "～" + endHour + ":" + endMinute +
      " 已有預約，請換一個開始時間或縮短時數。";
    warning.hidden = false;
  } else {
    warning.hidden = true;
    warning.textContent = "";
  }
}

// 依服務類型與時數計算服務費及交通費。
function getEstimate() {
  const serviceType = $("serviceType").value;
  const hours = Number.parseFloat($("hoursInput").value);
  const fare = serviceType === "onsite" ? Math.max(0, Number.parseFloat($("fareInput").value) || 0) : 0;
  // 線下一律以 $450／小時中間價試算；線上固定費率。
  const rate = serviceType === "onsite" ? ONSITE_RATE
    : serviceType === "voice" ? 200 : 150;
  const maxHours = serviceType === "onsite" ? 10 : 8;

  // 前端同時檢查最小時數、最大時數與半小時倍數，避免只依賴 HTML step 屬性。
  const isHalfHourIncrement = Number.isFinite(hours) && Number.isInteger(hours * 2);
  const isValidHours = Number.isFinite(hours) && hours >= 0.5 && hours <= maxHours && isHalfHourIncrement;
  const serviceFee = isValidHours ? Math.round(hours * rate) : null;
  const total = serviceFee === null ? null : serviceFee + (serviceType === "onsite" ? fare : 0);
  // 訂金 50%、尾款 50%，以預估總額計算。
  const deposit = total === null ? null : Math.round(total * 0.5);
  const balance = total === null || deposit === null ? null : total - deposit;
  return { serviceType, rate, hours, fare, serviceFee, total, deposit, balance };
}

function updateEstimate() {
  const type = $("serviceType").value;
  const onsite = type === "onsite";
  const hoursInput = $("hoursInput");

  // 線下服務單日上限 10 小時，線上陪聊最多 8 小時。
  hoursInput.max = onsite ? "10" : "8";
  $("fareField").hidden = !onsite;
  $("locationInput").closest(".field").hidden = !onsite;
  $("locationInput").placeholder = onsite ? "例如：台中西區、台中車站附近；暫時不需填完整地址" : "線上";

  const estimate = getEstimate();
  $("fareEstimate").textContent = onsite ? formatMoney(estimate.fare) : "不適用";
  $("serviceEstimate").textContent = estimate.serviceFee === null ? "請填寫 0.5 小時以上，以半小時為單位" : formatMoney(estimate.serviceFee);
  $("totalEstimate").textContent = estimate.serviceFee === null ? "待填寫" : formatMoney(estimate.serviceFee);
  $("depositEstimate").textContent = estimate.deposit === null ? "待填寫" : formatMoney(estimate.deposit);
  const balanceEl = $("balanceEstimate");
  if (balanceEl) balanceEl.textContent = estimate.balance === null ? "待填寫" : formatMoney(estimate.balance);
  $("totalLarge").textContent = estimate.total === null ? "$ —" : formatMoney(estimate.total);

  $("estimateNote").textContent = onsite
    ? "線下預估以 $450／小時中間價試算（線下 $300～600／小時，實際費用以討論後小梅確認為準）。" +
      "半日 6 小時 $1,800 起、全天 8 小時 $2,400 起；" +
      "訂金為預估總額 50%，尾款於服務結束後支付。交通費只是預估，可改為 0 或依實際調整，另行確認。"
    : (type === "voice" ? "語音陪聊 $200／小時。" : "文字陪聊 $150／小時。") + "線上服務不計交通費，訂金為預估總額 50%，最終時段與費用仍需雙方確認。";
}

// ---- 驗證 ----
function validateBooking() {
  const errors = [];
  const estimate = getEstimate();
  const isOnsite = estimate.serviceType === "onsite";

  // 不問稱呼與聯絡方式：客人複製預約資訊後會自己發到 LINE 或 Threads，
  // 小梅在那邊就能看到是誰。驗證只檢查服務內容、日期、時間、時數。
  if (!$("taskInput").value.trim()) errors.push({ field: "taskInput", message: "請填寫想委託的內容。" });
  const dateValue = $("dateInput").value;
  const minDate = getTaipeiDateString();
  const maxDate = getTaipeiDateString(14);
  if (!dateValue) {
    errors.push({ field: "dateInput", message: "請選擇預約日期。" });
  } else if (dateValue < minDate || dateValue > maxDate) {
    errors.push({ field: "dateInput", message: "預約日期限今天起 14 天內，請重新選擇日期。" });
  }
  if (!$("startTimeInput").value) errors.push({ field: "startTimeInput", message: "請選擇開始時間。" });
  if (estimate.serviceFee === null) errors.push({ field: "hoursInput", message: "請填寫有效的預約時數（0.5 小時以上，以半小時為單位）。" });
  if (isOnsite && !$("locationInput").value.trim()) {
    errors.push({ field: "locationInput", message: "線下服務請填寫地點（區域或公共場所名稱即可）。" });
  }

  // 防衝突：選到的時段不得與忙碌時段重疊。
  const timeValue = $("startTimeInput").value;
  if (dateValue && dateValue >= minDate && dateValue <= maxDate &&
      timeValue && estimate.serviceFee !== null) {
    const conflict = findConflict(dateValue, parseMinutes(timeValue), Math.round(estimate.hours * 60));
    if (conflict) {
      const conflictStart = String(Math.floor(conflict.start / 60)).padStart(2, "0") + ":" + String(conflict.start % 60).padStart(2, "0");
      const conflictEnd = String(Math.floor(conflict.end / 60)).padStart(2, "0") + ":" + String(conflict.end % 60).padStart(2, "0");
      errors.push({ field: "startTimeInput", message: conflictStart + "～" + conflictEnd + " 已有預約，請換一個開始時間或縮短時數。" });
    }
  }

  return { ok: errors.length === 0, errors, estimate };
}

function showFormErrors(errors) {
  const errorBox = $("formError");
  if (!errorBox) return;
  if (!errors.length) {
    errorBox.hidden = true;
    errorBox.replaceChildren();
    return;
  }
  // 錯誤一條一行列出，不要全擠在同一段：之前是把全部訊息用空白接成一段，
  // 客人看不出到底是哪個欄位沒填，填了地點還是繼續報錯。
  const title = document.createElement("div");
  title.textContent = "請先補齊以下資訊：";
  const items = errors.map((e) => {
    const item = document.createElement("div");
    item.textContent = "・" + e.message;
    return item;
  });
  errorBox.replaceChildren(title, ...items);
  errorBox.hidden = false;
  const firstField = $(errors[0].field);
  if (firstField) firstField.focus();
}

// 將表單資料整理成可直接貼給 LINE 的預約訊息。
// 注意：呼叫前已先通過 validateBooking，所以這裡只會收到已填完整的資料。
function buildBookingMessage() {
  const estimate = getEstimate();
  const isOnsite = estimate.serviceType === "onsite";
  const serviceLabel = isOnsite ? "線下陪伴" : estimate.serviceType === "voice" ? "語音陪聊" : "文字陪聊";
  const dateValue = $("dateInput").value;
  const timeValue = $("startTimeInput").value;
  const hours = estimate.hours;

  // 以本地年月日建立日期物件，避免 UTC 時區造成星期顯示偏移。
  let dateText = "";
  if (dateValue) {
    const [year, month, day] = dateValue.split("-").map(Number);
    const localDate = new Date(year, month - 1, day);
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
    dateText = month + "/" + day + "（" + weekdays[localDate.getDay()] + "）";
  }

  // 跨越午夜時明確標示隔日，避免結束時間看起來早於開始時間。
  let timeText = timeValue;
  if (timeValue && Number.isFinite(hours)) {
    const [startHour, startMinute] = timeValue.split(":").map(Number);
    const endMinutes = startHour * 60 + startMinute + Math.round(hours * 60);
    const endDayOffset = Math.floor(endMinutes / (24 * 60));
    const endHour = Math.floor((endMinutes % (24 * 60)) / 60);
    const endMinute = endMinutes % 60;
    const formatTime = (hour, minute) => String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
    const endLabel = (endDayOffset > 0 ? "隔日 " : "") + formatTime(endHour, endMinute);
    timeText = formatTime(startHour, startMinute) + "～" + endLabel;
  }

  // 親切版預約訊息（2026-12-10 使用者定稿）：開頭是打招呼，不是標題；
  // 費用一行一項、金額放行尾，說明收進標題；結尾兩句是再討論、再推薦，
  // 不用「麻煩你」「確認好跟我說一聲」這種語氣。
  const lines = [
    "哈啰小梅，我想預約你的服務～", "",
    "委託任務：" + $("taskInput").value.trim(),
    "委託時間：" + dateText + " " + timeText + "（" + hours + " 小時）",
  ];

  // 僅在線下預約訊息中列出地點與交通費。
  if (isOnsite) lines.push("委託地點：" + $("locationInput").value.trim());
  const extraDetails = $("extraInput").value.trim();
  if (extraDetails) lines.push("其他需求：" + extraDetails);
  lines.push("", isOnsite ? "費用試算（線下 $450／小時中間價）：" : "費用試算：");
  // 線下寫「服務費 2 小時」，線上寫服務名稱加時數，例如「語音陪聊 1 小時」。
  lines.push(isOnsite
    ? "服務費 " + hours + " 小時：" + formatMoney(estimate.serviceFee)
    : serviceLabel + " " + hours + " 小時：" + formatMoney(estimate.serviceFee));
  if (isOnsite) {
    lines.push("交通費：" + formatMoney(estimate.fare));
  }
  lines.push("預估總額：" + formatMoney(estimate.total));
  lines.push("訂金 50%：" + formatMoney(estimate.deposit));
  lines.push("尾款 50%：" + formatMoney(estimate.balance));
  lines.push("", "時間和費用我們再對一下，謝謝！", "這個時段如果已經約滿了，推薦我附近的時段也可以。");
  return lines.join("\n");
}

async function copyBookingMessage({ openLineAfterCopy = false } = {}) {
  // 先驗證，失敗時只顯示中文提示，不產生、不複製不完整的訊息，也不跳轉。
  const validation = validateBooking();
  showFormErrors(validation.errors);
  if (!validation.ok) return false;

  // LINE 按鈕要「複製＋跳轉」：驗證通過後立刻開 LINE 分頁（仍在點擊手勢內，
  // 才不會被瀏覽器當彈出視窗擋掉），再去複製；複製成功後客人在那邊直接貼上。
  // 若剪貼簿失敗走手動複製提示，LINE 分頁也已經開著，客人手動複製完一樣能貼。
  const lineWindow = openLineAfterCopy ? window.open(LINE_OA_URL, "_blank", "noopener") : null;

  const message = buildBookingMessage();
  const copyButton = $("copyBooking");
  const originalText = copyButton.textContent;
  const done = (ok) => {
    if (ok) {
      copyButton.textContent = "已複製";
      window.setTimeout(() => { copyButton.textContent = originalText; }, 2500);
      // 主按鈕只複製不跳轉；LINE 按鈕才跳去 LINE（分頁已在上面開好）。
      if (lineWindow) lineWindow.focus();
    } else {
      window.prompt("目前無法自動複製，請手動複製以下內容：", message);
    }
    return ok;
  };

  try {
    await navigator.clipboard.writeText(message);
    return done(true);
  } catch (error) {
    // 剪貼簿 API 不可用時，改用舊式複製；再失敗才提示手動複製。
    try {
      const textarea = document.createElement("textarea");
      textarea.value = message;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return done(ok);
    } catch (fallbackError) {
      return done(false);
    }
  }
}

export function initBooking() {
  const form = $("bookingForm");
  const copyButton = $("copyBooking");
  const lineButton = $("lineBooking");
  if (!form || !copyButton || !lineButton) return;

  initAppointmentPicker();
  form.addEventListener("input", () => { updateEstimate(); updateConflictWarning(); });
  form.addEventListener("change", () => { updateEstimate(); updateConflictWarning(); });
  copyButton.addEventListener("click", () => copyBookingMessage());
  // LINE 按鈕是「複製＋跳轉」：先驗證＋複製，成功才跳去 LINE；
  // 驗證失敗時 preventDefault，不跳轉、只顯示錯誤。
  // href 保留連到 LINE，作為無 JS 或中鍵開啟時的備援。
  lineButton.addEventListener("click", (event) => {
    event.preventDefault();
    copyBookingMessage({ openLineAfterCopy: true });
  });
  lineButton.href = LINE_OA_URL;
  updateEstimate();

  // 忙碌時段載入後，重新整理可選時間（例如把已滿時段反灰）。
  loadAvailability().then(() => {
    if (initAppointmentPicker.refresh) initAppointmentPicker.refresh();
  });
}
