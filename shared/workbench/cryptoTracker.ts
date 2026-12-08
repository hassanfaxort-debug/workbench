export type CryptoDirection = 'receive' | 'send';

export type CryptoShareMode = 'view' | 'approval' | 'edit';

export type CryptoSyncProtocol =
  | 'auto'
  | 'btc_esplora'
  | 'evm_blockscout'
  | 'tron_trongrid'
  | 'solana_rpc'
  | 'evm_rpc'
  | 'manual';

export interface CryptoAssetSyncConfig {
  protocol: CryptoSyncProtocol;
  apiUrl?: string;
  contractAddress?: string;
  explorerBaseUrl?: string;
  apiKey?: string;
}

export interface CryptoSyncSourcePreset {
  id: string;
  label: string;
  description: string;
  network?: string;
  decimals?: number;
  syncConfig: CryptoAssetSyncConfig;
}

export const CRYPTO_SYNC_SOURCE_PRESETS: CryptoSyncSourcePreset[] = [
  {
    id: 'auto',
    label: '自动识别（按币种代号与网络）',
    description: '自动匹配 BTC / ETH / USDT / USDC / BNB / SOL 等常见链上来源',
    syncConfig: { protocol: 'auto' },
  },
  {
    id: 'usdc_erc20',
    label: 'USDC · 以太坊主网 (ERC-20 · Blockscout)',
    description: 'Ethereum 主网原生 ERC-20 USDC 合约，同步余额与实时转账记录',
    network: 'ERC-20',
    decimals: 6,
    syncConfig: {
      protocol: 'evm_blockscout',
      apiUrl: 'https://eth.blockscout.com/api/v2',
      contractAddress: '0xA0b86991c6218b36c1d19D4a2E9Eb0cE3606eB48',
      explorerBaseUrl: 'https://eth.blockscout.com/address/',
    },
  },
  {
    id: 'usdc_trc20',
    label: 'USDC · 波场链 (TRC-20 · TronGrid)',
    description: 'TRON 主网 TRC-20 USDC 合约，同步余额与转账明细',
    network: 'TRON',
    decimals: 6,
    syncConfig: {
      protocol: 'tron_trongrid',
      apiUrl: 'https://api.trongrid.io/v1',
      contractAddress: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8',
      explorerBaseUrl: 'https://tronscan.org/#/address/',
    },
  },
  {
    id: 'usdc_sol',
    label: 'USDC · Solana (SPL · Solana RPC)',
    description: 'Solana SPL USDC Mint，同步余额与近期转账流水',
    network: 'Solana',
    decimals: 6,
    syncConfig: {
      protocol: 'solana_rpc',
      apiUrl: 'https://api.mainnet-beta.solana.com',
      contractAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      explorerBaseUrl: 'https://solscan.io/account/',
    },
  },
  {
    id: 'usdc_arb',
    label: 'USDC · Arbitrum (EVM JSON-RPC)',
    description: 'Arbitrum One 原生 USDC 合约，查询实时余额与近期 Transfer 日志',
    network: 'Arbitrum',
    decimals: 6,
    syncConfig: {
      protocol: 'evm_rpc',
      apiUrl: 'https://arb1.arbitrum.io/rpc',
      contractAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      explorerBaseUrl: 'https://arbiscan.io/address/',
    },
  },
  {
    id: 'usdc_base',
    label: 'USDC · Base (EVM JSON-RPC)',
    description: 'Base 主网原生 USDC 合约，查询实时余额与近期 Transfer 日志',
    network: 'Base',
    decimals: 6,
    syncConfig: {
      protocol: 'evm_rpc',
      apiUrl: 'https://base-rpc.publicnode.com',
      contractAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      explorerBaseUrl: 'https://basescan.org/address/',
    },
  },
  {
    id: 'usdc_bsc',
    label: 'USDC · BSC 币安链 (BEP-20 · EVM RPC)',
    description: 'BSC BEP-20 USDC 合约，查询实时余额与近期 Transfer 日志',
    network: 'BSC',
    decimals: 18,
    syncConfig: {
      protocol: 'evm_rpc',
      apiUrl: 'https://bsc-dataseed.binance.org',
      contractAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
      explorerBaseUrl: 'https://bscscan.com/address/',
    },
  },
  {
    id: 'btc_esplora',
    label: 'Bitcoin / Esplora (Mempool / 自定义节点)',
    description: 'BTC UTXO 余额与交易流（默认 Mempool.space，可改自建 Esplora API）',
    network: 'Bitcoin',
    decimals: 8,
    syncConfig: {
      protocol: 'btc_esplora',
      apiUrl: 'https://mempool.space/api',
      explorerBaseUrl: 'https://mempool.space/address/',
    },
  },
  {
    id: 'evm_blockscout',
    label: '自定义 EVM Blockscout v2 API (ETH / ERC-20)',
    description: '支持填写任意 Blockscout v2 API 地址与代币合约地址',
    syncConfig: {
      protocol: 'evm_blockscout',
      apiUrl: 'https://eth.blockscout.com/api/v2',
    },
  },
  {
    id: 'evm_rpc',
    label: '自定义 EVM JSON-RPC (Polygon / OP / 私有节点)',
    description: '支持任意 EVM RPC 节点 URL 与 ERC-20 合约地址',
    syncConfig: {
      protocol: 'evm_rpc',
      apiUrl: 'https://polygon-bor-rpc.publicnode.com',
    },
  },
  {
    id: 'tron_trongrid',
    label: '自定义 TRON / TRC-20 (TronGrid)',
    description: '波场 TRX 或自定义 TRC-20 合约地址',
    syncConfig: {
      protocol: 'tron_trongrid',
      apiUrl: 'https://api.trongrid.io/v1',
    },
  },
  {
    id: 'solana_rpc',
    label: '自定义 Solana / SPL (Solana RPC)',
    description: 'SOL 或任意 Solana SPL Mint 代币合约',
    syncConfig: {
      protocol: 'solana_rpc',
      apiUrl: 'https://api.mainnet-beta.solana.com',
    },
  },
  {
    id: 'manual',
    label: '仅手动记账（不同步链上）',
    description: '仅在平台内手动录入流水，不发起链上浏览器请求',
    syncConfig: { protocol: 'manual' },
  },
];

