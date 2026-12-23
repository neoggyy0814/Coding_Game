# 環境與操作

更新日期：2026-12-22。設備資訊只適用於這台開發電腦，換電腦須重新確認。

## 1. 開發電腦

| 項目 | 實測結果 |
|---|---|
| 系統 | Windows 11 企業版 26H2（26300.10251） |
| 處理器、記憶體 | Intel Core i5-13500，15.6 GB |
| 顯示 | Intel UHD Graphics 770（內建顯示），1920×1080、60 Hz |
| 專案位置 | `C:\Users\user\Documents\Codex\Coding_Game\Python_Adventure` |
| Node.js、npm | 24.16.0、11.13.0（沿用既有安裝） |
| Git | 2.55.0（沿用；版本庫在上一層的 `Coding_Game`） |
| 瀏覽器 | Chrome 159、Edge 159（沿用；測試直接使用，不另外下載） |

- **第二台製作電腦**（2026-12-23 實測）：Windows 11 家用版、Intel Core i7-9700KF、32 GB、RTX 4070；Git 2.55.0、Node.js 24.19.0、npm 11.17.0、Chrome 159、Edge 159。型別檢查與建置通過，引擎測試 32/32、瀏覽器測試 40/40。規格高於學校電腦，效能結果不能代表學校電腦。
- 本機沒有 `SHARED_ENVIRONMENT.md`。實際設備指南是 `C:\Users\user\Documents\Codex\MediaTools\影音與互動製作共用環境使用指南.md`（12/17 版）。
- 系統的 `python` 指令是 Microsoft Store 捷徑，不能用。**本專案開發不需要本機 Python**；學生用的 Python 在瀏覽器裡，版本由套件鎖定，兩者無關。
- 共用素材庫 `D:\AGENT影音工作區` 目前沒有可用的 2D 遊戲素材。`D:\遊戲設計` 有角色與背景圖，但來源與授權不明，未採用。

## 2. 指令（在專案目錄執行）

| 用途 | 指令 |
|---|---|
| 安裝相依（只在專案內） | `npm ci --ignore-scripts` |
| 開發模式 | `npm run dev`，開啟 <http://localhost:5173> |
| 建置 | `npm run build`，結果在 `dist/` |
| 檢視建置結果 | 雙擊 `啟動測試頁.cmd`，或 `npm run preview` 後開啟 <http://localhost:4173> |
| 型別檢查 | `npm run typecheck` |
| 遊戲規則測試 | `npm run test:engine` |
| 瀏覽器測試（先建置） | `npm run test:browser`；只測一種加 `-- --project=chrome` 或 `edge` |
| 重做臨時測試圖 | `npm run assets:test` |

`--ignore-scripts` 可避免套件在安裝時自動執行程式。本專案的套件都不需要安裝腳本。

相依版本全部鎖定在 `package.json` 與 `package-lock.json`。學生端只用到 Pyodide 與 CodeMirror，其餘為開發工具。

## 3. 放到靜態網站

1. 將整個 `dist/` 的內容放到網站任一目錄，子目錄也可以。
2. 一般 HTTP 即可，不需要特殊標頭或後端。
3. 伺服器須允許 `.wasm`、`.zip`、`.json` 檔。若回報 404，請為這些副檔名加上 MIME 類型（IIS 可能需要）。
4. 建議對 `.wasm` 與 `.js` 開啟壓縮，以減少首次下載量，並允許瀏覽器快取。首次下載在階段 0 約 13.4 MB、壓縮後約 6.5 MB；2026-12-23 接入介面後增為約 25 MB（未壓縮，另有約 3 MB 音樂與音效，播到才載入），壓縮後的大小待重測。

5. 建置時會自動產生授權聲明 `runtime/licenses.txt`，聲音設定面板有連結與「語音為 AI 合成」標示，兩者都要保留。
6. 2026-12-23 在雲端以 Chrome 模擬 GitHub Pages 的子目錄網址，20 項瀏覽器測試通過；開啟壓縮時每人首次載入約 18 MB。同日在學校電腦以 Chrome、Edge 開啟正式網址，第一、三關可通關，約 10 秒就緒，下載約 25 MB；第二關與多人同時開啟尚未在正式網址測試。

使用者 2026-12-23 同意以 GitHub Pages 公開試玩。已用一般靜態伺服器的子目錄測試可載入；校內伺服器未測。

## 4. 故障排除

| 現象 | 處理 |
|---|---|
| 顯示「Python 載入失敗：無法載入 …」 | 檢查 `dist/runtime/` 是否完整，或伺服器是否拒絕該副檔名 |
| 雙擊 `index.html` 空白 | 瀏覽器限制，必須經由網站或 `啟動測試頁.cmd` 開啟 |
| 測試出現 `ERR_CONNECTION_REFUSED` | 預覽伺服器須監聽 `127.0.0.1`（已設定於 `vite.config.ts`）；Windows 會把 localhost 先解析成 IPv6 |
| 4173 埠已被使用 | 測試頁已開著時，啟動檔會直接打開它；被其他程式占用時，會自動改用下一個埠，網址以黑色視窗顯示的為準 |
| 啟動後視窗顯示錯誤 | 視窗會停住並以中文說明，把內容交給 Claude |
| 自動測試使用的埠 | 4180，與測試頁分開，測試期間仍可開啟測試頁 |
| 升級套件後異常 | 還原 `package.json` 與 `package-lock.json`，再執行 `npm ci --ignore-scripts` |
| 建置結果異常 | 重新執行 `npm run build`，會自動重建 `dist/` 與 `feasibility/public/runtime/` |

本專案沒有環境變數，也沒有任何金鑰。
