# 出租小梅預約時段自動同步

## 1. 系統架構

正式資料流：

`私人 Google Calendar` → `Google Apps Script` → `GitHub availability.json` → `GitHub Pages 網站`

- 唯一行事曆來源：管理者指定的 Google Calendar。
- 同步程式：本資料夾的 `Code.gs`。
- 排程：每 30 分鐘執行一次，Apps Script 實際觸發時間可能有浮動。
- 輸出：Repository 根目錄的 `availability.json`。
- 寫入分支：`feat/mobile-minimal-sage`。
- 網站發布來源目前也設定為此分支的根目錄。若 GitHub Pages 發布來源日後改變，請同步更新程式中的 `GITHUB_BRANCH`。
- 正式網站不需要公開 Google Calendar，也不需要公開 ICS。

## 2. 同步資料與隱私邊界

程式只讀取 Calendar 事件的開始時間、結束時間及是否為全天事件。它不讀取事件標題、描述、地點或參與者。

公開 JSON 目前包含：
- 日期
- 忙碌時段開始時間
- 忙碌時段結束時間
- 時區
- 資料內容更新日期與時間

**重要：忙碌時段仍屬於行程模式資料。** 即使沒有事件名稱，外部仍可能長期蒐集資料，推測固定工作時間、休息日、生活規律或外出時段。公開 Repository 與 GitHub Pages 都無法限制訪客下載或保存 JSON。

目前同步視窗為未來 30 天。網站前端目前顯示未來 7 天，這不代表公開 JSON 也只有 7 天。若要降低資料暴露，建議後續將後端輸出視窗縮短至 7 至 14 天，並評估改為只公開可預約時段或使用具存取控制的後端。任何替代格式仍須評估是否能反推出生活規律。

## 3. 權限與憑證管理

### Apps Script Script Properties

只在 Apps Script「專案設定 → 指令碼屬性」設定：

| 屬性 | 用途 | 必要性 |
|---|---|---|
| `GITHUB_TOKEN` | 寫入指定 GitHub Repository 的 Token | 必要 |
| `CALENDAR_ID` | 指定要讀取的 Google Calendar | 選填，留空使用執行帳號的預設日曆 |

禁止將 Token 放在：
- `Code.gs`、HTML、JavaScript 或任何 Git 檔案
- GitHub Actions Variables 或一般可讀取的設定檔
- README、Issue、Pull Request、截圖或聊天訊息

### GitHub Token 建議

使用 Fine-grained Personal Access Token：
- Repository access：只選 `ivi39c/mei`。
- Repository permissions：Contents，Read and write。
- 不授予 Administration、Actions、Issues、Pull requests 等不需要的權限。
- 設定合理的到期日，並建立 Token 到期與輪替提醒。
- Token 的 Repository 權限通常無法只限制單一分支。程式雖固定寫入 `feat/mobile-minimal-sage`，Token 外洩後仍可能被用來修改該 Repository 其他可寫內容。
- 若懷疑 Token 曾外洩，立即在 GitHub 撤銷舊 Token、建立新 Token，並更新 Script Properties。

### Google 權限

目前 manifest 宣告：
- `calendar.readonly`：唯讀 Calendar。
- `script.external_request`：呼叫 GitHub API。
- `script.scriptapp`：建立與管理時間觸發器。
- `script.storage`：讀取 Script Properties。

不要將 Apps Script 部署成公開 Web App。本流程使用時間觸發器，不需要對外提供 Web App endpoint。

## 4. 初次設定與部署

1. 建立獨立的 Google Apps Script 專案。
2. 將本資料夾的 `Code.gs` 貼入 Apps Script 編輯器。
3. 在專案設定中啟用資訊清單檔案，將 `appsscript.json` 內容同步至專案。
4. 確認 Apps Script 專案時區為 `Asia/Taipei`。
5. 在「專案設定 → 指令碼屬性」新增 `GITHUB_TOKEN`，並視需要新增 `CALENDAR_ID`。
6. 確認 Apps Script 執行帳號有權讀取正確的私人 Google Calendar。
7. 手動執行 `setupAutomation()` 並完成 Google 授權。
8. 到 Apps Script「觸發條件」確認只保留一筆 `syncAvailability` 的每 30 分鐘觸發器。
9. 到「執行項目」確認同步成功。
10. 開啟 Repository 的 `availability.json` 與網站端 JSON，確認資料內容符合預期。

### 更新既有 Apps Script

GitHub 上的程式碼與 Google Apps Script 已部署程式是兩份獨立副本。每次更新 `Code.gs` 或 manifest 後，管理者都必須：
1. 檢查 GitHub 變更內容。
2. 將變更同步至正確的 Apps Script 專案。
3. 儲存並執行必要的測試。
4. 若 OAuth scopes 有變更，重新授權。
5. 確認觸發器仍存在且執行成功。

