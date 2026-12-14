# 出租小梅

網站以 GitHub Pages 部署，預約可用時段由 `availability.json` 提供。

## 預約時段自動同步

Google Calendar 私人行事曆透過 Google Apps Script 每 30 分鐘檢查一次。只有忙碌時段有變動時，才會更新本分支的 `availability.json`。

設定與部署說明：[`backend/google-apps-script/README.md`](backend/google-apps-script/README.md)

注意：自動同步需先由管理者完成 Apps Script 授權、Script Properties 設定及觸發器安裝。程式碼提交到 Repository 不代表排程已啟用。
