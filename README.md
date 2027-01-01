# 勇者之路（Coding_Game）

用 Python 程式控制勇者的網頁冒險遊戲，給國小高年級學生練習寫程式。

**直接試玩：<https://neoggyy0814.github.io/Coding_Game/>**（用電腦的 Chrome 或 Edge 開啟，不用安裝）

目前版本：V1.4。進度只存在玩家自己的瀏覽器，可以匯出成檔案。語音為 AI 合成。

## 在自己的電腦開啟

需要 [Node.js](https://nodejs.org/) LTS 版（22.18 以上）。

- Windows：打開 `Python_Adventure`，雙擊 `啟動測試頁.cmd`。第一次會自動安裝套件並建置，需要網路。
- 其他系統：在 `Python_Adventure` 執行 `npm ci --ignore-scripts`，再執行 `node tools/start.mjs`。

這樣開啟的是含測試工具的版本；試玩網站是沒有測試工具的學生版。

## 資料夾

| 位置 | 內容 |
|---|---|
| `Python_Adventure/feasibility/` | 遊戲程式、關卡、地圖、文字資料與引擎測試 |
| `Python_Adventure/assets/` | 遊戲使用的圖片與聲音 |
| `Python_Adventure/tools/` | 準備瀏覽器端 Python、產生授權聲明、啟動測試頁 |
| `.github/` | 發布試玩網站的設定 |

## 發布

`main` 分支的 `.github/site-version.txt` 有修改時，會自動檢查、建置並更新試玩網站。

上一個穩定版 V1.3 保留在提交 [5526b84](https://github.com/neoggyy0814/Coding_Game/tree/5526b845fd3ae01148f100ea3b30647a9fda3dec)，需要時可以回復。

## 授權

專案自身的授權尚未決定，公開檢視不代表可以自由取用。第三方元件的授權清單在遊戲的「授權與來源」。
