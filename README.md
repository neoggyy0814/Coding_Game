# Coding_Game

國小六年級 Python 教學冒險遊戲，包含遊戲程式、美術與聲音素材。

## 換一台電腦接續（Windows）

以下只需做一次。

1. **安裝三個程式**，都用預設選項：
   - [Git](https://git-scm.com/download/win)
   - [Node.js](https://nodejs.org/) 的 LTS 版（需 22.18 以上；學校電腦是 24.16.0）
   - Chrome 或 Edge（試玩用；完整測試需兩個都有）
2. **下載專案**：在想存放的資料夾空白處按右鍵，選「在終端機中開啟」，輸入：

   ```
   git clone https://github.com/neoggyy0814/coding_game.git Coding_Game
   ```

   第一次會跳出 GitHub 登入視窗，請登入擁有這個儲存庫的帳號。
3. **試玩**：打開 `Coding_Game\Python_Adventure`，雙擊 `啟動測試頁.cmd`。第一次會自動安裝套件並建置，需要網路，請等它完成。

## 每天切換電腦

| 時機 | 要做的事 | 指令（在 `Coding_Game` 資料夾） |
|---|---|---|
| 開始前 | 拿到最新版本 | `git pull` |
| 結束後 | 存回 GitHub | `git add -A`、`git commit -m "說明做了什麼"`、`git push` |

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
- **只在學校電腦**：美術製作過程檔 `Art_Assets/work`（約 280 MB）、舊的暫用地圖圖片，以及來源未確認的世界地圖參考圖。
- **專案外的工具**：重新合成語音與 Codex 製圖的環境。試玩和寫遊戲都不需要。

請維持私人儲存庫；公開前須先決定專案授權，並確認所有素材的來源。