export type CryptoAssetColor =
  | 'amber'
  | 'indigo'
  | 'emerald'
  | 'teal'
  | 'yellow'
  | 'violet'
  | 'blue'
  | 'rose'
  | 'slate';

export interface CryptoAssetItem {
  id: string;
  symbol: string;
  name: string;
  network?: string;
  color: CryptoAssetColor;
  decimals: number;
  syncConfig?: CryptoAssetSyncConfig;
  coingeckoId?: string;
  manualUsdPrice?: number;
}

export interface CryptoUsdQuote {
  assetId: string;
  symbol: string;
  usdPrice: number;
  source: string;
  updatedAt: string;
}

export type CryptoEntrySource = 'manual' | 'chain';

export interface CryptoAddressChainStats {
  provider: string;
  confirmedReceive: number;
  confirmedSend: number;
  confirmedBalance: number;
  unconfirmedReceive: number;
  unconfirmedSend: number;
  unconfirmedDelta: number;
  totalTxCount: number;
  unconfirmedTxCount: number;
  syncedTxCount: number;
  lastSyncedAt: string;
  syncError?: string;
  explorerUrl?: string;
}

export interface CryptoTrackedAddress {
  id: string;
  assetId: string;
  address: string;
  label?: string;
  syncConfigOverride?: CryptoAssetSyncConfig;
  chainStats?: CryptoAddressChainStats;
}

export interface CryptoTransferEntry {
  id: string;
  assetId: string;
  direction: CryptoDirection;
  amount: string;
  /** ISO-8601 UTC timestamp string so summaries dynamically adapt to any selected timezone. */
  occurredAt: string;
  trackedAddressId?: string;
  source?: CryptoEntrySource;
  confirmationsStatus?: 'confirmed' | 'mempool';
  feeAmount?: string;
  counterParty?: string;
  txHash?: string;
  note?: string;
}

export interface CryptoPlatformRecord {
  id: number;
  name: string;
  notes: string;
  trackedAssetIds: string[];
  addresses: CryptoTrackedAddress[];
  entries: CryptoTransferEntry[];
  sortOrder: number;
  updatedAt: string;
}

export interface CryptoAssetSummaryRow {
  assetId: string;
  symbol: string;
  name: string;
  network?: string;
  color: CryptoAssetColor;
  decimals: number;
  totalReceive: number;
  totalSend: number;
  netBalance: number;
  todayReceive: number;
  todaySend: number;
  totalCount: number;
  todayCount: number;
}

export interface CryptoChangeDiffItem {
  kind:
    | 'platform_name'
    | 'tracked_coins'
    | 'address_added'
    | 'address_updated'
    | 'address_removed'
    | 'entry_added'
    | 'entry_updated'
    | 'entry_removed';
  label: string;
  before?: string;
  after?: string;
}

export interface CryptoTimezonePreset {
  id: string;
  label: string;
  region: 'Asia' | 'US' | 'Europe' | 'Global';
}

export const DEFAULT_CRYPTO_TIMEZONE = 'Asia/Shanghai';

export const CRYPTO_TIMEZONE_PRESETS: CryptoTimezonePreset[] = [
  {
    id: 'Asia/Shanghai',
    label: '中国时间 · 北京/上海 (UTC+8)',
    region: 'Asia',
  },
  {
    id: 'America/New_York',
    label: '美东时间 · 纽约 (EST/EDT)',
    region: 'US',
  },
  {
    id: 'America/Chicago',
    label: '美中时间 · 芝加哥 (CST/CDT)',
    region: 'US',
  },
  {
    id: 'America/Denver',
    label: '美山时间 · 丹佛 (MST/MDT)',
    region: 'US',
  },
  {
    id: 'America/Los_Angeles',
    label: '美西时间 · 洛杉矶 (PST/PDT)',
    region: 'US',
  },
  {
    id: 'America/Phoenix',
    label: '美西无夏令时 · 凤凰城 (MST)',
    region: 'US',
  },
  {
    id: 'UTC',
    label: '世界协调时间 (UTC)',
    region: 'Global',
  },
  {
    id: 'Europe/London',
    label: '英国时间 · 伦敦 (GMT/BST)',
    region: 'Europe',
  },
  {
    id: 'Asia/Hong_Kong',
    label: '中国香港时间 (HKT)',
    region: 'Asia',
  },
  {
    id: 'Asia/Tokyo',
    label: '日本时间 · 东京 (JST)',
    region: 'Asia',
  },
  {
    id: 'Asia/Singapore',
    label: '新加坡时间 (SGT)',
    region: 'Asia',
  },
];

