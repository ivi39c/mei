# Google Calendar 預約時段自動同步

這個 Apps Script 專案每 30 分鐘讀取指定 Google Calendar，將未來 30 天的忙碌時段同步到 GitHub 分支的 `availability.json`。

## 架構

Google Calendar（私人日曆）
→ Google Apps Script（每 30 分鐘）
→ GitHub Contents API（只在時段有變動時更新）
→ `availability.json`
→ GitHub Pages 七天文字可預約時段列表

公開 JSON 只包含日期、開始時間、結束時間與更新時間，不會輸出行程標題、地點、描述或參與者。

## 一次性設定

### 1. 建立 Apps Script 專案

1. 使用有權讀取目標 Google Calendar 的 Google 帳號開啟 https://script.google.com/
2. 建立新專案，將專案時區設為 `Asia/Taipei`。
3. 將本資料夾的 `Code.gs` 完整貼入編輯器並儲存。

### 2. 設定 Script Properties

Apps Script 左側「專案設定」→「指令碼屬性」，新增：

| 屬性 | 值 |
|---|---|
| `GOOGLE_CALENDAR_ID` | 要同步的 Google Calendar ID |
| `GITHUB_TOKEN` | Fine-grained Personal Access Token |
| `GITHUB_REPO` | `ivi39c/mei` |
| `GITHUB_BRANCH` | `feat/mobile-minimal-sage` |
| `AVAILABILITY_PATH` | `availability.json` |

GitHub Token 建議設定為 Fine-grained token，只授權 `ivi39c/mei` 這個 Repository，Repository permissions 僅需 `Contents: Read and write`。不要將 Token 寫進程式碼、GitHub 檔案或對話訊息。

### 3. 授權並測試

1. 在 Apps Script 函式選單選擇 `syncAvailabilityToGitHub`。
2. 按「執行」，依畫面授權 Google Calendar 與外部連線權限。
3. 到 GitHub 的 `feat/mobile-minimal-sage/availability.json` 確認忙碌時段已更新。
4. 檢查 Apps Script「執行項目」是否成功，並確認 JSON 沒有活動名稱或地點。

### 4. 安裝排程

手動執行一次 `installAvailabilityTrigger` 並完成授權。之後 Apps Script 會每 30 分鐘自動執行。

重複執行安裝函式不會建立重複排程。

## 重要行為與限制

- 以 Google Calendar 為唯一忙碌時段來源。
- 只讀取未來 30 天。
- 全天事件會封鎖當天 09:00 至 23:00，避免顯示錯誤空檔。
- 跨午夜事件會依日期拆分。
- 同一天重疊或相連的忙碌時段會合併。
- 只有忙碌時段資料真的改變時才寫入 GitHub，避免每 30 分鐘產生一筆 commit。
- 同步失敗會在 Apps Script 執行紀錄留下錯誤，不會以空資料覆蓋既有 JSON。
- 網站仍需由使用者與小梅確認預約，公開可預約時段不等於預約成立。
- GitHub Pages 可能有短暫快取延遲，30 分鐘是同步檢查頻率，不代表每次變更都會在 30 分鐘內完全反映於所有訪客裝置。

## 安全檢查

- Google Calendar 不需要設為公開。
- 不要使用公開 ICS 作為此流程的正式資料來源。
- 不要把 GitHub Token 貼進聊天、提交到 Repository 或放在前端 JavaScript。
- 建議使用專用的 Fine-grained Token，並定期檢查或輪替。
