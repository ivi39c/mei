# 出租小梅預約時段自動同步

## 架構決策

- 唯一資料來源：Google Calendar。
- Muse：透過已授權的 Google Calendar 操作預約行程。
- 同步後端：Google Apps Script，每 30 分鐘執行一次。
- 公開資料：只寫入 `availability.json` 的日期、開始時間與結束時間。
- 目標分支：`feat/mobile-minimal-sage`。
- 正式 `main` 不會被此同步程式修改，也不會觸發網站部署。

## 隱私與安全

1. 程式只讀取 Calendar 事件起訖時間，不讀取標題、描述、地點或參與者。
2. 全天事件會封鎖當日 09:00–23:00。
3. 只同步未來 30 天。
4. GitHub Token 存在 Apps Script 的 Script Properties，不可寫入程式碼、GitHub 或對話。
5. 忙碌時段沒有變化時不建立 Git commit。
6. 同步失敗時不覆寫最後一次成功的 JSON。
7. Token 建議使用 Fine-grained Personal Access Token，只授予 `ivi39c/mei` 的 Contents: Read and write。請注意 GitHub Token 的 repository 權限本身未必能限制單一分支；程式會固定寫入改版分支，仍應妥善保管 Token。

## 初次設定

1. 建立一個獨立的 Google Apps Script 專案。
2. 將本資料夾的 `Code.gs` 貼入 Apps Script 編輯器。
3. 將 `appsscript.json` 的內容貼入專案資訊清單，確認專案時區為 `Asia/Taipei`。
4. 在「專案設定 → 指令碼屬性」新增：
   - `GITHUB_TOKEN`：具備此 Repository Contents 讀寫權限的 Fine-grained Token。
   - `CALENDAR_ID`：選填；留空時使用執行帳號的預設 Google Calendar。
5. 確認 Apps Script 執行帳號對應的 Google Calendar，就是 Muse 更新預約的那個日曆。
6. 手動執行 `setupAutomation()`，完成 Google Calendar、外部連線及觸發器授權。
7. 檢查 Apps Script「執行項目」是否成功，並確認 GitHub 改版分支的 `availability.json` 更新正確。
8. 在 Apps Script「觸發條件」確認 `syncAvailability` 每 30 分鐘執行。

## 手動測試

- 執行 `syncAvailability()`：立即同步一次。
- 執行 `setupAutomation()`：重建唯一的 30 分鐘觸發器並立即同步。
- 不要在正式環境以外的分支設定此程式。

## 已知限制與驗收

- Apps Script 的每 30 分鐘觸發器是近似排程，實際執行時間可能有少量延遲。
- GitHub Pages 只有在這個改版分支日後合併並部署後，才會向訪客提供自動更新後的資料；目前本實作只更新 Draft PR 分支。
- 本程式假設 Muse 更新的是執行帳號可讀取的 Google Calendar。
- 請用測試事件驗證新增、修改、刪除、跨日、全天事件、重疊事件及 30 天視窗邊界。
- 若網站前端顯示「資料更新於」的文字，應確認它代表 JSON 更新日期，不可誤稱為最近一次排程成功時間。

## 舊同步程式

`scripts/sync-availability.py` 是早期公開 ICS 方案，這個 Apps Script 方案不依賴公開 ICS。請勿同時啟用兩套寫入流程。
