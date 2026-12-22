# 上線步驟

開始前，在 `apps/web/src/site.ts` 的 `CONTACT` 填入公開的聯絡方式並推送。隱私說明頁會顯示它，Google 審查登入設定時也會看這一頁。

正式環境由 Render（網站伺服器與 Redis）和 Supabase（PostgreSQL）組成。建立帳號、付款與輸入金鑰需由你親自完成。

## 1. Supabase

1. 建立專案，區域選新加坡，與 Render 相同。
2. 在專案的連線資訊取得 **Session pooler** 的連線字串，把密碼填進去，作為 `DATABASE_URL`。
3. 在資料庫設定的 SSL 區塊下載憑證檔，用文字編輯器開啟，全部內容作為 `DATABASE_CA_CERT`。

資料表會在伺服器第一次啟動時自動建立，且只有伺服器能存取。

## 2. Google 登入（可以之後再做）

1. 在 Google Cloud Console 建立 OAuth 用戶端，類型選「網頁應用程式」。
2. 已授權的重新導向 URI 填 `https://你的網址/auth/google/callback`。
3. 同意畫面的隱私權政策網址填 `https://你的網址/privacy`，範圍只需要 `openid`。

三個 Google 相關設定都留空時，網站照常運作，只是不顯示 Google 登入。

## 3. Render

1. 選擇以 Blueprint 建立，連接這個 GitHub repo，Render 會讀取 `render.yaml`。
2. 依提示填入：

| 名稱 | 內容 |
| --- | --- |
| `DATABASE_URL`、`DATABASE_CA_CERT` | 第 1 步取得 |
| `PUBLIC_URL` | 網站網址，例如 `https://xiangqi.onrender.com`，結尾不加斜線 |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 第 2 步取得，不使用就留空 |

`SESSION_SECRET` 會自動產生。更換它會讓所有訪客變成新玩家，已綁定 Google 的玩家重新登入即可找回戰績。

`render.yaml` 使用付費方案，因為免費方案閒置時會休眠，中斷進行中的對局。

## 4. 公開前必做

確認 `TRUSTED_PROXIES`。設錯會讓所有玩家被當成同一個來源，共用 50 個連線上限與所有頻率限制。

1. 用瀏覽器開啟網站一次，在 Render 的記錄中找到 `X-Forwarded-For has N entries`。
2. N 就是經過的代理層數。直接從一般網路開啟時，把 `TRUSTED_PROXIES` 設為這個數字。
3. 重新部署後，從兩個不同的網路各開一次確認正常。

## 5. 上線後檢查

- [ ] `https://你的網址/healthz` 顯示 `ok`
- [ ] 用電腦和手機各開一次，建立房間並走幾步
- [ ] 手機切到飛航模式再切回來，對局能接續
- [ ] 用 iPhone 的 Safari 試一次拖曳、點選與音效
- [ ] 兩個瀏覽器完成一場排位賽，戰績頁出現積分變化
- [ ] Google 登入後，換另一個瀏覽器登入能看到同一份戰績
- [ ] 在 Render 手動重新部署一次，進行中的對局幾秒後接續

## 日常維護

- 更新版本時新舊伺服器會自動交接，對局短暫中斷數秒後恢復。
- 只能執行一個伺服器實例，不要調高 `numInstances`。
- 檢視疑似使用棋力軟體的對局：設定 `DATABASE_URL` 與 `DATABASE_CA_CERT` 後執行 `npm run review -w @xiangqi/server`。標記只供人工判斷，不會自動處罰。
- 資料庫備份依 Supabase 方案而定，上線前請確認你的方案有包含。
