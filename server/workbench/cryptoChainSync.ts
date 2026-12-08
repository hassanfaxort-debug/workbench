import {
  buildExplorerAddressLink,
  roundCryptoDecimal,
  type CryptoAddressChainStats,
  type CryptoAssetItem,
  type CryptoAssetSyncConfig,
  type CryptoSyncProtocol,
  type CryptoTrackedAddress,
  type CryptoTransferEntry,
} from '../../shared/workbench/cryptoTracker';

export interface BtcRawTxVin {
  prevout?: {
    scriptpubkey_address?: string;
    value?: number;
  } | null;
}

export interface BtcRawTxVout {
  scriptpubkey_address?: string;
  scriptpubkey_type?: string;
  value?: number;
}

export interface BtcRawTx {
  txid: string;
  fee?: number;
  vin?: BtcRawTxVin[];
  vout?: BtcRawTxVout[];
  status?: {
    confirmed?: boolean;
    block_height?: number;
    block_time?: number;
  };
}

export interface BtcAddressInfoResponse {
  address: string;
  chain_stats?: {
    funded_txo_count?: number;
    funded_txo_sum?: number;
    spent_txo_count?: number;
    spent_txo_sum?: number;
    tx_count?: number;
  };
  mempool_stats?: {
    funded_txo_count?: number;
    funded_txo_sum?: number;
    spent_txo_count?: number;
    spent_txo_sum?: number;
    tx_count?: number;
  };
}

export const KNOWN_CONTRACTS = {
  USDC_ERC20: '0xA0b86991c6218b36c1d19D4a2E9Eb0cE3606eB48',
  USDT_ERC20: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  USDT_TRC20: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
  USDC_TRC20: 'TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8',
  USDC_SOL: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  USDT_SOL: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  USDC_ARB: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  USDC_BASE: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  USDC_BSC: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
} as const;

export interface ResolvedSyncConfig {
  protocol: Exclude<CryptoSyncProtocol, 'auto'>;
  apiUrl?: string;
  contractAddress?: string;
  explorerBaseUrl?: string;
  apiKey?: string;
}

function toPlainDecimalStr(val: number, decimals: number): string {
  const safe = Math.max(0, val);
  if (!Number.isFinite(safe) || safe === 0) return '0';
  const d = Math.max(0, Math.min(8, decimals));
  const fixed = safe.toFixed(d);
  const trimmed = fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return trimmed === '' ? '0' : trimmed;
}

function satsToBtc(sats: number): number {
  return roundCryptoDecimal(sats / 1e8, 8);
}

function satsToBtcStr(sats: number): string {
  return toPlainDecimalStr(Math.max(0, sats) / 1e8, 8);
}

/**
 * Resolves the concrete chain sync protocol, explorer API URL, and token contract
 * in priority order:
 *   1. Address-level syncConfigOverride (if protocol !== 'auto')
 *   2. Coin-level asset.syncConfig (if protocol !== 'auto')
 *   3. Smart auto-inference by coin symbol / network / optional address shape
 */
export function resolveEffectiveSyncConfig(
  asset: CryptoAssetItem,
  syncOverride?: CryptoAssetSyncConfig,
  addressHint?: string,
): ResolvedSyncConfig {
  if (syncOverride && syncOverride.protocol && syncOverride.protocol !== 'auto') {
    return {
      protocol: syncOverride.protocol,
      apiUrl: syncOverride.apiUrl,
      contractAddress: syncOverride.contractAddress,
      explorerBaseUrl: syncOverride.explorerBaseUrl,
      apiKey: syncOverride.apiKey,
    };
  }
  if (
    asset.syncConfig &&
    asset.syncConfig.protocol &&
    asset.syncConfig.protocol !== 'auto'
  ) {
    return {
      protocol: asset.syncConfig.protocol,
      apiUrl: asset.syncConfig.apiUrl,
      contractAddress: asset.syncConfig.contractAddress,
      explorerBaseUrl: asset.syncConfig.explorerBaseUrl,
      apiKey: asset.syncConfig.apiKey,
    };
  }

  const sym = asset.symbol.toUpperCase();
  const net = (asset.network || '').toUpperCase();
  const addr = (addressHint || '').trim();
  const looksTron = /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr);
  const looksEvm = /^0x[a-fA-F0-9]{40}$/.test(addr);
  const looksSol =
    !looksTron && !looksEvm && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);

  if (asset.id === 'coin_btc' || sym === 'BTC' || net.includes('BITCOIN')) {
    return {
      protocol: 'btc_esplora',
      apiUrl: asset.syncConfig?.apiUrl,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://mempool.space/address/',
    };
  }

  if (
    asset.id === 'coin_usdt_trc20' ||
    sym === 'USDT-TRC20' ||
    (sym.includes('USDT') && (net.includes('TRON') || net.includes('TRC') || looksTron))
  ) {
    return {
      protocol: 'tron_trongrid',
      apiUrl: asset.syncConfig?.apiUrl || 'https://api.trongrid.io/v1',
      contractAddress:
        asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDT_TRC20,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://tronscan.org/#/address/',
    };
  }

  if (
    asset.id === 'coin_usdt_erc20' ||
    sym === 'USDT-ERC20' ||
    (sym.includes('USDT') && (net.includes('ERC') || net.includes('ETH') || looksEvm))
  ) {
    return {
      protocol: 'evm_blockscout',
      apiUrl: asset.syncConfig?.apiUrl || 'https://eth.blockscout.com/api/v2',
      contractAddress:
        asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDT_ERC20,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://eth.blockscout.com/address/',
    };
  }

  // Common USDC handling (ERC-20 default, plus TRC-20 / SPL / Arbitrum / Base / BSC auto-match!)
  if (sym === 'USDC' || sym.startsWith('USDC-') || sym.startsWith('USDC_')) {
    if (sym.includes('TRC') || net.includes('TRON') || net.includes('TRC') || looksTron) {
      return {
        protocol: 'tron_trongrid',
        apiUrl: asset.syncConfig?.apiUrl || 'https://api.trongrid.io/v1',
        contractAddress:
          asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_TRC20,
        explorerBaseUrl:
          asset.syncConfig?.explorerBaseUrl || 'https://tronscan.org/#/address/',
      };
    }
    if (sym.includes('SOL') || net.includes('SOL') || looksSol) {
      return {
        protocol: 'solana_rpc',
        apiUrl:
          asset.syncConfig?.apiUrl || 'https://api.mainnet-beta.solana.com',
        contractAddress:
          asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_SOL,
        explorerBaseUrl:
          asset.syncConfig?.explorerBaseUrl || 'https://solscan.io/account/',
      };
    }
    if (sym.includes('ARB') || net.includes('ARB')) {
      return {
        protocol: 'evm_rpc',
        apiUrl: asset.syncConfig?.apiUrl || 'https://arb1.arbitrum.io/rpc',
        contractAddress:
          asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_ARB,
        explorerBaseUrl:
          asset.syncConfig?.explorerBaseUrl || 'https://arbiscan.io/address/',
      };
    }
    if (sym.includes('BASE') || net.includes('BASE')) {
      return {
        protocol: 'evm_rpc',
        apiUrl: asset.syncConfig?.apiUrl || 'https://base-rpc.publicnode.com',
        contractAddress:
          asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_BASE,
        explorerBaseUrl:
          asset.syncConfig?.explorerBaseUrl || 'https://basescan.org/address/',
      };
    }
    if (sym.includes('BSC') || sym.includes('BEP') || net.includes('BSC')) {
      return {
        protocol: 'evm_rpc',
        apiUrl: asset.syncConfig?.apiUrl || 'https://bsc-dataseed.binance.org',
        contractAddress:
          asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_BSC,
        explorerBaseUrl:
          asset.syncConfig?.explorerBaseUrl || 'https://bscscan.com/address/',
      };
    }
    return {
      protocol: 'evm_blockscout',
      apiUrl: asset.syncConfig?.apiUrl || 'https://eth.blockscout.com/api/v2',
      contractAddress:
        asset.syncConfig?.contractAddress || KNOWN_CONTRACTS.USDC_ERC20,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://eth.blockscout.com/address/',
    };
  }

  if (asset.id === 'coin_eth' || sym === 'ETH') {
    return {
      protocol: 'evm_blockscout',
      apiUrl: asset.syncConfig?.apiUrl || 'https://eth.blockscout.com/api/v2',
      contractAddress: asset.syncConfig?.contractAddress,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://eth.blockscout.com/address/',
    };
  }

  if (asset.id === 'coin_bnb' || sym === 'BNB' || net.includes('BSC')) {
    return {
      protocol: 'evm_rpc',
      apiUrl: asset.syncConfig?.apiUrl || 'https://bsc-dataseed.binance.org',
      contractAddress: asset.syncConfig?.contractAddress,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://bscscan.com/address/',
    };
  }

  if (asset.id === 'coin_sol' || sym === 'SOL' || net.includes('SOLANA')) {
    return {
      protocol: 'solana_rpc',
      apiUrl: asset.syncConfig?.apiUrl || 'https://api.mainnet-beta.solana.com',
      contractAddress: asset.syncConfig?.contractAddress,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://solscan.io/account/',
    };
  }

  if (sym === 'TRX' || net.includes('TRON') || net.includes('TRC')) {
    return {
      protocol: 'tron_trongrid',
      apiUrl: asset.syncConfig?.apiUrl || 'https://api.trongrid.io/v1',
      contractAddress: asset.syncConfig?.contractAddress,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://tronscan.org/#/address/',
    };
  }

  if (
    net.includes('ERC') ||
    net.includes('ETH') ||
    asset.syncConfig?.contractAddress?.startsWith('0x')
  ) {
    return {
      protocol: 'evm_blockscout',
      apiUrl: asset.syncConfig?.apiUrl || 'https://eth.blockscout.com/api/v2',
      contractAddress: asset.syncConfig?.contractAddress,
      explorerBaseUrl:
        asset.syncConfig?.explorerBaseUrl || 'https://eth.blockscout.com/address/',
    };
  }

  return {
    protocol: 'manual',
  };
}

