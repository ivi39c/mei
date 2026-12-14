// 網站回歸測試：涵蓋響應式版面、預約試算、14 天日期限制、日期時間、計價彈窗與 7 天時段列表。
// 2026-12-10 更新：線下預估改 $450／小時中間價、線上上限改 8 小時、
// 線下必填地點、Google Calendar iframe 已移除、時段改讀 availability.json
// 渲染 7 天純文字列表。
// 2026-12-10 更新：複製訊息改親切版，開頭問候、費用一行一項、結尾再討論。
const { test, expect } = require("@playwright/test");

const viewports = [320, 360, 375, 390, 430, 768, 1024, 1440];

test.beforeEach(async ({ page }) => {
  // 避免測試依賴瀏覽器權限提示，將複製內容寫入測試用記憶體。
  await page.addInitScript(() => {
    window.__copiedText = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => { window.__copiedText = value; }
      }
    });
  });
});

test("各種螢幕寬度均不應出現水平溢出或欄位重疊", async ({ page }) => {
  for (const width of viewports) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // 關鍵：domcontentloaded 時 WebKit 可能還沒套用最後載入的 booking-fields.css，
    // 此時 grid 還是未套用樣式的 block、日期欄位是瀏覽器預設的 1px padding／content-box，
    // 量到的版面是錯的（2026-12-10 實測：load 完成後 WebKit 與 Chromium
    // 都是 padding 0px／border-box／並排，完全一致）。所以先等到 grid
    // 真正算出 display:grid 再量，不要在樣式還沒套用時就斷言。
    await page.waitForFunction(() => {
      const grid = document.querySelector(".booking-date-time-grid");
      return grid && getComputedStyle(grid).display === "grid";
    });

    const layout = await page.evaluate(() => {
      const grid = document.querySelector(".booking-date-time-grid");
      const date = document.querySelector("#dateInput");
      const time = document.querySelector("#startTimeInput");
      const dateBox = date.getBoundingClientRect();
      const timeBox = time.getBoundingClientRect();
      const gridBox = grid.getBoundingClientRect();
      const priceCards = [...document.querySelectorAll(".price-item")];
      const pricesFit = priceCards.every((card) => {
        const amount = card.querySelector(".price").getBoundingClientRect();
        const cardBox = card.getBoundingClientRect();
        return amount.left >= cardBox.left - 1 && amount.right <= cardBox.right + 1;
      });
      return {
        viewport: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        bodyWidth: document.body.scrollWidth,
        dateRight: dateBox.right,
        timeLeft: timeBox.left,
        dateTop: dateBox.top,
        timeTop: timeBox.top,
        dateBottom: dateBox.bottom,
        timeBottom: timeBox.bottom,
        dateHeight: dateBox.height,
        timeHeight: timeBox.height,
        gridRight: gridBox.right,
        timeRight: timeBox.right,
        dateClientWidth: date.clientWidth,
        dateScrollWidth: date.scrollWidth,
        datePaddingLeft: getComputedStyle(date).paddingLeft,
        datePaddingRight: getComputedStyle(date).paddingRight,
        dateBoxSizing: getComputedStyle(date).boxSizing,
        pricesFit
      };
    });

    expect(layout.documentWidth, `document horizontal overflow at ${width}px`).toBeLessThanOrEqual(width + 1);
    expect(layout.bodyWidth, `body horizontal overflow at ${width}px`).toBeLessThanOrEqual(width + 1);
    expect(layout.dateRight, `date control escapes grid at ${width}px`).toBeLessThanOrEqual(layout.gridRight + 1);
    expect(layout.timeRight, `time control escapes grid at ${width}px`).toBeLessThanOrEqual(layout.gridRight + 1);
    expect(layout.dateScrollWidth, `native date content overflows at ${width}px`).toBeLessThanOrEqual(layout.dateClientWidth + 2);
    // iOS WebKit Bug 301648：date input 本體不得套用 padding，避免錯算欄位寬度。
    expect(layout.datePaddingLeft, `date input left padding at ${width}px`).toBe("0px");
    expect(layout.datePaddingRight, `date input right padding at ${width}px`).toBe("0px");
    expect(layout.dateBoxSizing, `date input box sizing at ${width}px`).toBe("border-box");
    expect(layout.pricesFit, `price amount overflows its card at ${width}px`).toBeTruthy();

    if (width <= 350) {
      expect(layout.timeTop, `narrow layout should stack fields at ${width}px`).toBeGreaterThanOrEqual(layout.dateBottom);
    } else {
      expect(layout.dateRight, `date and time controls overlap at ${width}px`).toBeLessThanOrEqual(layout.timeLeft + 1);
      // 同列欄位比較上緣、下緣與高度，避免把日期底部誤拿來和時間頂部比較。
      expect(Math.abs(layout.dateTop - layout.timeTop), `date and time controls should share a top edge at ${width}px`).toBeLessThan(2);
      expect(Math.abs(layout.dateBottom - layout.timeBottom), `date and time controls should share a bottom edge at ${width}px`).toBeLessThan(2);
      expect(Math.abs(layout.dateHeight - layout.timeHeight), `date and time controls should have equal heights at ${width}px`).toBeLessThan(2);
    }
  }
});

