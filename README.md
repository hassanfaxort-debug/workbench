<div align="center">

<img style="border-radius:20px;margin-bottom:20px" src="./app/public/home.png" alt="Blinko Workbench" width="760" />

# Blinko Workbench — AI 笔记与一体化私人效率工作台

**基于 [`blinkospace/blinko`](https://github.com/blinkospace/blinko)（v1.8.9）低耦合模块化二开**  
集成 **AI 卡片笔记、今日焦点待办、书签导航、RSS 网页 AI 提纯、公式账单表、多链资产追踪、零知识端到端加密密码保险箱** 与 **Apple Silicon macOS 一体版桌面应用**。

[简体中文](./README.md) • [English](./README.en.md) • [详细部署与使用手册](./WORKBENCH_GUIDE.md) • [基于 Blinko 开源版](https://github.com/blinkospace/blinko)

</div>

---

## ✨ 核心特性（在 Blinko 基础上全面扩展）

> 所有新增业务模块按低耦合方式隔离在 `app/src/workbench/`、`server/workbench/` 与 `shared/workbench/` 中，保留 Blinko 原有 AI RAG 检索、多用户权限、Markdown 笔记与附件管理体验，并方便后续合并上游更新。

### 1. 今日工作台（`/workbench`，默认首页）
- **双模式速记卡片**：一键切换「闪念卡片」与「长文笔记」，支持 `⌘ + Enter` 快捷键秒存与 `#标签` 自动归类。
- **今日焦点与增强待办**：支持优先级、截止日期以及重复规则（每天 / 工作日 / 每周 / 每月，勾选完成时自动生成下一期待办）。
- **自定义排版与位置锁定**：支持拖拽调整模块显示顺序、自定义侧边栏名称及核心项位置锁定（`PositionLockButton`）。

### 2. 书签导航独立页（`/bookmarks`）
- **分组快捷导航**：集中管理常用网站、开发工具与私人面板。
- **元数据自动抓取**：输入网址即可自动抓取网页标题与站点图标（Favicon），支持分组排序与自定义图标。

### 3. RSS 订阅与网页 AI 提纯独立页（`/rss`）
- **多源兼容抓取**：原生支持 RSS 2.0、Atom、JSON Feed 1.1；粘贴普通网站 URL 可自动嗅探 `<link rel="alternate">` 订阅源；针对没有提供 RSS 的快讯/新闻页，支持 DOM 卡片与 JSON-LD `ItemList` 智能抓取，并支持 `.opml` 批量导入。
- **定时后台同步**：服务端后台每 30 分钟自动拉取已启用的订阅源并更新未读状态。
- **云端 AI 提纯入库 + 本地兜底**：一键调用已配置的云端 AI（OpenAI / Gemini / DeepSeek 等兼容接口）生成中文摘要、关键要点并自动打标签存入 Blinko 笔记；当网络或模型配额受限时自动降级为本地规则提取并展示原因诊断。

### 4. 个人账单与 Excel 公式表格（`/bills` & `/bill-share`）
- **类 Excel 公式引擎**：支持 `SUM`、`SUMIF`、`IF`、`ROUND`、`ABS` 等表达式计算、循环引用检测（`#CIRC!`）与除零保护（`#DIV/0!`）；拖拽重排或智能插入行/列时自动重映射公式引用与 `$` 绝对锚点。
- **高效编辑与多币种**：支持 `TSV` 剪贴板粘贴、单格扩充多格填充、自动扩展行数、CSV 导入导出，以及人民币、美元（`$`）、USDT（`U`）与自定义币种统计汇总。
- **可控分享协作**：支持生成只读或协作提审分享链接（`/bill-share`），访客提交修改建议后由所有者对比差异并审核合并。

### 5. 加密资产与链上流水追踪（`/crypto` & `/crypto-share`）
- **多平台与自定义时区**：内置多平台账本切换与多币种资产管理，支持在任意 IANA 时区（如 `Asia/Shanghai` / `America/New_York`）下精确切换并按日汇总收支。
- **链上地址同步**：支持比特币（BTC UTXO）及主流链（如 ERC20 / TRC20 / SOL / 自定义 RPC 与 EVM 内部交易）同步配置、交易对手方浏览器直达链接与 USD 实时/手动定价。
- **安全协作分享**：支持生成加密资产面板的只读与协作审核分享页面（`/crypto-share`）。

### 6. 零知识端到端加密密码保险箱（`/vault`）
- **纯客户端加密**：使用浏览器 `WebCrypto` 在本地完成 **Argon2id + AES-256-GCM** 加解密，分组名称与条目密文均在客户端加密后再上传，服务端仅保存密文。
- **24 位离线恢复密钥**：初始化保险箱时生成 24 位恢复密钥，忘记主密码时可在本地无损重设而不丢失已有密文。
- **防爆破与便捷运维**：连续输错 5 次主密码服务端自动锁定 15 分钟；支持复制密码 30 秒自动清空剪贴板、空闲自动上锁、Chrome / Bitwarden CSV 导入以及加密备份导入导出。

### 7. Obsidian Vault 自动同步与一键直达（`/settings?tab=obsidian`）
- **本机库自动探测**：支持自动读取本机 Obsidian 配置文件并一键填入默认 Vault（如 `/Users/woker/Documents/Obsidian Vault`）。
- **增量同步与附件重写**：开启后，新建/编辑闪念卡片、长文笔记及 RSS/网页 AI 提纯文章时自动导出为带 YAML Frontmatter 的 `.md` 文件，支持按类别（`闪念`、`笔记`、`待办`、`RSS与网页`）分目录整理，并将本地图片/附件复制至 `assets/` 同时重写 Markdown 引用路径；标题变更自动重命名旧文件不产生重复副本。
- **一键唤起 Obsidian**：支持在设置页、任意笔记菜单以及 RSS 提纯结果卡片点击「在 Obsidian 打开」，自动同步最新内容并通过 `obsidian://open` 协议在桌面端直接定位该文档。

### 8. 全局右侧常驻工具栏 & `⌘K` 快捷检索
右侧工具抽屉可在任意页面随时呼出（支持 `⌘K` 快速检索开启）：
- **7 个内置效率工具**：`JSON 格式化`、`时间戳转换`、`Base64 / URL`、`二维码生成`、`科学计算器`、`单位与汇率`、`颜色与取色（支持屏幕吸管）`。
- **自定义网页工具**：可添加任意常用网页工具，支持图标拖拽排序、右键编辑删除及位置锁定。

### 9. 体验与基础能力增强
- **桌面 Logo 与名称自定义（`/settings?tab=branding`）**：支持在设置中上传或截图裁剪方形图标、修改应用名称，并实时更新 macOS 桌面端 Dock 图标、窗口标题、启动闪屏与 `.app` Bundle 图标（`.icns`）和 `Info.plist`，同时可联动网页标题、Favicon、登录页与关于页。
- **头像截图级裁剪上传**：上传头像时支持类似系统截图工具的任意四向拖拽框选、四角缩放、平滑放大居中及 90° 旋转裁剪（`AvatarCropUploadModal`）。
- **资源库嵌套文件夹上传**：支持上传目录及嵌套子目录路径管理、重命名、移动与权限隔离。
- **AI 模型配置扩展**：补充 Gemini 3 / 4 系列模型模板、自动模型列表兼容与直连/配额诊断提示。

---

## 🚀 快速开始

### 方式一：打包 Apple Silicon Mac 独立桌面版（`.dmg`）

仓库内置完整 macOS 原生封装流程（Swift `WKWebView` 壳 + 内嵌 `bun` + 内嵌精简版 `PostgreSQL`），无需目标机器安装 Node / Bun / Docker / Rust，打开 App 即启动服务，关闭窗口即自动停库停止后台，不增加开机自启项。

> 运行环境要求：Apple Silicon Mac（M1–M4，macOS 13.0+），需已安装 `bun` 与 Xcode Command Line Tools（`swiftc`、`codesign`、`hdiutil`）。

```bash
./scripts/macos/build-dmg.sh
```

执行完成后将在 `release/` 目录生成可分发的独立安装包：
- `release/Blinko-Workbench-1.8.9-arm64.dmg`
- 默认自动安装到 `/Applications/Blinko Workbench.app`（设置环境变量 `SKIP_APP_INSTALL=1` 可仅生成 `.dmg` 不覆盖本地应用）。
- 本地桌面版数据目录默认保存在：`~/Library/Application Support/BlinkoWorkbench/`。

### 方式二：Docker Compose 生产部署（NAS / 云服务器 VPS）

> [!IMPORTANT]
> 密码保险箱依赖浏览器的 `WebCrypto` 接口，非 `localhost` 场景下 **必须通过 HTTPS 域名访问**（建议使用 Caddy、Nginx Proxy Manager、Cloudflare Tunnel 或 Tailscale HTTPS 反向代理）。

```bash
cp .env.workbench.example .env.prod
# 修改 .env.prod 中的 NEXTAUTH_URL、NEXT_PUBLIC_BASE_URL、NEXTAUTH_SECRET 与 POSTGRES_PASSWORD

docker compose -f docker-compose.workbench.yml --env-file .env.prod up -d --build
```

### 方式三：本地开发与调试运行

```bash
# 1. 启动本地开发用 PostgreSQL 14 容器（映射 127.0.0.1:5435）
docker compose -f docker-compose.dev-db.yml up -d

# 2. 安装依赖、生成 Prisma Client 并执行数据库迁移
bun install
bun run prisma:generate
bun run prisma:migrate:deploy

# 3. 使用一键管理脚本启停本地服务（默认访问 http://localhost:1111）
./workbench.sh start    # 启动数据库并后台运行服务端
./workbench.sh status   # 查看数据库容器与服务状态
./workbench.sh logs     # 查看实时运行日志
./workbench.sh stop     # 停止服务端 Web 进程
```

---

## 🧪 构建与测试

```bash
# 构建前端页面与服务端生产产物
bunx turbo run build:web

# 运行工作台 10 组核心单测与 PostgreSQL 集成测试
bun --env-file=.env test server/__tests__/workbench/
```

测试覆盖：AI 模型模板选择、位置锁定与偏好持久化、Excel 公式引擎、tRPC 路由端到端集成、RSS/网页抓取与 AI 提纯兜底、零知识加密与 5 次锁定防爆破、多链资产追踪与时区统计、头像裁剪几何引擎、资源目录上传等。

---

## 📁 项目结构说明

```text
├── app/src/workbench/          # 工作台前端页面、组件、Hooks 与 7 个内置工具
├── server/workbench/           # 工作台 tRPC 路由、RSS 定时任务、账单/加密追踪服务
├── shared/workbench/           # 前后端共享公式引擎、加密算法、资产解析与裁剪几何逻辑
├── prisma/migrations/          # 数据库迁移脚本（含 20261206* 工作台系列表结构）
├── scripts/macos/              # Apple Silicon macOS .app/.dmg 原生封装与内置库引导脚本
├── server/__tests__/workbench/ # 工作台单元测试与集成测试套件
├── docker-compose.workbench.yml# 生产 / NAS / VPS 一键编排
├── docker-compose.dev-db.yml   # 本地开发 PostgreSQL 容器配置
├── workbench.sh                # 本地工作台启停与日志查看脚本
└── WORKBENCH_GUIDE.md          # 详细日常使用与数据迁移手册
```

---

## 🔄 致谢与上游同步

本项目基于优秀开源项目 [`blinkospace/blinko`](https://github.com/blinkospace/blinko) 二次开发，遵循原项目 **GNU General Public License v3.0（GPL-3.0）** 开源协议（详见 [LICENSE](./LICENSE)）。

如需同步 Blinko 官方上游更新，可执行：

```bash
git remote add upstream https://github.com/blinkospace/blinko.git 2>/dev/null || true
git fetch upstream
git merge upstream/main
bun install
bun run prisma:generate
bun run prisma:migrate:deploy
```
