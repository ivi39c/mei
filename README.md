# 出租小梅

出租小梅網站使用 GitHub Pages 發布，提供服務介紹、費用說明、可預約時段與預約資訊整理。

## 公開網站架構

- GitHub Pages：由目前設定的網站分支根目錄發布。
- `availability.json`：網站讀取的去識別化忙碌時段資料。
- `js/calendar.js`：顯示未來 7 天可預約時段。
- `js/booking.js`：預約表單、日期限制、時段衝突檢查與費用試算。
- `tests/site.spec.js`：Playwright 瀏覽器回歸測試。

## 預約時段同步

正式資料流：

`私人 Google Calendar` → `Google Apps Script` → `本 Repository 的 availability.json` → `GitHub Pages`

1. Apps Script 使用唯讀權限讀取指定 Google Calendar 的事件起訖時間與全天事件狀態。
2. 程式只整理忙碌日期與時間，不讀取事件標題、描述、地點或參與者。
3. 時間觸發器每 30 分鐘執行一次，實際觸發時間可能有浮動。
4. 忙碌時段有變化時，Apps Script 更新本分支的 `availability.json`；沒有變化時略過 Git commit。
5. 網站以 `availability.json` 顯示可預約時段並檢查預約衝突。

## 私有後端原始碼與部署

Apps Script 原始碼、專案 manifest 與維運文件已移至獨立的私人 GitHub Repository 管理。

- 公開 Repository 僅保留網站運作所需檔案與去識別化的 `availability.json`。
- 私人 Repository 是 Apps Script 原始碼與維運文件的版本控制來源。
- Google Apps Script 編輯器中的程式是獨立部署副本。只更新 GitHub 不會自動更新 Apps Script。
- 修改 Apps Script 後，管理者必須依私人維運文件同步程式、測試並確認觸發器執行結果。
- 本網站使用時間觸發器同步，不需要公開 Apps Script Web App endpoint。

## 預約政策

- 預約日期以 `Asia/Taipei` 台灣時區計算。
- 最早可選日期為台灣當地今天，最晚為今天起第 14 天，包含第 14 天。
- 表單同時使用日期欄位上下限與送出前程式驗證。
- 首頁只顯示未來 7 天的可預約時段。
- 可預約時間與實際費用仍須由雙方確認。

## 重要安全提醒

- Google Calendar 必須維持私人，不公開日曆或 ICS。
- `availability.json` 是公開檔案，任何人都能讀取與保存其中的日期及時間。即使沒有事件內容，長期蒐集仍可能推測生活規律。
- GitHub Token 與 Calendar ID 只存放於 Apps Script Script Properties，不可提交至 Repository、文件或對話。
- GitHub Token 應限制在必要 Repository 與 Contents 權限，並設定到期日及輪替。
- 刪除目前檔案不會自動清除 Git commit history 中的舊版本。

## 網站維護

- 網站前端修改請在目前網站工作分支進行。
- Apps Script 修改請以私人 Repository 為原始碼來源。
- 修改預約規則時，應同步更新程式、測試與文件。
- 合併或發布前，確認 Browser Regression 與 GitHub Pages Deployment 均成功。
