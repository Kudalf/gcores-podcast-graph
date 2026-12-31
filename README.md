# 机核网（GCORES）播客主播共同参与关系分析

基于机核网公开 JSON:API 构建的零后端纯静态播客关系网络分析工具，默认展示累计至今的机核自有官方播客数据，并支持任意时间窗口、多种关系强度指标与实时交互探索。

## 定义域与数据口径
- **仅统计机核自有官方播客**（`owner-type == "gcores"`），排除入驻播客（`join_podcast` / 分类 `93`）。
- **纳入会员限定 / GPASS 节目**（如《录音笔》《游戏帝国》等，支持前端开关切换对比）。
- **排除单人朗读有声书**（分类 `64` / `65`）及非自然人机构/栏目子账号（如 `暴造喵`、`吉考斯工业`、`玩的核WonderCores`、`GCORES_PUBLISHING`），详见 [`config/domain_rules.json`](config/domain_rules.json)。

## 目录结构
- `scripts/fetch_gcores.py`：全量 / 增量抓取机核公开 API 元数据（Python 3.12 标准库，零外部依赖）
- `scripts/audit_data.py`：分类、DJ 覆盖率与机构子账号核验脚本
- `scripts/build_data.py`：生成精简前端静态数据（`web/public/data/core-index.json` 与懒加载 `episode-meta.json`）
- `web/`：Vite + React + TypeScript + Tailwind CSS + ECharts 5 前端应用
- `.github/workflows/sync-and-build.yml`：每周日自动增量同步并重建构建的 GitHub Actions 工作流

## 本地开发与更新数据

```bash
# 1. 增量同步最新官方播客
python3 scripts/fetch_gcores.py --mode incremental

# 2. 重新打包前端静态数据
python3 scripts/build_data.py

# 3. 启动前端开发/构建
cd web && npm install && npm run dev
```

## 部署至 Cloudflare Pages
将仓库推送至 GitHub 后，在 Cloudflare Pages 中关联仓库并配置：
- **Root directory**: `web`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
