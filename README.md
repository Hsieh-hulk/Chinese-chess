# 線上象棋

伺服器權威的即時對戰象棋。目前完成第一階段：同一台裝置上的雙人對弈。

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
- `apps/web`：React 前端

需求見 [PLAN.md](PLAN.md)，進度見 [docs/PROGRESS.md](docs/PROGRESS.md)。

棋子字型為 [霞鶩文楷 TC](https://github.com/lxgw/LxgwWenkaiTC)，採 SIL Open Font License 1.1。
