/**
 * 出租小梅預約時段同步服務
 *
 * 功能：
 * 1. 每 30 分鐘讀取指定 Google Calendar。
 * 2. 只擷取未來 30 天的忙碌時間，不讀取或輸出事件標題、地點、描述。
 * 3. 將忙碌時段寫入 GitHub availability.json，供 GitHub Pages 使用。
 * 4. 只有忙碌時段真的改變時才建立 Git commit，避免固定排程製造大量提交。
 *
 * 初次設定請依同資料夾 README.md 操作。
 * Apps Script 專案時區必須設為 Asia/Taipei。
 */

const CONFIG = Object.freeze({
  TIMEZONE: "Asia/Taipei",
  SYNC_DAYS: 30,
  BUSINESS_START_MINUTES: 9 * 60,
  BUSINESS_END_MINUTES: 23 * 60,
  TRIGGER_MINUTES: 30,
  DEFAULT_REPO: "ivi39c/mei",
  DEFAULT_BRANCH: "feat/mobile-minimal-sage",
  DEFAULT_PATH: "availability.json"
});

/**
 * 一次性安裝 30 分鐘排程。
 * 重複執行會先移除本專案既有的同名觸發器，避免重複同步。
 */
function installAvailabilityTrigger() {
  const handler = "syncAvailabilityToGitHub";
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === handler) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger(handler)
    .timeBased()
    .everyMinutes(CONFIG.TRIGGER_MINUTES)
    .create();

  Logger.log("已安裝每 30 分鐘執行一次的預約時段同步排程。");
}

/**
 * 手動執行或由時間觸發器呼叫的同步入口。
 */
function syncAvailabilityToGitHub() {
  // 避免排程執行時間重疊時，同時改寫同一份 GitHub 檔案。
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    Logger.log("上一輪同步尚未結束，本輪略過，等待下一次排程。");
    return;
  }

  try {
    const properties = PropertiesService.getScriptProperties();
    const calendarId = requireProperty_(properties, "GOOGLE_CALENDAR_ID");
    const githubToken = requireProperty_(properties, "GITHUB_TOKEN");
    const repo = properties.getProperty("GITHUB_REPO") || CONFIG.DEFAULT_REPO;
    const branch = properties.getProperty("GITHUB_BRANCH") || CONFIG.DEFAULT_BRANCH;
    const path = properties.getProperty("AVAILABILITY_PATH") || CONFIG.DEFAULT_PATH;

    const calendar = CalendarApp.getCalendarById(calendarId);
    if (!calendar) {
      throw new Error("找不到指定 Google Calendar，請檢查 GOOGLE_CALENDAR_ID 與授權帳號。");
    }

    const now = new Date();
    const windowEnd = new Date(now.getTime() + CONFIG.SYNC_DAYS * 24 * 60 * 60 * 1000);
    const busy = collectBusyIntervals_(calendar, now, windowEnd);
    const payload = {
      updated: Utilities.formatDate(now, CONFIG.TIMEZONE, "yyyy-MM-dd"),
      updatedAt: Utilities.formatDate(now, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      timezone: CONFIG.TIMEZONE,
      busy: busy,
      note: "僅包含忙碌日期與起迄時間，不包含行程內容。由 Google Apps Script 每 30 分鐘檢查，時段異動時更新。"
    };

    const result = upsertGitHubFile_(repo, branch, path, githubToken, payload);
    Logger.log(result.changed
      ? "已更新 GitHub availability.json，共 " + busy.length + " 筆忙碌時段。Commit: " + result.commitSha
      : "同步完成，忙碌時段沒有變動，略過 GitHub commit。");
  } finally {
    lock.releaseLock();
  }
}

/**
 * 讀取未來 30 天事件，轉成不含任何活動內容的忙碌區間。
 * 全天事件會封鎖當天 09:00 至 23:00，避免被錯誤顯示為可預約。
 */
function collectBusyIntervals_(calendar, windowStart, windowEnd) {
  const events = calendar.getEvents(windowStart, windowEnd);
  const byDate = {};

  events.forEach(function(event) {
    if (event.isAllDayEvent()) {
      const allDayStart = event.getAllDayStartDate();
      const allDayEnd = event.getAllDayEndDate(); // Google Calendar 全天事件的結束日為不包含當日
      for (let day = new Date(allDayStart); day < allDayEnd; day.setDate(day.getDate() + 1)) {
        addBusyInterval_(byDate, formatDate_(day), CONFIG.BUSINESS_START_MINUTES, CONFIG.BUSINESS_END_MINUTES);
      }
      return;
    }

    const eventStart = event.getStartTime();
    const eventEnd = event.getEndTime();
    if (eventEnd <= windowStart || eventStart >= windowEnd) return;

    const clippedStart = eventStart < windowStart ? windowStart : eventStart;
    const clippedEnd = eventEnd > windowEnd ? windowEnd : eventEnd;
    let cursor = new Date(clippedStart);

    while (cursor < clippedEnd) {
      const dayStart = new Date(cursor);
      dayStart.setHours(0, 0, 0, 0);
      const nextDay = new Date(dayStart);
      nextDay.setDate(nextDay.getDate() + 1);
      const segmentEnd = clippedEnd < nextDay ? clippedEnd : nextDay;
      const startMinutes = cursor.getHours() * 60 + cursor.getMinutes();
      const endMinutes = segmentEnd.getTime() === nextDay.getTime()
        ? 24 * 60
        : segmentEnd.getHours() * 60 + segmentEnd.getMinutes();

      addBusyInterval_(byDate, formatDate_(cursor), startMinutes, endMinutes);
      cursor = segmentEnd;
    }
  });

  const output = [];
  Object.keys(byDate).sort().forEach(function(dateKey) {
    mergeIntervals_(byDate[dateKey]).forEach(function(interval) {
      output.push({
        date: dateKey,
        start: formatMinutes_(interval.start),
        end: interval.end === 1440 ? "24:00" : formatMinutes_(interval.end)
      });
    });
  });
  return output;
}

