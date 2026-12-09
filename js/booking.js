// 預約模組：管理時間選項、費用試算、預約文字與剪貼簿。
const LINE_OA_URL = "https://lin.ee/ZFw2hE7";
const $ = (id) => document.getElementById(id);

function formatMoney(value) {
  return "$" + Math.round(value).toLocaleString("zh-TW");
}

// 初始化整合式日期時間欄位，時間選項固定為每小時的 00 與 30 分。
function initAppointmentPicker() {
  const dateInput = $("dateInput");
  const timeSelect = $("startTimeInput");
  if (!dateInput || !timeSelect) return;

  // 使用本地日期設定最早可選日期，避免 UTC 時區造成日期偏移。
  const today = new Date();
  const localDate = new Date(today.getTime() - today.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 10);
  dateInput.min = localDate;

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

  // 若選擇今天，停用已經過去的時段，並將可選時間對齊下一個半小時。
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
      return;
    }

    timeSelect.disabled = false;
    timeSelect.options[0].textContent = "選擇開始時間";
    const current = new Date();
    const selectedIsToday = selectedDate === localDate;
    const earliest = new Date(current);
    earliest.setSeconds(0, 0);
    const remainder = earliest.getMinutes() < 30 ? 30 - earliest.getMinutes() : 60 - earliest.getMinutes();
    earliest.setMinutes(earliest.getMinutes() + remainder);

    Array.from(timeSelect.options).forEach((option) => {
      if (!option.value) return;
      const [hour, minute] = option.value.split(":").map(Number);
      const optionMinutes = hour * 60 + minute;
      const earliestMinutes = earliest.getHours() * 60 + earliest.getMinutes();
      option.disabled = selectedIsToday && optionMinutes < earliestMinutes;
    });

    if (timeSelect.selectedOptions[0]?.disabled) timeSelect.value = "";
  }

  dateInput.addEventListener("change", refreshAvailableTimes);
  refreshAvailableTimes();
}

// 依服務類型與時數計算服務費及交通費。
function getEstimate() {
  const serviceType = $("serviceType").value;
  const hours = Number.parseFloat($("hoursInput").value);
  const fare = serviceType === "onsite" ? Math.max(0, Number.parseFloat($("fareInput").value) || 0) : 0;
  const rate = serviceType === "onsite" ? 300 : serviceType === "voice" ? 200 : 150;
  const isValidHours = Number.isFinite(hours) && hours > 0 && hours <= (serviceType === "onsite" ? 10 : 24);
  const serviceFee = isValidHours ? Math.round(hours * rate) : null;
  const total = serviceFee === null ? null : serviceFee + (serviceType === "onsite" ? fare : 0);
  return { serviceType, hours, fare, serviceFee, total };
}

function updateEstimate() {
  const type = $("serviceType").value;
  const onsite = type === "onsite";
  $("fareField").hidden = !onsite;
  $("locationInput").closest(".field").hidden = !onsite;
  $("locationInput").placeholder = onsite ? "例如：台中西區、台中車站附近；暫時不需填完整地址" : "線上";

  const estimate = getEstimate();
  $("fareEstimate").textContent = onsite ? formatMoney(estimate.fare) : "不適用";
  $("serviceEstimate").textContent = estimate.serviceFee === null ? "待填寫時數" : formatMoney(estimate.serviceFee);
  $("totalEstimate").textContent = estimate.serviceFee === null ? "待填寫" : formatMoney(estimate.serviceFee);
  $("depositEstimate").textContent = "最終報價確認後計算";
  $("totalLarge").textContent = estimate.total === null ? "$ —" : formatMoney(estimate.total);

  $("estimateNote").textContent = onsite
    ? "線下先以基本陪伴 $300／小時估算。一般協助為 $400～500／小時，高複雜度為 $600／小時。交通費預設 $100，可依實際安排調整。"
    : (type === "voice" ? "語音陪聊 $200／小時。" : "文字陪聊 $150／小時。") + "線上服務不計交通費，最終時段與費用仍需雙方確認。";
}

// 將表單資料整理成可直接貼給 LINE 的預約訊息。
function buildBookingMessage() {
  const estimate = getEstimate();
  const isOnsite = estimate.serviceType === "onsite";
  const serviceLabel = isOnsite ? "線下陪伴" : estimate.serviceType === "voice" ? "語音陪聊" : "文字陪聊";
  const dateValue = $("dateInput").value;
  const timeValue = $("startTimeInput").value;
  const hours = Number.isFinite(estimate.hours) && estimate.hours > 0 ? estimate.hours : null;

  // 日期與時間分欄讀取，組成預約訊息時仍以同一個預約時段呈現。
  let dateText = "尚未指定";
  if (dateValue) {
    const [year, month, day] = dateValue.split("-").map(Number);
    const localDate = new Date(year, month - 1, day);
    const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
    dateText = month + "/" + day + "（" + weekdays[localDate.getDay()] + "）";
  }

  // 已填開始時間與時數時，自動推算預計結束時間。
  let timeText = timeValue || "尚未指定";
  if (timeValue && hours !== null) {
    const [startHour, startMinute] = timeValue.split(":").map(Number);
    const endMinutes = startHour * 60 + startMinute + Math.round(hours * 60);
    const endHour = Math.floor(endMinutes / 60) % 24;
    const endMinute = endMinutes % 60;
    const formatTime = (hour, minute) => String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
    timeText = formatTime(startHour, startMinute) + "～" + formatTime(endHour, endMinute);
  }

  const durationText = hours === null ? "" : "（" + hours + " 小時）";
  const lines = [
    "出租小梅｜預約詢問", "",
    "委託任務：" + ($("taskInput").value.trim() || "尚未填寫"),
    "委託時間：" + dateText + " " + timeText + durationText
  ];

  // 僅在線下預約訊息中列出地點與交通費。
  if (isOnsite) lines.push("委託地點：" + ($("locationInput").value.trim() || "尚未填寫"));
  lines.push("", "費用試算：");

  if (estimate.serviceFee === null) {
    lines.push(serviceLabel + "：待填寫服務時數", "預估總額：待確認");
  } else {
    lines.push(serviceLabel + "：" + formatMoney(estimate.serviceFee));
    if (isOnsite) {
      lines.push("車資：" + formatMoney(estimate.fare), "預估總額：" + formatMoney(estimate.total));
    } else {
      lines.push("預估總額：" + formatMoney(estimate.serviceFee));
    }
  }
  return lines.join("\n");
}

async function copyBookingMessage() {
  const message = buildBookingMessage();
  try {
    await navigator.clipboard.writeText(message);
    $("copyBooking").textContent = "已複製預約資訊";
    window.setTimeout(() => { $("copyBooking").textContent = "複製預約資訊"; }, 1800);
  } catch (error) {
    window.prompt("目前無法自動複製，請手動複製以下內容：", message);
  }
}

export function initBooking() {
  const form = $("bookingForm");
  const copyButton = $("copyBooking");
  const lineButton = $("lineBooking");
  if (!form || !copyButton || !lineButton) return;

  initAppointmentPicker();
  form.addEventListener("input", updateEstimate);
  form.addEventListener("change", updateEstimate);
  copyButton.addEventListener("click", copyBookingMessage);
  lineButton.href = LINE_OA_URL;
  updateEstimate();
}