export function normalizeAndValidateCryptoAddress(
  rawAddress: string,
  asset: CryptoAssetItem,
  syncOverride?: CryptoAssetSyncConfig,
): { valid: boolean; normalized: string; error?: string } {
  const trimmed = rawAddress.trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return { valid: false, normalized: trimmed, error: '钱包地址不能为空且不能包含空格' };
  }

  const resolved = resolveEffectiveSyncConfig(asset, syncOverride, trimmed);
  if (resolved.protocol === 'btc_esplora') {
    const isBech32 = /^(bc1|tb1)[ac-hj-np-z02-9]{11,71}$/i.test(trimmed);
    const isBase58 = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(trimmed);
    if (!isBech32 && !isBase58) {
      return {
        valid: false,
        normalized: trimmed,
        error: 'BTC 地址格式无效（需为 bc1... / 1... / 3... 开头）',
      };
    }
    return {
      valid: true,
      normalized: isBech32 ? trimmed.toLowerCase() : trimmed,
    };
  }

  if (resolved.protocol === 'evm_blockscout' || resolved.protocol === 'evm_rpc') {
    if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        error: `${asset.symbol} 地址格式无效（需为 0x 开头的 42 位 EVM 地址）`,
      };
    }
    return { valid: true, normalized: trimmed };
  }

  if (resolved.protocol === 'tron_trongrid') {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        error: `${asset.symbol} 地址格式无效（需为 T 开头的 34 位 TRON 波场地址）`,
      };
    }
    return { valid: true, normalized: trimmed };
  }

  if (resolved.protocol === 'solana_rpc') {
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) {
      return {
        valid: false,
        normalized: trimmed,
        error: `${asset.symbol} 地址格式无效（需为 32~44 位 Solana Base58 地址）`,
      };
    }
    return { valid: true, normalized: trimmed };
  }

  if (trimmed.length < 10 || trimmed.length > 160) {
    return {
      valid: false,
      normalized: trimmed,
      error: '钱包地址长度需在 10 到 160 个字符之间',
    };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Converts a raw Bitcoin transaction from Mempool/Blockstream API into a CryptoTransferEntry
 * using net UTXO balance flow (`outSum - inSum`) so self-change never inflates volume.
 */
export function parseBtcRawTx(
  tx: BtcRawTx,
  trackedAddress: string,
  assetId: string,
  trackedAddressId: string,
  existingByTxHash: Map<string, CryptoTransferEntry>,
  nowIso: string,
): CryptoTransferEntry {
  const addrLower = trackedAddress.toLowerCase();
  const isSelf = (addr?: string) => !!addr && addr.toLowerCase() === addrLower;

  let inSum = 0;
  const externalInputs: string[] = [];
  for (const vin of tx.vin || []) {
    const pAddr = vin.prevout?.scriptpubkey_address;
    const val = Number(vin.prevout?.value) || 0;
    if (isSelf(pAddr)) {
      inSum += val;
    } else if (pAddr && !externalInputs.includes(pAddr)) {
      externalInputs.push(pAddr);
    }
  }

  let outSum = 0;
  const externalOutputs: string[] = [];
  let hasOpReturn = false;
  for (const vout of tx.vout || []) {
    const oAddr = vout.scriptpubkey_address;
    const val = Number(vout.value) || 0;
    if (vout.scriptpubkey_type === 'op_return') hasOpReturn = true;
    if (isSelf(oAddr)) {
      outSum += val;
    } else if (oAddr && !externalOutputs.includes(oAddr)) {
      externalOutputs.push(oAddr);
    }
  }

  const confirmed = Boolean(tx.status?.confirmed && tx.status?.block_time);
  const prev = existingByTxHash.get(tx.txid);
  const occurredAt = confirmed
    ? new Date((tx.status!.block_time as number) * 1000).toISOString()
    : prev?.occurredAt || nowIso;

  const netSats = outSum - inSum;
  const direction = netSats > 0 ? 'receive' : 'send';
  const absDeltaSats = Math.abs(netSats);
  const feeSats = typeof tx.fee === 'number' && tx.fee >= 0 ? tx.fee : undefined;

  let counterParty: string | undefined;
  const noteParts: string[] = [];

  if (inSum === 0 && outSum > 0) {
    counterParty = externalInputs[0] || '链上转入';
    if (externalInputs.length > 1) {
      noteParts.push(`共 ${externalInputs.length} 个输入地址`);
    }
  } else if (outSum === 0 && inSum > 0) {
    counterParty = externalOutputs[0] || '链上转出';
    if (externalOutputs.length > 1) {
      noteParts.push(`共 ${externalOutputs.length} 个收款地址`);
    }
  } else {
    if (externalOutputs.length > 0 && direction === 'send') {
      counterParty = externalOutputs[0];
      noteParts.push(`转出含找零 ${satsToBtcStr(outSum)} BTC`);
    } else if (externalInputs.length > 0 && direction === 'receive') {
      counterParty = externalInputs[0];
      noteParts.push(`净转入（含输入 ${satsToBtcStr(inSum)} BTC）`);
    } else {
      counterParty = hasOpReturn ? '自转找零 (OP_RETURN)' : '自转找零';
      noteParts.push(
        `输入 ${satsToBtcStr(inSum)} → 找零 ${satsToBtcStr(outSum)} BTC`,
      );
    }
  }

  if (feeSats !== undefined) {
    noteParts.push(`矿工费 ${feeSats} sats`);
  }
  if (confirmed && tx.status?.block_height) {
    noteParts.push(`区块 #${tx.status.block_height}`);
  } else if (!confirmed) {
    noteParts.push('Mempool 待确认');
  }

  return {
    id: `chain_${trackedAddressId}_${tx.txid.slice(0, 24)}`,
    assetId,
    direction,
    amount: satsToBtcStr(absDeltaSats),
    occurredAt,
    trackedAddressId,
    source: 'chain',
    confirmationsStatus: confirmed ? 'confirmed' : 'mempool',
    feeAmount: feeSats !== undefined ? satsToBtcStr(feeSats) : undefined,
    counterParty,
    txHash: tx.txid,
    note: noteParts.join(' · ').slice(0, 200),
  };
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(9000),
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${body ? `: ${body.slice(0, 80)}` : ''}`);
  }
  return (await res.json()) as T;
}

function buildExplorerAddressUrl(
  basePrefix: string | undefined,
  defaultPrefix: string,
  address: string,
): string {
  const prefix = (basePrefix || defaultPrefix).trim();
  if (prefix.includes('{address}')) {
    return prefix.replace('{address}', address);
  }
  return `${prefix.replace(/\/+$/, '')}/${address}`;
}

async function syncBtcAddress(
  tracked: CryptoTrackedAddress,
  cfg: ResolvedSyncConfig,
  existingEntries: CryptoTransferEntry[],
  existingByTxHash: Map<string, CryptoTransferEntry>,
  nowIso: string,
): Promise<{ chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] }> {
  const providers: Array<{ name: string; base: string; explorer: string }> = [];
  if (cfg.apiUrl) {
    providers.push({
      name: (() => {
        try {
          return new URL(cfg.apiUrl).hostname;
        } catch {
          return 'custom-esplora';
        }
      })(),
      base: cfg.apiUrl.replace(/\/+$/, ''),
      explorer: buildExplorerAddressUrl(
        cfg.explorerBaseUrl,
        'https://mempool.space/address/',
        tracked.address,
      ),
    });
  }
  if (!cfg.apiUrl || !cfg.apiUrl.includes('mempool.space')) {
    providers.push({
      name: 'mempool.space',
      base: 'https://mempool.space/api',
      explorer: buildExplorerAddressUrl(
        cfg.explorerBaseUrl,
        'https://mempool.space/address/',
        tracked.address,
      ),
    });
  }
  if (!cfg.apiUrl) {
    providers.push({
      name: 'blockstream.info',
      base: 'https://blockstream.info/api',
      explorer: buildExplorerAddressUrl(
        cfg.explorerBaseUrl,
        'https://blockstream.info/address/',
        tracked.address,
      ),
    });
  }

  let lastErr: Error | null = null;
  for (const p of providers) {
    try {
      const headers = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : undefined;
      const [info, mempoolTxs] = await Promise.all([
        fetchJsonWithTimeout<BtcAddressInfoResponse>(`${p.base}/address/${tracked.address}`, { headers }),
        fetchJsonWithTimeout<BtcRawTx[]>(`${p.base}/address/${tracked.address}/txs/mempool`, { headers }).catch(
          () => [] as BtcRawTx[],
        ),
      ]);

      const confirmedTxs: BtcRawTx[] = [];
      let lastSeenTxId = '';
      for (let page = 0; page < 4; page++) {
        const pageUrl = lastSeenTxId
          ? `${p.base}/address/${tracked.address}/txs/chain/${lastSeenTxId}`
          : `${p.base}/address/${tracked.address}/txs/chain`;
        const chunk = await fetchJsonWithTimeout<BtcRawTx[]>(pageUrl, { headers }).catch(
          () => [] as BtcRawTx[],
        );
        if (!Array.isArray(chunk) || chunk.length === 0) break;
        confirmedTxs.push(...chunk);
        lastSeenTxId = chunk[chunk.length - 1].txid;
        if (chunk.length < 25) break;
      }

      const rawMap = new Map<string, BtcRawTx>();
      for (const tx of mempoolTxs) {
        if (tx?.txid) rawMap.set(tx.txid, tx);
      }
      for (const tx of confirmedTxs) {
        if (tx?.txid) rawMap.set(tx.txid, tx);
      }

      const syncedFresh = Array.from(rawMap.values()).map((tx) =>
        parseBtcRawTx(
          tx,
          tracked.address,
          tracked.assetId,
          tracked.id,
          existingByTxHash,
          nowIso,
        ),
      );

      const freshHashes = new Set(syncedFresh.map((e) => e.txHash).filter(Boolean));
      const preservedForThisAddress = existingEntries.filter(
        (e) =>
          e.trackedAddressId === tracked.id &&
          (e.source !== 'chain' ||
            (e.confirmationsStatus === 'confirmed' &&
              e.txHash &&
              !freshHashes.has(e.txHash))),
      );

      const mergedAddressEntries = [...syncedFresh, ...preservedForThisAddress];

      const cs = info.chain_stats ?? {};
      const ms = info.mempool_stats ?? {};
      const cRec = Number(cs.funded_txo_sum) || 0;
      const cSend = Number(cs.spent_txo_sum) || 0;
      const mRec = Number(ms.funded_txo_sum) || 0;
      const mSend = Number(ms.spent_txo_sum) || 0;

      return {
        chainStats: {
          provider: p.name,
          confirmedReceive: satsToBtc(cRec),
          confirmedSend: satsToBtc(cSend),
          confirmedBalance: satsToBtc(cRec - cSend),
          unconfirmedReceive: satsToBtc(mRec),
          unconfirmedSend: satsToBtc(mSend),
          unconfirmedDelta: satsToBtc(mRec - mSend),
          totalTxCount: (Number(cs.tx_count) || 0) + (Number(ms.tx_count) || 0),
          unconfirmedTxCount: Number(ms.tx_count) || 0,
          syncedTxCount: mergedAddressEntries.filter((e) => e.source === 'chain').length,
          lastSyncedAt: nowIso,
          explorerUrl: p.explorer,
        },
        syncedEntries: mergedAddressEntries,
      };
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error('BTC 区块浏览器请求失败');
}

async function fetchEvmTokenMetaAndBalance(
  rpcUrl: string,
  contractAddr: string,
  holderAddr: string,
  fallbackDecimals: number,
  headers?: Record<string, string>,
): Promise<{ balance: number; decimals: number } | null> {
  try {
    const padded = `0x000000000000000000000000${holderAddr.replace(/^0x/i, '').toLowerCase()}`;
    const call = (data: string) =>
      fetchJsonWithTimeout<{ result?: string }>(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(headers ?? {}) },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: [{ to: contractAddr, data }, 'latest'],
        }),
      });
    const [balRes, decRes] = await Promise.all([
      call(`0x70a08231${padded.slice(2)}`),
      call('0x313ce567').catch(() => ({ result: undefined })),
    ]);
    if (!balRes.result || balRes.result === '0x') return null;
    const dec =
      decRes.result && decRes.result !== '0x'
        ? Math.min(18, Number(BigInt(decRes.result)))
        : fallbackDecimals;
    const val = Number(BigInt(balRes.result)) / 10 ** dec;
    if (!Number.isFinite(val)) return null;
    return { balance: val, decimals: dec };
  } catch {
    return null;
  }
}

async function syncEvmBlockscoutAddress(
  tracked: CryptoTrackedAddress,
  asset: CryptoAssetItem,
  cfg: ResolvedSyncConfig,
  existingEntries: CryptoTransferEntry[],
  nowIso: string,
): Promise<{ chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] }> {
  const addrLower = tracked.address.toLowerCase();
  const base = (cfg.apiUrl || 'https://eth.blockscout.com/api/v2').replace(/\/+$/, '');
  const isEthMainnetBlockscout = base.includes('eth.blockscout.com');
  const providerName = (() => {
    try {
      return new URL(base).hostname;
    } catch {
      return 'blockscout';
    }
  })();
  const defaultExplorer = base.replace(/\/api\/v2$/i, '') + '/address/';
  const explorerUrl = buildExplorerAddressUrl(
    cfg.explorerBaseUrl,
    defaultExplorer,
    tracked.address,
  );
  const headers = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : undefined;
  const contractLower = cfg.contractAddress?.trim().toLowerCase();

  // ERC-20 token tracking mode (e.g. USDC ERC-20, USDT ERC-20, or any custom ERC-20 contract)
  if (contractLower) {
    const rpcFallbackPromise = isEthMainnetBlockscout
      ? fetchEvmTokenMetaAndBalance(
          'https://ethereum-rpc.publicnode.com',
          cfg.contractAddress!.trim(),
          tracked.address,
          Math.max(asset.decimals, 6),
        )
      : Promise.resolve(null);

    const [rpcBal, transfers, counters] = await Promise.all([
      rpcFallbackPromise,
      fetchJsonWithTimeout<{ items?: Array<any> }>(
        `${base}/addresses/${tracked.address}/token-transfers?type=ERC-20`,
        { headers },
      ).catch(() => ({ items: [] })),
      fetchJsonWithTimeout<{ token_transfers_count?: string }>(
        `${base}/addresses/${tracked.address}/counters`,
        { headers },
      ).catch(() => ({ token_transfers_count: undefined })),
    ]);

    let tokenDecimals = rpcBal?.decimals ?? Math.max(asset.decimals, 6);
    let tokenBal = rpcBal
      ? roundCryptoDecimal(
          rpcBal.balance,
          Math.min(8, Math.max(asset.decimals, tokenDecimals)),
        )
      : 0;

    // Only hit Blockscout /token-balances when RPC didn't provide the balance (e.g. custom Blockscout chain)
    if (!rpcBal) {
      const balances = await fetchJsonWithTimeout<Array<any>>(
        `${base}/addresses/${tracked.address}/token-balances`,
        { headers },
      ).catch(() => [] as Array<any>);
      const matchedBalObj = (Array.isArray(balances) ? balances : []).find(
        (b) => String(b.token?.address_hash || '').toLowerCase() === contractLower,
      );
      if (matchedBalObj) {
        tokenDecimals = Number(matchedBalObj.token?.decimals ?? tokenDecimals);
        tokenBal = roundCryptoDecimal(
          Number(matchedBalObj.value || '0') / 10 ** tokenDecimals,
          Math.min(8, Math.max(asset.decimals, tokenDecimals)),
        );
      }
    }

    const pulled: CryptoTransferEntry[] = [];
    for (const item of transfers.items || []) {
      const tokenAddr = String(item.token?.address_hash || '').toLowerCase();
      if (tokenAddr !== contractLower) continue;
      const decimals = Number(item.total?.decimals ?? item.token?.decimals ?? tokenDecimals);
      const val = Number(item.total?.value || '0') / 10 ** decimals;
      if (!Number.isFinite(val) || val <= 0) continue;
      const from = String(item.from?.hash || '').toLowerCase();
      const to = String(item.to?.hash || '').toLowerCase();
      if (from !== addrLower && to !== addrLower) continue;
      const direction = to === addrLower && from !== addrLower ? 'receive' : 'send';
      const txHash = String(item.transaction_hash || '');
      pulled.push({
        id: `chain_${tracked.id}_${txHash.slice(0, 20)}_${item.log_index ?? 0}`,
        assetId: tracked.assetId,
        direction,
        amount: toPlainDecimalStr(val, Math.min(8, decimals)),
        occurredAt: item.timestamp ? new Date(item.timestamp).toISOString() : nowIso,
        trackedAddressId: tracked.id,
        source: 'chain',
        confirmationsStatus: 'confirmed',
        counterParty: direction === 'receive' ? item.from?.hash : item.to?.hash,
        txHash,
        note: `ERC-20 ${item.token?.symbol || asset.symbol}`,
      });
    }

    // If Ethereum Blockscout /token-transfers didn't find recent txs, fall back to instant RPC Transfer logs
    if (pulled.length === 0 && isEthMainnetBlockscout) {
      const rpcFallback = await syncEvmJsonRpcAddress(
        tracked,
        asset,
        {
          ...cfg,
          protocol: 'evm_rpc',
          apiUrl: 'https://ethereum-rpc.publicnode.com',
        },
        existingEntries,
        nowIso,
      ).catch(() => null);
      if (rpcFallback && rpcFallback.syncedEntries.length > 0) {
        return rpcFallback;
      }
    }

    const pulledIds = new Set(pulled.map((e) => e.id));
    const kept = existingEntries.filter(
      (e) =>
        e.trackedAddressId === tracked.id &&
        (e.source !== 'chain' || !pulledIds.has(e.id)),
    );
    const merged = [...pulled, ...kept];
    const sumDec = Math.min(8, Math.max(asset.decimals, tokenDecimals));
    const sumRec = merged
      .filter((e) => e.direction === 'receive')
      .reduce((s, e) => s + Number(e.amount), 0);
    const sumSend = merged
      .filter((e) => e.direction === 'send')
      .reduce((s, e) => s + Number(e.amount), 0);

    return {
      chainStats: {
        provider: providerName,
        confirmedReceive: roundCryptoDecimal(sumRec, sumDec),
        confirmedSend: roundCryptoDecimal(sumSend, sumDec),
        confirmedBalance: tokenBal,
        unconfirmedReceive: 0,
        unconfirmedSend: 0,
        unconfirmedDelta: 0,
        totalTxCount:
          pulled.length || Number(counters.token_transfers_count) || merged.length,
        unconfirmedTxCount: 0,
        syncedTxCount: merged.filter((e) => e.source === 'chain').length,
        lastSyncedAt: nowIso,
        explorerUrl,
      },
      syncedEntries: merged,
    };
  }

  // Native EVM coin mode (ETH): combines outer transactions + internal transactions + /counters!
  const [info, counters, txRes, internalRes] = await Promise.all([
    fetchJsonWithTimeout<{ coin_balance?: string }>(
      `${base}/addresses/${tracked.address}`,
      { headers },
    ),
    fetchJsonWithTimeout<{ transactions_count?: string }>(
      `${base}/addresses/${tracked.address}/counters`,
      { headers },
    ).catch(() => ({ transactions_count: undefined })),
    fetchJsonWithTimeout<{ items?: Array<any> }>(
      `${base}/addresses/${tracked.address}/transactions`,
      { headers },
    ).catch(() => ({ items: [] })),
    fetchJsonWithTimeout<{ items?: Array<any> }>(
      `${base}/addresses/${tracked.address}/internal-transactions`,
      { headers },
    ).catch(() => ({ items: [] })),
  ]);

  const bal = roundCryptoDecimal(Number(info.coin_balance || '0') / 1e18, 6);
  const pulledMap = new Map<string, CryptoTransferEntry>();

  for (const item of (txRes.items || []).slice(0, 50)) {
    const val = Number(item.value || '0') / 1e18;
    if (!Number.isFinite(val) || val <= 0) continue;
    const from = String(item.from?.hash || '').toLowerCase();
    const to = String(item.to?.hash || '').toLowerCase();
    if (from !== addrLower && to !== addrLower) continue;
    const direction = to === addrLower && from !== addrLower ? 'receive' : 'send';
    const hash = String(item.hash || '');
    const id = `chain_${tracked.id}_${hash.slice(0, 22)}`;
    pulledMap.set(id, {
      id,
      assetId: tracked.assetId,
      direction,
      amount: toPlainDecimalStr(val, 6),
      occurredAt: item.timestamp ? new Date(item.timestamp).toISOString() : nowIso,
      trackedAddressId: tracked.id,
      source: 'chain',
      confirmationsStatus: 'confirmed',
      counterParty: direction === 'receive' ? item.from?.hash : item.to?.hash,
      txHash: hash,
      note: `Block #${item.block_number ?? '-'}`,
    });
  }

  for (const item of (internalRes.items || []).slice(0, 50)) {
    const val = Number(item.value || '0') / 1e18;
    if (!Number.isFinite(val) || val <= 0) continue;
    const from = String(item.from?.hash || '').toLowerCase();
    const to = String(item.to?.hash || '').toLowerCase();
    if (from !== addrLower && to !== addrLower) continue;
    const direction = to === addrLower && from !== addrLower ? 'receive' : 'send';
    const hash = String(item.transaction_hash || '');
    const idx = item.index ?? item.block_index ?? 0;
    const id = `chain_${tracked.id}_int_${hash.slice(0, 16)}_${idx}`;
    pulledMap.set(id, {
      id,
      assetId: tracked.assetId,
      direction,
      amount: toPlainDecimalStr(val, 6),
      occurredAt: item.timestamp ? new Date(item.timestamp).toISOString() : nowIso,
      trackedAddressId: tracked.id,
      source: 'chain',
      confirmationsStatus: 'confirmed',
      counterParty: direction === 'receive' ? item.from?.hash : item.to?.hash,
      txHash: hash,
      note: `合约内部转账 · Block #${item.block_number ?? '-'}`,
    });
  }

  const pulled = Array.from(pulledMap.values());
  const pulledIds = new Set(pulled.map((e) => e.id));
  const kept = existingEntries.filter(
    (e) =>
      e.trackedAddressId === tracked.id &&
      (e.source !== 'chain' || !pulledIds.has(e.id)),
  );
  const merged = [...pulled, ...kept];
  const sumRec = merged
    .filter((e) => e.direction === 'receive')
    .reduce((s, e) => s + Number(e.amount), 0);
  const sumSend = merged
    .filter((e) => e.direction === 'send')
    .reduce((s, e) => s + Number(e.amount), 0);

  return {
    chainStats: {
      provider: providerName,
      confirmedReceive: roundCryptoDecimal(sumRec, 6),
      confirmedSend: roundCryptoDecimal(sumSend, 6),
      confirmedBalance: bal,
      unconfirmedReceive: 0,
      unconfirmedSend: 0,
      unconfirmedDelta: 0,
      totalTxCount: Number(counters.transactions_count) || merged.length,
      unconfirmedTxCount: 0,
      syncedTxCount: merged.filter((e) => e.source === 'chain').length,
      lastSyncedAt: nowIso,
      explorerUrl,
    },
    syncedEntries: merged,
  };
}

