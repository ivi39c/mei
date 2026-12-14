/**
 * 出租小梅：Google Calendar → GitHub availability.json 自動同步
 *
 * 安全設計：
 * 1. 只讀取行事曆事件的起訖時間，不讀取標題、描述、地點或參與者。
 * 2. 全天事件會封鎖當日 09:00–23:00。
 * 3. 只輸出未來 30 天的忙碌時段，時區固定 Asia/Taipei。
 * 4. GitHub Token 僅存放在 Apps Script Script Properties，不寫入程式碼。
 * 5. 忙碌資料沒有變化時不建立 Git commit。
 * 6. 同步失敗時不覆寫 GitHub 上最後一次成功的 availability.json。
 *
 * 初次設定：
 * Script Properties 必須設定 GITHUB_TOKEN。
 * 可選設定 CALENDAR_ID；未設定時使用執行帳號的預設 Google Calendar。
 * 執行 setupAutomation() 一次，授權並建立每 30 分鐘觸發器。
 */

const CONFIG = Object.freeze({
  TIMEZONE: 'Asia/Taipei',
  WINDOW_DAYS: 30,
  SERVICE_START_HOUR: 9,
  SERVICE_END_HOUR: 23,
  GITHUB_OWNER: 'ivi39c',
  GITHUB_REPO: 'mei',
  GITHUB_BRANCH: 'feat/mobile-minimal-sage',
  GITHUB_PATH: 'availability.json',
  GITHUB_API: 'https://api.github.com'
});

/**
 * 初次設定入口。手動執行一次即可建立唯一的 30 分鐘排程。
 */
function setupAutomation() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty('GITHUB_TOKEN')) {
    throw new Error('請先在 Script Properties 設定 GITHUB_TOKEN。');
  }

  // 確認行事曆可讀，並在首次執行時觸發 Google 授權流程。
  getTargetCalendar_();

  // 避免重複建立同一個排程。
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'syncAvailability') {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  ScriptApp.newTrigger('syncAvailability')
    .timeBased()
    .everyMinutes(30)
    .create();

  // 安裝排程後立即執行一次，讓網站先取得第一份同步資料。
  syncAvailability();
}

/**
 * 排程主程式：讀取 Calendar、產生去識別化 JSON，更新指定 PR 分支。
 */
function syncAvailability() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    console.log('已有同步程序執行中，本次略過。');
    return;
  }

  try {
    const now = new Date();
    const windowStart = new Date(now.getTime());
    const windowEnd = new Date(now.getTime() + CONFIG.WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const calendar = getTargetCalendar_();
    const events = calendar.getEvents(windowStart, windowEnd);
    const busy = buildBusyIntervals_(events, windowStart, windowEnd);

    const payload = {
      updated: Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd'),
      updatedAt: now.toISOString(),
      timezone: CONFIG.TIMEZONE,
      busy: busy,
      note: '由 Google Apps Script 每 30 分鐘同步 Google Calendar 忙碌時段產生。只公開日期與時間，不包含行程內容。'
    };

    // 只有 busy 清單改變才寫入 GitHub，避免每半小時產生一筆無意義 commit。
    const existing = getGitHubFile_();
    const previous = JSON.parse(existing.content);
    if (JSON.stringify(normalizeBusy_(previous.busy || [])) === JSON.stringify(busy)) {
      console.log('同步完成：忙碌時段沒有變化，不建立 Git commit。');
      PropertiesService.getScriptProperties().setProperty(
        'LAST_SUCCESS_AT',
        Utilities.formatDate(now, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX")
      );
      return;
    }

    payload.busy = busy;
    putGitHubFile_(JSON.stringify(payload, null, 2) + '
', existing.sha);

    PropertiesService.getScriptProperties().setProperty(
      'LAST_SUCCESS_AT',
      Utilities.formatDate(now, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX")
    );
    console.log('同步成功：更新 ' + busy.length + ' 筆忙碌時段。');
  } catch (error) {
    // 不吞掉錯誤，讓 Apps Script 執行紀錄可清楚顯示失敗。
    console.error('同步失敗，GitHub 上的最後成功資料保持不變：' + error.message);
    throw error;
  } finally {
    lock.releaseLock();
  }
}

/**
 * 取得指定行事曆。預設使用執行帳號的主要日曆。
 */
function getTargetCalendar_() {
  const calendarId = PropertiesService.getScriptProperties().getProperty('CALENDAR_ID');
  const calendar = calendarId
    ? CalendarApp.getCalendarById(calendarId)
    : CalendarApp.getDefaultCalendar();

  if (!calendar) {
    throw new Error('找不到指定的 Google Calendar，請檢查 CALENDAR_ID。');
  }
  return calendar;
}

/**
 * 將 Calendar 事件轉成按日期拆分的忙碌區間。
 * 不讀取任何事件文字欄位，全天事件封鎖整個服務時段。
 */
function buildBusyIntervals_(events, windowStart, windowEnd) {
  const result = [];

  events.forEach(function(event) {
    const eventStart = event.getStartTime();
    const eventEnd = event.getEndTime();
    const firstDay = new Date(eventStart.getFullYear(), eventStart.getMonth(), eventStart.getDate());
    // Google Calendar 全天事件的結束時間是隔日 00:00（不包含該時刻），因此要回退 1 毫秒，避免多封鎖一天。
    const effectiveEnd = event.isAllDayEvent() ? new Date(eventEnd.getTime() - 1) : eventEnd;
    const lastDay = new Date(effectiveEnd.getFullYear(), effectiveEnd.getMonth(), effectiveEnd.getDate());

    for (let day = new Date(firstDay); day <= lastDay; day.setDate(day.getDate() + 1)) {
      const dateKey = Utilities.formatDate(day, CONFIG.TIMEZONE, 'yyyy-MM-dd');
      const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0);
      const nextDay = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);

      let start;
      let end;
      if (event.isAllDayEvent()) {
        // 全天行程封鎖服務時段，避免被誤判為可預約。
        start = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), CONFIG.SERVICE_START_HOUR, 0, 0);
        end = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), CONFIG.SERVICE_END_HOUR, 0, 0);
      } else {
        start = new Date(Math.max(eventStart.getTime(), dayStart.getTime()));
        end = new Date(Math.min(eventEnd.getTime(), nextDay.getTime()));
      }

      // 裁切至同步視窗，並忽略服務時段以外的時間。
      start = new Date(Math.max(start.getTime(), windowStart.getTime()));
      end = new Date(Math.min(end.getTime(), windowEnd.getTime()));
      const serviceStart = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), CONFIG.SERVICE_START_HOUR, 0, 0);
      const serviceEnd = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate(), CONFIG.SERVICE_END_HOUR, 0, 0);
      start = new Date(Math.max(start.getTime(), serviceStart.getTime()));
      end = new Date(Math.min(end.getTime(), serviceEnd.getTime()));

      if (end > start) {
        result.push({
          date: dateKey,
          start: Utilities.formatDate(start, CONFIG.TIMEZONE, 'HH:mm'),
          end: Utilities.formatDate(end, CONFIG.TIMEZONE, 'HH:mm')
        });
      }
    }
  });

  return mergeBusyIntervals_(result);
}

