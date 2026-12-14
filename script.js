// 網站入口：依功能初始化各模組，避免所有互動邏輯集中在單一檔案。
import { initPricingDialog } from "./js/pricing-dialog.js";
import { initCalendar } from "./js/calendar.js";
import { initBooking } from "./js/booking.js";

document.addEventListener("DOMContentLoaded", () => {
  initPricingDialog();
  initCalendar();
  initBooking();
});