async function syncTronGridAddress(
  tracked: CryptoTrackedAddress,
  asset: CryptoAssetItem,
  cfg: ResolvedSyncConfig,
  existingEntries: CryptoTransferEntry[],
  nowIso: string,
): Promise<{ chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] }> {
  const base = (cfg.apiUrl || 'https://api.trongrid.io/v1').replace(/\/+$/, '');
  const explorerUrl = buildExplorerAddressUrl(
    cfg.explorerBaseUrl,
    'https://tronscan.org/#/address/',
    tracked.address,
  );
  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers['TRON-PRO-API-KEY'] = cfg.apiKey;

  const contractAddr = cfg.contractAddress?.trim();
  const accRes = await fetchJsonWithTimeout<{ data?: Array<any> }>(
    `${base}/accounts/${tracked.address}`,
    { headers },
  ).catch(() => ({ data: [] }));

  if (contractAddr) {
    const txRes = await fetchJsonWithTimeout<{ data?: Array<any> }>(
      `${base}/accounts/${tracked.address}/transactions/trc20?limit=50&contract_address=${contractAddr}`,
      { headers },
    );
    let trcBal = 0;
    const decHint = Number(
      txRes.data?.[0]?.token_info?.decimals ?? Math.max(asset.decimals, 6),
    );
    const trcList = accRes.data?.[0]?.trc20;
    if (Array.isArray(trcList)) {
      for (const obj of trcList) {
        if (obj && typeof obj === 'object' && contractAddr in obj) {
          trcBal = roundCryptoDecimal(
            Number(obj[contractAddr]) / 10 ** decHint,
            Math.min(8, decHint),
          );
        }
      }
    }

    const pulled: CryptoTransferEntry[] = [];
    for (const item of txRes.data || []) {
      const decimals = Number(item.token_info?.decimals ?? decHint);
      const val = Number(item.value || '0') / 10 ** decimals;
      if (!Number.isFinite(val) || val <= 0) continue;
      const direction = item.to === tracked.address ? 'receive' : 'send';
      const txHash = String(item.transaction_id || '');
      pulled.push({
        id: `chain_${tracked.id}_${txHash.slice(0, 24)}`,
        assetId: tracked.assetId,
        direction,
        amount: toPlainDecimalStr(val, Math.min(8, decimals)),
        occurredAt: item.block_timestamp
          ? new Date(Number(item.block_timestamp)).toISOString()
          : nowIso,
        trackedAddressId: tracked.id,
        source: 'chain',
        confirmationsStatus: 'confirmed',
        counterParty: direction === 'receive' ? item.from : item.to,
        txHash,
        note: `TRC-20 ${item.token_info?.symbol || asset.symbol}`,
      });
    }

    const pulledIds = new Set(pulled.map((e) => e.id));
    const kept = existingEntries.filter(
      (e) =>
        e.trackedAddressId === tracked.id &&
        (e.source !== 'chain' || !pulledIds.has(e.id)),
    );
    const merged = [...pulled, ...kept];
    const sumRec = merged
      .filter((e) => e.direction === 'receive')
      .reduce((s, e) => s + Number(e.amount), 0);
    const sumSend = merged
      .filter((e) => e.direction === 'send')
      .reduce((s, e) => s + Number(e.amount), 0);

    return {
      chainStats: {
        provider: 'trongrid',
        confirmedReceive: roundCryptoDecimal(sumRec, Math.min(8, decHint)),
        confirmedSend: roundCryptoDecimal(sumSend, Math.min(8, decHint)),
        confirmedBalance: trcBal,
        unconfirmedReceive: 0,
        unconfirmedSend: 0,
        unconfirmedDelta: 0,
        totalTxCount: merged.length,
        unconfirmedTxCount: 0,
        syncedTxCount: merged.filter((e) => e.source === 'chain').length,
        lastSyncedAt: nowIso,
        explorerUrl,
      },
      syncedEntries: merged,
    };
  }

  // Native TRX balance mode
  const trxBal = roundCryptoDecimal(
    Number(accRes.data?.[0]?.balance || 0) / 1e6,
    6,
  );
  const existingForThis = existingEntries.filter(
    (e) => e.trackedAddressId === tracked.id,
  );
  return {
    chainStats: {
      provider: 'trongrid',
      confirmedReceive: trxBal,
      confirmedSend: 0,
      confirmedBalance: trxBal,
      unconfirmedReceive: 0,
      unconfirmedSend: 0,
      unconfirmedDelta: 0,
      totalTxCount: existingForThis.length,
      unconfirmedTxCount: 0,
      syncedTxCount: existingForThis.length,
      lastSyncedAt: nowIso,
      explorerUrl,
    },
    syncedEntries: existingForThis,
  };
}

