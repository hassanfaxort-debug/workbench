export type DashboardModuleId =
  | 'quick-capture'
  | 'todo'
  | 'bills';

export type DashboardModuleSpan = 'full' | 'wide' | 'half' | 'narrow';

export interface DashboardModulePref {
  id: DashboardModuleId;
  span: DashboardModuleSpan;
  visible: boolean;
  locked?: boolean;
}

export type BillSectionId =
  | 'sheets-header'
  | 'kpi-cards'
  | 'quick-entry'
  | 'sheet-grid';

export type BillToolbarGroupId =
  | 'row-col-ops'
  | 'clipboard-ops'
  | 'move-ops'
  | 'view-ops'
  | 'currency-ops'
  | 'col-props-ops';

export type BillGridElementId = 'toolbar' | 'formula' | 'grid';

export interface BillsLayoutPref {
  /** Custom workspace/table container max width in px (null = default 1520px, 0 = 100% full width). */
  tableWidthPx: number | null;
  sectionOrder: BillSectionId[];
  hiddenSections: BillSectionId[];
  lockedSections: BillSectionId[];
  toolbarGroupOrder: BillToolbarGroupId[];
  lockedToolbarGroups: BillToolbarGroupId[];
  gridElementOrder: BillGridElementId[];
  lockedGridElements: BillGridElementId[];
}

export type CryptoModuleId =
  | 'tracked-coins'
  | 'wallet-addresses'
  | 'coin-summary'
  | 'transfer-ledger';

export interface CryptoLayoutPref {
  moduleOrder: CryptoModuleId[];
  collapsedModules: CryptoModuleId[];
  collapsedAddressIds: string[];
  lockedModules: CryptoModuleId[];
  lockedAddressIds: string[];
  lockedSummaryAssetIds: string[];
}

export interface WorkbenchPrefsData {
  sidebarOrder: string[];
  sidebarLabels: Record<string, string>;
  lockedSidebarItems: string[];
  lockedFloatingToolIds: string[];
  dashboardModules: DashboardModulePref[];
  billsLayout: BillsLayoutPref;
  cryptoLayout: CryptoLayoutPref;
}

export const DEFAULT_BILL_SECTION_ORDER: BillSectionId[] = [
  'sheets-header',
  'kpi-cards',
  'quick-entry',
  'sheet-grid',
];

export const DEFAULT_BILL_TOOLBAR_GROUP_ORDER: BillToolbarGroupId[] = [
  'row-col-ops',
  'clipboard-ops',
  'move-ops',
  'view-ops',
  'currency-ops',
  'col-props-ops',
];

export const DEFAULT_BILL_GRID_ELEMENT_ORDER: BillGridElementId[] = [
  'toolbar',
  'formula',
  'grid',
];

export function getDefaultBillsLayoutPref(): BillsLayoutPref {
  return {
    tableWidthPx: null,
    sectionOrder: [...DEFAULT_BILL_SECTION_ORDER],
    hiddenSections: [],
    lockedSections: [],
    toolbarGroupOrder: [...DEFAULT_BILL_TOOLBAR_GROUP_ORDER],
    lockedToolbarGroups: [],
    gridElementOrder: [...DEFAULT_BILL_GRID_ELEMENT_ORDER],
    lockedGridElements: [],
  };
}

export const DEFAULT_CRYPTO_MODULE_ORDER: CryptoModuleId[] = [
  'tracked-coins',
  'wallet-addresses',
  'coin-summary',
  'transfer-ledger',
];

export function getDefaultCryptoLayoutPref(): CryptoLayoutPref {
  return {
    moduleOrder: [...DEFAULT_CRYPTO_MODULE_ORDER],
    collapsedModules: [],
    collapsedAddressIds: [],
    lockedModules: [],
    lockedAddressIds: [],
    lockedSummaryAssetIds: [],
  };
}