export const DEFAULT_CRYPTO_ASSETS: CryptoAssetItem[] = [
  {
    id: 'coin_btc',
    symbol: 'BTC',
    name: 'Bitcoin',
    network: 'Bitcoin',
    color: 'amber',
    decimals: 8,
  },
  {
    id: 'coin_eth',
    symbol: 'ETH',
    name: 'Ethereum',
    network: 'ERC-20',
    color: 'indigo',
    decimals: 6,
  },
  {
    id: 'coin_usdt_trc20',
    symbol: 'USDT-TRC20',
    name: 'Tether (TRC20)',
    network: 'TRON',
    color: 'emerald',
    decimals: 2,
  },
  {
    id: 'coin_usdt_erc20',
    symbol: 'USDT-ERC20',
    name: 'Tether (ERC20)',
    network: 'Ethereum',
    color: 'teal',
    decimals: 2,
  },
  {
    id: 'coin_bnb',
    symbol: 'BNB',
    name: 'BNB',
    network: 'BSC',
    color: 'yellow',
    decimals: 4,
  },
  {
    id: 'coin_sol',
    symbol: 'SOL',
    name: 'Solana',
    network: 'Solana',
    color: 'violet',
    decimals: 4,
  },
];

const VALID_COLORS = new Set<CryptoAssetColor>([
  'amber',
  'indigo',
  'emerald',
  'teal',
  'yellow',
  'violet',
  'blue',
  'rose',
  'slate',
]);

export function isValidIanaTimeZone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function sanitizeCryptoTimeZone(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_CRYPTO_TIMEZONE;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) return DEFAULT_CRYPTO_TIMEZONE;
  return isValidIanaTimeZone(trimmed) ? trimmed : DEFAULT_CRYPTO_TIMEZONE;
}

const VALID_SYNC_PROTOCOLS = new Set<CryptoSyncProtocol>([
  'auto',
  'btc_esplora',
  'evm_blockscout',
  'tron_trongrid',
  'solana_rpc',
  'evm_rpc',
  'manual',
]);

export function sanitizeCryptoSyncConfig(
  raw: unknown,
): CryptoAssetSyncConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const protocol = VALID_SYNC_PROTOCOLS.has(o.protocol as CryptoSyncProtocol)
    ? (o.protocol as CryptoSyncProtocol)
    : 'auto';
  const cleanUrl = (v: unknown) => {
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    if (!t || !/^https?:\/\/[^\s]+$/i.test(t)) return undefined;
    return t.slice(0, 260).replace(/\/+$/, '');
  };
  const cleanExplorer = (v: unknown) => {
    if (typeof v !== 'string') return undefined;
    const t = v.trim();
    if (!t || !/^https?:\/\/[^\s]+$/i.test(t)) return undefined;
    return t.slice(0, 260);
  };
  const contractAddress =
    typeof o.contractAddress === 'string' && o.contractAddress.trim()
      ? o.contractAddress.trim().slice(0, 140)
      : undefined;
  const apiKey =
    typeof o.apiKey === 'string' && o.apiKey.trim()
      ? o.apiKey.trim().slice(0, 160)
      : undefined;
  const apiUrl = cleanUrl(o.apiUrl);
  const explorerBaseUrl = cleanExplorer(o.explorerBaseUrl);

  if (
    protocol === 'auto' &&
    !apiUrl &&
    !contractAddress &&
    !explorerBaseUrl &&
    !apiKey
  ) {
    return undefined;
  }
  return {
    protocol,
    apiUrl,
    contractAddress,
    explorerBaseUrl,
    apiKey,
  };
}

