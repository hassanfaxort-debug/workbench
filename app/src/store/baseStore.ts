import dayjs from 'dayjs';
import { Store } from './standard/base';
import { StorageState } from './standard/StorageState';
import { makeAutoObservable, runInAction } from 'mobx';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useMediaQuery } from 'usehooks-ts';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_SIDEBAR_ORDER,
  sanitizeWorkbenchPrefs,
  toggleIdInList,
} from '../../../shared/workbench/prefs';
export class BaseStore implements Store {
  sid = 'BaseStore';
  constructor() {
    makeAutoObservable(this);
  }
  sidebarOrder: string[] = [...DEFAULT_SIDEBAR_ORDER];
  sidebarLabels: Record<string, string> = {};
  lockedSidebarItems: string[] = [];
  sidebarPrefsLoaded = false;
  routerList = [
    {
      title: 'workbench-home',
      href: '/workbench',
      icon: 'solar:widget-5-linear',
    },
    {
      title: 'bookmarks',
      href: '/bookmarks',
      icon: 'solar:bookmark-square-minimalistic-linear',
    },
    {
      title: 'rss',
      href: '/rss',
      icon: 'solar:feed-linear',
    },
    {
      title: 'blinko',
      href: '/?path=blinko',
      shallow: true,
      icon: 'basil:lightning-outline',
    },
    {
      title: 'notes',
      shallow: true,
      href: '/?path=notes',
      icon: 'hugeicons:note',
    },
    {
      title: 'todo',
      shallow: true,
      href: '/?path=todo',
      icon: 'solar:bill-check-linear',
    },
    {
      title: 'ai-assistant',
      href: '/ai',
      hiddenMobile: true,
      icon: 'hugeicons:ai-magic',
    },
    {
      title: 'password-vault',
      href: '/vault',
      icon: 'solar:shield-keyhole-linear',
    },
    {
      title: 'bills',
      href: '/bills',
      icon: 'solar:wallet-money-linear',
    },
    {
      title: 'crypto-tracker',
      href: '/crypto',
      icon: 'solar:chart-square-linear',
    },
    {
      title: 'analytics',
      href: '/analytics',
      hiddenMobile: true,
      icon: 'hugeicons:analytics-01',
    },
    {
      title: 'resources',
      href: '/resources',
      icon: 'solar:database-linear',
      hiddenMobile: true,
    },
    {
      title: 'archived',
      href: '/?path=archived',
      icon: 'solar:box-broken',
      hiddenMobile: true,
    },
    {
      title: 'trash',
      href: '/?path=trash',
      hiddenMobile: true,
      hiddenSidebar: true,
      icon: 'hugeicons:delete-02',
    },
    {
      title: 'plugin',
      href: '/plugin',
      hiddenSidebar: true,
      hiddenMobile: true,
      icon: 'hugeicons:plug-socket',
    },
    {
      title: 'settings',
      href: '/settings',
      hiddenSidebar: true,
      hiddenMobile: true,
      icon: 'hugeicons:settings-01',
    },
  ];
  currentRouter = this.routerList[0];
  currentQuery = {};
  currentTitle = '';
  documentHeight = 0;
  isSideBarActive(routerInfo: any, currentRouter: any) {
    const pathname = routerInfo.pathname;
    const path = routerInfo.searchParams?.get ? routerInfo.searchParams.get('path') : routerInfo.query?.path;

    if (pathname == currentRouter.href && !path) {
      return true;
    }
    if (path == currentRouter.title) {
      return true;
    }
    return false;
  }

  locale = new StorageState({ key: 'language', default: 'zh' });
  locales = [
    { value: 'en', label: 'English' },
    { value: 'zh', label: '简体中文' },
    { value: 'zh-tw', label: '繁體中文' },
    { value: 'vi', label: 'Tiếng Việt' },
    { value: 'tr', label: 'Türkçe' },
    { value: 'ka', label: 'ქართული' },
    { value: 'de', label: 'Deutsch' },
    { value: 'es', label: 'Español' },
    { value: 'fr', label: 'Français' },
    { value: 'pt', label: 'Português' },
    { value: 'pl', label: 'Polish' },
    { value: 'ru', label: 'Русский' },
    { value: 'uk', label: 'Українська' },
    { value: 'ko', label: '한국어' },
    { value: 'ja', label: '日本語' },
    { value: 'nl', label: 'Nederlands' },
  ];

  changeLanugage(i18n, locale) {
    i18n.changeLanguage(locale);
    dayjs.locale(i18n.resolvedLanguage);
    this.locale.save(locale);
  }

  isOnline: boolean = typeof window !== 'undefined' ? window.navigator.onLine : true;

  setOnlineStatus = (status: boolean) => {
    this.isOnline = status;
  };

