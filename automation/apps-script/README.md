# 出租小梅預約時段自動同步

## 1. 正式架構

資料流：

`私人 Google Calendar` → `Google Apps Script` → `GitHub availability.json` → `GitHub Pages 網站`

- Calendar：由管理者指定的私人 Google Calendar。
- 同步程式：本資料夾的 `Code.gs`。
- Apps Script 設定：本資料夾的 `appsscript.json`。
- 排程：每 30 分鐘執行一次，實際觸發時間可能有浮動。
- 輸出：Repository 根目錄的 `availability.json`。
- 寫入分支：`feat/mobile-minimal-sage`。
- GitHub Pages 目前也由此分支根目錄發布。
- 網站不需要公開 Google Calendar，也不需要公開 ICS。

**單一維護來源：** GitHub 的 `automation/apps-script/` 是原始碼與文件的版本控制來源。Google Apps Script 編輯器中的程式是獨立部署副本，GitHub commit 不會自動更新它。每次更新後都必須由管理者同步部署，並確認執行結果。

## 2. 公開資料與隱私邊界

程式設計上只讀取 Calendar 事件的開始時間、結束時間及是否為全天事件，不讀取事件標題、描述、地點或參與者。

公開的 `availability.json` 包含：
- 日期
- 忙碌時段開始與結束時間
- 時區
- 最近一次資料內容異動時間

**隱私風險：中至高。** 忙碌時段即使沒有事件名稱，仍可能被長期蒐集，進而推測固定工作時間、休息日、生活規律或外出時段。Repository 與 GitHub Pages 為公開來源，任何訪客都可以下載、保存及重新散布資料。

目前已採用最多提前 14 天預約。Apps Script 以 Asia/Taipei 當地日期計算，公開今天起至第 14 天（含當日）的忙碌時段；預約表單的最早日期為今天，最晚日期為第 14 天，送出時也會再次驗證。網站首頁仍只顯示未來 7 天。縮短公開視窗可降低生活規律暴露範圍，但無法完全消除模式推測風險。

## 3. 權限與憑證管理

### Apps Script Script Properties

只在 Apps Script「專案設定 → 指令碼屬性」設定：

| 屬性 | 用途 | 必要性 |
|---|---|---|
| `GITHUB_TOKEN` | 寫入指定 GitHub Repository 的 Token | 必要 |
| `CALENDAR_ID` | 指定要讀取的 Google Calendar | 選填，留空使用執行帳號的預設日曆 |

禁止將 Token 或 Calendar ID 寫入程式碼、HTML、JavaScript、README、Issue、Pull Request、截圖或任何 Git 檔案，也不要貼在聊天訊息中。

### GitHub Token

建議使用 Fine-grained Personal Access Token：
- Repository access 只選 `ivi39c/mei`。
- Repository permissions 只授予必要的 `Contents: Read and write`。
- 不授予 Administration、Actions、Issues、Pull requests 等不需要的權限。
- 設定合理到期日並安排輪替。
- Token 的 Repository 權限通常無法只限制單一分支。程式雖固定寫入 `feat/mobile-minimal-sage`，Token 外洩後仍可能被用來修改該 Repository 中其他可寫內容。
- 若懷疑 Token 外洩，立即在 GitHub 撤銷舊 Token，建立新 Token，再更新 Script Properties。

### Google 權限

目前 manifest 宣告：
- `calendar.readonly`：唯讀 Calendar。
- `script.external_request`：呼叫 GitHub API。
- `script.scriptapp`：建立與管理時間觸發器。
- `script.storage`：讀取 Script Properties。

本流程使用時間觸發器，不需要公開 Web App endpoint。不要為了網站同步而將 Apps Script 部署成公開 Web App，也不要將私人 Calendar 或 ICS 設為公開。

## 4. 初次設定與部署