只更新 GitHub 檔案不會自動更新 Apps Script 編輯器內已部署的程式。

## 5. 維運操作

| 函式 | 用途 | 注意事項 |
|---|---|---|
| `syncAvailability()` | 立即同步一次 | 可手動執行，也由時間觸發器執行 |
| `setupAutomation()` | 重建排程並立即同步 | 會刪除本專案中所有 handler 為 `syncAvailability` 的觸發器，再建立一筆 30 分鐘觸發器 |

如果只是想立即更新資料，執行 `syncAvailability()` 即可。不要為了單次同步反覆執行 `setupAutomation()`。

同步沒有變化時，程式會略過 Git commit。這表示 GitHub 檔案的 `updatedAt` 代表資料內容最近一次變動時間，不代表最近一次成功檢查時間。最近成功執行時間另記錄在 Script Properties 的 `LAST_SUCCESS_AT`。

## 6. 安全性評估與風險處理

| 項目 | 目前狀態 | 風險 | 建議 |
|---|---|---|---|
| Google Calendar 可見性 | 私人日曆，程式使用唯讀權限 | 低至中 | 維持私人，定期檢查 Apps Script 授權帳號 |
| 行程文字欄位 | 程式不讀取標題、描述、地點、參與者 | 低 | 維持欄位最小化 |
| 公開忙碌時間 | 未來 30 天日期與時間公開 | 中至高 | 評估縮短至 7 至 14 天，並重新確認公開必要性 |
| GitHub Token | Script Properties 儲存 | 中 | 限定單一 Repository、Contents 權限、設定到期日與輪替 |
| Token 分支限制 | Repository 層級授權，程式固定寫入分支 | 中 | 不可將 Token 視為只能修改單一分支；保護 GitHub 帳號與 Token |
| 自動化觸發器 | 每 30 分鐘執行 | 低 | 定期檢查觸發器數量及失敗紀錄 |
| 重複執行 | 使用 ScriptLock | 低 | 保留鎖定機制 |
| GitHub 寫入 | 先取得檔案 SHA，再更新指定分支 | 中低 | 保留 SHA 檢查與失敗時不覆蓋舊資料 |
| 公開程式碼 | Repository 為 Public | 中 | 僅放不含憑證的程式與文件；提交前掃描 Token、Email、Calendar ID |
| 歷史紀錄 | JSON 更新會留在 Git commit history | 中 | 即使日後刪除 JSON 內容，舊 commit 仍可能保留舊資料；不要把敏感資料放入 JSON |

### 安全性結論

目前採用的最小權限、私人 Calendar、只輸出忙碌區間、Token 不進版控等措施方向正確。最大的剩餘風險是公開忙碌時間本身，以及 GitHub Token 的 Repository 寫入權限。

若未來不希望任何人推測固定作息，應調整公開資料策略。單純刪除事件標題並不足以消除時間模式的隱私風險。

## 7. 故障排除

- `缺少 GITHUB_TOKEN`：確認 Script Properties 的名稱完全一致，且值未多出空白。
- Calendar 找不到：確認 `CALENDAR_ID` 正確，或移除該屬性以使用執行帳號的預設日曆。
- GitHub HTTP 401：Token 無效、到期或已撤銷。
- GitHub HTTP 403：檢查 Token 的 Repository access、Contents 權限與 API 權限政策。
- GitHub HTTP 404：確認 Repository、分支名稱與 `availability.json` 路徑。
- JSON 沒更新：先看 Apps Script 執行紀錄；若 busy 沒變化，略過 commit 是預期行為。
- 網站資料延遲：檢查 GitHub 分支上的 JSON、GitHub Pages 發布來源與瀏覽器快取。

## 8. 驗收紀錄與待辦

已由管理者實際回報完成：
- Calendar 讀取成功。
- 同步成功並更新 29 筆忙碌時段。
- 無資料變化時跳過 Git commit。
- 曾以每 5 分鐘排程確認時間觸發器可執行，之後改回每 30 分鐘。
- 網站端可讀取 `availability.json`。

仍需持續留意：
- Apps Script 編輯器內的實際部署版本必須與 Repository 版本一致。
- 程式設定的服務時段與目前 JSON 中的 08:00–17:00 忙碌區間存在差異，需由管理者確認規則後再調整，避免改動可預約邏輯。
- 建議以新增、修改、刪除、跨日、全天與重疊事件做完整回歸測試。
- GitHub Pages 快取可能使訪客短時間內看到舊資料。

## 9. 已停用的舊方案

早期曾使用公開 Google Calendar ICS 搭配 Python 腳本同步。現行流程已改為私人 Calendar + Apps Script。舊方案不應重新啟用，也不應為網站同步而將私人 Calendar 設為公開。