  useInitApp() {
    const isPc = useMediaQuery('(min-width: 768px)');
    const { t, i18n } = useTranslation();
    const navigate = useNavigate()
    const location = useLocation()
    const [searchParams] = useSearchParams()

    const documentHeight = () => {
      const doc = document.documentElement;
      this.documentHeight = window.innerHeight;
      doc.style.setProperty('--doc-height', `${window.innerHeight}px`);
    };

    useEffect(() => {
      const handleOnline = () => this.setOnlineStatus(true);
      const handleOffline = () => this.setOnlineStatus(false);

      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      documentHeight();
      window.addEventListener('resize', documentHeight);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('resize', documentHeight);
      };
    }, [navigate]);

    useEffect(() => {
      if (location.pathname == '/workbench') {
        this.currentTitle = 'workbench-home';
      } else if (location.pathname == '/bookmarks') {
        this.currentTitle = 'bookmarks';
      } else if (location.pathname == '/rss') {
        this.currentTitle = 'rss';
      } else if (location.pathname == '/vault') {
        this.currentTitle = 'password-vault';
      } else if (location.pathname == '/bills') {
        this.currentTitle = 'bills';
      } else if (location.pathname == '/crypto') {
        this.currentTitle = 'crypto-tracker';
      } else if (location.pathname == '/ai') {
        this.currentTitle = 'ai-assistant';
      } else if (location.pathname == '/review') {
        this.currentTitle = 'daily-review';
      } else if (location.pathname == '/detail') {
        this.currentTitle = 'detail';
      } else if (searchParams.get('path') == 'all') {
        this.currentTitle = t('total');
      } else if (searchParams.get('path') == 'notes') {
        this.currentTitle = 'notes';
      } else if (searchParams.get('path') == 'todo') {
        this.currentTitle = 'todo';
      } else if (searchParams.get('path') == 'archived') {
        this.currentTitle = 'archived';
      } else if (location.pathname == '/resources') {
        this.currentTitle = 'resources';
      } else if (searchParams.get('path') == 'trash') {
        this.currentTitle = 'trash';
      } else if (location.pathname == '/plugin') {
        this.currentTitle = 'plugin';
      } else if (location.pathname == '/') {
        this.currentTitle = 'blinko';
      } else {
        this.currentTitle = this.currentRouter?.title ?? '';
      }

      if (this.currentRouter?.href != location.pathname) {
        this.currentRouter = this.routerList.find((item) => item.href == location.pathname) as any;
      }
    }, [this.currentRouter, location.pathname, searchParams]);