export const DEFAULT_DASHBOARD_MODULES: DashboardModulePref[] = [
  { id: 'quick-capture', span: 'full', visible: true },
  { id: 'todo', span: 'wide', visible: true },
  { id: 'bills', span: 'narrow', visible: true },
];

export const DEFAULT_SIDEBAR_ORDER: string[] = [
  'workbench-home',
  'bookmarks',
  'rss',
  'blinko',
  'notes',
  'todo',
  'ai-assistant',
  'password-vault',
  'bills',
  'crypto-tracker',
  'analytics',
  'resources',
  'archived',
];

export function getDefaultWorkbenchPrefs(): WorkbenchPrefsData {
  return {
    sidebarOrder: [...DEFAULT_SIDEBAR_ORDER],
    sidebarLabels: {},
    lockedSidebarItems: [],
    lockedFloatingToolIds: [],
    dashboardModules: DEFAULT_DASHBOARD_MODULES.map((m) => ({ ...m })),
    billsLayout: getDefaultBillsLayoutPref(),
    cryptoLayout: getDefaultCryptoLayoutPref(),
  };
}

/**
 * Reorder items while keeping any item whose key is in `lockedKeys` pinned at its exact index.
 * Dragging a locked item or dropping onto a locked item leaves order unchanged.
 */
export function moveUnlockedItems<T>(
  items: readonly T[],
  getKey: (item: T) => string,
  activeKey: string,
  overKey: string,
  lockedKeys: ReadonlySet<string>,
): T[] {
  if (!activeKey || !overKey || activeKey === overKey) {
    return [...items];
  }
  if (lockedKeys.has(activeKey) || lockedKeys.has(overKey)) {
    return [...items];
  }
  const unlockedIndices: number[] = [];
  const unlockedItems: T[] = [];
  items.forEach((item, idx) => {
    if (!lockedKeys.has(getKey(item))) {
      unlockedIndices.push(idx);
      unlockedItems.push(item);
    }
  });
  const fromUnlockedIdx = unlockedItems.findIndex(
    (item) => getKey(item) === activeKey,
  );
  const toUnlockedIdx = unlockedItems.findIndex(
    (item) => getKey(item) === overKey,
  );
  if (fromUnlockedIdx < 0 || toUnlockedIdx < 0 || fromUnlockedIdx === toUnlockedIdx) {
    return [...items];
  }
  const reorderedUnlocked = [...unlockedItems];
  const [moved] = reorderedUnlocked.splice(fromUnlockedIdx, 1);
  reorderedUnlocked.splice(toUnlockedIdx, 0, moved);

  const out = [...items];
  unlockedIndices.forEach((origIdx, uIdx) => {
    out[origIdx] = reorderedUnlocked[uIdx];
  });
  return out;
}

/** Toggle presence of an ID in an immutable ID list. */
export function toggleIdInList<T extends string>(list: readonly T[], id: T): T[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

function sanitizeValidIdList<T extends string>(
  input: unknown,
  validSet: Set<T>,
): T[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<T>();
  const out: T[] = [];
  for (const item of input) {
    if (typeof item === 'string' && validSet.has(item as T) && !seen.has(item as T)) {
      seen.add(item as T);
      out.push(item as T);
    }
  }
  return out;
}

function sanitizeStringIdList(
  input: unknown,
  maxLen = 80,
  maxCount = 200,
): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxCount) break;
  }
  return out;
}

const VALID_CRYPTO_MODULE_IDS = new Set<CryptoModuleId>(
  DEFAULT_CRYPTO_MODULE_ORDER,
);

function sanitizeOrderedUnique<T extends string>(
  input: unknown,
  validSet: Set<T>,
  defaultList: T[],
): T[] {
  const out: T[] = [];
  const seen = new Set<T>();
  if (Array.isArray(input)) {
    for (const item of input) {
      if (typeof item === 'string' && validSet.has(item as T) && !seen.has(item as T)) {
        seen.add(item as T);
        out.push(item as T);
      }
    }
  }
  for (const d of defaultList) {
    if (!seen.has(d)) {
      seen.add(d);
      out.push(d);
    }
  }
  return out;
}