1. 建立獨立的 Google Apps Script 專案。
2. 將本資料夾的 `Code.gs` 貼入 Apps Script 編輯器。
3. 在專案設定啟用資訊清單檔案，將 `appsscript.json` 同步至專案。
4. 確認 Apps Script 專案時區為 `Asia/Taipei`。
5. 在「專案設定 → 指令碼屬性」新增 `GITHUB_TOKEN`，並視需要新增 `CALENDAR_ID`。
6. 確認 Apps Script 執行帳號有權讀取正確的私人 Google Calendar。
7. 手動執行 `setupAutomation()` 並完成 Google 授權。
8. 到「觸發條件」確認只保留一筆 `syncAvailability` 的每 30 分鐘觸發器。
9. 到「執行項目」確認同步成功。
10. 比對 Repository 的 `availability.json` 與網站端 JSON，確認內容一致。

### 更新既有 Apps Script

每次修改 GitHub 程式碼後：
1. 檢查 GitHub commit 的完整差異。
2. 將程式同步至正確的 Apps Script 專案。
3. 儲存並執行必要測試。
4. 若 OAuth scopes 有變更，重新授權。
5. 確認觸發器仍存在且執行成功。
6. 比對 GitHub JSON 與網站讀取結果。

只更新 GitHub 檔案不會自動更新 Apps Script 編輯器內的程式。

## 5. 維運操作

| 函式 | 用途 | 注意事項 |
|---|---|---|
| `syncAvailability()` | 立即同步一次 | 可手動執行，也由時間觸發器執行 |
| `setupAutomation()` | 重建排程並立即同步 | 會刪除本專案中所有 handler 為 `syncAvailability` 的觸發器，再建立一筆 30 分鐘觸發器 |

若只想立即更新資料，執行 `syncAvailability()` 即可。不要為了單次同步反覆執行 `setupAutomation()`。

同步沒有變化時，程式會略過 Git commit。JSON 的 `updatedAt` 因此代表資料內容最近一次異動時間，不代表最近一次成功檢查時間。最近成功執行時間另記錄在 Script Properties 的 `LAST_SUCCESS_AT`。

## 6. 安全性評估

| 項目 | 目前設計 | 風險判斷 | 維護要求 |
|---|---|---|---|
| Calendar 可見性 | 私人日曆、唯讀 scope | 低至中 | 維持私人，定期檢查授權帳號 |
| 事件內容 | 不讀取標題、描述、地點、參與者 | 低 | 維持資料最小化 |
| 公開忙碌時間 | 公開今天起至第 14 天（含當日）的日期與時間 | 中 | 維持 14 天上限，定期檢查公開資料 |
| GitHub Token | 存放於 Script Properties | 中 | 限定 Repository、Contents 權限、設定到期日及輪替 |
| Token 分支範圍 | Token 為 Repository 層級授權，程式固定寫入指定分支 | 中 | 不可假設 Token 只能修改單一分支 |
| 自動觸發器 | 每 30 分鐘執行 | 低 | 定期檢查觸發器數量及失敗紀錄 |
| 重複執行 | 使用 ScriptLock | 低 | 保留鎖定機制 |
| GitHub 更新 | 先取得檔案 SHA，再提交更新 | 中低 | 保留 SHA 檢查及錯誤處理 |
| 公開 Repository | 原始碼及 JSON 可被任何人讀取 | 中 | 只提交非機密資料；提交前檢查憑證及個資 |
| Git 歷史 | JSON 更新會保留在 commit history | 中 | 刪除目前檔案不代表舊資料已從歷史紀錄消失 |

### 安全性結論

目前的安全基礎方向良好：Calendar 維持私人、使用唯讀權限、只輸出忙碌區間、Token 不進版控，且同步使用鎖定與 SHA 檢查。

目前最需要管理的兩項風險：
1. **公開行程模式：** 忙碌時間本身仍可透露生活規律，建議評估公開資料視窗與粒度。
2. **GitHub 寫入憑證：** Token 外洩可能影響整個授權 Repository，必須保護 Script Properties、限制 Token 權限並定期輪替。