export function sanitizeCryptoAssets(raw: unknown): CryptoAssetItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_CRYPTO_ASSETS.map((a) => ({ ...a }));
  }
  const seenIds = new Set<string>();
  const seenSymbols = new Set<string>();
  const result: CryptoAssetItem[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const symbol =
      typeof obj.symbol === 'string'
        ? obj.symbol.trim().toUpperCase().slice(0, 24)
        : '';
    if (!symbol || seenSymbols.has(symbol)) continue;
    seenSymbols.add(symbol);

    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 64)
        : `coin_${symbol.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const name =
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim().slice(0, 40)
        : symbol;
    const network =
      typeof obj.network === 'string' && obj.network.trim()
        ? obj.network.trim().slice(0, 30)
        : undefined;
    const color = VALID_COLORS.has(obj.color as CryptoAssetColor)
      ? (obj.color as CryptoAssetColor)
      : 'blue';
    const rawDecimals = Number(obj.decimals);
    const decimals =
      Number.isInteger(rawDecimals) && rawDecimals >= 0 && rawDecimals <= 8
        ? rawDecimals
        : 4;
    const syncConfig = sanitizeCryptoSyncConfig(obj.syncConfig);
    const coingeckoId =
      typeof obj.coingeckoId === 'string' && /^[a-z0-9-]+$/i.test(obj.coingeckoId.trim())
        ? obj.coingeckoId.trim().toLowerCase().slice(0, 80)
        : undefined;
    const rawManualUsd = Number(obj.manualUsdPrice);
    const manualUsdPrice =
      Number.isFinite(rawManualUsd) && rawManualUsd > 0
        ? Math.round(rawManualUsd * 1e8) / 1e8
        : undefined;

    result.push({
      id,
      symbol,
      name,
      network,
      color,
      decimals,
      syncConfig,
      coingeckoId,
      manualUsdPrice,
    });
  }

  return result.length > 0
    ? result
    : DEFAULT_CRYPTO_ASSETS.map((a) => ({ ...a }));
}

export function sanitizeTrackedAssetIds(
  raw: unknown,
  assets: CryptoAssetItem[],
): string[] {
  if (!Array.isArray(raw)) return [];
  const validIds = new Set(assets.map((a) => a.id));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed) || !validIds.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function sanitizeChainStats(raw: unknown): CryptoAddressChainStats | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const provider =
    typeof o.provider === 'string' && o.provider.trim()
      ? o.provider.trim().slice(0, 40)
      : 'on-chain';
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const int = (v: unknown) => Math.max(0, Math.floor(num(v)));
  const lastSyncedAt =
    typeof o.lastSyncedAt === 'string' && !Number.isNaN(Date.parse(o.lastSyncedAt))
      ? new Date(o.lastSyncedAt).toISOString()
      : new Date().toISOString();
  return {
    provider,
    confirmedReceive: Math.max(0, num(o.confirmedReceive)),
    confirmedSend: Math.max(0, num(o.confirmedSend)),
    confirmedBalance: num(o.confirmedBalance),
    unconfirmedReceive: Math.max(0, num(o.unconfirmedReceive)),
    unconfirmedSend: Math.max(0, num(o.unconfirmedSend)),
    unconfirmedDelta: num(o.unconfirmedDelta),
    totalTxCount: int(o.totalTxCount),
    unconfirmedTxCount: int(o.unconfirmedTxCount),
    syncedTxCount: int(o.syncedTxCount),
    lastSyncedAt,
    syncError:
      typeof o.syncError === 'string' && o.syncError.trim()
        ? o.syncError.trim().slice(0, 200)
        : undefined,
    explorerUrl:
      typeof o.explorerUrl === 'string' && /^https?:\/\//.test(o.explorerUrl)
        ? o.explorerUrl.trim().slice(0, 240)
        : undefined,
  };
}

export function sanitizeTrackedAddresses(
  raw: unknown,
  assets: CryptoAssetItem[],
): CryptoTrackedAddress[] {
  if (!Array.isArray(raw)) return [];
  const validAssetIds = new Set(assets.map((a) => a.id));
  const out: CryptoTrackedAddress[] = [];
  const seenIds = new Set<string>();
  const seenCoinAddr = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const assetId =
      typeof obj.assetId === 'string' ? obj.assetId.trim().slice(0, 64) : '';
    const address =
      typeof obj.address === 'string' ? obj.address.trim().slice(0, 160) : '';
    if (!assetId || !address || !validAssetIds.has(assetId)) continue;

    const coinAddrKey = `${assetId}:${address.toLowerCase()}`;
    if (seenCoinAddr.has(coinAddrKey)) continue;
    seenCoinAddr.add(coinAddrKey);

    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `addr_${Date.now()}_${i}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 60)
        : undefined;
    const syncConfigOverride = sanitizeCryptoSyncConfig(obj.syncConfigOverride);

    out.push({
      id,
      assetId,
      address,
      label,
      syncConfigOverride,
      chainStats: sanitizeChainStats(obj.chainStats),
    });
  }

  return out;
}

