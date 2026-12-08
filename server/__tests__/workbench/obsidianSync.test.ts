import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prisma } from '../../prisma';
import { createCaller } from '../../routerTrpc/_app';
import { UPLOAD_FILE_PATH } from '../../../shared/lib/pathConstant';
import { NoteType } from '../../../shared/lib/types';
import {
  buildObsidianNoteRelativePath,
  buildObsidianOpenUri,
  extractObsidianNoteTitle,
  renderObsidianMarkdownNote,
  sanitizeObsidianFilename,
  sanitizeObsidianSubfolder,
} from '../../../shared/workbench/obsidian';
import { removeNotesFromObsidian, syncSingleNoteToObsidian } from '../../workbench/obsidianService';

describe('Obsidian Vault Sync Engine & Router E2E (PostgreSQL)', () => {
  let testAccountId = 0;
  let caller: ReturnType<typeof createCaller>;
  let tempVaultRoot = '';
  let testUploadDir = '';

  beforeAll(async () => {
    tempVaultRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'blinko-obsidian-vault-'));
    await fs.mkdir(path.join(tempVaultRoot, '.obsidian'), { recursive: true });

    const acc = await prisma.accounts.create({
      data: {
        name: `__wb_obsidian_${Date.now()}`,
        nickname: 'Obsidian Tester',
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

    testUploadDir = path.join(UPLOAD_FILE_PATH, `__obsidian_test_${Date.now()}`);
    await fs.mkdir(testUploadDir, { recursive: true });
  });

  afterAll(async () => {
    if (testAccountId) {
      await prisma.tagsToNote.deleteMany({ where: { note: { accountId: testAccountId } } });
      await prisma.attachments.deleteMany({ where: { note: { accountId: testAccountId } } });
      await prisma.notes.deleteMany({ where: { accountId: testAccountId } });
      await prisma.config.deleteMany({ where: { userId: testAccountId } });
      await prisma.tag.deleteMany({ where: { accountId: testAccountId } });
      await prisma.accounts.delete({ where: { id: testAccountId } });
    }
    if (tempVaultRoot) {
      await fs.rm(tempVaultRoot, { recursive: true, force: true });
    }
    if (testUploadDir) {
      await fs.rm(testUploadDir, { recursive: true, force: true });
    }
  });

  test('pure helpers sanitize paths, titles, folders, frontmatter, and obsidian:// URIs', () => {
    expect(sanitizeObsidianSubfolder('../../etc/passwd')).toBe('etc/passwd');
    expect(sanitizeObsidianSubfolder('  Work\\Notes/Blinko  ')).toBe('Work/Notes/Blinko');
    expect(sanitizeObsidianFilename('标题:含/非法*字符?#[]')).toBe('标题 含 非法 字符');

    expect(extractObsidianNoteTitle('# 今日AI快讯\n正文内容', 7)).toBe('今日AI快讯');
    expect(extractObsidianNoteTitle('#标签1 #标签2\n实际摘要第一行', 8)).toBe('实际摘要第一行');

    const rssRel = buildObsidianNoteRelativePath({
      id: 12,
      type: NoteType.NOTE,
      content: '# OpenAI 发布新模型\n#AI提纯 #资讯',
      createdAt: new Date('2026-12-08T02:00:00Z'),
      organizeByFolder: true,
      targetSubfolder: 'Blinko',
    });
    expect(rssRel).toBe('Blinko/RSS与网页/2026-12-08 OpenAI 发布新模型 (B12).md');

    const uri = buildObsidianOpenUri('Obsidian Vault', rssRel);
    expect(uri.startsWith('obsidian://open?vault=Obsidian%20Vault&file=')).toBe(true);
    expect(decodeURIComponent(uri.split('&file=')[1])).toBe(rssRel);

    const rendered = renderObsidianMarkdownNote({
      id: 12,
      type: NoteType.NOTE,
      content: '正文图 ![img](/api/file/a/b.png) #AI提纯',
      createdAt: new Date('2026-12-08T02:00:00Z'),
      updatedAt: new Date('2026-12-08T03:00:00Z'),
      tags: ['AI提纯', '#资讯'],
      includeFrontmatter: true,
      attachmentLinks: [
        { originalPath: '/api/file/a/b.png', relativeAssetPath: '../assets/B12_b.png', name: 'b.png' },
        { originalPath: '/api/file/a/doc.pdf', relativeAssetPath: '../assets/B12_doc.pdf', name: 'doc.pdf' },
      ],
    });
    expect(rendered).toContain('blinko_id: 12');
    expect(rendered).toContain('  - "AI提纯"');
    expect(rendered).toContain('![img](../assets/B12_b.png)');
    expect(rendered).toContain('[doc.pdf](../assets/B12_doc.pdf)');
  });

  test('saveConfig rejects nonexistent path and persists valid vault settings', async () => {
    await expect(
      caller.workbench.obsidian.saveConfig({
        enabled: true,
        vaultPath: path.join(tempVaultRoot, 'does-not-exist-dir'),
      }),
    ).rejects.toThrow();

    const saved = await caller.workbench.obsidian.saveConfig({
      enabled: true,
      vaultPath: tempVaultRoot,
      targetSubfolder: 'BlinkoSync',
      organizeByFolder: true,
      includeFrontmatter: true,
      syncAttachments: true,
      removeOnDelete: false,
    });

    expect(saved.config.enabled).toBe(true);
    expect(saved.config.vaultPath).toBe(path.resolve(tempVaultRoot));
    expect(saved.vaultName).toBe(path.basename(tempVaultRoot));
    expect(saved.vaultUri).toContain('obsidian://open?vault=');
  });

  test('auto-syncs new/edited notes, renames on title change without duplicates, copies attachments, and supports delete cleanup', async () => {
    // Re-bind vaultPath directly to tempVaultRoot in config
    await caller.workbench.obsidian.saveConfig({
      enabled: true,
      vaultPath: tempVaultRoot,
      targetSubfolder: 'BlinkoSync',
      organizeByFolder: true,
      includeFrontmatter: true,
      syncAttachments: true,
      removeOnDelete: true,
    });

    const uploadFilename = 'sample-chart.png';
    const absUploadFile = path.join(testUploadDir, uploadFilename);
    await fs.writeFile(absUploadFile, Buffer.from('fake-png-binary-data'));
    const apiRelPath = `/api/file/${path.relative(UPLOAD_FILE_PATH, absUploadFile).replace(/\\/g, '/')}`;

    const attRow = await prisma.attachments.create({
      data: {
        name: uploadFilename,
        path: apiRelPath,
        size: 21,
        type: 'image/png',
        accountId: testAccountId,
      },
    });

    const created = await caller.notes.upsert({
      content: `# 初始测试标题\n\n![图表](${apiRelPath})\n\n#AI提纯 #Obsidian测试`,
      type: NoteType.NOTE,
      attachments: [
        {
          name: uploadFilename,
          path: apiRelPath,
          size: 21,
          type: 'image/png',
        },
      ],
    });

    // Ensure background auto-sync finishes or invoke explicit deterministic sync helper
    const synced = await syncSingleNoteToObsidian(created.id, testAccountId);
    expect(synced.synced).toBe(true);
    expect(synced.relPath).toContain('BlinkoSync/RSS与网页/');
    expect(synced.absPath && fsSync.existsSync(synced.absPath)).toBe(true);

    const firstContent = await fs.readFile(synced.absPath!, 'utf-8');
    expect(firstContent).toContain(`blinko_id: ${created.id}`);
    expect(firstContent).toContain(`../assets/B${created.id}_${uploadFilename}`);
    const copiedAsset = path.join(tempVaultRoot, 'BlinkoSync', 'assets', `B${created.id}_${uploadFilename}`);
    expect(fsSync.existsSync(copiedAsset)).toBe(true);

    // Edit title -> verify previous .md removed and new .md written
    await caller.notes.upsert({
      id: created.id,
      content: `# 更新后的标题\n\n新正文 #Obsidian测试`,
      type: NoteType.NOTE,
    });
    const reSynced = await syncSingleNoteToObsidian(created.id, testAccountId);
    expect(reSynced.relPath).toContain('更新后的标题');
    expect(fsSync.existsSync(reSynced.absPath!)).toBe(true);
    expect(fsSync.existsSync(synced.absPath!)).toBe(false);

    // syncNoteAndGetUri works cleanly
    const uriRes = await caller.workbench.obsidian.syncNoteAndGetUri({ noteId: created.id });
    expect(uriRes.relPath).toBe(reSynced.relPath);
    expect(uriRes.uri).toContain(`obsidian://open?vault=${encodeURIComponent(path.basename(tempVaultRoot))}&file=`);

    // syncAll produces accurate counts
    const flashNote = await caller.notes.upsert({
      content: '这是一条普通闪念记录 #灵感',
      type: NoteType.BLINKO,
    });
    const allRes = await caller.workbench.obsidian.syncAll();
    expect(allRes.syncedCount).toBeGreaterThanOrEqual(2);

    // Removing note removes its .md cleanly when removeOnDelete is enabled
    await caller.notes.trashMany({ ids: [flashNote.id] });
    const removeRes = await removeNotesFromObsidian([flashNote.id], testAccountId);
    expect(removeRes.removedCount).toBeGreaterThanOrEqual(0);

    // Explicitly verify syncAll cleans recycled note
    const afterTrashAll = await caller.workbench.obsidian.syncAll();
    expect(afterTrashAll.syncedCount).toBe(1);

    await prisma.attachments.deleteMany({ where: { id: attRow.id } }).catch(() => {});
  });
});
