import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  moveUnlockedItems,
  sanitizeWorkbenchPrefs,
  toggleIdInList,
  type DashboardModulePref,
} from '../../../shared/workbench/prefs';
import { prisma } from '../../prisma';
import { createCaller } from '../../routerTrpc/_app';

describe('Workbench Position Lock Engine & Prefs Persistence (PostgreSQL)', () => {
  let testAccountId = 0;
  let caller: ReturnType<typeof createCaller>;

  beforeAll(async () => {
    const acc = await prisma.accounts.create({
      data: {
        name: `__wb_lock_${Date.now()}`,
        nickname: 'LockTester',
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
  });

  afterAll(async () => {
    if (testAccountId) {
      await prisma.config.deleteMany({ where: { userId: testAccountId } });
      await prisma.accounts.deleteMany({ where: { id: testAccountId } });
    }
  });

  test('moveUnlockedItems keeps single and multiple locked items fixed at exact indices', () => {
    const order = ['A', 'B', 'C', 'D', 'E'];
    // Pin B (idx 1) and D (idx 3); drag A -> E
    const locked = new Set(['B', 'D']);
    expect(moveUnlockedItems(order, (x) => x, 'A', 'E', locked)).toEqual([
      'C',
      'B',
      'E',
      'D',
      'A',
    ]);
    // Drag E -> A across locked D and B
    expect(moveUnlockedItems(order, (x) => x, 'E', 'A', locked)).toEqual([
      'E',
      'B',
      'A',
      'D',
      'C',
    ]);
    // Dragging a locked item or dropping onto a locked item is a no-op
    expect(moveUnlockedItems(order, (x) => x, 'B', 'E', locked)).toEqual(order);
    expect(moveUnlockedItems(order, (x) => x, 'A', 'B', locked)).toEqual(order);

    // Object list variant
    const mods: DashboardModulePref[] = [
      { id: 'quick-capture', span: 'full', visible: true },
      { id: 'todo', span: 'wide', visible: true, locked: true },
      { id: 'bills', span: 'narrow', visible: true },
    ];
    const nextMods = moveUnlockedItems(
      mods,
      (m) => m.id,
      'quick-capture',
      'bills',
      new Set(['todo']),
    );
    expect(nextMods.map((m) => m.id)).toEqual([
      'bills',
      'todo',
      'quick-capture',
    ]);
  });

  test('toggleIdInList toggles IDs cleanly and sanitizeWorkbenchPrefs deduplicates lock arrays', () => {
    expect(toggleIdInList(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleIdInList(['a', 'b'], 'a')).toEqual(['b']);

    const sanitized = sanitizeWorkbenchPrefs({
      lockedSidebarItems: ['bills', ' bills ', '', 'bills'],
      lockedFloatingToolIds: ['1', '2', '1'],
      billsLayout: {
        lockedSections: ['kpi-cards', 'kpi-cards', 'unknown-sec'],
        lockedToolbarGroups: ['clipboard-ops', 'bogus'],
        lockedGridElements: ['formula', 'bad-el'],
      },
      cryptoLayout: {
        lockedModules: ['coin-summary', 'bad-mod'],
        lockedAddressIds: ['addr_1', 'addr_1', '  addr_2 '],
        lockedSummaryAssetIds: ['coin_btc', ''],
      },
    });
    expect(sanitized.lockedSidebarItems).toEqual(['bills']);
    expect(sanitized.lockedFloatingToolIds).toEqual(['1', '2']);
    expect(sanitized.billsLayout.lockedSections).toEqual(['kpi-cards']);
    expect(sanitized.billsLayout.lockedToolbarGroups).toEqual([
      'clipboard-ops',
    ]);
    expect(sanitized.billsLayout.lockedGridElements).toEqual(['formula']);
    expect(sanitized.cryptoLayout.lockedModules).toEqual(['coin-summary']);
    expect(sanitized.cryptoLayout.lockedAddressIds).toEqual([
      'addr_1',
      'addr_2',
    ]);
    expect(sanitized.cryptoLayout.lockedSummaryAssetIds).toEqual(['coin_btc']);

    // Legacy prefs compatibility: drops old dashboard bookmarks/rss modules & places bookmarks/rss below workbench-home
    const migrated = sanitizeWorkbenchPrefs({
      sidebarOrder: ['workbench-home', 'blinko', 'bills'],
      dashboardModules: [
        { id: 'quick-capture', span: 'full', visible: true },
        { id: 'bookmarks', span: 'wide', visible: true },
        { id: 'rss', span: 'narrow', visible: true },
      ],
    });
    expect(migrated.sidebarOrder.slice(0, 4)).toEqual([
      'workbench-home',
      'bookmarks',
      'rss',
      'blinko',
    ]);
    expect(migrated.dashboardModules.map((m) => m.id)).toEqual([
      'quick-capture',
      'todo',
      'bills',
    ]);
  });

  test('tRPC workbench.prefs persists and resets locks across dashboard, bills, crypto, sidebar, and floating tools', async () => {
    const savedDash = await caller.workbench.prefs.saveDashboard({
      dashboardModules: [
        { id: 'quick-capture', span: 'full', visible: true, locked: true },
        { id: 'todo', span: 'wide', visible: true, locked: false },
        { id: 'bills', span: 'narrow', visible: true, locked: true },
      ],
    });
    expect(
      savedDash.dashboardModules.find((m) => m.id === 'quick-capture')?.locked,
    ).toBe(true);
    expect(
      savedDash.dashboardModules.find((m) => m.id === 'todo')?.locked,
    ).toBeUndefined();
    expect(
      savedDash.dashboardModules.find((m) => m.id === 'bills')?.locked,
    ).toBe(true);

    const savedSidebar = await caller.workbench.prefs.saveSidebar({
      lockedSidebarItems: ['workbench-home', 'bills'],
    });
    expect(savedSidebar.lockedSidebarItems).toEqual([
      'workbench-home',
      'bills',
    ]);

    const savedBills = await caller.workbench.prefs.saveBillsLayout({
      lockedSections: ['sheets-header', 'sheet-grid'],
      lockedToolbarGroups: ['currency-ops'],
      lockedGridElements: ['formula'],
    });
    expect(savedBills.billsLayout.lockedSections).toEqual([
      'sheets-header',
      'sheet-grid',
    ]);
    expect(savedBills.billsLayout.lockedToolbarGroups).toEqual([
      'currency-ops',
    ]);
    expect(savedBills.billsLayout.lockedGridElements).toEqual(['formula']);

    const savedCrypto = await caller.workbench.prefs.saveCryptoLayout({
      lockedModules: ['wallet-addresses', 'coin-summary'],
      lockedAddressIds: ['addr_usdt_1', 'addr_btc_1'],
      lockedSummaryAssetIds: ['coin_btc'],
    });
    expect(savedCrypto.cryptoLayout.lockedModules).toEqual([
      'wallet-addresses',
      'coin-summary',
    ]);
    expect(savedCrypto.cryptoLayout.lockedAddressIds).toEqual([
      'addr_usdt_1',
      'addr_btc_1',
    ]);
    expect(savedCrypto.cryptoLayout.lockedSummaryAssetIds).toEqual([
      'coin_btc',
    ]);

    const savedTools = await caller.workbench.prefs.saveFloatingToolsLock({
      lockedFloatingToolIds: ['10', '25'],
    });
    expect(savedTools.lockedFloatingToolIds).toEqual(['10', '25']);

    const fetched = await caller.workbench.prefs.get();
    expect(fetched.lockedSidebarItems).toEqual(['workbench-home', 'bills']);
    expect(fetched.lockedFloatingToolIds).toEqual(['10', '25']);
    expect(fetched.billsLayout.lockedSections).toEqual([
      'sheets-header',
      'sheet-grid',
    ]);
    expect(fetched.cryptoLayout.lockedSummaryAssetIds).toEqual(['coin_btc']);

    const afterResetBills = await caller.workbench.prefs.resetBillsLayout();
    expect(afterResetBills.billsLayout.lockedSections).toEqual([]);
    expect(afterResetBills.billsLayout.lockedToolbarGroups).toEqual([]);
    expect(afterResetBills.billsLayout.lockedGridElements).toEqual([]);

    const afterResetCrypto = await caller.workbench.prefs.resetCryptoLayout();
    expect(afterResetCrypto.cryptoLayout.lockedModules).toEqual([]);
    expect(afterResetCrypto.cryptoLayout.lockedAddressIds).toEqual([]);
    expect(afterResetCrypto.cryptoLayout.lockedSummaryAssetIds).toEqual([]);

    const afterResetDash = await caller.workbench.prefs.resetDashboard();
    expect(afterResetDash.dashboardModules.some((m) => m.locked)).toBe(false);

    const afterResetSidebar = await caller.workbench.prefs.resetSidebar();
    expect(afterResetSidebar.lockedSidebarItems).toEqual([]);

    const afterResetAll = await caller.workbench.prefs.resetAll();
    expect(afterResetAll.lockedFloatingToolIds).toEqual([]);
  });
});
