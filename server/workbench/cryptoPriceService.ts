import {
  extractBaseCryptoSymbol,
  isStablecoinAsset,
  resolveAssetCoinGeckoId,
  type CryptoAssetItem,
  type CryptoUsdQuote,
} from '../../shared/workbench/cryptoTracker';

interface CachedQuoteEntry {
  usdPrice: number;
  source: string;
  updatedAt: string;
  fetchedAtMs: number;
}

const CACHE_TTL_MS = 60_000;
const quoteCache = new Map<string, CachedQuoteEntry>();

function isFresh(entry: CachedQuoteEntry | undefined, nowMs: number): boolean {
  return Boolean(entry && nowMs - entry.fetchedAtMs < CACHE_TTL_MS);
}

async function fetchJsonSafe<T>(url: string, timeoutMs = 4000): Promise<T | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchCoinGeckoUsdPrices(
  cgIds: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const unique = Array.from(new Set(cgIds.filter(Boolean)));
  if (unique.length === 0) return out;

  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(
    unique.join(','),
  )}&vs_currencies=usd`;
  const data = await fetchJsonSafe<Record<string, { usd?: number }>>(url, 4000);
  if (!data || typeof data !== 'object') return out;

  for (const id of unique) {
    const p = Number(data[id]?.usd);
    if (Number.isFinite(p) && p > 0) {
      out.set(id, p);
    }
  }
  return out;
}

async function fetchBinanceUsdPrices(
  baseSymbols: string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const candidates = Array.from(
    new Set(
      baseSymbols
        .map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z0-9]{2,12}$/.test(s) && s !== 'USDT'),
    ),
  );
  if (candidates.length === 0) return out;

  const pairs = candidates.map((s) => `${s}USDT`);
  const url = `https://api.binance.com/api/v3/ticker/price?symbols=${encodeURIComponent(
    JSON.stringify(pairs),
  )}`;
  const batch = await fetchJsonSafe<Array<{ symbol?: string; price?: string }>>(
    url,
    3500,
  );
  if (Array.isArray(batch)) {
    for (const item of batch) {
      const sym = String(item?.symbol || '');
      const price = Number(item?.price);
      if (sym.endsWith('USDT') && Number.isFinite(price) && price > 0) {
        out.set(sym.slice(0, -4), price);
      }
    }
    if (out.size > 0) return out;
  }

  // If batch rejected because one custom symbol isn't listed on Binance, probe individually in parallel
  await Promise.all(
    candidates.map(async (sym) => {
      const single = await fetchJsonSafe<{ price?: string }>(
        `https://api.binance.com/api/v3/ticker/price?symbol=${encodeURIComponent(`${sym}USDT`)}`,
        2500,
      );
      const p = Number(single?.price);
      if (Number.isFinite(p) && p > 0) {
        out.set(sym, p);
      }
    }),
  );
  return out;
}

async function fetchCoinbaseSpotUsd(baseSymbol: string): Promise<number | null> {
  const sym = baseSymbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(sym)) return null;
  const data = await fetchJsonSafe<{ data?: { amount?: string } }>(
    `https://api.coinbase.com/v2/prices/${encodeURIComponent(sym)}-USD/spot`,
    2500,
  );
  const p = Number(data?.data?.amount);
  return Number.isFinite(p) && p > 0 ? p : null;
}

/**
 * Fetches live USD unit prices for a list of configured crypto assets using:
 *   1. Manual per-asset USD price override (if configured)
 *   2. Short-lived 60s in-memory cache (unless forceRefresh = true)
 *   3. Parallel CoinGecko + Binance batch feeds, with Coinbase & stablecoin $1 fallbacks
 */