export function sanitizeCryptoLayoutPref(raw: unknown): CryptoLayoutPref {
  const defaults = getDefaultCryptoLayoutPref();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;
  const moduleOrder = sanitizeOrderedUnique(
    obj.moduleOrder,
    VALID_CRYPTO_MODULE_IDS,
    DEFAULT_CRYPTO_MODULE_ORDER,
  );
  const collapsedModules = sanitizeValidIdList(
    obj.collapsedModules,
    VALID_CRYPTO_MODULE_IDS,
  );
  const collapsedAddressIds = sanitizeStringIdList(obj.collapsedAddressIds);
  const lockedModules = sanitizeValidIdList(
    obj.lockedModules,
    VALID_CRYPTO_MODULE_IDS,
  );
  const lockedAddressIds = sanitizeStringIdList(obj.lockedAddressIds);
  const lockedSummaryAssetIds = sanitizeStringIdList(obj.lockedSummaryAssetIds);
  return {
    moduleOrder,
    collapsedModules,
    collapsedAddressIds,
    lockedModules,
    lockedAddressIds,
    lockedSummaryAssetIds,
  };
}

const VALID_BILL_SECTION_IDS = new Set<BillSectionId>(
  DEFAULT_BILL_SECTION_ORDER,
);
const VALID_BILL_TOOLBAR_GROUP_IDS = new Set<BillToolbarGroupId>(
  DEFAULT_BILL_TOOLBAR_GROUP_ORDER,
);
const VALID_BILL_GRID_ELEMENT_IDS = new Set<BillGridElementId>(
  DEFAULT_BILL_GRID_ELEMENT_ORDER,
);

export function sanitizeBillsLayoutPref(raw: unknown): BillsLayoutPref {
  const defaults = getDefaultBillsLayoutPref();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;

  let tableWidthPx: number | null = null;
  if (typeof obj.tableWidthPx === 'number' && Number.isFinite(obj.tableWidthPx)) {
    const rounded = Math.round(obj.tableWidthPx);
    if (rounded === 0) {
      tableWidthPx = 0;
    } else if (rounded >= 560 && rounded <= 2600) {
      tableWidthPx = rounded;
    }
  }

  const sectionOrder = sanitizeOrderedUnique(
    obj.sectionOrder,
    VALID_BILL_SECTION_IDS,
    DEFAULT_BILL_SECTION_ORDER,
  );

  // Never allow hiding sheets-header or sheet-grid so controls & spreadsheet always remain reachable.
  const hiddenSections: BillSectionId[] = Array.isArray(obj.hiddenSections)
    ? Array.from(
        new Set(
          obj.hiddenSections.filter(
            (id): id is BillSectionId =>
              id === 'kpi-cards' || id === 'quick-entry',
          ),
        ),
      )
    : [];

  const lockedSections = sanitizeValidIdList(
    obj.lockedSections,
    VALID_BILL_SECTION_IDS,
  );

  const toolbarGroupOrder = sanitizeOrderedUnique(
    obj.toolbarGroupOrder,
    VALID_BILL_TOOLBAR_GROUP_IDS,
    DEFAULT_BILL_TOOLBAR_GROUP_ORDER,
  );

  const lockedToolbarGroups = sanitizeValidIdList(
    obj.lockedToolbarGroups,
    VALID_BILL_TOOLBAR_GROUP_IDS,
  );

  const gridElementOrder = sanitizeOrderedUnique(
    obj.gridElementOrder,
    VALID_BILL_GRID_ELEMENT_IDS,
    DEFAULT_BILL_GRID_ELEMENT_ORDER,
  );

  const lockedGridElements = sanitizeValidIdList(
    obj.lockedGridElements,
    VALID_BILL_GRID_ELEMENT_IDS,
  );

  return {
    tableWidthPx,
    sectionOrder,
    hiddenSections,
    lockedSections,
    toolbarGroupOrder,
    lockedToolbarGroups,
    gridElementOrder,
    lockedGridElements,
  };
}

