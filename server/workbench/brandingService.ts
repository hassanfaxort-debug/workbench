import { execFile } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { ROOT_PATH, UPLOAD_FILE_PATH } from '../../shared/lib/pathConstant';
import {
  DEFAULT_DESKTOP_APP_NAME,
  DEFAULT_DESKTOP_BRANDING,
  DEFAULT_DESKTOP_LOGO_URL,
  type DesktopBrandingConfig,
  escapePlistStringsValue,
  sanitizeDesktopAppName,
  sanitizeDesktopBrandingConfig,
  sanitizeDesktopLogoUrl,
} from '../../shared/workbench/branding';
import { FileService } from '../lib/files';
import { fetchPublicUrl } from '../lib/publicHttp';
import { prisma } from '../prisma';

const execFileAsync = promisify(execFile);

const BRANDING_CONFIG_KEY = 'workbenchDesktopBranding';
const ICONSET_BASE_SIZES = [16, 32, 128, 256, 512] as const;

export interface MacAppBundleStatus {
  isMacPlatform: boolean;
  detected: boolean;
  writable: boolean;
  bundlePath: string | null;
}

export interface ApplyBrandingResult {
  config: DesktopBrandingConfig;
  macApp: MacAppBundleStatus & {
    applied: boolean;
    error: string | null;
  };
  livePayload: {
    appName: string;
    logoBase64: string | null;
    isDefaultLogo: boolean;
  };
}

async function upsertGlobalConfigValue(key: string, value: unknown) {
  const existing = await prisma.config.findFirst({ where: { key } });
  const payload = { type: typeof value, value };
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: payload as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key,
        config: payload as any,
      },
    });
  }
}

export async function readDesktopBrandingConfig(): Promise<DesktopBrandingConfig> {
  const row = await prisma.config.findFirst({
    where: { key: BRANDING_CONFIG_KEY },
  });
  return sanitizeDesktopBrandingConfig((row?.config as any)?.value ?? row?.config);
}

export function getDesktopBrandingDataDir(): string | null {
  const envDir = process.env.BLINKO_DATA_DIR?.trim();
  if (envDir) {
    return path.join(path.resolve(envDir), 'branding');
  }
  if (process.platform === 'darwin') {
    const appSupport = path.join(os.homedir(), 'Library', 'Application Support', 'BlinkoWorkbench');
    if (fsSync.existsSync(appSupport)) {
      return path.join(appSupport, 'branding');
    }
  }
  return null;
}

export async function detectMacAppBundle(overridePath?: string): Promise<MacAppBundleStatus> {
  if (process.platform !== 'darwin') {
    return { isMacPlatform: false, detected: false, writable: false, bundlePath: null };
  }

  const candidates = [
    overridePath,
    process.env.BLINKO_APP_BUNDLE_PATH,
    '/Applications/Blinko Workbench.app',
    path.join(os.homedir(), 'Applications', 'Blinko Workbench.app'),
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (!resolved.endsWith('.app')) continue;
    const plistPath = path.join(resolved, 'Contents', 'Info.plist');
    const execPath = path.join(resolved, 'Contents', 'MacOS', 'BlinkoWorkbench');
    if (!fsSync.existsSync(plistPath) || !fsSync.existsSync(execPath)) {
      continue;
    }

    let writable = false;
    try {
      await fs.access(resolved, fsSync.constants.W_OK);
      await fs.access(plistPath, fsSync.constants.W_OK);
      writable = true;
    } catch {}

    return {
      isMacPlatform: true,
      detected: true,
      writable,
      bundlePath: resolved,
    };
  }

  return {
    isMacPlatform: true,
    detected: false,
    writable: false,
    bundlePath: null,
  };
}

