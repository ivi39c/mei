// Google Calendar 模組：只負責月檢視與週檢視切換。
const CALENDAR_BASE_URL = "https://calendar.google.com/calendar/embed?src=tz85595369193%40gmail.com&ctz=Asia%2FTaipei&showTitle=0&showPrint=0&showCalendars=0&showTabs=0";

export function initCalendar() {
  const calendar = document.getElementById("googleCalendar");
  const weekButton = document.getElementById("weekTab");
  const monthButton = document.getElementById("monthTab");

  if (!calendar || !weekButton || !monthButton) return;

  // 切換檢視模式時同步更新 iframe 與按鈕狀態。
  function switchCalendar(mode) {
    calendar.src = CALENDAR_BASE_URL + "&mode=" + mode;
    weekButton.classList.toggle("active", mode === "WEEK");
    monthButton.classList.toggle("active", mode === "MONTH");
  }

  weekButton.addEventListener("click", () => switchCalendar("WEEK"));
  monthButton.addEventListener("click", () => switchCalendar("MONTH"));
}
