    // 官方 LINE 與既有 Google Calendar 嵌入設定，維持原始日曆來源。
    const LINE_OA_URL = "https://lin.ee/ZFw2hE7";
    const CALENDAR_BASE_URL = "https://calendar.google.com/calendar/embed?src=tz85595369193%40gmail.com&ctz=Asia%2FTaipei&showTitle=0&showPrint=0&showCalendars=0&showTabs=0";

    const $ = (id) => document.getElementById(id);
    const plansDialog = $("plansDialog");

    // 建立 00:00 至 23:30 的時間選項，確保分鐘只有 00 與 30。
    const startTimeSelect = $("startTimeInput");
    for (let hour = 0; hour < 24; hour += 1) {
      for (const minute of ["00", "30"]) {
        const option = document.createElement("option");
        option.value = String(hour).padStart(2, "0") + ":" + minute;
        option.textContent = option.value;
        startTimeSelect.appendChild(option);
      }
    }

    // 開啟與關閉完整服務計價細節視窗。
    $("openPlans").addEventListener("click", () => plansDialog.showModal());
    $("closePlans").addEventListener("click", () => plansDialog.close());
    plansDialog.addEventListener("click", (event) => {
      if (event.target === plansDialog) plansDialog.close();
    });

    // 切換 Google Calendar 月檢視與週檢視。
    function switchCalendar(mode) {
      $("googleCalendar").src = CALENDAR_BASE_URL + "&mode=" + mode;
      $("weekTab").classList.toggle("active", mode === "WEEK");
      $("monthTab").classList.toggle("active", mode === "MONTH");
    }
    $("weekTab").addEventListener("click", () => switchCalendar("WEEK"));
    $("monthTab").addEventListener("click", () => switchCalendar("MONTH"));

    // 依服務類型更新費率、交通費欄位與預估金額。
    function getEstimate() {
      const serviceType = $("serviceType").value;
      const hours = Number.parseFloat($("hoursInput").value);
      const fare = serviceType === "onsite" ? Math.max(0, Number.parseFloat($("fareInput").value) || 0) : 0; // 線下交通費預設 100 元，可由委託人調整。
      const rate = serviceType === "onsite" ? 300 : serviceType === "voice" ? 200 : 150;
      const isValidHours = Number.isFinite(hours) && hours > 0 && hours <= (serviceType === "onsite" ? 10 : 24);
      const serviceFee = isValidHours ? Math.round(hours * rate) : null;
      const total = serviceFee === null ? null : serviceFee + (serviceType === "onsite" ? fare : 0);
      return { serviceType, hours, fare, rate, serviceFee, total };
    }

    function formatMoney(value) {
      return "$" + Math.round(value).toLocaleString("zh-TW");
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

      if (onsite) {
        $("estimateNote").textContent = "線下先以基本陪伴 $300／小時估算。一般協助為 $400～500／小時，高複雜度為 $600／小時。交通費預設 $100，可依實際安排調整。";
      } else {
        $("estimateNote").textContent = (type === "voice" ? "語音陪聊 $200／小時。" : "文字陪聊 $150／小時。") + "線上服務不計交通費，最終時段與費用仍需雙方確認。";
      }
    }

    // 將表單整理成精簡預約訊息，依服務類型顯示必要欄位。
    function buildBookingMessage() {
      const estimate = getEstimate();
      const isOnsite = estimate.serviceType === "onsite";
      const serviceLabel = isOnsite ? "實體陪伴" : estimate.serviceType === "voice" ? "語音陪聊" : "文字陪聊";
      const dateValue = $("dateInput").value;
      const timeValue = $("startTimeInput").value;
      const hours = Number.isFinite(estimate.hours) && estimate.hours > 0 ? estimate.hours : null;

      // 使用本地日期解析，避免 ISO 日期被時區轉換成前一天。
      let dateText = "尚未指定";
      if (dateValue) {
        const [year, month, day] = dateValue.split("-").map(Number);
        const localDate = new Date(year, month - 1, day);
        const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
        dateText = (month + "/" + day + "（" + weekdays[localDate.getDay()] + "）");
      }

      // 有開始時間與時數時，計算預計結束時間。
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
        "出租小梅｜預約詢問",
        "",
        "委託任務：" + ($("taskInput").value.trim() || "尚未填寫"),
        "委託時間：" + dateText + " " + timeText + durationText
      ];

      // 線下服務才顯示地點與車資；交通費尚未確認時明確標示待確認。
      if (isOnsite) {
        lines.push("委託地點：" + ($("locationInput").value.trim() || "尚未填寫"));
      }

      lines.push("", "費用試算：");
      if (estimate.serviceFee === null) {
        lines.push(serviceLabel + "：待填寫服務時數");
        lines.push("預估總額：待確認");
      } else {
        lines.push(serviceLabel + "：" + formatMoney(estimate.serviceFee));
        if (isOnsite) {
          lines.push("車資：" + formatMoney(estimate.fare));
          lines.push("預估總額：" + formatMoney(estimate.total));
        } else {
          lines.push("預估總額：" + formatMoney(estimate.serviceFee));
        }
      }

      return lines.join("\n");
    }

    // 使用瀏覽器剪貼簿 API，若不可用則提示手動複製。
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

    // 服務類型或表單欄位變動時，重新計算預估費用。
    $("bookingForm").addEventListener("input", updateEstimate);
    $("bookingForm").addEventListener("change", updateEstimate);
    $("copyBooking").addEventListener("click", copyBookingMessage);

    // LINE 按鈕固定使用官方帳號網址，預約文字由使用者複製後貼上。
    $("lineBooking").href = LINE_OA_URL;
    updateEstimate();