test("預約時數、費用試算與線上欄位顯示正確", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });

  await page.locator("#hoursInput").fill("2");
  // 線下預估一律 $450／小時中間價（2026-12-10 使用者決定）：
  // 2 小時服務費 $900，交通費 $100，總額 $1,000（千分位逗號）。
  await expect(page.locator("#serviceEstimate")).toHaveText("$900");
  await expect(page.locator("#fareEstimate")).toHaveText("$100");
  await expect(page.locator("#totalLarge")).toHaveText("$1,000");

  await page.locator("#serviceType").selectOption("voice");
  await expect(page.locator("#fareField")).toBeHidden();
  await expect(page.locator("#locationInput").locator("..")).toBeHidden();
  // 線上服務時數上限改為 8 小時（2026-12-10 第二批修復）。
  await expect(page.locator("#hoursInput")).toHaveAttribute("max", "8");
  await page.locator("#hoursInput").fill("2");
  await expect(page.locator("#serviceEstimate")).toHaveText("$400");
  await expect(page.locator("#totalLarge")).toHaveText("$400");

  await page.locator("#serviceType").selectOption("text");
  await page.locator("#hoursInput").fill("1.5");
  await expect(page.locator("#serviceEstimate")).toHaveText("$225");

  await page.locator("#hoursInput").fill("0.25");
  await expect(page.locator("#serviceEstimate")).toContainText("0.5 小時");
  await expect(page.locator("#totalLarge")).toHaveText("$ —");
});

