export const DEFAULT_DESKTOP_APP_NAME = 'Blinko Workbench';
export const DEFAULT_DESKTOP_LOGO_URL = '/logo.png';

export interface DesktopBrandingConfig {
  appName: string;
  logoUrl: string;
  syncWebTitle: boolean;
  updatedAt: string | null;
}

export const DEFAULT_DESKTOP_BRANDING: DesktopBrandingConfig = {
  appName: DEFAULT_DESKTOP_APP_NAME,
  logoUrl: DEFAULT_DESKTOP_LOGO_URL,
  syncWebTitle: true,
  updatedAt: null,
};

export function sanitizeDesktopAppName(input: unknown): string {
  if (typeof input !== 'string') return DEFAULT_DESKTOP_APP_NAME;
  const cleaned = input
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned || DEFAULT_DESKTOP_APP_NAME;
}

export function sanitizeDesktopLogoUrl(input: unknown): string {
  if (typeof input !== 'string') return DEFAULT_DESKTOP_LOGO_URL;
  const trimmed = input.trim();
  if (!trimmed) return DEFAULT_DESKTOP_LOGO_URL;
  if (trimmed.includes('..') || trimmed.includes('\\')) {
    return DEFAULT_DESKTOP_LOGO_URL;
  }
  if (
    trimmed === DEFAULT_DESKTOP_LOGO_URL ||
    trimmed.startsWith('/api/file/') ||
    trimmed.startsWith('/api/s3file/') ||
    trimmed.startsWith('/icons/')
  ) {
    return trimmed.slice(0, 600);
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    if (trimmed.length <= 2 * 1024 * 1024) {
      return trimmed;
    }
    throw new Error('内嵌图片过大，请通过上传按钮上传 Logo 图片');
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href.slice(0, 800);
      }
    } catch {}
  }
  throw new Error('无效的 Logo 路径：请上传图片或输入有效的图片 URL');
}

export function sanitizeDesktopBrandingConfig(raw: unknown): DesktopBrandingConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    appName: sanitizeDesktopAppName(obj.appName),
    logoUrl: (() => {
      try {
        return sanitizeDesktopLogoUrl(obj.logoUrl);
      } catch {
        return DEFAULT_DESKTOP_LOGO_URL;
      }
    })(),
    syncWebTitle: typeof obj.syncWebTitle === 'boolean' ? obj.syncWebTitle : true,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : null,
  };
}

export function escapePlistStringsValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