此外，公開 JSON 的舊版本會留在 Git commit history。若曾經意外提交敏感資料，單純更新或刪除目前檔案不足以完成清除，必須另行評估 Git 歷史清理與憑證撤銷。

## 7. 故障排除

- `缺少 GITHUB_TOKEN`：確認 Script Properties 名稱完全一致，值沒有多餘空白。
- Calendar 找不到：確認 `CALENDAR_ID` 正確，或移除該屬性以使用執行帳號的預設日曆。
- GitHub HTTP 401：Token 無效、到期或已撤銷。
- GitHub HTTP 403：檢查 Token 的 Repository access、Contents 權限與帳號授權。
- GitHub HTTP 404：確認 Repository、分支名稱與 `availability.json` 路徑。
- JSON 沒更新：先看 Apps Script 執行紀錄；若 busy 沒變化，略過 commit 是預期行為。
- 網站資料延遲：檢查分支上的 JSON、GitHub Pages 發布來源與瀏覽器快取。

## 8. 已驗收項目與待確認事項

### 已由管理者實際回報完成
- Calendar 讀取成功。
- 同步成功並更新 29 筆忙碌時段。
- 忙碌資料無變化時跳過 Git commit。
- 曾以每 5 分鐘排程確認時間觸發器可執行，之後改回每 30 分鐘。
- 網站端可讀取 `availability.json`。
- 正式排程已設定為每 30 分鐘。

### 已確認：程式與前端時段規則

已比對 Apps Script 編輯器內的正式程式與 GitHub 原始碼，並將 GitHub 的 `automation/apps-script/Code.gs` 更新至相同規則。

目前規則如下：
- 一般 Calendar 行程：只輸出 08:00 至 23:00 範圍內的忙碌時間。
- 全天 Calendar 行程：封鎖當日 09:00 至 23:00。
- 跨日行程：依台灣時區的每日邊界拆分。
- 同日重疊或相連的忙碌區間：合併後輸出。
- 前端對 08:00–17:00 工作時段保留特殊處理，17:00 後不額外增加 30 分鐘緩衝；其他一般委託仍依前端規則保留交通緩衝。

設定上，`SERVICE_START_HOUR: 9` 用於全天事件，`NORMAL_START_HOUR: 8` 用於一般事件。兩者用途不同，請勿合併成單一起始時間。

GitHub 原始碼已更新，但 Apps Script 編輯器仍是獨立部署副本。未來若修改程式，請依本文件的更新流程同步兩邊，並以測試 Calendar 事件驗證邊界行為。

### 14 天預約政策

- 最早可選日期：台灣當地今天。
- 最晚可選日期：台灣當地今天起第 14 天，當日可預約。
- Apps Script 視窗結束點使用第 15 天台灣當地午夜（排他），確保第 14 天整天的忙碌時段都會被同步。
- 表單同時使用 `min`、`max` 原生日期限制及送出前程式驗證，避免直接修改欄位值繞過限制。
- GitHub 原始碼更新後，仍須將 `Code.gs` 同步到 Apps Script 編輯器並執行一次 `syncAvailability()`，才能讓公開 JSON 立即縮短；否則舊版排程仍可能再次寫回 30 天資料。

### 建議回歸測試
- 新增、修改、刪除事件。
- 跨日事件、全天事件。
- 同日重疊與相連事件。
- 服務時段開始與結束邊界。
- 同步失敗時舊 JSON 是否保持不變。
- 網站資料與 GitHub JSON 是否一致。

## 9. 已停用的舊方案

早期曾使用公開 Google Calendar ICS 搭配 Python 腳本同步。現行流程已改為私人 Calendar + Apps Script。舊方案不應重新啟用，也不應為網站同步而將私人 Calendar 設為公開。