    useEffect(() => {
      this.currentQuery = searchParams;
    }, [searchParams]);
  }

  sidebarWidth = new StorageState<number>({
    key: 'sidebar-width',
    default: 220,
    validate: (value: number) => {
      if (value < 220) return 220;
      if (value > 400) return 400;
      return value;
    },
  });

  sidebarCollapsed = new StorageState<boolean>({
    key: 'sidebar-collapsed',
    default: false,
  });

  isResizing = false;
  isDragging = false;

  get isSidebarCollapsed() {
    return this.sidebarCollapsed.value;
  }

  get sideBarWidth() {
    return this.isSidebarCollapsed ? 80 : this.sidebarWidth.value;
  }

  set sideBarWidth(value: number) {
    if (!this.isSidebarCollapsed) {
      this.sidebarWidth.save(value);
    }
  }

  startResizing = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    this.isResizing = true;
    this.isDragging = true;
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('mouseup', this.stopResizing);
  };

  handleMouseMove = (e: MouseEvent) => {
    if (!this.isResizing || this.isSidebarCollapsed) return;

    e.preventDefault();
    const newWidth = Math.max(80, Math.min(400, e.clientX));
    this.sidebarWidth.save(newWidth);
  };

  stopResizing = () => {
    this.isResizing = false;
    setTimeout(() => {
      this.isDragging = false;
    }, 50);
    document.removeEventListener('mousemove', this.handleMouseMove);
    document.removeEventListener('mouseup', this.stopResizing);
  };

  toggleSidebar = () => {
    const newCollapsed = !this.isSidebarCollapsed;
    this.sidebarCollapsed.save(newCollapsed);
  };

  collapseSidebar = () => {
    this.sidebarCollapsed.save(false);
  };

  get orderedRouterList() {
    const orderMap = new Map(this.sidebarOrder.map((key, idx) => [key, idx]));
    return [...this.routerList].sort((a, b) => {
      const ia = orderMap.get(a.title);
      const ib = orderMap.get(b.title);
      if (ia !== undefined && ib !== undefined) return ia - ib;
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      return 0;
    });
  }

  get orderedVisibleSidebarList() {
    return this.orderedRouterList.filter((i) => !i.hiddenSidebar);
  }

  get orderedMobileNavList() {
    return this.orderedRouterList.filter((i) => !i.hiddenMobile);
  }

  getRouteLabel = (key: string, t: (k: string) => string): string => {
    if (!key) return '';
    const custom = this.sidebarLabels?.[key];
    if (custom && custom.trim()) {
      return custom.trim();
    }
    return t(key);
  };

  get hasCustomSidebarPrefs(): boolean {
    const hasCustomLabels = Object.keys(this.sidebarLabels || {}).length > 0;
    const defaultVisible = [...DEFAULT_SIDEBAR_ORDER];
    const currentOrder = this.orderedVisibleSidebarList.map((i) => i.title);
    const baseline = defaultVisible.filter((k) => currentOrder.includes(k));
    const currentFiltered = currentOrder.filter((k) => defaultVisible.includes(k));
    const orderChanged =
      baseline.length === currentFiltered.length &&
      baseline.some((k, idx) => currentFiltered[idx] !== k);
    return (
      hasCustomLabels || orderChanged || (this.lockedSidebarItems?.length ?? 0) > 0
    );
  }

  loadSidebarPrefs = async (force = false) => {
    if (this.sidebarPrefsLoaded && !force) return;
    try {
      const { api } = await import('@/lib/trpc');
      const prefs = await api.workbench.prefs.get.query();
      const sanitized = sanitizeWorkbenchPrefs(prefs);
      runInAction(() => {
        this.sidebarOrder = sanitized.sidebarOrder;
        this.sidebarLabels = sanitized.sidebarLabels;
        this.lockedSidebarItems = sanitized.lockedSidebarItems;
        this.sidebarPrefsLoaded = true;
      });
    } catch {
      // Ignore if unauthenticated or offline
    }
  };

  toggleSidebarItemLock = async (key: string) => {
    const nextLocked = toggleIdInList(this.lockedSidebarItems, key);
    runInAction(() => {
      this.lockedSidebarItems = nextLocked;
    });
    try {
      const { api } = await import('@/lib/trpc');
      const saved = await api.workbench.prefs.saveSidebar.mutate({
        lockedSidebarItems: nextLocked,
      });
      const sanitized = sanitizeWorkbenchPrefs(saved);
      runInAction(() => {
        this.lockedSidebarItems = sanitized.lockedSidebarItems;
      });
    } catch {
      // Keep optimistic lock state
    }
  };

  saveSidebarOrder = async (nextVisibleOrder: string[]) => {
    const seen = new Set(nextVisibleOrder);
    const merged = [
      ...nextVisibleOrder,
      ...this.sidebarOrder.filter((k) => !seen.has(k)),
    ];
    runInAction(() => {
      this.sidebarOrder = merged;
    });
    try {
      const { api } = await import('@/lib/trpc');
      const saved = await api.workbench.prefs.saveSidebar.mutate({
        sidebarOrder: merged,
      });
      const sanitized = sanitizeWorkbenchPrefs(saved);
      runInAction(() => {
        this.sidebarOrder = sanitized.sidebarOrder;
      });
    } catch {
      // Keep optimistic order in memory; retry on next save
    }
  };

  saveSidebarLabel = async (key: string, label: string) => {
    const trimmed = label.trim().slice(0, 40);
    const nextLabels = { ...(this.sidebarLabels || {}) };
    if (!trimmed) {
      delete nextLabels[key];
    } else {
      nextLabels[key] = trimmed;
    }
    runInAction(() => {
      this.sidebarLabels = nextLabels;
    });
    try {
      const { api } = await import('@/lib/trpc');
      const saved = await api.workbench.prefs.saveSidebar.mutate({
        sidebarLabels: nextLabels,
      });
      const sanitized = sanitizeWorkbenchPrefs(saved);
      runInAction(() => {
        this.sidebarLabels = sanitized.sidebarLabels;
      });
    } catch {
      // Keep optimistic label
    }
  };

  resetSidebarPrefs = async () => {
    runInAction(() => {
      this.sidebarOrder = [...DEFAULT_SIDEBAR_ORDER];
      this.sidebarLabels = {};
      this.lockedSidebarItems = [];
    });
    try {
      const { api } = await import('@/lib/trpc');
      const saved = await api.workbench.prefs.resetSidebar.mutate();
      const sanitized = sanitizeWorkbenchPrefs(saved);
      runInAction(() => {
        this.sidebarOrder = sanitized.sidebarOrder;
        this.sidebarLabels = sanitized.sidebarLabels;
        this.lockedSidebarItems = sanitized.lockedSidebarItems;
      });
    } catch {
      // Keep reset state
    }
  };
}