const VALID_MODULE_IDS = new Set<DashboardModuleId>([
  'quick-capture',
  'todo',
  'bills',
]);

const VALID_SPANS = new Set<DashboardModuleSpan>([
  'full',
  'wide',
  'half',
  'narrow',
]);

export function sanitizeWorkbenchPrefs(raw: unknown): WorkbenchPrefsData {
  const defaults = getDefaultWorkbenchPrefs();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Record<string, unknown>;

  const sidebarOrder: string[] = Array.isArray(obj.sidebarOrder)
    ? Array.from(
        new Set(
          obj.sidebarOrder.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          ),
        ),
      )
    : [...defaults.sidebarOrder];

  if (Array.isArray(obj.sidebarOrder)) {
    const insertAfterAnchor = (key: string, anchor: string) => {
      if (sidebarOrder.includes(key)) return;
      const anchorIdx = sidebarOrder.indexOf(anchor);
      if (anchorIdx >= 0) {
        sidebarOrder.splice(anchorIdx + 1, 0, key);
      } else {
        sidebarOrder.unshift(key);
      }
    };
    insertAfterAnchor('bookmarks', 'workbench-home');
    insertAfterAnchor('rss', 'bookmarks');
  }

  for (const defKey of DEFAULT_SIDEBAR_ORDER) {
    if (!sidebarOrder.includes(defKey)) {
      sidebarOrder.push(defKey);
    }
  }

  const sidebarLabels: Record<string, string> = {};
  if (
    obj.sidebarLabels &&
    typeof obj.sidebarLabels === 'object' &&
    !Array.isArray(obj.sidebarLabels)
  ) {
    for (const [k, v] of Object.entries(
      obj.sidebarLabels as Record<string, unknown>,
    )) {
      if (typeof v === 'string') {
        const trimmed = v.trim();
        if (trimmed.length > 0 && trimmed.length <= 40) {
          sidebarLabels[k] = trimmed;
        }
      }
    }
  }

  const seenMods = new Set<DashboardModuleId>();
  const dashboardModules: DashboardModulePref[] = [];
  if (Array.isArray(obj.dashboardModules)) {
    for (const item of obj.dashboardModules) {
      if (!item || typeof item !== 'object') continue;
      const mod = item as Record<string, unknown>;
      const id = mod.id as DashboardModuleId;
      if (!VALID_MODULE_IDS.has(id) || seenMods.has(id)) continue;
      seenMods.add(id);
      const span = VALID_SPANS.has(mod.span as DashboardModuleSpan)
        ? (mod.span as DashboardModuleSpan)
        : (DEFAULT_DASHBOARD_MODULES.find((d) => d.id === id)?.span ?? 'wide');
      const visible = typeof mod.visible === 'boolean' ? mod.visible : true;
      const locked = mod.locked === true;
      dashboardModules.push(
        locked ? { id, span, visible, locked: true } : { id, span, visible },
      );
    }
  }

  for (const defMod of DEFAULT_DASHBOARD_MODULES) {
    if (!seenMods.has(defMod.id)) {
      dashboardModules.push({ ...defMod });
    }
  }

  return {
    sidebarOrder,
    sidebarLabels,
    lockedSidebarItems: sanitizeStringIdList(obj.lockedSidebarItems, 60, 100),
    lockedFloatingToolIds: sanitizeStringIdList(
      obj.lockedFloatingToolIds,
      40,
      200,
    ),
    dashboardModules,
    billsLayout: sanitizeBillsLayoutPref(obj.billsLayout),
    cryptoLayout: sanitizeCryptoLayoutPref(obj.cryptoLayout),
  };
}