/** 將一段忙碌時間加入日期索引。 */
function addBusyInterval_(byDate, dateKey, start, end) {
  if (!byDate[dateKey]) byDate[dateKey] = [];
  const clippedStart = Math.max(0, Math.min(1440, start));
  const clippedEnd = Math.max(0, Math.min(1440, end));
  if (clippedEnd > clippedStart) {
    byDate[dateKey].push({ start: clippedStart, end: clippedEnd });
  }
}

/** 合併同一天重疊或相連的忙碌時段。 */
function mergeIntervals_(intervals) {
  const sorted = intervals.slice().sort(function(a, b) { return a.start - b.start; });
  const merged = [];
  sorted.forEach(function(item) {
    const last = merged[merged.length - 1];
    if (!last || item.start > last.end) {
      merged.push({ start: item.start, end: item.end });
    } else {
      last.end = Math.max(last.end, item.end);
    }
  });
  return merged;
}

/** 將日期轉成台灣時區 YYYY-MM-DD。 */
function formatDate_(date) {
  return Utilities.formatDate(date, CONFIG.TIMEZONE, "yyyy-MM-dd");
}

/** 將分鐘數轉成 HH:mm。 */
function formatMinutes_(minutes) {
  return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" +
    String(minutes % 60).padStart(2, "0");
}

/** 取得必要 Script Property，缺少時明確報錯。 */
function requireProperty_(properties, key) {
  const value = properties.getProperty(key);
  if (!value) throw new Error("缺少 Script Property：" + key);
  return value;
}

/**
 * 以 GitHub Contents API 建立或更新 availability.json。
 * 若 busy 時段未變更，略過 commit，避免每 30 分鐘產生一筆提交。
 */
function upsertGitHubFile_(repo, branch, path, token, payload) {
  const apiUrl = "https://api.github.com/repos/" + repo + "/contents/" + path;
  const headers = {
    Authorization: "Bearer " + token,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  };

  const getResponse = UrlFetchApp.fetch(apiUrl + "?ref=" + encodeURIComponent(branch), {
    method: "get",
    headers: headers,
    muteHttpExceptions: true
  });

  let existingSha = null;
  if (getResponse.getResponseCode() === 200) {
    const existingFile = JSON.parse(getResponse.getContentText());
    existingSha = existingFile.sha;
    const existingContent = Utilities.newBlob(
      Utilities.base64Decode(existingFile.content.replace(/\s/g, ""))
    ).getDataAsString("UTF-8");
    try {
      const existingData = JSON.parse(existingContent);
      if (JSON.stringify(existingData.busy || []) === JSON.stringify(payload.busy || [])) {
        return { changed: false, commitSha: null };
      }
    } catch (error) {
      Logger.log("現有 availability.json 無法解析，將以新資料覆寫。");
    }
  } else if (getResponse.getResponseCode() !== 404) {
    throw new Error("讀取 GitHub availability.json 失敗：" +
      getResponse.getResponseCode() + " " + getResponse.getContentText());
  }

  const content = JSON.stringify(payload, null, 2) + "\n";
  const encoded = Utilities.base64Encode(Utilities.newBlob(content, "application/json").getBytes());
  const body = {
    message: "chore: sync Google Calendar availability",
    content: encoded,
    branch: branch
  };
  if (existingSha) body.sha = existingSha;

  const putResponse = UrlFetchApp.fetch(apiUrl, {
    method: "put",
    headers: headers,
    contentType: "application/json",
    payload: JSON.stringify(body),
    muteHttpExceptions: true
  });

  if (putResponse.getResponseCode() < 200 || putResponse.getResponseCode() >= 300) {
    throw new Error("寫入 GitHub availability.json 失敗：" +
      putResponse.getResponseCode() + " " + putResponse.getContentText());
  }

  const responseData = JSON.parse(putResponse.getContentText());
  return {
    changed: true,
    commitSha: responseData.commit && responseData.commit.sha
  };
}
