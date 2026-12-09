// 網站回歸測試：涵蓋響應式版面、預約試算、日期時間、計價彈窗與日曆切換。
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
  await expect(page.locator("#serviceEstimate")).toHaveText("$600");
  await expect(page.locator("#fareEstimate")).toHaveText("$100");
  await expect(page.locator("#totalLarge")).toHaveText("$700");

  await page.locator("#serviceType").selectOption("voice");
  await expect(page.locator("#fareField")).toBeHidden();
  await expect(page.locator("#locationInput").locator("..")).toBeHidden();
  await expect(page.locator("#hoursInput")).toHaveAttribute("max", "24");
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

test("日期選擇後提供 48 個半小時時段", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const time = page.locator("#startTimeInput");
  await expect(time).toBeDisabled();

  await page.locator("#dateInput").fill("2035-04-02");
  await expect(time).toBeEnabled();
  await expect(time.locator("option")).toHaveCount(49);
  await expect(time.locator('option[value="00:00"]')).toBeEnabled();
  await expect(time.locator('option[value="23:30"]')).toBeEnabled();
  await time.selectOption("14:30");
  await expect(time).toHaveValue("14:30");
});

test("複製預約訊息會保留其他需求並正確處理跨午夜", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.locator("#dateInput").fill("2035-04-02");
  await page.locator("#startTimeInput").selectOption("23:00");
  await page.locator("#hoursInput").fill("2");
  await page.locator("#taskInput").fill("陪同吃飯");
  await page.locator("#extraInput").fill("希望安排安靜的餐廳");
  await page.locator("#copyBooking").click();

  const copied = await page.evaluate(() => window.__copiedText);
  expect(copied).toContain("其他需求：希望安排安靜的餐廳");
  expect(copied).toContain("23:00～隔日 01:00");
  expect(copied).toContain("交通費：$100");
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

test("Google Calendar 可切換週檢視與月檢視", async ({ page }) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const frame = page.locator("#googleCalendar");
  await page.locator("#weekTab").click();
  await expect(frame).toHaveAttribute("src", /mode=WEEK/);
  await expect(page.locator("#weekTab")).toHaveClass(/active/);
  await page.locator("#monthTab").click();
  await expect(frame).toHaveAttribute("src", /mode=MONTH/);
  await expect(page.locator("#monthTab")).toHaveClass(/active/);
});

test("主要表單欄位有對應標籤且頁面沒有 JavaScript 例外", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/", { waitUntil: "domcontentloaded" });

  for (const id of ["serviceType", "taskInput", "dateInput", "startTimeInput", "locationInput", "hoursInput", "fareInput", "extraInput"]) {
    await expect(page.locator(`label[for="${id}"]`)).toHaveCount(1);
  }
  await expect(page.locator("#googleCalendar")).toHaveAttribute("title", /.+/);
  expect(pageErrors).toEqual([]);
});