export function sanitizeCryptoEntries(raw: unknown): CryptoTransferEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: CryptoTransferEntry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim().slice(0, 80)
        : `tx_${Date.now()}_${i}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const assetId =
      typeof obj.assetId === 'string' ? obj.assetId.trim().slice(0, 64) : '';
    if (!assetId) continue;

    const direction: CryptoDirection =
      obj.direction === 'send' ? 'send' : 'receive';

    const numAmt = Number(obj.amount);
    if (!Number.isFinite(numAmt) || numAmt < 0) continue;
    const amount =
      typeof obj.amount === 'string' && obj.amount.trim()
        ? obj.amount.trim()
        : String(numAmt);

    const dt =
      typeof obj.occurredAt === 'string' && !Number.isNaN(Date.parse(obj.occurredAt))
        ? new Date(obj.occurredAt).toISOString()
        : new Date().toISOString();

    const trackedAddressId =
      typeof obj.trackedAddressId === 'string' && obj.trackedAddressId.trim()
        ? obj.trackedAddressId.trim().slice(0, 80)
        : undefined;
    const source: CryptoEntrySource | undefined =
      obj.source === 'chain'
        ? 'chain'
        : obj.source === 'manual'
          ? 'manual'
          : undefined;
    const confirmationsStatus =
      obj.confirmationsStatus === 'confirmed'
        ? 'confirmed'
        : obj.confirmationsStatus === 'mempool'
          ? 'mempool'
          : undefined;
    const feeAmount =
      typeof obj.feeAmount === 'string' && obj.feeAmount.trim()
        ? obj.feeAmount.trim().slice(0, 40)
        : undefined;
    const counterParty =
      typeof obj.counterParty === 'string' && obj.counterParty.trim()
        ? obj.counterParty.trim().slice(0, 120)
        : undefined;
    const txHash =
      typeof obj.txHash === 'string' && obj.txHash.trim()
        ? obj.txHash.trim().slice(0, 120)
        : undefined;
    const note =
      typeof obj.note === 'string' && obj.note.trim()
        ? obj.note.trim().slice(0, 200)
        : undefined;

    out.push({
      id,
      assetId,
      direction,
      amount,
      occurredAt: dt,
      trackedAddressId,
      source,
      confirmationsStatus,
      feeAmount,
      counterParty,
      txHash,
      note,
    });
  }

  return out;
}

function getTimeZoneParts(
  dateInput: string | Date,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const tz = sanitizeCryptoTimeZone(timeZone);
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = fmt.formatToParts(safeDate);
  const getNum = (type: string, fallback: number) => {
    const found = parts.find((p) => p.type === type)?.value;
    const parsed = Number(found);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  return {
    year: getNum('year', safeDate.getUTCFullYear()),
    month: getNum('month', safeDate.getUTCMonth() + 1),
    day: getNum('day', safeDate.getUTCDate()),
    hour: getNum('hour', 0) % 24,
    minute: getNum('minute', 0),
    second: getNum('second', 0),
  };
}

export function getDateKeyInTimeZone(
  dateInput: string | Date,
  timeZone: string,
): string {
  const p = getTimeZoneParts(dateInput, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function formatTimeZoneDateTime(
  dateInput: string | Date,
  timeZone: string,
): { dateKey: string; timeStr: string; timeHM: string; display: string } {
  const p = getTimeZoneParts(dateInput, timeZone);
  const dateKey = `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const timeHM = `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
  const timeStr = `${timeHM}:${String(p.second).padStart(2, '0')}`;
  return {
    dateKey,
    timeStr,
    timeHM,
    display: `${dateKey} ${timeHM}`,
  };
}

/**
 * Convert a wall-clock date + time (e.g. '2026-12-06', '23:30') interpreted inside `timeZone`
 * into an accurate UTC ISO string, correctly honoring DST and US/Asia offsets.
 */
export function localWallClockToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string {
  const dm = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateStr.trim());
  const tm = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(timeStr.trim());
  if (!dm) return new Date().toISOString();

  const Y = Number(dm[1]);
  const M = Number(dm[2]);
  const D = Number(dm[3]);
  const H = tm ? Number(tm[1]) : 0;
  const Min = tm ? Number(tm[2]) : 0;
  const Sec = tm && tm[3] ? Number(tm[3]) : 0;

  const desiredWallMs = Date.UTC(Y, M - 1, D, H, Min, Sec);
  let guessMs = desiredWallMs;
  const tz = sanitizeCryptoTimeZone(timeZone);

  for (let i = 0; i < 3; i++) {
    const p = getTimeZoneParts(new Date(guessMs), tz);
    const observedWallMs = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    const delta = desiredWallMs - observedWallMs;
    if (delta === 0) break;
    guessMs += delta;
  }

  return new Date(guessMs).toISOString();
}

export function roundCryptoDecimal(val: number, decimals = 8): number {
  const factor = 10 ** Math.max(0, Math.min(8, decimals));
  return Math.round(val * factor) / factor;
}

export function formatCryptoAmount(val: number, decimals = 8): string {
  const rounded = roundCryptoDecimal(val, decimals);
  if (Math.abs(rounded) < 1e-10) return '0';
  return rounded.toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: Math.max(0, Math.min(8, decimals)),
  });
}

export function formatUsdAmount(val: number): string {
  if (!Number.isFinite(val) || Math.abs(val) < 1e-8) return '$0.00';
  const abs = Math.abs(val);
  const maxDigits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : 6;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDigits,
  });
  return val < 0 ? `-$${formatted}` : `$${formatted}`;
}

export const DEFAULT_COINGECKO_ID_BY_SYMBOL: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  USDT: 'tether',
  USDC: 'usd-coin',
  BNB: 'binancecoin',
  SOL: 'solana',
  TRX: 'tron',
  TON: 'the-open-network',
  XRP: 'ripple',
  DOGE: 'dogecoin',
  ADA: 'cardano',
  AVAX: 'avalanche-2',
  MATIC: 'polygon-ecosystem-token',
  POL: 'polygon-ecosystem-token',
  ARB: 'arbitrum',
  OP: 'optimism',
  SUI: 'sui',
  LTC: 'litecoin',
  LINK: 'chainlink',
  UNI: 'uniswap',
  DAI: 'dai',
  FDUSD: 'first-digital-usd',
  TUSD: 'true-usd',
  PEPE: 'pepe',
  SHIB: 'shiba-inu',
};

export function extractBaseCryptoSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  if (!upper) return '';
  if (upper.startsWith('USDT')) return 'USDT';
  if (upper.startsWith('USDC')) return 'USDC';
  return upper.split(/[-_\s/]/)[0] || upper;
}

export function isStablecoinAsset(asset: Pick<CryptoAssetItem, 'symbol'>): boolean {
  const base = extractBaseCryptoSymbol(asset.symbol);
  return ['USDT', 'USDC', 'DAI', 'FDUSD', 'TUSD', 'USDE', 'PYUSD'].includes(base);
}

export function resolveAssetCoinGeckoId(
  asset: Pick<CryptoAssetItem, 'symbol' | 'coingeckoId'>,
): string | undefined {
  if (asset.coingeckoId && asset.coingeckoId.trim()) {
    return asset.coingeckoId.trim().toLowerCase();
  }
  const upper = asset.symbol.trim().toUpperCase();
  if (DEFAULT_COINGECKO_ID_BY_SYMBOL[upper]) {
    return DEFAULT_COINGECKO_ID_BY_SYMBOL[upper];
  }
  const base = extractBaseCryptoSymbol(upper);
  return DEFAULT_COINGECKO_ID_BY_SYMBOL[base];
}

export function isClickableChainAddress(candidate: string | undefined): boolean {
  if (!candidate) return false;
  const s = candidate.trim();
  if (!s || /\s/.test(s)) return false;
  if (/^0x[a-fA-F0-9]{40}$/.test(s)) return true;
  if (/^(bc1|tb1)[ac-hj-np-z02-9]{11,71}$/i.test(s)) return true;
  if (/^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(s)) return true;
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(s)) return true;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return true;
  return false;
}

export function resolveExplorerAddressPrefix(
  asset?: Pick<CryptoAssetItem, 'id' | 'symbol' | 'network' | 'syncConfig'>,
  syncOverride?: CryptoAssetSyncConfig,
  addressHint?: string,
): string | undefined {
  const activeCfg =
    syncOverride && syncOverride.protocol && syncOverride.protocol !== 'auto'
      ? syncOverride
      : asset?.syncConfig && asset.syncConfig.protocol && asset.syncConfig.protocol !== 'auto'
        ? asset.syncConfig
        : undefined;

  if (activeCfg?.explorerBaseUrl) {
    return activeCfg.explorerBaseUrl;
  }

  const inferEvmRpcExplorer = (hintStr: string) => {
    const h = hintStr.toLowerCase();
    if (h.includes('arb')) return 'https://arbiscan.io/address/';
    if (h.includes('base')) return 'https://basescan.org/address/';
    if (h.includes('bsc') || h.includes('binance') || h.includes('bnb') || h.includes('bep')) {
      return 'https://bscscan.com/address/';
    }
    if (h.includes('polygon') || h.includes('matic')) return 'https://polygonscan.com/address/';
    if (h.includes('optimis')) return 'https://optimistic.etherscan.io/address/';
    return 'https://etherscan.io/address/';
  };

  if (activeCfg) {
    const apiUrl = activeCfg.apiUrl || '';
    if (activeCfg.protocol === 'btc_esplora') {
      return apiUrl.includes('blockstream')
        ? 'https://blockstream.info/address/'
        : 'https://mempool.space/address/';
    }
    if (activeCfg.protocol === 'tron_trongrid') {
      return 'https://tronscan.org/#/address/';
    }
    if (activeCfg.protocol === 'solana_rpc') {
      return 'https://solscan.io/account/';
    }
    if (activeCfg.protocol === 'evm_blockscout') {
      return apiUrl
        ? `${apiUrl.replace(/\/api\/v2\/?$/i, '').replace(/\/+$/, '')}/address/`
        : 'https://eth.blockscout.com/address/';
    }
    if (activeCfg.protocol === 'evm_rpc') {
      return inferEvmRpcExplorer(`${apiUrl} ${asset?.symbol || ''} ${asset?.network || ''}`);
    }
  }

  const addr = (addressHint || '').trim();
  const sym = (asset?.symbol || '').toUpperCase();
  const net = (asset?.network || '').toUpperCase();

  if (asset?.syncConfig?.explorerBaseUrl) {
    return asset.syncConfig.explorerBaseUrl;
  }

  if (asset?.id === 'coin_btc' || sym === 'BTC' || net.includes('BITCOIN')) {
    return 'https://mempool.space/address/';
  }
  if (
    asset?.id === 'coin_usdt_trc20' ||
    sym === 'USDT-TRC20' ||
    sym === 'TRX' ||
    net.includes('TRON') ||
    net.includes('TRC') ||
    /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr)
  ) {
    return 'https://tronscan.org/#/address/';
  }
  if (
    asset?.id === 'coin_sol' ||
    sym === 'SOL' ||
    sym.includes('SOL') ||
    net.includes('SOL')
  ) {
    return 'https://solscan.io/account/';
  }
  if (sym.includes('ARB') || net.includes('ARB')) {
    return 'https://arbiscan.io/address/';
  }
  if (sym.includes('BASE') || net.includes('BASE')) {
    return 'https://basescan.org/address/';
  }
  if (asset?.id === 'coin_bnb' || sym === 'BNB' || sym.includes('BSC') || net.includes('BSC')) {
    return 'https://bscscan.com/address/';
  }
  if (/^(bc1|tb1)[ac-hj-np-z02-9]{11,71}$/i.test(addr) || /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(addr)) {
    return 'https://mempool.space/address/';
  }
  if (
    /^0x[a-fA-F0-9]{40}$/.test(addr) ||
    asset?.id === 'coin_eth' ||
    asset?.id === 'coin_usdt_erc20' ||
    sym === 'ETH' ||
    sym.includes('USDT') ||
    sym.includes('USDC') ||
    net.includes('ERC') ||
    net.includes('ETH')
  ) {
    return 'https://eth.blockscout.com/address/';
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr)) {
    return 'https://solscan.io/account/';
  }
  return undefined;
}

export function buildExplorerAddressLink(
  address: string,
  asset?: Pick<CryptoAssetItem, 'id' | 'symbol' | 'network' | 'syncConfig'>,
  syncOverride?: CryptoAssetSyncConfig,
): string | undefined {
  const clean = address.trim();
  if (!clean) return undefined;
  const prefix = resolveExplorerAddressPrefix(asset, syncOverride, clean);
  if (!prefix) return undefined;
  if (prefix.includes('{address}')) {
    return prefix.replace('{address}', clean);
  }
  return `${prefix.replace(/\/+$/, '')}/${clean}`;
}

export function buildExplorerTxLink(
  txHash: string,
  asset?: Pick<CryptoAssetItem, 'id' | 'symbol' | 'network' | 'syncConfig'>,
  syncOverride?: CryptoAssetSyncConfig,
): string | undefined {
  const clean = txHash.trim();
  if (!clean) return undefined;
  const addrPrefix = resolveExplorerAddressPrefix(asset, syncOverride);
  if (!addrPrefix) return undefined;
  const cleanPrefix = addrPrefix.replace('{address}', '').replace(/\/+$/, '');
  if (cleanPrefix.includes('tronscan.org')) {
    return `https://tronscan.org/#/transaction/${clean}`;
  }
  if (cleanPrefix.endsWith('/account')) {
    return `${cleanPrefix.slice(0, -'/account'.length)}/tx/${clean}`;
  }
  if (cleanPrefix.endsWith('/address')) {
    return `${cleanPrefix.slice(0, -'/address'.length)}/tx/${clean}`;
  }
  return `${cleanPrefix}/tx/${clean}`;
}