test("預約日期最多提前 14 天，第 15 天會被拒絕", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const dateInput = page.locator("#dateInput");
  const minDate = await dateInput.getAttribute("min");
  const maxDate = await dateInput.getAttribute("max");

  // 日期上下限由網站以 Asia/Taipei 計算，表單原生屬性應與政策一致。
  expect(minDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(maxDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await dateInput.fill(maxDate);
  await expect(dateInput).toHaveValue(maxDate);

  // 填滿必要欄位，先確認第 14 天可以成功產生預約訊息。
  await page.locator("#taskInput").fill("預約日期限制測試");
  await page.locator("#startTimeInput").selectOption("00:00");
  await page.locator("#hoursInput").fill("1");
  await page.locator("#locationInput").fill("台中西區");
  await page.locator("#copyBooking").click();

  const copiedOnMaxDate = await page.evaluate(() => window.__copiedText);
  const [, month, day] = maxDate.split("-");
  expect(copiedOnMaxDate).toContain(Number(month) + "/" + Number(day));

  // 確認第 15 天即使透過程式填入，也無法再次產生預約訊息。
  const dayAfterMax = await page.evaluate((value) => {
    const date = new Date(value + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  }, maxDate);

  await page.evaluate(() => { window.__copiedText = ""; });
  await dateInput.fill(dayAfterMax);
  await page.locator("#copyBooking").click();

  await expect(page.locator("#formError")).toContainText("預約日期限今天起 14 天內");
  await expect.poll(() => page.evaluate(() => window.__copiedText)).toBe("");
});

test("日期選擇後提供 48 個半小時時段", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const time = page.locator("#startTimeInput");
  await expect(time).toBeDisabled();

  await page.locator("#dateInput").fill(await page.locator("#dateInput").getAttribute("max"));
  await expect(time).toBeEnabled();
  await expect(time.locator("option")).toHaveCount(49);
  await expect(time.locator('option[value="00:00"]')).toBeEnabled();
  await expect(time.locator('option[value="23:30"]')).toBeEnabled();
  await time.selectOption("14:30");
  await expect(time).toHaveValue("14:30");
});

test("複製預約訊息會保留其他需求並正確處理跨午夜", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#dateInput").fill(await page.locator("#dateInput").getAttribute("max"));
  await page.locator("#startTimeInput").selectOption("23:00");
  await page.locator("#hoursInput").fill("2");
  // 線下服務必填地點（第一批修復引入），沒填地點驗證失敗、什麼都複製不到。
  await page.locator("#locationInput").fill("台中西區");
  await page.locator("#taskInput").fill("陪同吃飯");
  await page.locator("#extraInput").fill("希望安排安靜的餐廳");
  await page.locator("#copyBooking").click();

  const copied = await page.evaluate(() => window.__copiedText);
  // 親切版訊息格式（2026-12-10 使用者定稿）：開頭是打招呼，不是標題；
  // 費用一行一項、金額放行尾；結尾兩句是再討論、再推薦。
  expect(copied).toContain("哈啰小梅，我想預約你的服務～");
  expect(copied).not.toContain("出租小梅｜預約詢問");
  expect(copied).toContain("其他需求：希望安排安靜的餐廳");
  expect(copied).toContain("23:00～隔日 01:00");
  expect(copied).toContain("費用試算（線下 $450／小時中間價）：");
  expect(copied).toContain("服務費 2 小時：$900");
  expect(copied).toContain("交通費：$100");
  expect(copied).toContain("預估總額：$1,000");
  expect(copied).toContain("訂金 50%：$500");
  expect(copied).toContain("尾款 50%：$500");
  expect(copied).not.toContain("訂金 50%：$500，尾款 50%：$500");
  expect(copied).toContain("時間和費用我們再對一下，謝謝！");
  expect(copied).toContain("這個時段如果已經約滿了，推薦我附近的時段也可以。");
});

test("線上複製訊息不寫中間價、服務費寫服務名稱加時數", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#serviceType").selectOption("voice");
  await page.locator("#dateInput").fill(await page.locator("#dateInput").getAttribute("max"));
  await page.locator("#startTimeInput").selectOption("14:00");
  await page.locator("#hoursInput").fill("1");
  await page.locator("#taskInput").fill("聊聊天");
  await page.locator("#copyBooking").click();

  const copied = await page.evaluate(() => window.__copiedText);
  expect(copied).toContain("哈啰小梅，我想預約你的服務～");
  expect(copied).toContain("費用試算：");
  expect(copied).not.toContain("中間價");
  expect(copied).toContain("語音陪聊 1 小時：$200");
  expect(copied).toContain("預估總額：$200");
  expect(copied).toContain("訂金 50%：$100");
  expect(copied).toContain("尾款 50%：$100");
  expect(copied).not.toContain("交通費");
  expect(copied).toContain("時間和費用我們再對一下，謝謝！");
  expect(copied).toContain("這個時段如果已經約滿了，推薦我附近的時段也可以。");
});

test("計價彈窗可開啟、關閉與使用 Escape", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const dialog = page.locator("#plansDialog");
  await expect(dialog).not.toBeVisible();
  await page.locator("#openPlans").click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("半日與全天方案");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});

