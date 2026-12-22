# 線上象棋

伺服器權威的即時對戰象棋。需求見 `PLAN.md`，各階段進度與交接見 `docs/PROGRESS.md`，開工前兩份都要讀。

## 已定案的決策（不要重新詢問）

- 部署：Render（Node 服務 + Redis）+ Supabase（PostgreSQL），以 Docker 打包。
- 登入：訪客 + Google 綁定。LINE 不做。
- 第四階段（上線前必做）：自寫 Alpha-Beta AI、觀戰與彈幕、快捷語音、思考時間防作弊標記。不使用 Pikafish（GPL）。
- 實作中的選擇題一律採用建議選項，不停下來問。
- UI 以 Figma 輔助設計，檔案連結在 `docs/PROGRESS.md`。

## 流程

1. 一個階段完成後，先通過 `npm run verify` 與 `npm run test:e2e`，再 commit。
2. 使用者已同意直接推送 `main` 到 `https://github.com/Hsieh-hulk/Chinese-chess`。禁止 force push。
3. 推送成功後更新 `docs/PROGRESS.md`，並在本專案目錄開新對話接續下一階段。

需要使用者親自處理的事（建立帳號、付款、輸入金鑰）列在 `docs/PROGRESS.md`，不要代為操作。

## 架構

npm workspaces，TypeScript strict，ESM。

- `packages/rules`：規則引擎。純函式、零執行期相依、不可碰 DOM 或 Node API，前後端共用。
- `apps/web`：React + Vite，棋盤用 SVG。
- `packages/ai`：自寫的 Alpha-Beta 引擎，前端在 Web Worker 執行。棋規以 `packages/rules` 為準，引擎自己的棋盤只求快。
- `packages/protocol`：前後端共用的訊息型別與計時規則。輸入驗證在 `@xiangqi/protocol/validation`，只給伺服器用（zod 會觸發 CSP，不可進前端打包）。
- `apps/server`：Node + Socket.io，直接執行 TypeScript，不需建置。`match.ts` 是純函式的對局狀態機，`roomService.ts` 持有房間與計時器，`server.ts` 只做連線與訊息轉接。
- 資料庫：PostgreSQL，結構在 `apps/server/migrations`（檔名依序，已發布的檔案不可再改，每個敘述以行尾分號結束），啟動時自動套用。沒有 `DATABASE_URL` 時使用程序內的 PGlite，重啟即清空。積分只能由 `records.ts` 的 `recordMatch` 改變。
- 單一程序架構：進行中的房間以記憶體為準，每次變更後寫入 Redis，重啟時還原。部署時新舊程序以 `leadership.ts` 交接。要跑多個實例前必須先改這一點。

## 領域約定

- 座標：直線 `a`–`i`（紅方視角由左至右），橫線 `0`–`9`，紅方在 `0`–`4`。走法用 ICCS，例如 `h2e2`。
- 資料層座標固定，黑方視角只在前端渲染時旋轉 180 度。
- 局面以 FEN 表示，紅方為 `w`。對局狀態可由起始 FEN 加走法序列完整重建。
- 困斃判負。60 回合（120 步）無吃子判和。同一局面第三次出現時判定：單方長將負，單方長捉負，其餘和。
- 合法性與時間只信伺服器，前端的規則檢查僅供提示。

## 指令

- `npm run dev`：同時啟動伺服器（3001）與前端（5173）
- `npm start`：以正式方式啟動，伺服器會一併提供 `apps/web/dist`
- `npm run verify`：lint、型別檢查、單元測試、建置
- `npm run test:e2e`：Playwright（使用本機安裝的 Chrome）

## 程式慣例

- 先寫失敗的測試再實作。狀態不可變，更新時回傳新物件。
- 介面文字用繁體中文，程式碼、註解與 commit 用英文（Conventional Commits）。