/**
 * 合併同日重疊或相連的忙碌區間，並固定排序。
 */
function mergeBusyIntervals_(items) {
  const sorted = items.slice().sort(function(a, b) {
    return (a.date + a.start).localeCompare(b.date + b.start);
  });
  const merged = [];

  sorted.forEach(function(item) {
    const last = merged[merged.length - 1];
    if (last && last.date === item.date && item.start <= last.end) {
      if (item.end > last.end) last.end = item.end;
    } else {
      merged.push({ date: item.date, start: item.start, end: item.end });
    }
  });
  return merged;
}

/**
 * 正規化既有資料，只比較日期與起訖時間。
 */
function normalizeBusy_(items) {
  return items.map(function(item) {
    return { date: item.date, start: item.start, end: item.end };
  }).sort(function(a, b) {
    return (a.date + a.start + a.end).localeCompare(b.date + b.start + b.end);
  });
}

/**
 * 從 GitHub 取得目標分支上的 availability.json 與 blob SHA。
 */
function getGitHubFile_() {
  const url = CONFIG.GITHUB_API + '/repos/' + CONFIG.GITHUB_OWNER + '/' +
    CONFIG.GITHUB_REPO + '/contents/' + encodeURIComponent(CONFIG.GITHUB_PATH) +
    '?ref=' + encodeURIComponent(CONFIG.GITHUB_BRANCH);
  const response = githubRequest_(url, 'get');
  if (response.getResponseCode() !== 200) {
    throw new Error('讀取 GitHub availability.json 失敗，HTTP ' + response.getResponseCode());
  }

  const file = JSON.parse(response.getContentText());
  const decoded = Utilities.newBlob(
    Utilities.base64Decode(file.content.replace(/
/g, ''))
  ).getDataAsString('UTF-8');

  return { sha: file.sha, content: decoded };
}

/**
 * 更新指定分支上的 availability.json。
 */
function putGitHubFile_(content, sha) {
  const url = CONFIG.GITHUB_API + '/repos/' + CONFIG.GITHUB_OWNER + '/' +
    CONFIG.GITHUB_REPO + '/contents/' + encodeURIComponent(CONFIG.GITHUB_PATH);
  const encoded = Utilities.base64Encode(Utilities.newBlob(content, 'application/json').getBytes());
  const body = {
    message: 'chore: sync Google Calendar availability',
    content: encoded,
    sha: sha,
    branch: CONFIG.GITHUB_BRANCH
  };
  const response = githubRequest_(url, 'put', body);
  const status = response.getResponseCode();
  if (status < 200 || status >= 300) {
    throw new Error('更新 GitHub availability.json 失敗，HTTP ' + status + '：' + response.getContentText());
  }
}

/**
 * 統一處理 GitHub API 請求。Token 僅從 Script Properties 讀取。
 */
function githubRequest_(url, method, body) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('缺少 GITHUB_TOKEN Script Property。');

  const options = {
    method: method,
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    muteHttpExceptions: true
  };
  if (body) options.payload = JSON.stringify(body);
  return UrlFetchApp.fetch(url, options);
}
