# 私人工作台使用、打包与部署迁移手册

本项目基于 [`blinkospace/blinko`](https://github.com/blinkospace/blinko)（v1.8.9）进行低耦合模块化二开，扩展代码主要隔离在以下目录：
- 前端模块：`app/src/workbench/`（工作台首页、书签、RSS、公式账单表、加密资产追踪、密码保险箱、7 个内置工具）
- 后端模块：`server/workbench/`（Todo 增强、书签导航、RSS 引擎与 AI 提纯、常用工具栏、保险箱、账单、链上追踪）
- 共享核心：`shared/workbench/`（零知识加密 `vaultCrypto.ts`、Excel 公式引擎 `sheetFormula.ts`、链上解析 `cryptoTracker.ts`、偏好与头像裁剪 `prefs.ts` / `avatarCrop.ts`）
- macOS 桌面打包：`scripts/macos/`（Swift 桌面壳、内嵌 PostgreSQL 引导与 `.dmg` 构建脚本）
- 测试套件：`server/__tests__/workbench/`

---

## 一、在当前 Mac 本地使用

### 方式 1：桌面独立版应用（`Blinko Workbench.app`）
- 打包命令：`./scripts/macos/build-dmg.sh`
- 安装位置：`/Applications/Blinko Workbench.app`（独立 `.dmg` 输出至 `release/Blinko-Workbench-1.8.9-arm64.dmg`）
- 数据目录：`~/Library/Application Support/BlinkoWorkbench/`（含内嵌 `pgdata`、`data/.blinko`、`logs` 与自动生成的 `secrets.json`）
- 启停机制：仅在打开 App 时启动内嵌 PostgreSQL（`127.0.0.1:54329`）与后端（`127.0.0.1:11118`）；关闭窗口或 `⌘Q` 退出时自动停库，不添加系统开机自启项。

### 方式 2：源码开发模式（`http://localhost:1111`）
```bash
cd ~/Projects/my-workbench
./workbench.sh status   # 查看 PostgreSQL 容器与工作台服务状态
./workbench.sh start    # 启动 dev-db 容器、执行迁移并后台启动服务
./workbench.sh stop     # 停止本地 Web 服务进程
./workbench.sh logs     # 实时查看工作台服务日志
```

1. **首次初始化**：打开服务后首次注册的账号将自动成为超级管理员（`superadmin`）。
2. **配置云端 AI 与向量检索（RAG）**：进入「设置 → AI 设置」添加服务商（OpenAI / Gemini / DeepSeek 等兼容接口）与 API Key，选择主对话模型（支持 Gemini 3 / 4 等模板）与向量化模型并保存；如遇地区网络或配额限制，系统会给出明确提示并在 RSS 提纯时自动降级为本地规则提取。

---

## 二、核心模块使用说明

1. **今日工作台（`/workbench`，默认首页）**
   - **顶部速记**：支持「闪念卡片」与「长文笔记」切换，`⌘ + Enter` 秒存，`#标签` 自动归类。
   - **今日焦点与增强待办**：支持优先级、截止日期与重复规则（每天 / 工作日 / 每周 / 每月，勾选完成时自动生成下一期）。
   - **位置锁定与布局定制**：支持拖拽模块或列表顺序，并用位置锁固定关键项；支持自定义侧边栏名称。
2. **书签导航（`/bookmarks`）与 RSS 资讯（`/rss`）**
   - **书签导航**：填写网址自动抓取标题与 Favicon 图标，支持分组管理与快捷跳转。
   - **RSS 与网页 AI 提纯**：支持标准 RSS / Atom / JSON Feed、普通站点自动发现订阅、无 RSS 快讯网页智能抓取（DOM 卡片 + JSON-LD）、批量 `.opml` 导入、后台每 30 分钟自动拉取，以及一键 AI 提纯入库 Blinko。
3. **账单公式表（`/bills`）与协作分享（`/bill-share`）**
   - 支持自定义列/行、拖拽重排自动重写 Excel 公式（`SUMIF`、`IF`、`ROUND`、`ABS` 等）、TSV 剪贴板粘贴/多格填充、CSV 导入导出、多币种（CNY / USD / USDT）统计，以及生成只读或访客提审合并分享链接。
4. **加密资产与链上追踪（`/crypto`）与分享（`/crypto-share`）**
   - 支持 BTC UTXO 及多链地址同步配置、A/B 平台账本切换、按自定义时区精确按日汇总、交易对手方浏览器链接与 USD 价格跟踪。
5. **密码保险箱（`/vault`）**
   - 浏览器端 **Argon2id + AES-256-GCM** 本地加密，分组与密码条目密文分离存储，服务端只存密文。
   - 首次初始化务必离线保存 **24 位恢复密钥**（忘记主密码时唯一无损找回手段）。
   - 支持复制后 30 秒自动清空剪贴板、随机强密码、Chrome / Bitwarden CSV 导入、加密备份导出、空闲自动锁定及连续 5 次输错锁定 15 分钟。
6. **Obsidian 联动（`/settings?tab=obsidian`）**
   - 点击「检测本机库」可自动识别本机已创建的 Obsidian 仓库路径（如 `/Users/woker/Documents/Obsidian Vault`）。
   - 开启「自动同步」并保存后，新建/编辑笔记、闪念及 RSS/网页 AI 提纯会自动写入 Vault 对应子目录，支持按分类建文件夹、写入 YAML Frontmatter 及拷贝本地图片/附件到 `assets/`。
   - 在笔记卡片菜单（右键/右上角更多）及 RSS 已入库/提纯结果卡片中点击「在 Obsidian 打开」，会自动确保该条笔记已同步并调用 `obsidian://open` 唤起桌面端跳转对应笔记。
7. **全局右侧工具栏与 `⌘K` 快捷搜索**
   - 内置 7 个工具：`JSON 格式化`、`时间戳转换`、`Base64 / URL`、`二维码生成`、`科学计算器`、`单位与汇率`、`颜色与取色`。
   - 点击底部 `+` 可添加网页工具（自动抓取标题图标），右键图标（移动端长按）可编辑或删除，支持拖拽调整顺序。
8. **头像裁剪、资源文件夹与桌面品牌设置**
   - 个人资料上传头像支持截图级框选拖动、四角缩放、缩放居中与 90° 旋转裁剪；资源库支持文件夹及嵌套目录上传与管理。
   - 管理员可在「设置 → 桌面 Logo 与名称」（`/settings?tab=branding`）自定义桌面版名称与截图裁剪圆角应用 Logo，实时更新 macOS 桌面壳 Dock 图标、窗口标题及 `.app` 图标元数据，并支持一键恢复默认。

---

## 三、迁移部署到 NAS 或云服务器 VPS

### 1. 全新部署步骤
将仓库拉取到目标机器后：

```bash
cp .env.workbench.example .env.prod
# 编辑 .env.prod，填入：
# - NEXTAUTH_URL=https://你的域名
# - NEXT_PUBLIC_BASE_URL=https://你的域名
# - NEXTAUTH_SECRET=(执行 openssl rand -hex 32 生成)
# - POSTGRES_PASSWORD=(设置高强度密码)

docker compose -f docker-compose.workbench.yml --env-file .env.prod up -d --build
```

> **重要安全要求**：浏览器 `WebCrypto` 加密接口仅在 `localhost` 或 `https://` 下可用。部署到 NAS 或 VPS 后，**必须通过 HTTPS 访问**（例如 Caddy、Nginx Proxy Manager、Cloudflare Tunnel 或 Tailscale HTTPS），否则浏览器会禁用端到端加密接口。

### 2. 将本机数据迁移至 NAS / VPS
1. **导出本地数据库**：
   - 如使用源码开发库：
     ```bash
     docker exec workbench-postgres-dev pg_dump -U postgres postgres > workbench_db.sql
     ```
   - 如使用 macOS 桌面独立版（应用打开状态下，或指向内嵌端口 `54329`）：
     ```bash
     pg_dump -h 127.0.0.1 -p 54329 -U postgres postgres > workbench_db.sql
     ```
2. **打包附件与向量索引目录**：
   - 开发模式位于 `.blinko`，macOS 桌面独立版位于 `~/Library/Application Support/BlinkoWorkbench/data/.blinko`。
3. 在目标服务器启动 `postgres` 容器后导入 SQL，并将 `.blinko` 解压进 `workbench-app-data` 数据卷即可完整无损迁移。

---

## 四、后续同步 Blinko 官方上游更新

```bash
git remote add upstream https://github.com/blinkospace/blinko.git 2>/dev/null || true
git fetch upstream
git merge upstream/main
bun install
bun run prisma:generate
bun run prisma:migrate:deploy
```