async function syncSolanaRpcAddress(
  tracked: CryptoTrackedAddress,
  asset: CryptoAssetItem,
  cfg: ResolvedSyncConfig,
  existingEntries: CryptoTransferEntry[],
  nowIso: string,
): Promise<{ chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] }> {
  const rpcUrl = cfg.apiUrl || 'https://api.mainnet-beta.solana.com';
  const explorerUrl = buildExplorerAddressUrl(
    cfg.explorerBaseUrl,
    'https://solscan.io/account/',
    tracked.address,
  );
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const mint = cfg.contractAddress?.trim();

  if (mint) {
    const [tokRes, sigsRes] = await Promise.all([
      fetchJsonWithTimeout<{ result?: { value?: Array<any> } }>(rpcUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTokenAccountsByOwner',
          params: [tracked.address, { mint }, { encoding: 'jsonParsed' }],
        }),
      }),
      fetchJsonWithTimeout<{ result?: Array<any> }>(rpcUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'getSignaturesForAddress',
          params: [tracked.address, { limit: 15 }],
        }),
      }).catch(() => ({ result: [] })),
    ]);

    let tokenBal = 0;
    let dec = 6;
    for (const acc of tokRes.result?.value || []) {
      const info = acc?.account?.data?.parsed?.info?.tokenAmount;
      if (info) {
        dec = Number(info.decimals ?? dec);
        tokenBal += Number(info.uiAmount ?? 0);
      }
    }

    const sigs = Array.isArray(sigsRes.result) ? sigsRes.result.slice(0, 8) : [];
    const pulled: CryptoTransferEntry[] = [];
    for (const s of sigs) {
      if (!s?.signature) continue;
      const txRes = await fetchJsonWithTimeout<{ result?: any }>(rpcUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'getTransaction',
          params: [
            s.signature,
            { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
          ],
        }),
      }).catch(() => ({ result: null }));
      const meta = txRes.result?.meta;
      if (!meta) continue;

      const sumOwnerMint = (arr: Array<any> = []) =>
        arr
          .filter((b) => b.owner === tracked.address && b.mint === mint)
          .reduce(
            (sum, b) => sum + Number(b.uiTokenAmount?.uiAmount ?? 0),
            0,
          );
      const delta = sumOwnerMint(meta.postTokenBalances) - sumOwnerMint(meta.preTokenBalances);
      if (Math.abs(delta) < 1e-9) continue;
      const direction = delta > 0 ? 'receive' : 'send';

      // Best-effort counterparty owner address from SPL token balance changes
      const ownerDeltas = new Map<string, number>();
      for (const b of meta.preTokenBalances || []) {
        if (b?.mint === mint && b?.owner && b.owner !== tracked.address) {
          ownerDeltas.set(
            b.owner,
            (ownerDeltas.get(b.owner) ?? 0) - Number(b.uiTokenAmount?.uiAmount ?? 0),
          );
        }
      }
      for (const b of meta.postTokenBalances || []) {
        if (b?.mint === mint && b?.owner && b.owner !== tracked.address) {
          ownerDeltas.set(
            b.owner,
            (ownerDeltas.get(b.owner) ?? 0) + Number(b.uiTokenAmount?.uiAmount ?? 0),
          );
        }
      }
      let counterParty: string | undefined;
      for (const [ownerAddr, ownerDelta] of ownerDeltas.entries()) {
        if (
          (direction === 'receive' && ownerDelta < -1e-9) ||
          (direction === 'send' && ownerDelta > 1e-9)
        ) {
          counterParty = ownerAddr;
          break;
        }
      }

      const ts = txRes.result?.blockTime
        ? new Date(txRes.result.blockTime * 1000).toISOString()
        : s.blockTime
          ? new Date(s.blockTime * 1000).toISOString()
          : nowIso;
      pulled.push({
        id: `chain_${tracked.id}_${String(s.signature).slice(0, 22)}`,
        assetId: tracked.assetId,
        direction,
        amount: toPlainDecimalStr(Math.abs(delta), Math.min(8, dec)),
        occurredAt: ts,
        trackedAddressId: tracked.id,
        source: 'chain',
        confirmationsStatus: 'confirmed',
        counterParty,
        txHash: s.signature,
        note: `Solana SPL ${asset.symbol}`,
      });
    }

    const pulledIds = new Set(pulled.map((e) => e.id));
    const kept = existingEntries.filter(
      (e) =>
        e.trackedAddressId === tracked.id &&
        (e.source !== 'chain' || !pulledIds.has(e.id)),
    );
    const merged = [...pulled, ...kept];
    const sumRec = merged
      .filter((e) => e.direction === 'receive')
      .reduce((s, e) => s + Number(e.amount), 0);
    const sumSend = merged
      .filter((e) => e.direction === 'send')
      .reduce((s, e) => s + Number(e.amount), 0);

    return {
      chainStats: {
        provider: 'solana-rpc',
        confirmedReceive: roundCryptoDecimal(sumRec, Math.min(8, dec)),
        confirmedSend: roundCryptoDecimal(sumSend, Math.min(8, dec)),
        confirmedBalance: roundCryptoDecimal(tokenBal, Math.min(8, dec)),
        unconfirmedReceive: 0,
        unconfirmedSend: 0,
        unconfirmedDelta: 0,
        totalTxCount: sigsRes.result?.length || merged.length,
        unconfirmedTxCount: 0,
        syncedTxCount: merged.filter((e) => e.source === 'chain').length,
        lastSyncedAt: nowIso,
        explorerUrl,
      },
      syncedEntries: merged,
    };
  }

  // Native SOL mode
  const [rpcRes, sigsRes] = await Promise.all([
    fetchJsonWithTimeout<{ result?: { value?: number } }>(rpcUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getBalance',
        params: [tracked.address],
      }),
    }),
    fetchJsonWithTimeout<{ result?: Array<any> }>(rpcUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'getSignaturesForAddress',
        params: [tracked.address, { limit: 15 }],
      }),
    }).catch(() => ({ result: [] })),
  ]);
  const bal = roundCryptoDecimal(Number(rpcRes.result?.value || 0) / 1e9, 4);
  const existingForThis = existingEntries.filter(
    (e) => e.trackedAddressId === tracked.id,
  );
  return {
    chainStats: {
      provider: 'solana-rpc',
      confirmedReceive: bal,
      confirmedSend: 0,
      confirmedBalance: bal,
      unconfirmedReceive: 0,
      unconfirmedSend: 0,
      unconfirmedDelta: 0,
      totalTxCount: Array.isArray(sigsRes.result) ? sigsRes.result.length : 0,
      unconfirmedTxCount: 0,
      syncedTxCount: existingForThis.length,
      lastSyncedAt: nowIso,
      explorerUrl,
    },
    syncedEntries: existingForThis,
  };
}