export function computeCryptoSummaryForEntries(
  assetIds: string[],
  entries: CryptoTransferEntry[],
  assets: CryptoAssetItem[],
  timeZone: string,
  now: Date = new Date(),
): CryptoAssetSummaryRow[] {
  const tz = sanitizeCryptoTimeZone(timeZone);
  const todayKey = getDateKeyInTimeZone(now, tz);
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const id of assetIds) {
    if (!seen.has(id) && assetMap.has(id)) {
      seen.add(id);
      orderedIds.push(id);
    }
  }
  // Include any entry assets even if later removed from active tracking so historical numbers aren't silently dropped
  for (const e of entries) {
    if (!seen.has(e.assetId) && assetMap.has(e.assetId)) {
      seen.add(e.assetId);
      orderedIds.push(e.assetId);
    }
  }

  const acc = new Map<
    string,
    {
      totalReceive: number;
      totalSend: number;
      todayReceive: number;
      todaySend: number;
      totalCount: number;
      todayCount: number;
    }
  >();

  for (const id of orderedIds) {
    acc.set(id, {
      totalReceive: 0,
      totalSend: 0,
      todayReceive: 0,
      todaySend: 0,
      totalCount: 0,
      todayCount: 0,
    });
  }

  for (const entry of entries) {
    const bucket = acc.get(entry.assetId);
    if (!bucket) continue;
    const amt = Number(entry.amount);
    if (!Number.isFinite(amt) || amt < 0) continue;

    const entryDateKey = getDateKeyInTimeZone(entry.occurredAt, tz);
    const isToday = entryDateKey === todayKey;

    bucket.totalCount += 1;
    if (isToday) bucket.todayCount += 1;

    if (entry.direction === 'receive') {
      bucket.totalReceive += amt;
      if (isToday) bucket.todayReceive += amt;
    } else {
      bucket.totalSend += amt;
      if (isToday) bucket.todaySend += amt;
    }
  }

  return orderedIds.map((id) => {
    const meta = assetMap.get(id)!;
    const b = acc.get(id)!;
    const totalReceive = roundCryptoDecimal(b.totalReceive, meta.decimals);
    const totalSend = roundCryptoDecimal(b.totalSend, meta.decimals);
    const todayReceive = roundCryptoDecimal(b.todayReceive, meta.decimals);
    const todaySend = roundCryptoDecimal(b.todaySend, meta.decimals);
    return {
      assetId: meta.id,
      symbol: meta.symbol,
      name: meta.name,
      network: meta.network,
      color: meta.color,
      decimals: meta.decimals,
      totalReceive,
      totalSend,
      netBalance: roundCryptoDecimal(totalReceive - totalSend, meta.decimals),
      todayReceive,
      todaySend,
      totalCount: b.totalCount,
      todayCount: b.todayCount,
    };
  });
}

