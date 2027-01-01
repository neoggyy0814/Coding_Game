import './welcome.css';

// 大型模組或地圖初始化失敗時，保留獨立於遊戲的重新載入入口。
void import('./main.ts').catch((error) => {
  console.error(error);
  window.dispatchEvent(new Event('welcome-failed'));
});