export async function fetchCryptoUsdQuotes(
  assets: CryptoAssetItem[],
  forceRefresh = false,
): Promise<Record<string, CryptoUsdQuote>> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const quotes: Record<string, CryptoUsdQuote> = {};
  const needLive: CryptoAssetItem[] = [];

  for (const asset of assets) {
    if (
      typeof asset.manualUsdPrice === 'number' &&
      Number.isFinite(asset.manualUsdPrice) &&
      asset.manualUsdPrice > 0
    ) {
      quotes[asset.id] = {
        assetId: asset.id,
        symbol: asset.symbol,
        usdPrice: asset.manualUsdPrice,
        source: 'manual',
        updatedAt: nowIso,
      };
      continue;
    }

    const baseSym = extractBaseCryptoSymbol(asset.symbol);
    const cgId = resolveAssetCoinGeckoId(asset);
    const cacheKey = cgId ? `cg:${cgId}` : `sym:${baseSym}`;
    const cached = quoteCache.get(cacheKey);

    if (!forceRefresh && isFresh(cached, nowMs) && cached) {
      quotes[asset.id] = {
        assetId: asset.id,
        symbol: asset.symbol,
        usdPrice: cached.usdPrice,
        source: cached.source,
        updatedAt: cached.updatedAt,
      };
      continue;
    }

    needLive.push(asset);
  }

  if (needLive.length === 0) {
    return quotes;
  }

  const cgIds = needLive
    .map((a) => resolveAssetCoinGeckoId(a))
    .filter((id): id is string => Boolean(id));
  const baseSymbols = needLive.map((a) => extractBaseCryptoSymbol(a.symbol));

  const [cgPrices, binancePrices] = await Promise.all([
    fetchCoinGeckoUsdPrices(cgIds),
    fetchBinanceUsdPrices(baseSymbols),
  ]);

  const missingForCoinbase: CryptoAssetItem[] = [];

  for (const asset of needLive) {
    const baseSym = extractBaseCryptoSymbol(asset.symbol);
    const cgId = resolveAssetCoinGeckoId(asset);
    const cacheKey = cgId ? `cg:${cgId}` : `sym:${baseSym}`;

    const bnVal = binancePrices.get(baseSym);
    const cgVal = cgId ? cgPrices.get(cgId) : undefined;

    let chosenPrice: number | undefined;
    let source = '';
    if (cgVal !== undefined) {
      chosenPrice = cgVal;
      source = 'coingecko';
    } else if (bnVal !== undefined) {
      chosenPrice = bnVal;
      source = 'binance';
    }

    if (chosenPrice !== undefined) {
      const entry: CachedQuoteEntry = {
        usdPrice: chosenPrice,
        source,
        updatedAt: nowIso,
        fetchedAtMs: nowMs,
      };
      quoteCache.set(cacheKey, entry);
      quotes[asset.id] = {
        assetId: asset.id,
        symbol: asset.symbol,
        usdPrice: chosenPrice,
        source,
        updatedAt: nowIso,
      };
    } else {
      missingForCoinbase.push(asset);
    }
  }

  if (missingForCoinbase.length > 0) {
    await Promise.all(
      missingForCoinbase.map(async (asset) => {
        const baseSym = extractBaseCryptoSymbol(asset.symbol);
        const cgId = resolveAssetCoinGeckoId(asset);
        const cacheKey = cgId ? `cg:${cgId}` : `sym:${baseSym}`;

        const cbVal = await fetchCoinbaseSpotUsd(baseSym);
        if (cbVal !== null) {
          const entry: CachedQuoteEntry = {
            usdPrice: cbVal,
            source: 'coinbase',
            updatedAt: nowIso,
            fetchedAtMs: nowMs,
          };
          quoteCache.set(cacheKey, entry);
          quotes[asset.id] = {
            assetId: asset.id,
            symbol: asset.symbol,
            usdPrice: cbVal,
            source: 'coinbase',
            updatedAt: nowIso,
          };
          return;
        }

        // Fall back to stale cache if offline/rate-limited, or $1.00 for USD stablecoins
        const stale = quoteCache.get(cacheKey);
        if (stale) {
          quotes[asset.id] = {
            assetId: asset.id,
            symbol: asset.symbol,
            usdPrice: stale.usdPrice,
            source: stale.source,
            updatedAt: stale.updatedAt,
          };
        } else if (isStablecoinAsset(asset)) {
          quotes[asset.id] = {
            assetId: asset.id,
            symbol: asset.symbol,
            usdPrice: 1,
            source: 'stablecoin',
            updatedAt: nowIso,
          };
        }
      }),
    );
  }

  return quotes;
}