export function computeCryptoGlobalSummary(
  platforms: Array<{ trackedAssetIds: string[]; entries: CryptoTransferEntry[] }>,
  assets: CryptoAssetItem[],
  timeZone: string,
  now: Date = new Date(),
): CryptoAssetSummaryRow[] {
  const combinedTracked = new Set<string>();
  const combinedEntries: CryptoTransferEntry[] = [];
  for (const p of platforms) {
    for (const id of p.trackedAssetIds) combinedTracked.add(id);
    for (const e of p.entries) combinedEntries.push(e);
  }
  const orderedIds = assets
    .map((a) => a.id)
    .filter((id) => combinedTracked.has(id) || combinedEntries.some((e) => e.assetId === id));
  return computeCryptoSummaryForEntries(
    orderedIds,
    combinedEntries,
    assets,
    timeZone,
    now,
  );
}

export interface CryptoAddressEntrySummary {
  syncedReceive: number;
  syncedSend: number;
  syncedNet: number;
  todayReceive: number;
  todaySend: number;
  syncedCount: number;
  todayCount: number;
}

export function computeCryptoAddressEntrySummary(
  addressId: string,
  entries: CryptoTransferEntry[],
  timeZone: string,
  decimals = 8,
  now: Date = new Date(),
): CryptoAddressEntrySummary {
  const tz = sanitizeCryptoTimeZone(timeZone);
  const todayKey = getDateKeyInTimeZone(now, tz);
  let syncedReceive = 0;
  let syncedSend = 0;
  let todayReceive = 0;
  let todaySend = 0;
  let syncedCount = 0;
  let todayCount = 0;

  for (const e of entries) {
    if (e.trackedAddressId !== addressId) continue;
    const amt = Number(e.amount);
    if (!Number.isFinite(amt) || amt < 0) continue;
    const isToday = getDateKeyInTimeZone(e.occurredAt, tz) === todayKey;
    syncedCount += 1;
    if (isToday) todayCount += 1;
    if (e.direction === 'receive') {
      syncedReceive += amt;
      if (isToday) todayReceive += amt;
    } else {
      syncedSend += amt;
      if (isToday) todaySend += amt;
    }
  }

  const r = roundCryptoDecimal(syncedReceive, decimals);
  const s = roundCryptoDecimal(syncedSend, decimals);
  return {
    syncedReceive: r,
    syncedSend: s,
    syncedNet: roundCryptoDecimal(r - s, decimals),
    todayReceive: roundCryptoDecimal(todayReceive, decimals),
    todaySend: roundCryptoDecimal(todaySend, decimals),
    syncedCount,
    todayCount,
  };
}

