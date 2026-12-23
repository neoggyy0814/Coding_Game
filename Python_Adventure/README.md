# Python 程式冒險遊戲

給國小六年級學生的網頁冒險遊戲：學生親手寫 Python 程式控制勇者。預計取代目前使用的 CodeCombat 入門課程。

**目前階段：** 階段 0（專案初始化與技術可行性驗證），等待使用者審查。還沒有正式版本或正式遊戲內容。

## 試用技術測試頁

在 Windows 雙擊 `啟動測試頁.cmd`，瀏覽器會開啟 <http://localhost:4173>。黑色視窗開著時網頁才能使用，用完關閉該視窗即可。

- 按「執行」：勇者依右側的 Python 程式行動，可以直接改程式再執行。
- 按「執行自動檢測」：約 15 秒內逐項檢查這台電腦能否運作，可下載結果。

需要 Node.js 22.18 以上；不能直接雙擊 `index.html` 開啟。勇者是已驗收的素材，場地與敵人是臨時測試圖。

## 文件

| 想知道的事 | 位置 |
|---|---|
| **中斷後從哪裡接續** | [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) 的「目前狀態與下一步」，請先讀這一節 |
| 已確認與待決定的事項 | [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) |
| 階段 0 的完整結果（可交給 ChatGPT 審查） | [docs/階段0_初始化報告.md](docs/階段0_初始化報告.md) |
| 技術架構、選型理由與開源研究 | [docs/技術架構與選型.md](docs/技術架構與選型.md) |
| 已裁決的玩法規則 | [docs/遊戲規則.md](docs/遊戲規則.md) |
| 美術素材如何接入遊戲（素材規格與交付在 `Coding_Game\Art_Assets`） | [docs/素材接入規格.md](docs/素材接入規格.md) |
| 安裝、啟動、測試、故障排除 | [ENVIRONMENT.md](ENVIRONMENT.md) |
| 使用者需求原文 | [docs/需求原文_階段0.md](docs/需求原文_階段0.md) |
| 給程式代理的規則 | [AGENTS.md](AGENTS.md) |

## 目錄

- `feasibility/`：可行性驗證程式、測試關卡與臨時圖片，與未來正式產品分開。
- `tools/`：準備 Python 執行資源、產生臨時測試圖集。
- `dist/`：建置結果，可整個資料夾放到靜態網站。
- `outputs/`：正式成果與報告的唯一位置，有第一個正式版本（V1.0）時才建立。

各位置的保存與清理規則見 [AGENTS.md](AGENTS.md)。

## 授權

採用的第三方套件皆為開源授權：Pyodide（MPL-2.0）、CodeMirror（MIT）、Vite（MIT）、TypeScript 與 Playwright（Apache-2.0）。對外發布前須附上授權聲明。本專案自身的授權尚未決定。
