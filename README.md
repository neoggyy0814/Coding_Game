# Coding_Game

國小六年級 Python 教學冒險遊戲，包含遊戲程式、美術與聲音素材。

**直接試玩：<https://neoggyy0814.github.io/Coding_Game/>**（用電腦的 Chrome 或 Edge 開啟，不用安裝）

開發中的測試版：目前三關用來測試核心功能，不是正式課程。勇者的語音為 AI 合成。

## 換一台電腦接續（Windows）

只想試玩時，打開上面的網址就好。要修改遊戲才需要以下步驟，只需做一次。

1. **安裝三個程式**，都用預設選項：
   - [Git](https://git-scm.com/download/win)
   - [Node.js](https://nodejs.org/) 的 LTS 版（需 22.18 以上；製作電腦是 24.16.0）
   - Chrome 或 Edge（試玩用；完整測試需兩個都有）
2. **下載專案**：已經用 GitHub Desktop 開啟這個儲存庫的電腦，按「Fetch origin」再按「Pull origin」就好，資料夾是 GitHub Desktop 顯示的那一個（路徑可能是 `Coding_Game\Coding_Game`，外層只是存放用）。其他電腦在想存放的資料夾空白處按右鍵，選「在終端機中開啟」，輸入：

   ```
   git clone https://github.com/neoggyy0814/Coding_Game.git
   ```

   下載不需要登入；要把修改存回 GitHub 時才會跳出登入視窗。
3. **試玩**：打開 `Coding_Game\Python_Adventure`，雙擊 `啟動測試頁.cmd`。第一次會自動安裝套件並建置，需要網路，請等它完成。

## 每天切換電腦

| 時機 | 要做的事 | 指令（在 `Coding_Game` 資料夾） |
|---|---|---|
| 開始前 | 拿到最新版本 | `git pull`，或在 GitHub Desktop 按「Pull origin」 |
| 結束後 | 只在這台電腦留下紀錄 | `git add -A`、`git commit -m "說明做了什麼"` |
| 做到穩定版本，或要換電腦接著做 | 存回 GitHub | `git push`，或在 GitHub Desktop 按「Push origin」 |

存回 GitHub 不會更新網頁版。要更新時，到 [Actions 的「發布網頁版」](https://github.com/neoggyy0814/Coding_Game/actions/workflows/pages.yml)按「Run workflow」，約需幾分鐘。這個儲存庫是公開的，不要放學生資料、密碼或來源不明的圖片。

拿到新版本後，請刪除 `Python_Adventure\dist` 再雙擊 `啟動測試頁.cmd`，畫面才會更新。套件版本有變動時，另外在 `Python_Adventure` 執行 `npm ci --ignore-scripts`。

兩台電腦不要同時修改；離開前一定要存回去，否則另一台拿不到。

## 資料夾

| 位置 | 內容 | 先讀 |
|---|---|---|
| `Python_Adventure/` | 遊戲程式、關卡與文件 | [PROJECT_CONTEXT.md](Python_Adventure/PROJECT_CONTEXT.md) |
| `Art_Assets/` | 美術交付原檔、參考圖與 Codex 提示詞 | [README.md](Art_Assets/README.md) |
| `Audio_Assets/` | 聲音原檔 | |

## 沒有放上來的內容

- **可以重建**：`node_modules`、`dist`、測試結果與瀏覽器端 Python。啟動測試頁時會自動產生。
- **只在製作電腦**：美術製作過程檔 `Art_Assets/work`（約 280 MB）、舊的暫用地圖圖片、語音合成紀錄，以及來源未確認的參考圖。部分文件仍會提到這些檔案。
- **專案外的工具**：重新合成語音與 Codex 製圖的環境。試玩和寫遊戲都不需要。

## 授權

專案自身的授權尚未決定，公開檢視不代表可以自由取用。第三方元件的授權清單在網頁版的喇叭按鈕內「授權與來源」。