async function syncEvmJsonRpcAddress(
  tracked: CryptoTrackedAddress,
  asset: CryptoAssetItem,
  cfg: ResolvedSyncConfig,
  existingEntries: CryptoTransferEntry[],
  nowIso: string,
): Promise<{ chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] }> {
  const rpcUrl = cfg.apiUrl || 'https://bsc-dataseed.binance.org';
  const providerName = (() => {
    try {
      return new URL(rpcUrl).hostname;
    } catch {
      return 'evm-rpc';
    }
  })();
  const explorerUrl =
    buildExplorerAddressLink(tracked.address, asset, {
      ...cfg,
      protocol: 'evm_rpc',
    }) ||
    buildExplorerAddressUrl(
      cfg.explorerBaseUrl,
      'https://etherscan.io/address/',
      tracked.address,
    );
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const contractAddr = cfg.contractAddress?.trim();

  const callRpc = async <T = any>(method: string, params: unknown[]) =>
    fetchJsonWithTimeout<{ result?: T; error?: { message?: string } }>(rpcUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });

  if (contractAddr && /^0x[a-fA-F0-9]{40}$/.test(contractAddr)) {
    const paddedAddr = `0x000000000000000000000000${tracked.address.replace(/^0x/i, '').toLowerCase()}`;
    const [balRes, decRes, blkRes] = await Promise.all([
      callRpc<string>('eth_call', [{ to: contractAddr, data: `0x70a08231${paddedAddr.slice(2)}` }, 'latest']),
      callRpc<string>('eth_call', [{ to: contractAddr, data: '0x313ce567' }, 'latest']).catch(() => ({ result: undefined })),
      callRpc<string>('eth_blockNumber', []).catch(() => ({ result: undefined })),
    ]);
    const tokenDecimals = decRes.result && decRes.result !== '0x'
      ? Math.min(18, Number(BigInt(decRes.result)))
      : Math.max(asset.decimals, 6);
    const rawBal = balRes.result && balRes.result !== '0x' ? BigInt(balRes.result) : 0n;
    const bal = roundCryptoDecimal(
      Number(rawBal) / 10 ** tokenDecimals,
      Math.min(8, Math.max(asset.decimals, tokenDecimals)),
    );

    const pulled: CryptoTransferEntry[] = [];
    if (blkRes.result) {
      const latestBlk = parseInt(blkRes.result, 16);
      const fromHex = `0x${Math.max(0, latestBlk - 2000).toString(16)}`;
      const transferSig =
        '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
      const [inLogsRes, outLogsRes] = await Promise.all([
        callRpc<Array<any>>('eth_getLogs', [
          {
            address: contractAddr,
            fromBlock: fromHex,
            toBlock: 'latest',
            topics: [transferSig, null, paddedAddr],
          },
        ]).catch(() => ({ result: [] })),
        callRpc<Array<any>>('eth_getLogs', [
          {
            address: contractAddr,
            fromBlock: fromHex,
            toBlock: 'latest',
            topics: [transferSig, paddedAddr, null],
          },
        ]).catch(() => ({ result: [] })),
      ]);

      const logItems = [
        ...(Array.isArray(inLogsRes.result)
          ? inLogsRes.result.map((l) => ({ dir: 'receive' as const, log: l }))
          : []),
        ...(Array.isArray(outLogsRes.result)
          ? outLogsRes.result.map((l) => ({ dir: 'send' as const, log: l }))
          : []),
      ].slice(0, 40);

      const uniqueBlkHex = Array.from(
        new Set(logItems.map((i) => i.log.blockNumber).filter(Boolean)),
      ).slice(0, 15) as string[];
      const blockTsMap = new Map<string, string>();
      await Promise.all(
        uniqueBlkHex.map(async (blkHex) => {
          const blkInfo = await callRpc<{ timestamp?: string }>(
            'eth_getBlockByNumber',
            [blkHex, false],
          ).catch(() => ({ result: undefined }));
          if (blkInfo.result?.timestamp) {
            blockTsMap.set(
              blkHex,
              new Date(parseInt(blkInfo.result.timestamp, 16) * 1000).toISOString(),
            );
          }
        }),
      );

      const extractTopicAddress = (topic: unknown): string | undefined => {
        if (typeof topic !== 'string') return undefined;
        const clean = topic.trim();
        if (!/^0x[a-fA-F0-9]{64}$/.test(clean)) return undefined;
        return `0x${clean.slice(26)}`;
      };

      for (const item of logItems) {
        const val =
          item.log.data && item.log.data !== '0x'
            ? Number(BigInt(item.log.data)) / 10 ** tokenDecimals
            : 0;
        if (!Number.isFinite(val) || val <= 0) continue;
        const txHash = String(item.log.transactionHash || '');
        const blkNum = item.log.blockNumber ? parseInt(item.log.blockNumber, 16) : '-';
        const tsIso =
          (item.log.blockNumber && blockTsMap.get(item.log.blockNumber)) || nowIso;
        const fromTopic = extractTopicAddress(item.log.topics?.[1]);
        const toTopic = extractTopicAddress(item.log.topics?.[2]);
        const counterParty = item.dir === 'receive' ? fromTopic : toTopic;
        pulled.push({
          id: `chain_${tracked.id}_${txHash.slice(0, 18)}_${item.log.logIndex ?? 0}`,
          assetId: tracked.assetId,
          direction: item.dir,
          amount: toPlainDecimalStr(val, Math.min(8, tokenDecimals)),
          occurredAt: tsIso,
          trackedAddressId: tracked.id,
          source: 'chain',
          confirmationsStatus: 'confirmed',
          counterParty,
          txHash,
          note: `RPC Transfer · Block #${blkNum}`,
        });
      }
    }

    const pulledIds = new Set(pulled.map((e) => e.id));
    const kept = existingEntries.filter(
      (e) =>
        e.trackedAddressId === tracked.id &&
        (e.source !== 'chain' || !pulledIds.has(e.id)),
    );
    const merged = [...pulled, ...kept];
    const sumDec = Math.min(8, Math.max(asset.decimals, tokenDecimals));
    const sumRec = merged
      .filter((e) => e.direction === 'receive')
      .reduce((s, e) => s + Number(e.amount), 0);
    const sumSend = merged
      .filter((e) => e.direction === 'send')
      .reduce((s, e) => s + Number(e.amount), 0);

    return {
      chainStats: {
        provider: providerName,
        confirmedReceive: roundCryptoDecimal(sumRec, sumDec),
        confirmedSend: roundCryptoDecimal(sumSend, sumDec),
        confirmedBalance: bal,
        unconfirmedReceive: 0,
        unconfirmedSend: 0,
        unconfirmedDelta: 0,
        totalTxCount: merged.length,
        unconfirmedTxCount: 0,
        syncedTxCount: merged.filter((e) => e.source === 'chain').length,
        lastSyncedAt: nowIso,
        explorerUrl,
      },
      syncedEntries: merged,
    };
  }

  // Native EVM coin via RPC (e.g. BNB / MATIC / ETH)
  const [balRes, cntRes] = await Promise.all([
    callRpc<string>('eth_getBalance', [tracked.address, 'latest']),
    callRpc<string>('eth_getTransactionCount', [tracked.address, 'latest']).catch(() => ({
      result: undefined,
    })),
  ]);
  const wei = balRes.result && balRes.result !== '0x' ? Number(BigInt(balRes.result)) : 0;
  const bal = roundCryptoDecimal(wei / 1e18, 6);
  const existingForThis = existingEntries.filter(
    (e) => e.trackedAddressId === tracked.id,
  );
  return {
    chainStats: {
      provider: providerName,
      confirmedReceive: bal,
      confirmedSend: 0,
      confirmedBalance: bal,
      unconfirmedReceive: 0,
      unconfirmedSend: 0,
      unconfirmedDelta: 0,
      totalTxCount: cntRes.result
        ? parseInt(cntRes.result, 16)
        : existingForThis.length,
      unconfirmedTxCount: 0,
      syncedTxCount: existingForThis.length,
      lastSyncedAt: nowIso,
      explorerUrl,
    },
    syncedEntries: existingForThis,
  };
}

