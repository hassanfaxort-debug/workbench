import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { prisma } from '../../prisma';
import { createCaller } from '../../routerTrpc/_app';
import {
  buildExplorerAddressLink,
  buildExplorerTxLink,
  computeCryptoAddressEntrySummary,
  computeCryptoGlobalSummary,
  computeCryptoPlatformDiffSummary,
  computeCryptoSummaryForEntries,
  DEFAULT_CRYPTO_ASSETS,
  formatUsdAmount,
  getDateKeyInTimeZone,
  isClickableChainAddress,
  isStablecoinAsset,
  localWallClockToUtcIso,
  type CryptoTransferEntry,
} from '../../../shared/workbench/cryptoTracker';
import {
  KNOWN_CONTRACTS,
  normalizeAndValidateCryptoAddress,
  parseBtcRawTx,
  resolveEffectiveSyncConfig,
} from '../../workbench/cryptoChainSync';

describe('Crypto Tracker Engine & Router E2E (PostgreSQL)', () => {
  let testAccountId = 0;
  let caller: ReturnType<typeof createCaller>;
  let anonCaller: ReturnType<typeof createCaller>;

  beforeAll(async () => {
    const acc = await prisma.accounts.create({
      data: {
        name: `__wb_crypto_e2e_${Date.now()}`,
        nickname: 'CryptoTester',
        password: 'pbkdf2:00:00',
        role: 'user',
      },
    });
    testAccountId = acc.id;
    caller = createCaller({
      id: String(acc.id),
      name: acc.name,
      sub: String(acc.id),
      role: 'user',
      exp: 0,
      iat: 0,
    });
    anonCaller = createCaller(null as any);
  });

  afterAll(async () => {
    if (testAccountId) {
      await prisma.config.deleteMany({ where: { userId: testAccountId } });
      await prisma.accounts.delete({ where: { id: testAccountId } });
    }
  });

  test('timezone wall-clock conversion & daily totals switch accurately between Asia/Shanghai and America/New_York', () => {
    // 2026-12-06 08:00 America/New_York (EST, UTC-5) === 2026-12-06 13:00Z === 2026-12-06 21:00 Asia/Shanghai
    const utcMorningNy = localWallClockToUtcIso(
      '2026-12-06',
      '08:00',
      'America/New_York',
    );
    expect(utcMorningNy.startsWith('2026-12-06T13:00:00')).toBe(true);
    expect(getDateKeyInTimeZone(utcMorningNy, 'America/New_York')).toBe('2026-12-06');
    expect(getDateKeyInTimeZone(utcMorningNy, 'Asia/Shanghai')).toBe('2026-12-06');

    // 2026-12-06 21:00 America/New_York (EST) === 2026-12-07 02:00Z === 2026-12-07 10:00 Asia/Shanghai
    const utcNightNy = localWallClockToUtcIso(
      '2026-12-06',
      '21:00',
      'America/New_York',
    );
    expect(utcNightNy.startsWith('2026-12-07T02:00:00')).toBe(true);
    expect(getDateKeyInTimeZone(utcNightNy, 'America/New_York')).toBe('2026-12-06');
    expect(getDateKeyInTimeZone(utcNightNy, 'Asia/Shanghai')).toBe('2026-12-07');

    const entries: CryptoTransferEntry[] = [
      {
        id: 't1',
        assetId: 'coin_btc',
        direction: 'receive',
        amount: '0.5',
        occurredAt: utcMorningNy,
      },
      {
        id: 't2',
        assetId: 'coin_btc',
        direction: 'receive',
        amount: '1.25',
        occurredAt: utcNightNy,
      },
      {
        id: 't3',
        assetId: 'coin_btc',
        direction: 'send',
        amount: '0.25',
        occurredAt: utcNightNy,
      },
    ];

    // Simulated "now": 2026-12-07 03:00Z (NY: 2026-12-06 22:00 | Beijing: 2026-12-07 11:00)
    const nowInstant = new Date('2026-12-07T03:00:00.000Z');

    const nySummary = computeCryptoSummaryForEntries(
      ['coin_btc'],
      entries,
      DEFAULT_CRYPTO_ASSETS,
      'America/New_York',
      nowInstant,
    )[0];
    expect(nySummary.totalReceive).toBe(1.75);
    expect(nySummary.totalSend).toBe(0.25);
    expect(nySummary.netBalance).toBe(1.5);
    expect(nySummary.todayReceive).toBe(1.75); // Both Dec 6 morning & Dec 6 night in NY!
    expect(nySummary.todaySend).toBe(0.25);

    const cnSummary = computeCryptoSummaryForEntries(
      ['coin_btc'],
      entries,
      DEFAULT_CRYPTO_ASSETS,
      'Asia/Shanghai',
      nowInstant,
    )[0];
    expect(cnSummary.totalReceive).toBe(1.75);
    expect(cnSummary.totalSend).toBe(0.25);
    expect(cnSummary.todayReceive).toBe(1.25); // Only Dec 7 Beijing entry counts as today!
    expect(cnSummary.todaySend).toBe(0.25);

    // Multi-platform aggregation
    const global = computeCryptoGlobalSummary(
      [
        { trackedAssetIds: ['coin_btc'], entries: entries.slice(0, 2) },
        { trackedAssetIds: ['coin_btc'], entries: entries.slice(2) },
      ],
      DEFAULT_CRYPTO_ASSETS,
      'Asia/Shanghai',
      nowInstant,
    );
    expect(global[0].totalReceive).toBe(1.75);
    expect(global[0].totalSend).toBe(0.25);
  });

  test('router seeds 6 coins + A/B platforms, supports custom coins/platforms/timezone & 3 share modes', async () => {
    const initial = await caller.workbench.crypto.getState();
    expect(initial.timezone).toBe('Asia/Shanghai');
    expect(initial.assets.map((a) => a.symbol)).toEqual([
      'BTC',
      'ETH',
      'USDT-TRC20',
      'USDT-ERC20',
      'BNB',
      'SOL',
    ]);
    expect(initial.platforms.map((p) => p.name)).toEqual(['A 平台', 'B 平台']);

    // Switch timezone to US Eastern
    const tzRes = await caller.workbench.crypto.setTimeZone({
      timezone: 'America/New_York',
    });
    expect(tzRes.timezone).toBe('America/New_York');

    // Add custom coin TON attached to A 平台
    const platA = initial.platforms[0];
    const addedAsset = await caller.workbench.crypto.addAsset({
      symbol: 'TON',
      name: 'Toncoin',
      network: 'TON',
      decimals: 4,
      attachToPlatformIds: [platA.id],
    });
    expect(addedAsset.assets.some((a) => a.symbol === 'TON')).toBe(true);

    // Rename A 平台 -> Binance 主站 & create C 平台
    const renamed = await caller.workbench.crypto.renamePlatform({
      id: platA.id,
      name: 'Binance 主站',
    });
    expect(renamed.name).toBe('Binance 主站');

    const platC = await caller.workbench.crypto.createPlatform({
      name: 'C 平台',
      trackedAssetIds: ['coin_btc', 'coin_usdt_trc20'],
    });
    expect(platC.name).toBe('C 平台');

    // Save transfer entry on platform A
    const savedA = await caller.workbench.crypto.savePlatformData({
      id: platA.id,
      entries: [
        {
          id: 'tx_1',
          assetId: 'coin_btc',
          direction: 'receive',
          amount: '0.8',
          occurredAt: new Date().toISOString(),
          note: '矿池转入',
        },
      ],
    });
    expect(savedA.entries.length).toBe(1);

    // --- Share Mode A: view only ---
    const shareA = await caller.workbench.crypto.upsertShare({
      platformId: platA.id,
      isActive: true,
      mode: 'view',
    });
    const pubView = await anonCaller.workbench.crypto.getPublicShare({
      token: shareA.shareToken,
    });
    expect(pubView.mode).toBe('view');
    expect(pubView.timezone).toBe('America/New_York');
    expect(pubView.name).toBe('Binance 主站');
    await expect(
      anonCaller.workbench.crypto.savePublicEdit({
        token: shareA.shareToken,
        name: 'Hijacked',
        trackedAssetIds: pubView.trackedAssetIds,
        entries: pubView.entries,
      }),
    ).rejects.toThrow('未开启自由编辑权限');

    // --- Share Mode B: approval ---
    await caller.workbench.crypto.upsertShare({
      platformId: platA.id,
      isActive: true,
      mode: 'approval',
    });
    const proposedEntries = [
      ...savedA.entries,
      {
        id: 'tx_guest_b',
        assetId: 'coin_btc',
        direction: 'send' as const,
        amount: '0.2',
        occurredAt: new Date().toISOString(),
        note: '提现到冷钱包',
      },
    ];
    const diffs = computeCryptoPlatformDiffSummary(
      savedA.name,
      savedA.trackedAssetIds,
      savedA.entries,
      savedA.name,
      savedA.trackedAssetIds,
      proposedEntries,
      addedAsset.assets,
      'America/New_York',
    );
    expect(diffs.some((d) => d.kind === 'entry_added')).toBe(true);

    const submitted = await anonCaller.workbench.crypto.submitPublicApprovalRequest({
      token: shareA.shareToken,
      guestName: '审计同事',
      note: '补充一笔提现记录',
      proposedName: savedA.name,
      proposedTrackedAssetIds: savedA.trackedAssetIds,
      proposedEntries,
    });
    expect(submitted.diffCount).toBe(1);

    const reviewed = await caller.workbench.crypto.reviewRequest({
      requestId: submitted.requestId,
      action: 'approve',
    });
    expect(reviewed.status).toBe('approved');

    // Verify owner platform reflects approved entry immediately
    const stateAfterApprove = await caller.workbench.crypto.getState();
    const updatedA = stateAfterApprove.platforms.find((p) => p.id === platA.id)!;
    expect(updatedA.entries.length).toBe(2);

    // --- Share Mode C: edit (direct real-time sync) ---
    await caller.workbench.crypto.upsertShare({
      platformId: platA.id,
      isActive: true,
      mode: 'edit',
    });
    const pubEdit = await anonCaller.workbench.crypto.getPublicShare({
      token: shareA.shareToken,
    });
    const directRes = await anonCaller.workbench.crypto.savePublicEdit({
      token: shareA.shareToken,
      expectedRevision: pubEdit.revision,
      name: pubEdit.name,
      trackedAssetIds: pubEdit.trackedAssetIds,
      entries: [
        ...pubEdit.entries,
        {
          id: 'tx_guest_c',
          assetId: 'coin_btc',
          direction: 'receive',
          amount: '0.4',
          occurredAt: new Date().toISOString(),
          note: '协作直接新增',
        },
      ],
    });
    expect(directRes.revision).toBe(pubEdit.revision + 1);

    const finalState = await caller.workbench.crypto.getState();
    const finalA = finalState.platforms.find((p) => p.id === platA.id)!;
    expect(finalA.entries.some((e) => e.id === 'tx_guest_c')).toBe(true);
  });

  test('validates wallet addresses across chains & parses BTC UTXO flows cleanly', () => {
    const btcAsset = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_btc')!;
    const trcAsset = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_usdt_trc20')!;
    const ethAsset = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_eth')!;

    expect(
      normalizeAndValidateCryptoAddress(
        '  BC1QV25Q5XTFJ45PWK520X2N399GSHLLAXFYVJLYGC ',
        btcAsset,
      ),
    ).toEqual({
      valid: true,
      normalized: 'bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc',
    });
    expect(
      normalizeAndValidateCryptoAddress('not-a-btc-address', btcAsset).valid,
    ).toBe(false);
    expect(
      normalizeAndValidateCryptoAddress('TN3W4H6rK2ce4vX9YnFQHwKENnHjoxb3m9', trcAsset).valid,
    ).toBe(true);
    expect(
      normalizeAndValidateCryptoAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', ethAsset).valid,
    ).toBe(true);

    const tracked = 'bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc';
    const existingMap = new Map<string, CryptoTransferEntry>();

    // Pure external deposit (0.05 BTC)
    const depositEntry = parseBtcRawTx(
      {
        txid: 'tx_dep_001',
        fee: 350,
        vin: [{ prevout: { scriptpubkey_address: 'bc1qsender0001', value: 5000350 } }],
        vout: [{ scriptpubkey_address: tracked, value: 5000000 }],
        status: { confirmed: true, block_height: 979000, block_time: 1796600000 },
      },
      tracked,
      'coin_btc',
      'addr_1',
      existingMap,
      '2026-12-07T00:00:00.000Z',
    );
    expect(depositEntry.direction).toBe('receive');
    expect(depositEntry.amount).toBe('0.05');
    expect(depositEntry.confirmationsStatus).toBe('confirmed');

    // Chained UTXO spend with self-change (-17 sats fee)
    const selfChangeEntry = parseBtcRawTx(
      {
        txid: 'e8cd77186d1e6deafe5f637b533833c01a714b2d293f287aac7fdb721ec77a27',
        fee: 17,
        vin: [{ prevout: { scriptpubkey_address: tracked, value: 175483 } }],
        vout: [
          { scriptpubkey_type: 'op_return', value: 0 },
          { scriptpubkey_address: tracked, value: 175466 },
        ],
        status: { confirmed: false },
      },
      tracked,
      'coin_btc',
      'addr_1',
      existingMap,
      '2026-12-07T01:59:00.000Z',
    );
    expect(selfChangeEntry.direction).toBe('send');
    expect(selfChangeEntry.amount).toBe('0.00000017');
    expect(selfChangeEntry.confirmationsStatus).toBe('mempool');

    const addrSummary = computeCryptoAddressEntrySummary(
      'addr_1',
      [depositEntry, selfChangeEntry],
      'Asia/Shanghai',
      8,
      new Date('2026-12-07T02:00:00.000Z'),
    );
    expect(addrSummary.syncedReceive).toBe(0.05);
    expect(addrSummary.syncedSend).toBe(0.00000017);
    expect(addrSummary.todaySend).toBe(0.00000017);
    expect(addrSummary.syncedCount).toBe(2);
  });

  test('tracks real BTC address bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc via addAddressAndSync', async () => {
    const state = await caller.workbench.crypto.getState();
    const platB = state.platforms[1];
    const targetAddr = 'bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc';

    const res = await caller.workbench.crypto.addAddressAndSync({
      platformId: platB.id,
      assetId: 'coin_btc',
      address: targetAddr,
      label: '测试追踪 BTC 地址',
      syncNow: true,
    });

    expect(res.addedAddress.address).toBe(targetAddr);
    expect(res.platform.addresses.some((a) => a.address === targetAddr)).toBe(true);
    if (!res.syncError) {
      expect(res.addedAddress.chainStats?.totalTxCount).toBeGreaterThan(100);
      expect(res.addedAddress.chainStats?.confirmedReceive).toBeGreaterThan(0);
      expect(res.addedAddress.chainStats?.syncedTxCount).toBeGreaterThan(0);
      expect(
        res.platform.entries.some((e) => e.trackedAddressId === res.addedAddress.id),
      ).toBe(true);
    }

    // Duplicate same-coin address on same platform should be rejected
    await expect(
      caller.workbench.crypto.addAddressAndSync({
        platformId: platB.id,
        assetId: 'coin_btc',
        address: targetAddr,
        syncNow: false,
      }),
    ).rejects.toThrow('已添加');
  }, 20000);

  test('supports custom syncConfig presets/overrides for USDC (ERC20/TRC20/SOL/RPC) and ETH internal txs', async () => {
    // 1. Resolution priority: address override > coin syncConfig > smart auto inference
    const genericUsdc = {
      id: 'coin_usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      network: 'USDC-ERC20',
      color: 'blue' as const,
      decimals: 6,
    };
    const autoErc = resolveEffectiveSyncConfig(genericUsdc);
    expect(autoErc.protocol).toBe('evm_blockscout');
    expect(autoErc.contractAddress).toBe(KNOWN_CONTRACTS.USDC_ERC20);

    const autoTrc = resolveEffectiveSyncConfig(
      genericUsdc,
      undefined,
      'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7',
    );
    expect(autoTrc.protocol).toBe('tron_trongrid');
    expect(autoTrc.contractAddress).toBe(KNOWN_CONTRACTS.USDC_TRC20);

    const customBase = resolveEffectiveSyncConfig(genericUsdc, {
      protocol: 'evm_rpc',
      apiUrl: 'https://base-rpc.publicnode.com',
      contractAddress: KNOWN_CONTRACTS.USDC_BASE,
    });
    expect(customBase.protocol).toBe('evm_rpc');
    expect(customBase.apiUrl).toBe('https://base-rpc.publicnode.com');

    // 2. Add custom coin USDC with explicit evm_blockscout syncConfig and sync real address
    const state = await caller.workbench.crypto.getState();
    const platA = state.platforms[0];
    const usdcRes = await caller.workbench.crypto.addAsset({
      symbol: 'USDC',
      name: 'USD Coin',
      network: 'ERC-20',
      decimals: 6,
      syncConfig: {
        protocol: 'evm_blockscout',
        apiUrl: 'https://eth.blockscout.com/api/v2',
        contractAddress: KNOWN_CONTRACTS.USDC_ERC20,
        explorerBaseUrl: 'https://eth.blockscout.com/address/',
      },
      attachToPlatformIds: [platA.id],
    });
    const usdcAsset = usdcRes.asset;
    expect(usdcAsset.syncConfig?.protocol).toBe('evm_blockscout');
    expect(usdcAsset.syncConfig?.contractAddress).toBe(KNOWN_CONTRACTS.USDC_ERC20);

    const usdcSync = await caller.workbench.crypto.addAddressAndSync({
      platformId: platA.id,
      assetId: usdcAsset.id,
      address: '0xd661623947EF2Ead12D577b47021C167d163B0c5',
      label: 'USDC 测试地址',
      syncNow: true,
    });
    expect(usdcSync.addedAddress.chainStats?.provider).not.toBe('manual');
    if (!usdcSync.syncError) {
      expect(usdcSync.addedAddress.chainStats?.confirmedBalance).toBeGreaterThan(0);
      expect(usdcSync.addedAddress.chainStats?.syncedTxCount).toBeGreaterThan(0);
    }

    // 3. Per-address custom syncConfigOverride via updateAddressSyncConfig (e.g. Base RPC)
    const overrideRes = await caller.workbench.crypto.updateAddressSyncConfig({
      platformId: platA.id,
      addressId: usdcSync.addedAddress.id,
      syncConfigOverride: {
        protocol: 'evm_rpc',
        apiUrl: 'https://base-rpc.publicnode.com',
        contractAddress: KNOWN_CONTRACTS.USDC_BASE,
        explorerBaseUrl: 'https://basescan.org/address/',
      },
      syncNow: true,
    });
    expect(overrideRes.updatedAddress.syncConfigOverride?.protocol).toBe('evm_rpc');
    expect(overrideRes.updatedAddress.chainStats?.provider).toBe(
      'base-rpc.publicnode.com',
    );

    // 4. Native ETH internal-transactions + counters check
    const ethSync = await caller.workbench.crypto.addAddressAndSync({
      platformId: platA.id,
      assetId: 'coin_eth',
      address: '0x0cc733B6201861B85D05BD54cB1f0ad455AEA0FD',
      label: 'ETH 合约地址',
      syncNow: true,
    });
    if (!ethSync.syncError) {
      expect(ethSync.addedAddress.chainStats?.confirmedBalance).toBeGreaterThan(0);
      expect(ethSync.addedAddress.chainStats?.totalTxCount).toBeGreaterThan(100);
      expect(ethSync.addedAddress.chainStats?.syncedTxCount).toBeGreaterThan(0);
      expect(
        ethSync.platform.entries.some(
          (e) => e.assetId === 'coin_eth' && isClickableChainAddress(e.counterParty),
        ),
      ).toBe(true);
    }
  }, 30000);

  test('computes explorer links for counterparty addresses & fetches USD prices (including manual override)', async () => {
    const btc = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_btc')!;
    const trc = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_usdt_trc20')!;
    const sol = DEFAULT_CRYPTO_ASSETS.find((a) => a.id === 'coin_sol')!;
    const usdcGeneric = {
      id: 'coin_usdc',
      symbol: 'USDC',
      name: 'USD Coin',
      network: 'ERC-20',
      color: 'blue' as const,
      decimals: 6,
    };

    expect(isClickableChainAddress('bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc')).toBe(true);
    expect(isClickableChainAddress('0x532d9A1AFc67FD3d72382a7E9218e89b8E55CEa5')).toBe(true);
    expect(isClickableChainAddress('自转找零 (OP_RETURN)')).toBe(false);
    expect(isClickableChainAddress('链上转入')).toBe(false);

    expect(
      buildExplorerAddressLink('bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc', btc),
    ).toBe('https://mempool.space/address/bc1qv25q5xtfj45pwk520x2n399gshllaxfyvjlygc');
    expect(
      buildExplorerAddressLink('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', trc),
    ).toBe('https://tronscan.org/#/address/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t');
    expect(
      buildExplorerAddressLink('0x532d9A1AFc67FD3d72382a7E9218e89b8E55CEa5', usdcGeneric, {
        protocol: 'evm_rpc',
        apiUrl: 'https://base-rpc.publicnode.com',
      }),
    ).toBe('https://basescan.org/address/0x532d9A1AFc67FD3d72382a7E9218e89b8E55CEa5');

    expect(buildExplorerTxLink('0xabc123', usdcGeneric)).toBe(
      'https://eth.blockscout.com/tx/0xabc123',
    );
    expect(buildExplorerTxLink('sig123', sol)).toBe('https://solscan.io/tx/sig123');
    expect(buildExplorerTxLink('tronhash', trc)).toBe(
      'https://tronscan.org/#/transaction/tronhash',
    );

    expect(isStablecoinAsset(usdcGeneric)).toBe(true);
    expect(formatUsdAmount(102299.2827)).toBe('$102,299.28');
    expect(formatUsdAmount(0)).toBe('$0.00');

    // Custom asset with manualUsdPrice override + live prices via getState & refreshUsdPrices
    const customAdded = await caller.workbench.crypto.addAsset({
      symbol: 'MYCOIN',
      name: 'My Token',
      decimals: 4,
      manualUsdPrice: 12.5,
    });
    expect(customAdded.asset.manualUsdPrice).toBe(12.5);

    const state = await caller.workbench.crypto.getState();
    expect(state.usdPrices['coin_btc']?.usdPrice).toBeGreaterThan(1000);
    expect(state.usdPrices['coin_usdt_trc20']?.usdPrice).toBeGreaterThan(0.9);
    expect(state.usdPrices[customAdded.asset.id]?.usdPrice).toBe(12.5);
    expect(state.usdPrices[customAdded.asset.id]?.source).toBe('manual');

    const refreshed = await caller.workbench.crypto.refreshUsdPrices();
    expect(refreshed.usdPrices['coin_eth']?.usdPrice).toBeGreaterThan(100);
    expect(refreshed.usdPrices[customAdded.asset.id]?.usdPrice).toBe(12.5);

    // Cross-coin address drag-reorder persistence (e.g. moving USDT-TRC20 above BTC)
    const platB = state.platforms[1];
    const trcAddr = await caller.workbench.crypto.addAddressAndSync({
      platformId: platB.id,
      assetId: 'coin_usdt_trc20',
      address: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      label: 'USDT-TRC20 地址',
      syncNow: false,
    });
    const beforeIds = trcAddr.platform.addresses.map((a) => a.id);
    expect(beforeIds.length).toBeGreaterThanOrEqual(2);
    const reversedAddresses = [...trcAddr.platform.addresses].reverse();
    const savedReordered = await caller.workbench.crypto.savePlatformData({
      id: platB.id,
      addresses: reversedAddresses,
    });
    expect(savedReordered.addresses[0].assetId).toBe('coin_usdt_trc20');
    expect(savedReordered.addresses.map((a) => a.id)).toEqual(
      [...beforeIds].reverse(),
    );

    // Coin summary row drag-reorder persistence via trackedAssetIds
    const reorderedTrackedIds = ['coin_usdt_trc20', 'coin_btc', 'coin_bnb'];
    const savedCoinOrder = await caller.workbench.crypto.savePlatformData({
      id: platB.id,
      trackedAssetIds: reorderedTrackedIds,
    });
    expect(savedCoinOrder.trackedAssetIds.slice(0, 3)).toEqual(
      reorderedTrackedIds,
    );
    const orderedSummary = computeCryptoSummaryForEntries(
      savedCoinOrder.trackedAssetIds,
      savedCoinOrder.entries,
      state.assets,
      'Asia/Shanghai',
    );
    expect(orderedSummary.map((r) => r.symbol).slice(0, 3)).toEqual([
      'USDT-TRC20',
      'BTC',
      'BNB',
    ]);
  }, 20000);
});
