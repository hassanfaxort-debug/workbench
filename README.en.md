<div align="center">

<img style="border-radius:20px;margin-bottom:20px" src="./app/public/home.png" alt="Blinko Workbench" width="760" />

# Blinko Workbench

**Modular AI Note-Taking & All-in-One Personal Productivity Workbench**  
Built on top of [`blinkospace/blinko`](https://github.com/blinkospace/blinko) (`v1.8.9`) with cleanly isolated workbench modules under `app/src/workbench/`, `server/workbench/`, and `shared/workbench/`.

[简体中文](./README.md) • [English](./README.en.md) • [Usage & Migration Guide (ZH)](./WORKBENCH_GUIDE.md) • [Upstream Blinko](https://github.com/blinkospace/blinko)

</div>

---

## Key Extensions Over Upstream Blinko

- **Today Workbench (`/workbench`)**: Quick capture bar switching between flashcard notes and full Markdown notes (`⌘ + Enter`), priority-based enhanced todos with recurrence (`daily` / `weekdays` / `weekly` / `monthly`), customizable module ordering, and item position locking.
- **Bookmarks & Quick Launch (`/bookmarks`)**: Dedicated bookmark hub with automatic website title/favicon fetching and custom group organization.
- **RSS Reader & Webpage AI Distillation (`/rss`)**: Supports RSS 2.0, Atom, JSON Feed 1.1, auto-discovery from regular URLs, HTML newsflash & JSON-LD `ItemList` extraction fallback, `.opml` import, 30-minute background polling, and one-click AI distillation into Blinko notes (with local fallback extraction and diagnostics when cloud AI is unavailable).
- **Bills & Excel Formula Spreadsheet (`/bills`, `/bill-share`)**: Custom row/column reordering with live Excel formula remapping (`SUM`, `SUMIF`, `IF`, `ROUND`, `ABS`, `$` anchors, cycle & division-by-zero guards), TSV clipboard paste/fill, CSV import/export, multi-currency summaries, and guest view/review-approval sharing.
- **Crypto Portfolio & On-Chain Tracker (`/crypto`, `/crypto-share`)**: Multi-platform ledgers, timezone-accurate daily summaries (`Asia/Shanghai`, `America/New_York`, etc.), BTC UTXO & EVM/TRC20/SOL address sync configs, explorer links, USD pricing, and shareable review links.
- **Zero-Knowledge Encrypted Vault (`/vault`)**: Client-side WebCrypto (`Argon2id` + `AES-256-GCM`) encryption for both entries and custom groups, 24-character recovery key, clipboard auto-clear, Chrome/Bitwarden CSV import, encrypted backup export, and 15-minute lockout after 5 failed attempts.
- **Obsidian Vault Sync & Deep Link (`/settings?tab=obsidian`)**: Auto-detects local Obsidian vaults, exports new/edited Blinko notes and RSS/Web AI distillations as clean Markdown with YAML frontmatter into categorized subfolders, copies local attachments into `assets/`, and adds one-click "Open in Obsidian" (`obsidian://open`) actions across cards and RSS items.
- **Global Floating Toolbar & `⌘K` Launcher**: Built-in `JSON Formatter`, `Timestamp Converter`, `Base64 / URL Codec`, `QR Code Generator`, `Scientific Calculator`, `Unit & FX Converter`, and `Color Picker / Converter`, plus custom web tools.
- **Desktop Branding Customizer (`/settings?tab=branding`)**: Customize the desktop app name and crop/upload a square logo with live preview—updates macOS Dock icon, window title, splash screen, `.icns` / `Info.plist` metadata inside `.app`, and optionally web favicon/title/login page.
- **Core Enhancements**: Interactive region-selection avatar cropping (`AvatarCropUploadModal`), nested folder resource uploads, and expanded Gemini 3/4 model templates & error diagnostics.
- **Apple Silicon Standalone macOS Packaging (`scripts/macos/`)**: Self-contained `.app` & `.dmg` builder bundling a native Swift `WKWebView` shell, `bun`, and thinned `arm64` embedded PostgreSQL—no external runtime or background autostart agent required.

---

## Quick Start

### 1. Build Standalone macOS `.dmg` (Apple Silicon M1–M4, macOS 13+)

```bash
./scripts/macos/build-dmg.sh
```

Output: `release/Blinko-Workbench-1.8.9-arm64.dmg` (user data stored in `~/Library/Application Support/BlinkoWorkbench/`).

### 2. Docker Compose Deployment (NAS / VPS)

> **Security Requirement**: WebCrypto requires a secure context (`localhost` or `https://`). Always serve public deployments over HTTPS.

```bash
cp .env.workbench.example .env.prod
# Edit .env.prod with your HTTPS URL, NEXTAUTH_SECRET, and POSTGRES_PASSWORD
docker compose -f docker-compose.workbench.yml --env-file .env.prod up -d --build
```

### 3. Local Development

```bash
docker compose -f docker-compose.dev-db.yml up -d
bun install
bun run prisma:generate
bun run prisma:migrate:deploy
./workbench.sh start
```

### Build & Tests

```bash
bunx turbo run build:web
bun --env-file=.env test server/__tests__/workbench/
```

---

## License & Attribution

Licensed under **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](./LICENSE).  
Thanks to [`blinkospace/blinko`](https://github.com/blinkospace/blinko) for the upstream foundation.