test("可預約時段顯示 7 天純文字列表且不再嵌入 Google Calendar", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });

  // 隱私：Google Calendar iframe 已於第二批修復移除，頁面上不應再出現。
  await expect(page.locator("#googleCalendar")).toHaveCount(0);

  // 目前產品規格：一天一行，列出可預約區間；沒有足夠長的空檔時顯示「已約滿」。
  // 不假設真實 Calendar 在未來七天一定同時有空檔與滿檔，避免測試受每日行程變動影響。
  const rows = page.locator("#availabilityList .availability-row");
  await expect(rows).toHaveCount(7);

  let availableCount = 0;
  let fullyBookedCount = 0;
  for (let i = 0; i < 7; i += 1) {
    const row = rows.nth(i);
    await expect(row.locator(".availability-date")).toHaveText(/^\d{1,2}\/\d{1,2}（[日一二三四五六]）$/);
    const timeText = await row.locator(".availability-time").innerText();

    if (timeText === "已約滿") {
      fullyBookedCount += 1;
    } else {
      expect(timeText).toMatch(/^\d{2}:\d{2}-\d{2}:\d{2}(、\d{2}:\d{2}-\d{2}:\d{2})*$/);
      availableCount += 1;
    }
  }

  // 七天內至少要有有效資料列；空檔與滿檔的比例由真實行程決定。
  expect(availableCount + fullyBookedCount).toBe(7);

  // 說明與更新時間應符合目前「可預約時段」介面文案。
  await expect(page.locator("#availability")).toContainText("以下為目前可預約時段，實際仍需與小梅確認哦");
  await expect(page.locator("#availabilityUpdated")).toContainText("時段資料最後異動於");
});

test("主要表單欄位有對應標籤且頁面沒有 JavaScript 例外", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/", { waitUntil: "domcontentloaded" });

  for (const id of ["serviceType", "taskInput", "dateInput", "startTimeInput", "locationInput", "hoursInput", "fareInput", "extraInput"]) {
    await expect(page.locator(`label[for="${id}"]`)).toHaveCount(1);
  }
  // Google Calendar iframe 已移除，改確認時段列表存在且沒有殘留的 iframe。
  await expect(page.locator("#googleCalendar")).toHaveCount(0);
  await expect(page.locator("#availabilityList .availability-row")).toHaveCount(7);
  expect(pageErrors).toEqual([]);
});


test("海外裝置時區會依台灣當地時間停用已過去的預約時段", async ({ browser }) => {
  // 透過 BrowserContext 的 timezoneId 模擬荷蘭訪客，避免使用不存在的 Page API。
  const context = await browser.newContext({ timezoneId: "Europe/Amsterdam" });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const taipeiParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(taipeiParts.map((part) => [part.type, part.value]));
  const taipeiToday = `${values.year}-${values.month}-${values.day}`;
  const currentMinutes = Number(values.hour) * 60 + Number(values.minute);
  const previousSlotMinutes = Math.floor(currentMinutes / 30) * 30 - 30;

  // 台灣當日尚未經過第一個半小時時段時，沒有可用的過去時段可驗證。
  test.skip(previousSlotMinutes < 0, "台灣時間尚未到 00:30，略過當日過去時段檢查。");

  const previousHour = String(Math.floor(previousSlotMinutes / 60)).padStart(2, "0");
  const previousMinute = String(previousSlotMinutes % 60).padStart(2, "0");
  const previousSlot = `${previousHour}:${previousMinute}`;

  await page.locator("#dateInput").fill(taipeiToday);
  await expect(page.locator("#startTimeInput")).toBeEnabled();
  await expect(page.locator(`#startTimeInput option[value="${previousSlot}"]`)).toBeDisabled();
});

test("海外裝置時區仍以台灣日期顯示可預約時段", async ({ browser }) => {
  // 透過 BrowserContext 的 timezoneId 模擬荷蘭訪客，確保 Chromium 與 WebKit 都可執行。
  const context = await browser.newContext({ timezoneId: "Europe/Amsterdam" });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const taipeiParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(new Date());
  const values = Object.fromEntries(taipeiParts.map((part) => [part.type, part.value]));
  const taipeiDate = new Date(Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day)
  ));
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  const expected = `${Number(values.month)}/${Number(values.day)}（${weekdays[taipeiDate.getUTCDay()]}）`;

  // 第一列必須是台灣當地今天，不能受阿姆斯特丹日期邊界影響。
  await expect(page.locator("#availabilityList .availability-date").first()).toHaveText(expected);
});