async function resolveLogoSourceBuffer(logoUrl: string): Promise<Buffer | null> {
  if (!logoUrl || logoUrl === DEFAULT_DESKTOP_LOGO_URL) {
    return null;
  }

  if (logoUrl.startsWith('data:image/')) {
    const commaIdx = logoUrl.indexOf(',');
    if (commaIdx === -1) throw new Error('无效的 Base64 图片格式');
    return Buffer.from(logoUrl.slice(commaIdx + 1), 'base64');
  }

  if (logoUrl.startsWith('/api/file/')) {
    const absPath = FileService.extractAndValidatePath(logoUrl, UPLOAD_FILE_PATH, false);
    return await fs.readFile(absPath);
  }

  if (logoUrl.startsWith('/icons/')) {
    const rel = logoUrl.replace(/^\/+/, '');
    const candidates = [
      path.resolve(process.cwd(), 'public', rel),
      path.resolve(process.cwd(), 'server', 'public', rel),
      path.resolve(process.cwd(), 'app', 'public', rel),
      path.resolve(__dirname, '../public', rel),
      path.resolve(__dirname, '../../app/public', rel),
    ];
    for (const c of candidates) {
      if (fsSync.existsSync(c)) {
        return await fs.readFile(c);
      }
    }
    throw new Error(`找不到内置图标文件：${logoUrl}`);
  }

  if (logoUrl.startsWith('/api/s3file/')) {
    const fileRes = await FileService.getFile(logoUrl);
    if (fileRes.type === 's3') {
      const { s3ClientInstance, config } = await FileService.getS3Client();
      const { GetObjectCommand } = await import('@aws-sdk/client-s3');
      const obj = await s3ClientInstance.send(
        new GetObjectCommand({ Bucket: config.s3Bucket, Key: fileRes.path }),
      );
      const bytes = await obj.Body?.transformToByteArray();
      if (!bytes) throw new Error('无法从对象存储读取 Logo 文件');
      return Buffer.from(bytes);
    }
  }

  if (/^https?:\/\//i.test(logoUrl)) {
    const res = await fetchPublicUrl(logoUrl, {
      maxBytes: 5 * 1024 * 1024,
      timeoutMs: 10000,
    });
    if (!res.ok) {
      throw new Error(`下载外部 Logo 图片失败（HTTP ${res.status}）`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  throw new Error('暂不支持的 Logo 来源路径');
}

async function normalizeSquareLogoPng(sourceBuffer: Buffer, size = 1024): Promise<Buffer> {
  return await sharp(sourceBuffer)
    .rotate()
    .resize(size, size, {
      fit: 'cover',
      position: 'centre',
    })
    .png()
    .toBuffer();
}

async function generateMacIcnsFromPng(squarePngBuffer: Buffer, outputIcnsPath: string) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'blinko-icns-'));
  const srcPngPath = path.join(workDir, 'source-1024.png');
  const iconsetDir = path.join(workDir, 'AppIcon.iconset');

  try {
    await fs.mkdir(iconsetDir, { recursive: true });
    await fs.writeFile(srcPngPath, squarePngBuffer);

    for (const s of ICONSET_BASE_SIZES) {
      const s2x = s * 2;
      await execFileAsync('sips', [
        '-z',
        String(s),
        String(s),
        srcPngPath,
        '--out',
        path.join(iconsetDir, `icon_${s}x${s}.png`),
      ]);
      await execFileAsync('sips', [
        '-z',
        String(s2x),
        String(s2x),
        srcPngPath,
        '--out',
        path.join(iconsetDir, `icon_${s}x${s}@2x.png`),
      ]);
    }

    await execFileAsync('iconutil', ['-c', 'icns', iconsetDir, '-o', outputIcnsPath]);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function setOrInsertPlistKey(plistPath: string, key: string, type: 'string' | 'bool', value: string) {
  try {
    await execFileAsync('plutil', ['-replace', key, `-${type}`, value, plistPath]);
  } catch {
    await execFileAsync('plutil', ['-insert', key, `-${type}`, value, plistPath]);
  }
}

async function applyBrandingToMacBundle(params: {
  bundlePath: string;
  appName: string;
  squarePng1024: Buffer | null;
}) {
  const contentsDir = path.join(params.bundlePath, 'Contents');
  const resourcesDir = path.join(contentsDir, 'Resources');
  const plistPath = path.join(contentsDir, 'Info.plist');
  const activeIcnsPath = path.join(resourcesDir, 'icon.icns');
  const defaultIcnsBackupPath = path.join(resourcesDir, 'default-icon.icns');

  // Preserve original icon.icns before first replacement
  if (!fsSync.existsSync(defaultIcnsBackupPath) && fsSync.existsSync(activeIcnsPath)) {
    await fs.copyFile(activeIcnsPath, defaultIcnsBackupPath);
  }

  // Update icon.icns (either from custom image or restore default backup)
  if (params.squarePng1024) {
    await generateMacIcnsFromPng(params.squarePng1024, activeIcnsPath);
  } else if (fsSync.existsSync(defaultIcnsBackupPath)) {
    await fs.copyFile(defaultIcnsBackupPath, activeIcnsPath);
  }

  // Update CFBundleDisplayName, CFBundleName & localized strings
  await setOrInsertPlistKey(plistPath, 'CFBundleDisplayName', 'string', params.appName);
  await setOrInsertPlistKey(plistPath, 'CFBundleName', 'string', params.appName);
  await setOrInsertPlistKey(plistPath, 'LSHasLocalizedDisplayName', 'bool', 'true');

  const escaped = escapePlistStringsValue(params.appName);
  const stringsBody = `"CFBundleDisplayName" = "${escaped}";\n"CFBundleName" = "${escaped}";\n`;
  for (const locale of ['zh_CN.lproj', 'zh_TW.lproj', 'en.lproj']) {
    const lprojDir = path.join(resourcesDir, locale);
    await fs.mkdir(lprojDir, { recursive: true });
    await fs.writeFile(path.join(lprojDir, 'InfoPlist.strings'), stringsBody, 'utf-8');
  }

  // Clear any Finder ResourceFork Icon\r inside bundle so icon.icns takes clean precedence
  const strayFinderIcon = path.join(params.bundlePath, 'Icon\r');
  if (fsSync.existsSync(strayFinderIcon)) {
    await fs.rm(strayFinderIcon, { force: true }).catch(() => {});
  }

  // Refresh ad-hoc code signature on the bundle so Gatekeeper / Designated Requirement stay valid
  await execFileAsync('codesign', ['--force', '--sign', '-', params.bundlePath]);

  // Touch bundle mtime & ask LaunchServices to re-register icon & display name
  const now = new Date();
  await fs.utimes(params.bundlePath, now, now).catch(() => {});
  const lsregister =
    '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
  if (fsSync.existsSync(lsregister)) {
    await execFileAsync(lsregister, ['-f', params.bundlePath]).catch(() => {});
  }
}

export async function saveAndApplyDesktopBranding(
  input: {
    appName?: string;
    logoUrl?: string;
    syncWebTitle?: boolean;
  },
  options?: { macAppBundlePath?: string },
): Promise<ApplyBrandingResult> {
  const current = await readDesktopBrandingConfig();
  const nextName =
    input.appName !== undefined ? sanitizeDesktopAppName(input.appName) : current.appName;
  const nextLogoUrl =
    input.logoUrl !== undefined ? sanitizeDesktopLogoUrl(input.logoUrl) : current.logoUrl;
  const nextSyncWeb =
    typeof input.syncWebTitle === 'boolean' ? input.syncWebTitle : current.syncWebTitle;
  const nowIso = new Date().toISOString();

  const sourceBuffer = await resolveLogoSourceBuffer(nextLogoUrl);
  const squarePng1024 = sourceBuffer ? await normalizeSquareLogoPng(sourceBuffer, 1024) : null;
  const squarePng512 = squarePng1024
    ? await sharp(squarePng1024).resize(512, 512).png().toBuffer()
    : null;

  const savedConfig: DesktopBrandingConfig = {
    appName: nextName,
    logoUrl: nextLogoUrl,
    syncWebTitle: nextSyncWeb,
    updatedAt: nowIso,
  };

  const publicBrandingDir = path.join(ROOT_PATH, 'branding');
  await fs.mkdir(publicBrandingDir, { recursive: true });
  const publicLogoPath = path.join(publicBrandingDir, 'logo.png');
  if (squarePng512) {
    await fs.writeFile(publicLogoPath, squarePng512);
  } else {
    await fs.rm(publicLogoPath, { force: true }).catch(() => {});
  }

  await upsertGlobalConfigValue(BRANDING_CONFIG_KEY, savedConfig);
  const publicBrandLogoUrl = nextSyncWeb && squarePng512 ? `/api/workbench/brand-logo?v=${Date.now()}` : '';
  await upsertGlobalConfigValue('desktopBrandLogo', publicBrandLogoUrl);
  if (nextSyncWeb) {
    await upsertGlobalConfigValue('customTitle', nextName);
  }

  // Persist splash/startup branding cache for standalone desktop app launch
  const brandingDataDir = getDesktopBrandingDataDir();
  if (brandingDataDir) {
    await fs.mkdir(brandingDataDir, { recursive: true });
    const cachedLogoPath = path.join(brandingDataDir, 'logo.png');
    if (squarePng512) {
      await fs.writeFile(cachedLogoPath, squarePng512);
    } else {
      await fs.rm(cachedLogoPath, { force: true }).catch(() => {});
    }
    await fs.writeFile(
      path.join(brandingDataDir, 'branding.json'),
      JSON.stringify(
        {
          appName: nextName,
          logoFilePath: squarePng512 ? cachedLogoPath : null,
          updatedAt: nowIso,
        },
        null,
        2,
      ),
      'utf-8',
    );
  }

  const macStatus = await detectMacAppBundle(options?.macAppBundlePath);
  let appliedToMacApp = false;
  let macApplyError: string | null = null;

  if (macStatus.detected && macStatus.bundlePath) {
    if (!macStatus.writable) {
      macApplyError = `检测到桌面应用「${macStatus.bundlePath}」，但当前权限不可写入，仅已同步窗口内显示与 Web 端。`;
    } else {
      try {
        await applyBrandingToMacBundle({
          bundlePath: macStatus.bundlePath,
          appName: nextName,
          squarePng1024,
        });
        appliedToMacApp = true;
      } catch (err: any) {
        macApplyError = err?.message || '更新 macOS 应用图标或名称失败';
      }
    }
  }

  return {
    config: savedConfig,
    macApp: {
      ...macStatus,
      applied: appliedToMacApp,
      error: macApplyError,
    },
    livePayload: {
      appName: nextName,
      logoBase64: squarePng512 ? squarePng512.toString('base64') : null,
      isDefaultLogo: !squarePng512,
    },
  };
}

export async function resetDesktopBranding(options?: {
  macAppBundlePath?: string;
}): Promise<ApplyBrandingResult> {
  const res = await saveAndApplyDesktopBranding(
    {
      appName: DEFAULT_DESKTOP_APP_NAME,
      logoUrl: DEFAULT_DESKTOP_LOGO_URL,
      syncWebTitle: DEFAULT_DESKTOP_BRANDING.syncWebTitle,
    },
    options,
  );
  // Reset customTitle to '' when restoring Blinko defaults unless explicit override desired
  await upsertGlobalConfigValue('customTitle', DEFAULT_DESKTOP_APP_NAME);
  return res;
}