export function computeCryptoPlatformDiffSummary(
  oldName: string,
  oldTrackedIds: string[],
  oldEntries: CryptoTransferEntry[],
  newName: string,
  newTrackedIds: string[],
  newEntries: CryptoTransferEntry[],
  assets: CryptoAssetItem[],
  timeZone: string = DEFAULT_CRYPTO_TIMEZONE,
  oldAddresses: CryptoTrackedAddress[] = [],
  newAddresses: CryptoTrackedAddress[] = [],
): CryptoChangeDiffItem[] {
  const diffs: CryptoChangeDiffItem[] = [];
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const formatCoinList = (ids: string[]) =>
    ids.map((id) => assetMap.get(id)?.symbol ?? id).join(', ') || '(无)';

  if (oldName !== newName) {
    diffs.push({
      kind: 'platform_name',
      label: '平台名称',
      before: oldName,
      after: newName,
    });
  }

  if (oldTrackedIds.join('|') !== newTrackedIds.join('|')) {
    diffs.push({
      kind: 'tracked_coins',
      label: '追踪币种',
      before: formatCoinList(oldTrackedIds),
      after: formatCoinList(newTrackedIds),
    });
  }

  const oldAddrById = new Map(oldAddresses.map((a) => [a.id, a]));
  const newAddrById = new Map(newAddresses.map((a) => [a.id, a]));
  const describeAddr = (a: CryptoTrackedAddress) => {
    const sym = assetMap.get(a.assetId)?.symbol ?? a.assetId;
    return `${sym}: ${a.address}${a.label ? ` (${a.label})` : ''}`;
  };

  for (const na of newAddresses) {
    const oa = oldAddrById.get(na.id);
    if (!oa) {
      diffs.push({
        kind: 'address_added',
        label: '新增追踪地址',
        after: describeAddr(na),
      });
    } else if (
      oa.address !== na.address ||
      oa.assetId !== na.assetId ||
      (oa.label || '') !== (na.label || '')
    ) {
      diffs.push({
        kind: 'address_updated',
        label: '修改追踪地址',
        before: describeAddr(oa),
        after: describeAddr(na),
      });
    }
  }
  for (const oa of oldAddresses) {
    if (!newAddrById.has(oa.id)) {
      diffs.push({
        kind: 'address_removed',
        label: '删除追踪地址',
        before: describeAddr(oa),
      });
    }
  }

  const oldById = new Map(oldEntries.map((e) => [e.id, e]));
  const newById = new Map(newEntries.map((e) => [e.id, e]));

  const describeEntry = (e: CryptoTransferEntry) => {
    const sym = assetMap.get(e.assetId)?.symbol ?? e.assetId;
    const dirLabel = e.direction === 'receive' ? '接收' : '发送';
    const dt = formatTimeZoneDateTime(e.occurredAt, timeZone).display;
    const extra = [e.counterParty, e.note].filter(Boolean).join(' · ');
    return `${sym} ${dirLabel} ${e.amount} (${dt})${extra ? ` [${extra}]` : ''}`;
  };

  for (const ne of newEntries) {
    const oe = oldById.get(ne.id);
    if (!oe) {
      diffs.push({
        kind: 'entry_added',
        label: '新增记录',
        after: describeEntry(ne),
      });
      continue;
    }
    if (
      oe.assetId !== ne.assetId ||
      oe.direction !== ne.direction ||
      String(oe.amount) !== String(ne.amount) ||
      oe.occurredAt !== ne.occurredAt ||
      (oe.counterParty || '') !== (ne.counterParty || '') ||
      (oe.txHash || '') !== (ne.txHash || '') ||
      (oe.note || '') !== (ne.note || '')
    ) {
      diffs.push({
        kind: 'entry_updated',
        label: `修改记录 (${assetMap.get(ne.assetId)?.symbol ?? ne.assetId})`,
        before: describeEntry(oe),
        after: describeEntry(ne),
      });
    }
  }

  for (const oe of oldEntries) {
    if (!newById.has(oe.id)) {
      diffs.push({
        kind: 'entry_removed',
        label: '删除记录',
        before: describeEntry(oe),
      });
    }
  }

  return diffs;
}

export function createStarterCryptoPlatforms(): Array<{
  name: string;
  notes: string;
  trackedAssetIds: string[];
  addresses: CryptoTrackedAddress[];
  entries: CryptoTransferEntry[];
  sortOrder: number;
}> {
  return [
    {
      name: 'A 平台',
      notes: '主力交易 / 热钱包地址',
      trackedAssetIds: ['coin_btc', 'coin_eth', 'coin_usdt_trc20', 'coin_sol'],
      addresses: [],
      entries: [],
      sortOrder: 0,
    },
    {
      name: 'B 平台',
      notes: '备用平台 / 链上归集',
      trackedAssetIds: ['coin_btc', 'coin_usdt_erc20', 'coin_bnb'],
      addresses: [],
      entries: [],
      sortOrder: 1,
    },
  ];
}
