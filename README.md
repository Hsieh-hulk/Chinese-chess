# 線上象棋

伺服器權威的即時對戰象棋。可以參加依積分配對的排位賽、建立私人房間與朋友對戰、和三種難度的電腦練習、觀看他人對局，或在同一台裝置上雙人對弈。也可以玩暗棋：和電腦、和朋友連線，或在同一台裝置上對弈。支援棋盤風格切換、AI 提示、暗棋公開記牌統計、本機進度續玩與 PWA 離線資源快取；線上對局會自動存成棋譜，可以倍速復盤，象棋另可匯出 PGN。

## 開發

需要 Node.js 22 以上；端對端測試另需安裝 Google Chrome。

```powershell
npm install
npm run dev
```

| 指令 | 用途 |
| --- | --- |
| `npm run verify` | lint、型別檢查、單元測試與覆蓋率、建置 |
| `npm run test:e2e` | 桌機與手機尺寸的瀏覽器測試 |

## 結構

- `packages/rules`：前後端共用的規則引擎（走法、將死、困斃、長將、長捉、和棋、中文記譜）
- `packages/ai`：電腦對手
- `packages/protocol`：前後端共用的訊息型別與計時規則
- `apps/server`：對戰伺服器，負責走法驗證、計時、斷線重連，並提供前端網頁
- `apps/web`：React 前端

## 上線

步驟見 [docs/DEPLOY.md](docs/DEPLOY.md)。

## 伺服器設定

| 環境變數 | 說明 |
| --- | --- |
| `PORT` | 預設 3001 |
| `SESSION_SECRET` | 簽署玩家身分，至少 32 字元；正式環境必填 |
| `REDIS_URL` | 保存進行中的房間；正式環境必填，開發時省略則只存在記憶體 |
| `DATABASE_URL` | PostgreSQL 連線字串；正式環境必填，開發時省略則使用重啟即清空的內建資料庫 |
| `DATABASE_CA_CERT` | 資料庫憑證機構的 PEM 內容。Supabase 使用自己的憑證機構，須從專案的資料庫設定下載後填入；遠端連線一律加密並驗證憑證 |
| `PUBLIC_URL` | 玩家看到的網址，例如 `https://xiangqi.example`；使用 Google 登入時必填 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | Google OAuth 憑證；省略則不顯示 Google 登入 |
| `TRUSTED_PROXIES` | 前方會附加 `X-Forwarded-For` 的代理數量；正式環境必填，設錯會讓所有玩家共用同一個頻率限制 |

需求見 [PLAN.md](PLAN.md)，進度見 [docs/PROGRESS.md](docs/PROGRESS.md)。

棋子字型為 [霞鶩文楷 TC](https://github.com/lxgw/LxgwWenkaiTC)，採 SIL Open Font License 1.1。
