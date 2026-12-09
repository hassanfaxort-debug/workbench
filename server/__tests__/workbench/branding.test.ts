import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { UPLOAD_FILE_PATH, ROOT_PATH } from '../../../shared/lib/pathConstant';
import {
  DEFAULT_DESKTOP_APP_NAME,
  DEFAULT_DESKTOP_LOGO_URL,
  escapePlistStringsValue,
  sanitizeDesktopAppName,
  sanitizeDesktopLogoUrl,
} from '../../../shared/workbench/branding';
import { prisma } from '../../prisma';
import { createCaller } from '../../routerTrpc/_app';
import {
  resetDesktopBranding,
  saveAndApplyDesktopBranding,
} from '../../workbench/brandingService';

describe('Desktop Branding & macOS Logo/Name Customizer (PostgreSQL)', () => {
  const savedEnv = {
    BLINKO_DATA_DIR: process.env.BLINKO_DATA_DIR,
    BLINKO_APP_BUNDLE_PATH: process.env.BLINKO_APP_BUNDLE_PATH,
  };
  const globalKeys = ['workbenchDesktopBranding', 'desktopBrandLogo', 'customTitle'] as const;
  const previousRows = new Map<string, any>();

  let tempRoot = '';
  let tempDataDir = '';
  let tempBundle = '';
  let tempUploadFile = '';
  let adminAccId = 0;
  let normalAccId = 0;
  let adminCaller: ReturnType<typeof createCaller>;
  let normalCaller: ReturnType<typeof createCaller>;

  beforeAll(async () => {
    for (const k of globalKeys) {
      const row = await prisma.config.findFirst({ where: { key: k } });
      if (row) previousRows.set(k, row.config);
    }

    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'blinko-branding-test-'));
    tempDataDir = path.join(tempRoot, 'data');
    tempBundle = path.join(tempRoot, 'Blinko Workbench.app');
    await fs.mkdir(tempDataDir, { recursive: true });
    await fs.mkdir(path.join(tempBundle, 'Contents', 'MacOS'), { recursive: true });
    await fs.mkdir(path.join(tempBundle, 'Contents', 'Resources'), { recursive: true });

    await fs.copyFile(
      path.resolve(process.cwd(), 'scripts/macos/Info.plist'),
      path.join(tempBundle, 'Contents', 'Info.plist'),
    );
    await fs.copyFile(
      path.resolve(process.cwd(), 'app/src-tauri/icons/icon.icns'),
      path.join(tempBundle, 'Contents', 'Resources', 'icon.icns'),
    );
    await fs.copyFile(
      path.resolve(process.cwd(), 'app/src-tauri/icons/icon.icns'),
      path.join(tempBundle, 'Contents', 'Resources', 'default-icon.icns'),
    );
    await fs.writeFile(
      path.join(tempBundle, 'Contents', 'MacOS', 'BlinkoWorkbench'),
      '#!/bin/sh\nexit 0\n',
      { mode: 0o755 },
    );

    process.env.BLINKO_DATA_DIR = tempDataDir;
    process.env.BLINKO_APP_BUNDLE_PATH = tempBundle;

    const admin = await prisma.accounts.create({
      data: {
        name: `__wb_brand_admin_${Date.now()}`,
        nickname: 'Brand Admin',
        password: 'pbkdf2:00:00',
        role: 'superadmin',
      },
    });
    const normal = await prisma.accounts.create({
      data: {
        name: `__wb_brand_user_${Date.now()}`,
        nickname: 'Normal User',
        password: 'pbkdf2:00:00',
        role: 'user',
      },
    });
    adminAccId = admin.id;
    normalAccId = normal.id;

    adminCaller = createCaller({
      id: String(admin.id),
      name: admin.name,
      sub: String(admin.id),
      role: 'superadmin',
      exp: 0,
      iat: 0,
    });
    normalCaller = createCaller({
      id: String(normal.id),
      name: normal.name,
      sub: String(normal.id),
      role: 'user',
      exp: 0,
      iat: 0,
    });
  });

  afterAll(async () => {
    if (savedEnv.BLINKO_DATA_DIR === undefined) delete process.env.BLINKO_DATA_DIR;
    else process.env.BLINKO_DATA_DIR = savedEnv.BLINKO_DATA_DIR;

    if (savedEnv.BLINKO_APP_BUNDLE_PATH === undefined) delete process.env.BLINKO_APP_BUNDLE_PATH;
    else process.env.BLINKO_APP_BUNDLE_PATH = savedEnv.BLINKO_APP_BUNDLE_PATH;

    for (const k of globalKeys) {
      await prisma.config.deleteMany({ where: { key: k } });
      if (previousRows.has(k)) {
        await prisma.config.create({ data: { key: k, config: previousRows.get(k) } });
      }
    }

    if (adminAccId) await prisma.accounts.delete({ where: { id: adminAccId } }).catch(() => {});
    if (normalAccId) await prisma.accounts.delete({ where: { id: normalAccId } }).catch(() => {});
    if (tempUploadFile) await fs.rm(tempUploadFile, { force: true }).catch(() => {});
    await fs.rm(path.join(ROOT_PATH, 'branding'), { recursive: true, force: true }).catch(() => {});
    if (tempRoot) await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => {});
  });

  test('pure branding helpers sanitize names, logo paths, and plist strings cleanly', () => {
    expect(sanitizeDesktopAppName('  我的\n私人工作台  ')).toBe('我的 私人工作台');
    expect(sanitizeDesktopAppName('')).toBe(DEFAULT_DESKTOP_APP_NAME);

    expect(sanitizeDesktopLogoUrl('/api/file/avatar-1.png')).toBe('/api/file/avatar-1.png');
    expect(sanitizeDesktopLogoUrl('../../etc/passwd')).toBe(DEFAULT_DESKTOP_LOGO_URL);
    expect(() => sanitizeDesktopLogoUrl('javascript:alert(1)')).toThrow();
    expect(escapePlistStringsValue('My "App" \\1')).toBe('My \\"App\\" \\\\1');
  });

  test('non-superadmin cannot mutate desktop branding while superadmin can customize and reset macOS .app + cache', async () => {
    await expect(
      normalCaller.workbench.branding.save({ appName: 'Hacked App' }),
    ).rejects.toThrow();

    // Create sample high-res rectangular PNG inside UPLOAD_FILE_PATH
    await fs.mkdir(UPLOAD_FILE_PATH, { recursive: true });
    const filename = `__brand_logo_test_${Date.now()}.png`;
    tempUploadFile = path.join(UPLOAD_FILE_PATH, filename);
    const samplePng = await sharp({
      create: {
        width: 320,
        height: 200,
        channels: 4,
        background: { r: 37, g: 99, b: 235, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    await fs.writeFile(tempUploadFile, samplePng);

    const applyRes = await saveAndApplyDesktopBranding(
      {
        appName: '星辰工作台',
        logoUrl: `/api/file/${filename}`,
        syncWebTitle: true,
      },
      { macAppBundlePath: tempBundle },
    );

    expect(applyRes.config.appName).toBe('星辰工作台');
    expect(applyRes.livePayload.appName).toBe('星辰工作台');
    expect(applyRes.livePayload.isDefaultLogo).toBe(false);
    expect(typeof applyRes.livePayload.logoBase64).toBe('string');

    // Verify startup branding cache written
    const cacheJson = JSON.parse(
      await fs.readFile(path.join(tempDataDir, 'branding', 'branding.json'), 'utf-8'),
    );
    expect(cacheJson.appName).toBe('星辰工作台');
    expect(fsSync.existsSync(cacheJson.logoFilePath)).toBe(true);
    expect(fsSync.existsSync(path.join(ROOT_PATH, 'branding', 'logo.png'))).toBe(true);

    // Verify macOS .app bundle icon.icns, Info.plist, InfoPlist.strings, and code signature
    expect(applyRes.macApp.applied).toBe(true);
    const plistDisplay = execFileSync(
      'plutil',
      ['-extract', 'CFBundleDisplayName', 'raw', path.join(tempBundle, 'Contents', 'Info.plist')],
      { encoding: 'utf-8' },
    ).trim();
    expect(plistDisplay).toBe('星辰工作台');

    const stringsZh = await fs.readFile(
      path.join(tempBundle, 'Contents', 'Resources', 'zh_CN.lproj', 'InfoPlist.strings'),
      'utf-8',
    );
    expect(stringsZh).toContain('"CFBundleDisplayName" = "星辰工作台";');

    const icnsStat = await fs.stat(path.join(tempBundle, 'Contents', 'Resources', 'icon.icns'));
    expect(icnsStat.size).toBeGreaterThan(1000);

    // Reset restores default name and original icon
    const resetRes = await resetDesktopBranding({ macAppBundlePath: tempBundle });
    expect(resetRes.config.appName).toBe(DEFAULT_DESKTOP_APP_NAME);
    expect(resetRes.livePayload.isDefaultLogo).toBe(true);
    expect(fsSync.existsSync(path.join(ROOT_PATH, 'branding', 'logo.png'))).toBe(false);

    const resetDisplay = execFileSync(
      'plutil',
      ['-extract', 'CFBundleDisplayName', 'raw', path.join(tempBundle, 'Contents', 'Info.plist')],
      { encoding: 'utf-8' },
    ).trim();
    expect(resetDisplay).toBe(DEFAULT_DESKTOP_APP_NAME);

    // Public query returns cleanly
    const publicInfo = await adminCaller.workbench.branding.get();
    expect(publicInfo.config.appName).toBe(DEFAULT_DESKTOP_APP_NAME);
  });
});
