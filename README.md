# 出租小梅

網站以 GitHub Pages 部署，預約可用時段由公開的 `availability.json` 提供。

## 預約時段同步

正式同步流程由私人 Google Calendar 與 Google Apps Script 負責：

1. Apps Script 以唯讀權限讀取指定 Google Calendar 的事件起訖時間。
2. 程式只整理忙碌日期與時間，不讀取事件標題、描述、地點或參與者。
3. 每 30 分鐘檢查一次；忙碌時段沒有變化時不建立 Git commit。
4. 有變化時，Apps Script 更新本分支的 `availability.json`。
5. GitHub Pages 從目前設定的發布分支提供網站與 JSON。

設定、部署、安全政策與故障排除請見：
[`automation/apps-script/README.md`](automation/apps-script/README.md)。

## 重要安全提醒

- `availability.json` 是公開檔案，任何人都能讀取並保存其中的日期與時間。
- GitHub Token 只存放於 Apps Script 的 Script Properties，不可提交到 Repository、文件或對話。
- Google Calendar 維持私人，不需要為網站同步而公開日曆或 ICS。
- 修改 Apps Script 原始碼後，必須由管理者將新版本部署到實際使用的 Apps Script 專案；GitHub 提交本身不會更新已部署程式。
- Apps Script 觸發器的執行時間可能有浮動，網站快取也可能造成短暫延遲。

## 專案結構

- `automation/apps-script/Code.gs`：Calendar 到 GitHub 的同步程式。
- `automation/apps-script/appsscript.json`：Apps Script 專案資訊清單與 OAuth scopes。
- `automation/apps-script/README.md`：部署、維運、安全與故障排除文件。
- `availability.json`：網站讀取的公開忙碌時段資料。
- `js/calendar.js`：前端可預約時段計算與顯示。
- `.github/workflows/browser-regression.yml`：網站瀏覽器回歸測試。

目前網站發布分支與 Apps Script 寫入分支均為 `feat/mobile-minimal-sage`。如日後調整 GitHub Pages 發布來源，必須同步檢查 Apps Script 的 `GITHUB_BRANCH` 設定。
