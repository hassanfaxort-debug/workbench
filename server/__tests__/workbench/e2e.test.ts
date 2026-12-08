import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { prisma } from '../../prisma';
import { createCaller } from '../../routerTrpc/_app';
import { parseOpmlFeeds } from '../../workbench/rssService';
import {
  createVaultBundle,
  decryptJsonPayload,
  decryptVaultEntry,
  decryptVaultGroups,
  encryptJsonPayload,
  encryptVaultEntry,
  encryptVaultGroups,
} from '../../../shared/workbench/vaultCrypto';
import {
  isEncryptedSheetData,
  packEncryptedSheetPayload,
  unpackEncryptedSheetPacket,
} from '../../../shared/workbench/sheetFormula';

const FAST_KDF = { t: 1, m: 4096, p: 1 };

describe('Workbench End-to-End Router Integration (PostgreSQL)', () => {
  let testAccountId = 0;
  let caller: ReturnType<typeof createCaller>;

  beforeAll(async () => {
    const acc = await prisma.accounts.create({
      data: {
        name: `__wb_e2e_${Date.now()}`,
        nickname: 'E2E Tester',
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
      await prisma.tagsToNote.deleteMany({
        where: { note: { accountId: testAccountId } },
      });
      await prisma.notes.deleteMany({ where: { accountId: testAccountId } });
      await prisma.config.deleteMany({ where: { userId: testAccountId } });
      await prisma.tag.deleteMany({ where: { accountId: testAccountId } });
      await prisma.accounts.delete({ where: { id: testAccountId } });
    }
  });

  test('Enhanced Todo: priority, focus filter, and recurring spawn on completion', async () => {
    const todo = await caller.workbench.todo.upsert({
      content: '每日复盘 #效率',
      priority: 3,
      dueDate: new Date().toISOString(),
      recurrence: 'daily',
    });
    expect(todo.priority).toBe(3);
    expect(todo.recurrence).toBe('daily');

    const focusList = await caller.workbench.todo.list({ filter: 'focus' });
    expect(focusList.some((x) => x.id === todo.id)).toBe(true);

    const completedRes = await caller.workbench.todo.toggleComplete({
      id: todo.id,
      completed: true,
    });
    expect(completedRes.spawnedNextId).toBeTruthy();

    const upcoming = await caller.workbench.todo.list({ filter: 'upcoming' });
    expect(upcoming.some((x) => x.id === completedRes.spawnedNextId)).toBe(true);
  });

  test('Bookmarks & OPML parser', async () => {
    const seeded = await caller.workbench.bookmarks.seedDefaults();
    expect(seeded.seeded).toBe(true);

    const groups = await caller.workbench.bookmarks.listGroups();
    expect(groups.length).toBeGreaterThanOrEqual(2);

    const sampleOpml = `<?xml version="1.0" encoding="UTF-8"?>
      <opml version="2.0">
        <body>
          <outline text="Tech">
            <outline text="HN" title="Hacker News" type="rss" xmlUrl="https://hnrss.org/frontpage" htmlUrl="https://news.ycombinator.com"/>
          </outline>
        </body>
      </opml>`;
    const parsedFeeds = parseOpmlFeeds(sampleOpml);
    expect(parsedFeeds).toHaveLength(1);
    expect(parsedFeeds[0].category).toBe('Tech');
    expect(parsedFeeds[0].feedUrl).toBe('https://hnrss.org/frontpage');
  });

  test('Toolbar: seeds 7 builtins once, supports reorder & delete without unwanted re-seed', async () => {
    const initial = await caller.workbench.tools.list();
    expect(initial).toHaveLength(7);

    const reversedIds = [...initial.map((t) => t.id)].reverse();
    await caller.workbench.tools.reorder({ orderedIds: reversedIds });

    const afterReorder = await caller.workbench.tools.list();
    expect(afterReorder[0].id).toBe(reversedIds[0]);

    await caller.workbench.tools.setBuiltinEnabled({ builtinKey: 'json', enabled: false });
    const afterRemove = await caller.workbench.tools.list();
    expect(afterRemove).toHaveLength(6);
  });

  test('Vault: end-to-end setup, encrypted item storage, unlock, and 5-strike server lockout', async () => {
    const bundle = await createVaultBundle('StrongMaster!2026', FAST_KDF);
    await caller.workbench.vault.setup({
      ...bundle.serverPayload,
      autoLockMinutes: 15,
    });

    const cipher = await encryptVaultEntry(bundle.dekKey, {
      type: 'login',
      title: 'AWS Root',
      url: 'https://console.aws.amazon.com',
      username: 'admin@corp.io',
      password: 'Aws#Root!Password99',
      notes: '',
      group: '服务器',
      tags: ['cloud'],
      customFields: [],
    });

    const savedItem = await caller.workbench.vault.upsertItem({
      masterClientVerifier: bundle.serverPayload.masterClientVerifier,
      iv: cipher.iv,
      encryptedPayload: cipher.encryptedPayload,
    });

    // Save encrypted custom groups and verify roundtrip + batch item migration on rename
    const encGroups = await encryptVaultGroups(bundle.dekKey, ['默认', '服务器', '私有云']);
    await caller.workbench.vault.saveGroups({
      masterClientVerifier: bundle.serverPayload.masterClientVerifier,
      iv: encGroups.iv,
      encryptedPayload: encGroups.encryptedPayload,
    });

    const renamedItemCipher = await encryptVaultEntry(bundle.dekKey, {
      type: 'login',
      title: 'AWS Root',
      url: 'https://console.aws.amazon.com',
      username: 'admin@corp.io',
      password: 'Aws#Root!Password99',
      notes: '',
      group: '基础设施',
      tags: ['cloud'],
      customFields: [],
    });
    await caller.workbench.vault.batchUpdateItems({
      masterClientVerifier: bundle.serverPayload.masterClientVerifier,
      items: [
        {
          id: savedItem.id,
          iv: renamedItemCipher.iv,
          encryptedPayload: renamedItemCipher.encryptedPayload,
        },
      ],
    });

    const unlocked = await caller.workbench.vault.unlock({
      masterClientVerifier: bundle.serverPayload.masterClientVerifier,
    });
    expect(unlocked.autoLockMinutes).toBe(15);
    expect(unlocked.items).toHaveLength(1);
    expect(unlocked.encryptedGroupsIv).toBeTruthy();
    expect(unlocked.encryptedGroupsPayload).toBeTruthy();

    const decGroups = await decryptVaultGroups(
      bundle.dekKey,
      unlocked.encryptedGroupsIv!,
      unlocked.encryptedGroupsPayload!,
    );
    expect(decGroups).toEqual(['默认', '服务器', '私有云']);

    const plain = await decryptVaultEntry(
      bundle.dekKey,
      unlocked.items[0].iv,
      unlocked.items[0].encryptedPayload,
    );
    expect(plain.password).toBe('Aws#Root!Password99');
    expect(plain.group).toBe('基础设施');

    // Trigger 5 consecutive wrong verifiers -> must lock for 15 minutes
    const wrongVerifier = '0'.repeat(64);
    for (let i = 1; i <= 4; i++) {
      await expect(
        caller.workbench.vault.unlock({ masterClientVerifier: wrongVerifier }),
      ).rejects.toThrow(`还可尝试 ${5 - i} 次`);
    }
    await expect(
      caller.workbench.vault.unlock({ masterClientVerifier: wrongVerifier }),
    ).rejects.toThrow('已暂停解锁 15 分钟');

    // Even valid verifier is rejected while locked
    await expect(
      caller.workbench.vault.unlock({
        masterClientVerifier: bundle.serverPayload.masterClientVerifier,
      }),
    ).rejects.toThrow('请等待');
  });

  test('Workbench Prefs: sidebar order, custom labels, dashboard module layout & reset', async () => {
    const initial = await caller.workbench.prefs.get();
    expect(initial.sidebarOrder).toContain('bills');
    expect(initial.sidebarOrder.indexOf('bookmarks')).toBe(
      initial.sidebarOrder.indexOf('workbench-home') + 1,
    );
    expect(initial.sidebarOrder.indexOf('rss')).toBe(
      initial.sidebarOrder.indexOf('bookmarks') + 1,
    );
    expect(initial.dashboardModules.map((m) => m.id)).toEqual([
      'quick-capture',
      'todo',
      'bills',
    ]);

    const savedSidebar = await caller.workbench.prefs.saveSidebar({
      sidebarOrder: ['bills', 'workbench-home', 'blinko'],
      sidebarLabels: {
        bills: '我的账本',
        'workbench-home': '驾驶舱',
      },
    });
    expect(savedSidebar.sidebarOrder[0]).toBe('bills');
    expect(savedSidebar.sidebarLabels['bills']).toBe('我的账本');

    const savedDash = await caller.workbench.prefs.saveDashboard({
      dashboardModules: [
        { id: 'bills', span: 'full', visible: true },
        { id: 'todo', span: 'half', visible: true },
        { id: 'quick-capture', span: 'full', visible: false },
      ],
    });
    expect(savedDash.dashboardModules[0]).toEqual({
      id: 'bills',
      span: 'full',
      visible: true,
    });

    const fetched = await caller.workbench.prefs.get();
    expect(fetched.sidebarLabels['workbench-home']).toBe('驾驶舱');
    expect(fetched.dashboardModules.find((m) => m.id === 'quick-capture')?.visible).toBe(false);

    const resetDash = await caller.workbench.prefs.resetDashboard();
    expect(resetDash.dashboardModules[0].id).toBe('quick-capture');
    expect(resetDash.sidebarLabels['bills']).toBe('我的账本');

    // Bills layout: container width, dragged section order, dragged toolbar group order & reset
    const savedBillsLayout = await caller.workbench.prefs.saveBillsLayout({
      tableWidthPx: 1120,
      sectionOrder: ['quick-entry', 'sheet-grid', 'kpi-cards', 'sheets-header'],
      hiddenSections: ['kpi-cards'],
      toolbarGroupOrder: ['clipboard-ops', 'currency-ops', 'view-ops'],
      gridElementOrder: ['formula', 'grid', 'toolbar'],
    });
    expect(savedBillsLayout.billsLayout.tableWidthPx).toBe(1120);
    expect(savedBillsLayout.billsLayout.sectionOrder[0]).toBe('quick-entry');
    expect(savedBillsLayout.billsLayout.hiddenSections).toEqual(['kpi-cards']);
    expect(savedBillsLayout.billsLayout.toolbarGroupOrder.slice(0, 2)).toEqual([
      'clipboard-ops',
      'currency-ops',
    ]);
    expect(savedBillsLayout.billsLayout.toolbarGroupOrder.length).toBe(6);
    expect(savedBillsLayout.billsLayout.gridElementOrder).toEqual([
      'formula',
      'grid',
      'toolbar',
    ]);

    const resetBills = await caller.workbench.prefs.resetBillsLayout();
    expect(resetBills.billsLayout.tableWidthPx).toBeNull();
    expect(resetBills.billsLayout.sectionOrder[0]).toBe('sheets-header');
    expect(resetBills.billsLayout.hiddenSections).toEqual([]);

    // Crypto tracker layout: dragged module order, collapsed modules/addresses & reset
    const savedCryptoLayout = await caller.workbench.prefs.saveCryptoLayout({
      moduleOrder: [
        'coin-summary',
        'wallet-addresses',
        'transfer-ledger',
        'tracked-coins',
      ],
      collapsedModules: ['tracked-coins', 'transfer-ledger'],
      collapsedAddressIds: ['addr_123'],
    });
    expect(savedCryptoLayout.cryptoLayout.moduleOrder).toEqual([
      'coin-summary',
      'wallet-addresses',
      'transfer-ledger',
      'tracked-coins',
    ]);
    expect(savedCryptoLayout.cryptoLayout.collapsedModules).toEqual([
      'tracked-coins',
      'transfer-ledger',
    ]);
    expect(savedCryptoLayout.cryptoLayout.collapsedAddressIds).toEqual(['addr_123']);

    const resetCrypto = await caller.workbench.prefs.resetCryptoLayout();
    expect(resetCrypto.cryptoLayout.moduleOrder).toEqual([
      'tracked-coins',
      'wallet-addresses',
      'coin-summary',
      'transfer-ledger',
    ]);
    expect(resetCrypto.cryptoLayout.collapsedModules).toEqual([]);
    expect(resetCrypto.cryptoLayout.collapsedAddressIds).toEqual([]);
  });

  test('Bills Router: auto-seed starter sheet, quick entry formula insert, save & summary', async () => {
    const sheets = await caller.workbench.bills.listSheets();
    expect(sheets.length).toBe(1);
    const sheet = sheets[0];
    expect(sheet.summary.totalIncome).toBe(15000);
    expect(sheet.summary.totalExpense).toBe(3597);

    const afterQuick = await caller.workbench.bills.appendQuickEntry({
      sheetId: sheet.id,
      date: '2026-12-06',
      flow: '支出',
      category: '书籍',
      item: '技术书籍',
      unitPrice: 75,
      qty: 2,
      note: '报销测试',
    });
    expect(afterQuick.summary.totalExpense).toBe(3747);
    expect(afterQuick.summary.netBalance).toBe(11253);

    const summary = await caller.workbench.bills.summary();
    expect(summary.totalExpense).toBe(3747);
    expect(summary.sheetCount).toBe(1);

    const created = await caller.workbench.bills.createSheet({
      title: '2026-11 历史账单',
      monthKey: '2026-11',
      fromTemplate: false,
    });
    expect(created.rows.length).toBe(5);
    await caller.workbench.bills.deleteSheet({ id: created.id });

    // Custom Bill Categories CRUD + existing sheet row sync
    const initialCats = await caller.workbench.bills.listCategories();
    expect(initialCats.some((c) => c.name === '餐饮')).toBe(true);

    const afterCreateCat = await caller.workbench.bills.createCategory({
      name: '宠物养护',
      flow: '支出',
    });
    expect(afterCreateCat.some((c) => c.name === '宠物养护')).toBe(true);

    await expect(
      caller.workbench.bills.createCategory({
        name: '宠物养护',
        flow: '支出',
      }),
    ).rejects.toThrow('已存在');

    const foodCat = afterCreateCat.find((c) => c.name === '餐饮')!;
    const renamed = await caller.workbench.bills.updateCategory({
      id: foodCat.id,
      name: '美食餐饮',
      flow: '支出',
      syncExistingRows: true,
    });
    expect(renamed.categories.some((c) => c.name === '美食餐饮')).toBe(true);
    expect(renamed.updatedRowsCount).toBeGreaterThanOrEqual(1);

    const updatedSheet = await caller.workbench.bills.getSheet({ id: sheet.id });
    expect(
      (updatedSheet.rows as any[]).some((r) => r.cells?.category === '美食餐饮'),
    ).toBe(true);

    const createdPet = renamed.categories.find((c) => c.name === '宠物养护')!;
    const afterDeleteCat = await caller.workbench.bills.deleteCategory({
      id: createdPet.id,
    });
    expect(afterDeleteCat.some((c) => c.name === '宠物养护')).toBe(false);

    // Flow Types CRUD (defaults include 支出/收入/买进/卖出, allow add/edit/delete)
    const flowTypes = await caller.workbench.bills.listFlowTypes();
    expect(flowTypes.map((f) => f.name)).toEqual(['支出', '收入', '买进', '卖出']);

    const afterBuy = await caller.workbench.bills.appendQuickEntry({
      sheetId: sheet.id,
      date: '2026-12-06',
      flow: '买进',
      category: '股票/基金',
      item: '沪深300 ETF',
      unitPrice: 500,
      qty: 1,
    });
    expect(afterBuy.summary?.byFlowType['买进']).toBe(500);

    const addedFlow = await caller.workbench.bills.createFlowType({
      name: '分红',
      effect: 'inflow',
      color: 'violet',
    });
    expect(addedFlow.some((f) => f.name === '分红')).toBe(true);
    const createdFlow = addedFlow.find((f) => f.name === '分红')!;
    const renamedFlow = await caller.workbench.bills.updateFlowType({
      id: createdFlow.id,
      name: '股息分红',
      effect: 'inflow',
      color: 'emerald',
      syncExistingRows: true,
    });
    expect(renamedFlow.flowTypes.some((f) => f.name === '股息分红')).toBe(true);
    const afterDeleteFlow = await caller.workbench.bills.deleteFlowType({
      id: createdFlow.id,
    });
    expect(afterDeleteFlow.some((f) => f.name === '股息分红')).toBe(false);

    // Zero-knowledge E2E Bill Lock encryption, summary masking, unlock & disable
    const lockBundle = await createVaultBundle('BillSecret#2026', FAST_KDF);
    const encSheetPacket = await encryptJsonPayload(lockBundle.dekKey, {
      title: afterBuy.title,
      monthKey: afterBuy.monthKey,
      columns: afterBuy.columns,
      rows: afterBuy.rows,
    });
    const packed = packEncryptedSheetPayload(
      encSheetPacket.iv,
      encSheetPacket.encryptedPayload,
    );

    await caller.workbench.bills.enableLock({
      kdfParams: FAST_KDF,
      masterSalt: lockBundle.serverPayload.masterSalt,
      wrappedDekByMaster: lockBundle.serverPayload.wrappedDekByMaster,
      recoverySalt: lockBundle.serverPayload.recoverySalt,
      wrappedDekByRecovery: lockBundle.serverPayload.wrappedDekByRecovery,
      masterClientVerifier: lockBundle.serverPayload.masterClientVerifier,
      autoLockMinutes: 5,
      encryptedSheets: [
        {
          id: sheet.id,
          title: packed.title,
          columns: packed.columns,
          rows: packed.rows,
        },
      ],
    });

    // Summary & listSheets must redact plaintext while locked
    const lockedSummary = await caller.workbench.bills.summary();
    expect(lockedSummary.lockEnabled).toBe(true);
    expect(lockedSummary.locked).toBe(true);
    expect(lockedSummary.totalIncome).toBe(0);
    expect(lockedSummary.recentEntries).toEqual([]);

    const lockedList = await caller.workbench.bills.listSheets();
    expect(lockedList[0].isEncrypted).toBe(true);
    expect(lockedList[0].title).toBe('🔒 已加密账单');

    // Quick entry plaintext mutation is blocked when locked
    await expect(
      caller.workbench.bills.appendQuickEntry({
        flow: '支出',
        item: '未解锁测试',
        unitPrice: 10,
      }),
    ).rejects.toThrow('密码器');

    // Wrong password rejected; valid password unlocks & decrypts cleanly
    await expect(
      caller.workbench.bills.unlock({ clientVerifier: '0'.repeat(64) }),
    ).rejects.toThrow('还可尝试 4 次');

    const unlockedRes = await caller.workbench.bills.unlock({
      clientVerifier: lockBundle.serverPayload.masterClientVerifier,
    });
    expect(unlockedRes.ok).toBe(true);
    expect(isEncryptedSheetData(unlockedRes.sheets[0].columns, unlockedRes.sheets[0].rows)).toBe(true);
    const rawPacket = unpackEncryptedSheetPacket(unlockedRes.sheets[0].rows)!;
    const decSheet = await decryptJsonPayload<any>(
      lockBundle.dekKey,
      rawPacket.iv,
      rawPacket.payload,
    );
    expect(decSheet.title).toBe(afterBuy.title);
    expect(decSheet.rows.length).toBe(afterBuy.rows.length);

    // Disable lock restores plaintext
    await caller.workbench.bills.disableLock({
      clientVerifier: lockBundle.serverPayload.masterClientVerifier,
      decryptedSheets: [
        {
          id: sheet.id,
          title: decSheet.title,
          monthKey: decSheet.monthKey,
          columns: decSheet.columns,
          rows: decSheet.rows,
        },
      ],
    });
    const unlockedSummary = await caller.workbench.bills.summary();
    expect(unlockedSummary.lockEnabled).toBe(false);
    expect(unlockedSummary.totalIncome).toBe(15000);

    // Custom Currencies CRUD: CNY, USD ($), USDT (U) + user-created EUR (€)
    const curs = await caller.workbench.bills.listCurrencies();
    expect(curs.map((c) => c.code)).toEqual(['CNY', 'USD', 'USDT']);
    const afterAddCur = await caller.workbench.bills.createCurrency({
      code: 'EUR',
      symbol: '€',
      name: '欧元',
      position: 'prefix',
    });
    expect(afterAddCur.some((c) => c.code === 'EUR' && c.symbol === '€')).toBe(
      true,
    );
    const eur = afterAddCur.find((c) => c.code === 'EUR')!;
    const afterUpdateCur = await caller.workbench.bills.updateCurrency({
      id: eur.id,
      code: 'EUR',
      symbol: 'EUR',
      name: '欧元区',
      position: 'suffix',
    });
    expect(
      afterUpdateCur.find((c) => c.id === eur.id)?.position,
    ).toBe('suffix');
    const afterDelCur = await caller.workbench.bills.deleteCurrency({
      id: eur.id,
    });
    expect(afterDelCur.some((c) => c.code === 'EUR')).toBe(false);

    // View prefs persistence + Google-Sheets-style 3-mode Sharing & Approval Workflow
    const savedWithPrefs = await caller.workbench.bills.saveSheetData({
      id: sheet.id,
      columns: afterBuy.columns,
      rows: afterBuy.rows,
      viewPrefs: {
        rowLimit: 50,
        hiddenRowIds: [afterBuy.rows[1].id],
        hiddenColIds: [],
        hiddenCellKeys: [`${afterBuy.rows[0].id}::note`],
      },
    });
    expect(savedWithPrefs.viewPrefs.rowLimit).toBe(50);
    expect(savedWithPrefs.viewPrefs.hiddenRowIds).toEqual([afterBuy.rows[1].id]);

    // Mode A: 'view' (only view, redacts hidden row/cell, blocks guest edits)
    const shareView = await caller.workbench.billShare.upsertShare({
      sheetId: sheet.id,
      isActive: true,
      mode: 'view',
      title: afterBuy.title,
      columns: afterBuy.columns,
      rows: afterBuy.rows,
      viewPrefs: savedWithPrefs.viewPrefs,
      currencyCode: 'CNY',
    });
    expect(shareView.mode).toBe('view');

    const anonCaller = createCaller({} as any);
    const pubView = await anonCaller.workbench.billShare.getPublicShare({
      token: shareView.shareToken,
    });
    expect(pubView.mode).toBe('view');
    expect(pubView.rows.some((r) => r.id === afterBuy.rows[1].id)).toBe(false);
    expect(pubView.rows[0].cells.note).toBe('已隐藏');

    await expect(
      anonCaller.workbench.billShare.savePublicEdit({
        token: shareView.shareToken,
        columns: pubView.columns,
        rows: pubView.rows,
      }),
    ).rejects.toThrow('只读');

    // Mode B: 'approval' (guest proposes edits -> owner reviews & approves -> synced to sheet)
    await caller.workbench.billShare.upsertShare({
      sheetId: sheet.id,
      isActive: true,
      mode: 'approval',
      title: afterBuy.title,
      columns: afterBuy.columns,
      rows: afterBuy.rows,
      viewPrefs: savedWithPrefs.viewPrefs,
      currencyCode: 'CNY',
    });

    const proposedRows = afterBuy.rows.map((r, i) =>
      i === 0 ? { ...r, cells: { ...r.cells, item: '实发年终月薪' } } : r,
    );
    const reqRes = await anonCaller.workbench.billShare.submitPublicApprovalRequest({
      token: shareView.shareToken,
      guestName: '财务同事',
      note: '修正第一行项目名',
      proposedTitle: afterBuy.title,
      proposedColumns: afterBuy.columns,
      proposedRows,
    });
    expect(reqRes.ok).toBe(true);
    expect(reqRes.diffCount).toBe(1);

    const reviewRes = await caller.workbench.billShare.reviewRequest({
      requestId: reqRes.requestId,
      decision: 'approve',
      reviewNote: '已核对确认',
    });
    expect(reviewRes.decision).toBe('approve');

    const sheetAfterApprove = await caller.workbench.bills.getSheet({
      id: sheet.id,
    });
    expect((sheetAfterApprove.rows as any[])[0].cells.item).toBe('实发年终月薪');

    // Mode C: 'edit' (guest freely edits and saves directly)
    await caller.workbench.billShare.upsertShare({
      sheetId: sheet.id,
      isActive: true,
      mode: 'edit',
      title: afterBuy.title,
      columns: sheetAfterApprove.columns,
      rows: sheetAfterApprove.rows as any,
      viewPrefs: savedWithPrefs.viewPrefs,
      currencyCode: 'CNY',
    });
    const editedRows = (sheetAfterApprove.rows as any[]).map((r, i) =>
      i === 0 ? { ...r, cells: { ...r.cells, unitPrice: '16000' } } : r,
    );
    const pubSave = await anonCaller.workbench.billShare.savePublicEdit({
      token: shareView.shareToken,
      columns: sheetAfterApprove.columns,
      rows: editedRows,
    });
    expect(pubSave.ok).toBe(true);
    const sheetAfterGuestEdit = await caller.workbench.bills.getSheet({
      id: sheet.id,
    });
    expect((sheetAfterGuestEdit.rows as any[])[0].cells.unitPrice).toBe('16000');
  });
});