export async function syncTrackedAddressFromChain(params: {
  asset: CryptoAssetItem;
  trackedAddress: CryptoTrackedAddress;
  existingEntries: CryptoTransferEntry[];
}): Promise<{
  updatedAddress: CryptoTrackedAddress;
  mergedEntries: CryptoTransferEntry[];
  error?: string;
}> {
  const { asset, trackedAddress, existingEntries } = params;
  const nowIso = new Date().toISOString();
  const cfg = resolveEffectiveSyncConfig(
    asset,
    trackedAddress.syncConfigOverride,
    trackedAddress.address,
  );

  const otherEntries = existingEntries.filter(
    (e) => e.trackedAddressId !== trackedAddress.id,
  );
  const existingByTxHash = new Map<string, CryptoTransferEntry>();
  for (const e of existingEntries) {
    if (e.trackedAddressId === trackedAddress.id && e.txHash) {
      existingByTxHash.set(e.txHash, e);
    }
  }

  try {
    let result: { chainStats: CryptoAddressChainStats; syncedEntries: CryptoTransferEntry[] };
    if (cfg.protocol === 'btc_esplora') {
      result = await syncBtcAddress(trackedAddress, cfg, existingEntries, existingByTxHash, nowIso);
    } else if (cfg.protocol === 'evm_blockscout') {
      result = await syncEvmBlockscoutAddress(trackedAddress, asset, cfg, existingEntries, nowIso);
    } else if (cfg.protocol === 'tron_trongrid') {
      result = await syncTronGridAddress(trackedAddress, asset, cfg, existingEntries, nowIso);
    } else if (cfg.protocol === 'solana_rpc') {
      result = await syncSolanaRpcAddress(trackedAddress, asset, cfg, existingEntries, nowIso);
    } else if (cfg.protocol === 'evm_rpc') {
      result = await syncEvmJsonRpcAddress(trackedAddress, asset, cfg, existingEntries, nowIso);
    } else {
      const manualForAddr = existingEntries.filter(
        (e) => e.trackedAddressId === trackedAddress.id,
      );
      result = {
        chainStats: {
          provider: 'manual',
          confirmedReceive: 0,
          confirmedSend: 0,
          confirmedBalance: 0,
          unconfirmedReceive: 0,
          unconfirmedSend: 0,
          unconfirmedDelta: 0,
          totalTxCount: manualForAddr.length,
          unconfirmedTxCount: 0,
          syncedTxCount: manualForAddr.length,
          lastSyncedAt: nowIso,
        },
        syncedEntries: manualForAddr,
      };
    }

    const combined = [...result.syncedEntries, ...otherEntries].sort(
      (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
    );
    return {
      updatedAddress: {
        ...trackedAddress,
        chainStats: result.chainStats,
      },
      mergedEntries: combined.slice(0, 4500),
    };
  } catch (err: any) {
    const errMsg = err?.message || '链上浏览器同步失败';
    return {
      updatedAddress: {
        ...trackedAddress,
        chainStats: {
          provider: trackedAddress.chainStats?.provider ?? cfg.protocol,
          confirmedReceive: trackedAddress.chainStats?.confirmedReceive ?? 0,
          confirmedSend: trackedAddress.chainStats?.confirmedSend ?? 0,
          confirmedBalance: trackedAddress.chainStats?.confirmedBalance ?? 0,
          unconfirmedReceive: trackedAddress.chainStats?.unconfirmedReceive ?? 0,
          unconfirmedSend: trackedAddress.chainStats?.unconfirmedSend ?? 0,
          unconfirmedDelta: trackedAddress.chainStats?.unconfirmedDelta ?? 0,
          totalTxCount: trackedAddress.chainStats?.totalTxCount ?? 0,
          unconfirmedTxCount: trackedAddress.chainStats?.unconfirmedTxCount ?? 0,
          syncedTxCount: trackedAddress.chainStats?.syncedTxCount ?? 0,
          lastSyncedAt: nowIso,
          syncError: errMsg.slice(0, 200),
          explorerUrl: trackedAddress.chainStats?.explorerUrl,
        },
      },
      mergedEntries: existingEntries,
      error: errMsg,
    };
  }
}
