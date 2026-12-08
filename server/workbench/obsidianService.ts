import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pathIsInside from 'path-is-inside';
import { prisma } from '../prisma';
import { FileService, sanitizeUploadFileName } from '../lib/files';
import { UPLOAD_FILE_PATH } from '../../shared/lib/pathConstant';
import {
  buildObsidianNoteRelativePath,
  buildObsidianOpenUri,
  ObsidianSyncConfig,
  renderObsidianMarkdownNote,
  sanitizeObsidianSyncConfig,
  shouldSyncBlinkoNote,
} from '../../shared/workbench/obsidian';

const OBSIDIAN_CONFIG_KEY = 'workbenchObsidianConfig';
const INDEX_FILENAME = '.blinko-sync-index.json';

interface SyncIndexRecord {
  relPath: string;
  updatedAt: string;
  contentHash: string;
}

type SyncIndexMap = Record<string, SyncIndexRecord>;

export interface DetectedObsidianVault {
  id: string;
  name: string;
  path: string;
  isOpen: boolean;
  exists: boolean;
}

const lockQueues = new Map<string, Promise<unknown>>();

function withVaultLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const prev = lockQueues.get(lockKey) || Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const cleanup = next.finally(() => {
    if (lockQueues.get(lockKey) === cleanup) {
      lockQueues.delete(lockKey);
    }
  });
  lockQueues.set(lockKey, cleanup);
  return next;
}

export function resolveUserVaultPath(rawPath: string): string {
  const trimmed = (rawPath || '').trim();
  if (!trimmed) return '';
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

export function getObsidianVaultName(vaultPath: string): string {
  const resolved = resolveUserVaultPath(vaultPath);
  return resolved ? path.basename(resolved) : '';
}

export async function readUserObsidianConfig(accountId: number): Promise<ObsidianSyncConfig> {
  const row = await prisma.config.findFirst({
    where: {
      key: OBSIDIAN_CONFIG_KEY,
      userId: accountId,
    },
  });
  return sanitizeObsidianSyncConfig(row?.config);
}

export async function writeUserObsidianConfig(
  accountId: number,
  config: ObsidianSyncConfig,
): Promise<ObsidianSyncConfig> {
  const sanitized = sanitizeObsidianSyncConfig(config);
  const existing = await prisma.config.findFirst({
    where: {
      key: OBSIDIAN_CONFIG_KEY,
      userId: accountId,
    },
  });
  if (existing) {
    await prisma.config.update({
      where: { id: existing.id },
      data: { config: sanitized as any },
    });
  } else {
    await prisma.config.create({
      data: {
        key: OBSIDIAN_CONFIG_KEY,
        userId: accountId,
        config: sanitized as any,
      },
    });
  }
  return sanitized;
}

export async function detectLocalObsidianVaults(): Promise<DetectedObsidianVault[]> {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Library', 'Application Support', 'obsidian', 'obsidian.json'),
    path.join(home, '.config', 'obsidian', 'obsidian.json'),
  ];

  const found: DetectedObsidianVault[] = [];
  const seenPaths = new Set<string>();

  for (const cfgFile of candidates) {
    try {
      const raw = await fs.readFile(cfgFile, 'utf-8');
      const parsed = JSON.parse(raw) as {
        vaults?: Record<string, { path?: string; open?: boolean }>;
      };
      const entries = Object.entries(parsed?.vaults || {});
      for (const [id, entry] of entries) {
        if (!entry?.path) continue;
        const resolved = resolveUserVaultPath(entry.path);
        if (!resolved || seenPaths.has(resolved)) continue;
        seenPaths.add(resolved);
        let exists = false;
        try {
          const st = await fs.stat(resolved);
          exists = st.isDirectory();
        } catch {}
        found.push({
          id,
          name: path.basename(resolved),
          path: resolved,
          isOpen: Boolean(entry.open),
          exists,
        });
      }
    } catch {}
  }

  return found.sort((a, b) => Number(b.isOpen) - Number(a.isOpen));
}

export async function validateObsidianVaultDirectory(vaultPathInput: string): Promise<string> {
  const resolved = resolveUserVaultPath(vaultPathInput);
  if (!resolved) {
    throw new Error('请填写有效的 Obsidian Vault 本地目录路径');
  }
  if (resolved === '/' || resolved === path.parse(resolved).root) {
    throw new Error('安全限制：不能直接将磁盘根目录设为 Obsidian Vault');
  }

  let stat: fsSync.Stats;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`Obsidian Vault 目录不存在：${resolved}`);
  }

  if (!stat.isDirectory()) {
    throw new Error(`指定路径不是目录：${resolved}`);
  }

  try {
    await fs.access(resolved, fsSync.constants.W_OK | fsSync.constants.R_OK);
  } catch {
    throw new Error(`没有权限读写该 Obsidian Vault 目录：${resolved}`);
  }

  return resolved;
}

function resolveInsideVault(vaultRoot: string, relPath: string): string {
  const cleaned = relPath.replace(/^\/+/, '');
  const absPath = path.resolve(vaultRoot, cleaned);
  if (!pathIsInside(absPath, vaultRoot)) {
    throw new Error(`非法路径越界：${relPath}`);
  }
  return absPath;
}

async function readSyncIndex(indexPath: string): Promise<SyncIndexMap> {
  try {
    const raw = await fs.readFile(indexPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as SyncIndexMap;
    }
  } catch {}
  return {};
}

async function writeSyncIndex(indexPath: string, index: SyncIndexMap): Promise<void> {
  await fs.mkdir(path.dirname(indexPath), { recursive: true });
  const tmpPath = `${indexPath}.tmp.${process.pid}.${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(index, null, 2), 'utf-8');
  await fs.rename(tmpPath, indexPath);
}

async function pruneEmptyParentDirs(dirPath: string, stopAtDir: string) {
  let current = path.resolve(dirPath);
  const stop = path.resolve(stopAtDir);
  while (current !== stop && pathIsInside(current, stop)) {
    try {
      const entries = await fs.readdir(current);
      if (entries.length > 0) break;
      await fs.rmdir(current);
      current = path.dirname(current);
    } catch {
      break;
    }
  }
}

async function removeRelPathIfExists(vaultRoot: string, targetRoot: string, relPath: string) {
  try {
    const abs = resolveInsideVault(vaultRoot, relPath);
    await fs.rm(abs, { force: true });
    await pruneEmptyParentDirs(path.dirname(abs), targetRoot);
  } catch {}
}

async function copyNoteAttachments(params: {
  vaultRoot: string;
  targetSubfolder: string;
  noteRelPath: string;
  noteId: number;
  attachments: Array<{ path: string; name: string }>;
}): Promise<{
  links: Array<{ originalPath: string; relativeAssetPath: string; name: string }>;
  copiedCount: number;
}> {
  const links: Array<{ originalPath: string; relativeAssetPath: string; name: string }> = [];
  let copiedCount = 0;
  const noteDirRel = path.posix.dirname(params.noteRelPath.replace(/\\/g, '/'));
  const assetsFolderRel = `${params.targetSubfolder}/assets`;
  const assetsAbsDir = resolveInsideVault(params.vaultRoot, assetsFolderRel);

  for (const att of params.attachments) {
    if (!att.path || !att.path.includes('/api/file/')) continue;
    let sourceAbs: string;
    try {
      sourceAbs = FileService.extractAndValidatePath(att.path, UPLOAD_FILE_PATH, false);
      await fs.access(sourceAbs, fsSync.constants.R_OK);
    } catch {
      continue;
    }

    const baseName = sanitizeUploadFileName(att.name || path.basename(sourceAbs));
    const destFilename = `B${params.noteId}_${baseName}`;
    const destRel = `${assetsFolderRel}/${destFilename}`;
    const destAbs = path.join(assetsAbsDir, destFilename);

    if (!pathIsInside(destAbs, params.vaultRoot)) continue;

    await fs.mkdir(assetsAbsDir, { recursive: true });
    let needCopy = true;
    try {
      const [srcStat, dstStat] = await Promise.all([fs.stat(sourceAbs), fs.stat(destAbs)]);
      if (srcStat.size === dstStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
        needCopy = false;
      }
    } catch {}

    if (needCopy) {
      await fs.copyFile(sourceAbs, destAbs);
      copiedCount++;
    }

    const relativeAssetPath = path.posix.relative(noteDirRel, destRel);
    links.push({
      originalPath: att.path,
      relativeAssetPath,
      name: att.name || baseName,
    });
  }

  return { links, copiedCount };
}

type FullNoteRow = {
  id: number;
  accountId: number;
  type: number;
  content: string;
  isArchived: boolean;
  isRecycle: boolean;
  isTop: boolean;
  createdAt: Date;
  updatedAt: Date;
  tags: Array<{ tag: { name: string } | null }>;
  attachments: Array<{ path: string; name: string }>;
};

async function writeNoteIntoVault(params: {
  note: FullNoteRow;
  cfg: ObsidianSyncConfig;
  vaultRoot: string;
  index: SyncIndexMap;
}): Promise<{ relPath: string; absPath: string; copiedAttachments: number }> {
  const targetSubfolder = params.cfg.targetSubfolder;
  const targetRootAbs = resolveInsideVault(params.vaultRoot, targetSubfolder);
  const relPath = buildObsidianNoteRelativePath({
    id: params.note.id,
    type: params.note.type,
    content: params.note.content,
    createdAt: params.note.createdAt,
    organizeByFolder: params.cfg.organizeByFolder,
    targetSubfolder,
  });

  const absPath = resolveInsideVault(params.vaultRoot, relPath);
  const key = String(params.note.id);
  const prev = params.index[key];

  let attachmentLinks: Array<{ originalPath: string; relativeAssetPath: string; name: string }> = [];
  let copiedAttachments = 0;
  if (params.cfg.syncAttachments && params.note.attachments.length > 0) {
    const res = await copyNoteAttachments({
      vaultRoot: params.vaultRoot,
      targetSubfolder,
      noteRelPath: relPath,
      noteId: params.note.id,
      attachments: params.note.attachments,
    });
    attachmentLinks = res.links;
    copiedAttachments = res.copiedAttachments;
  }

  const tagNames = params.note.tags
    .map((t) => t.tag?.name || '')
    .filter(Boolean);

  const markdown = renderObsidianMarkdownNote({
    id: params.note.id,
    type: params.note.type,
    content: params.note.content,
    createdAt: params.note.createdAt,
    updatedAt: params.note.updatedAt,
    isArchived: params.note.isArchived,
    isTop: params.note.isTop,
    tags: tagNames,
    includeFrontmatter: params.cfg.includeFrontmatter,
    attachmentLinks,
  });

  if (prev && prev.relPath && prev.relPath !== relPath) {
    await removeRelPathIfExists(params.vaultRoot, targetRootAbs, prev.relPath);
  }

  const contentHash = crypto.createHash('sha256').update(markdown).digest('hex');
  await fs.mkdir(path.dirname(absPath), { recursive: true });

  let needWrite = true;
  if (prev && prev.relPath === relPath && prev.contentHash === contentHash) {
    try {
      await fs.access(absPath, fsSync.constants.F_OK);
      needWrite = false;
    } catch {}
  }

  if (needWrite) {
    await fs.writeFile(absPath, markdown, 'utf-8');
  }

  params.index[key] = {
    relPath,
    updatedAt: new Date(params.note.updatedAt).toISOString(),
    contentHash,
  };

  return { relPath, absPath, copiedAttachments };
}

export async function syncSingleNoteToObsidian(
  noteId: number,
  accountId: number,
  options?: { force?: boolean },
): Promise<{
  synced: boolean;
  skipped?: boolean;
  vaultName?: string;
  relPath?: string;
  absPath?: string;
  uri?: string;
}> {
  const cfg = await readUserObsidianConfig(accountId);
  if (!cfg.vaultPath) {
    if (options?.force) {
      throw new Error('请先在「设置 → Obsidian 联动」中填写 Obsidian Vault 路径');
    }
    return { synced: false, skipped: true };
  }
  if (!options?.force && !cfg.enabled) {
    return { synced: false, skipped: true };
  }

  const vaultRoot = await validateObsidianVaultDirectory(cfg.vaultPath);
  const note = await prisma.notes.findFirst({
    where: { id: noteId, accountId },
    include: {
      tags: { include: { tag: { select: { name: true } } } },
      attachments: { select: { path: true, name: true } },
    },
  });

  if (!note) {
    if (options?.force) throw new Error('笔记不存在或无权限访问');
    return { synced: false, skipped: true };
  }

  if (!options?.force && !shouldSyncBlinkoNote(note, cfg)) {
    return { synced: false, skipped: true };
  }

  return await withVaultLock(vaultRoot, async () => {
    const targetRoot = resolveInsideVault(vaultRoot, cfg.targetSubfolder);
    const indexPath = path.join(targetRoot, INDEX_FILENAME);
    const index = await readSyncIndex(indexPath);

    const written = await writeNoteIntoVault({
      note,
      cfg,
      vaultRoot,
      index,
    });

    await writeSyncIndex(indexPath, index);

    const vaultName = getObsidianVaultName(vaultRoot);
    const uri = buildObsidianOpenUri(vaultName, written.relPath);
    const nowIso = new Date().toISOString();
    await writeUserObsidianConfig(accountId, {
      ...cfg,
      lastSyncAt: nowIso,
      lastError: null,
    }).catch(() => {});

    return {
      synced: true,
      vaultName,
      relPath: written.relPath,
      absPath: written.absPath,
      uri,
    };
  });
}

export async function removeNotesFromObsidian(
  noteIds: number[],
  accountId: number,
  options?: { force?: boolean },
): Promise<{ removedCount: number }> {
  if (!noteIds.length) return { removedCount: 0 };
  const cfg = await readUserObsidianConfig(accountId);
  if (!cfg.vaultPath) return { removedCount: 0 };
  if (!options?.force && (!cfg.enabled || !cfg.removeOnDelete)) {
    return { removedCount: 0 };
  }

  let vaultRoot: string;
  try {
    vaultRoot = await validateObsidianVaultDirectory(cfg.vaultPath);
  } catch {
    return { removedCount: 0 };
  }

  return await withVaultLock(vaultRoot, async () => {
    const targetRoot = resolveInsideVault(vaultRoot, cfg.targetSubfolder);
    const indexPath = path.join(targetRoot, INDEX_FILENAME);
    const index = await readSyncIndex(indexPath);

    let removedCount = 0;
    for (const id of noteIds) {
      const key = String(id);
      const rec = index[key];
      if (!rec) continue;
      if (rec.relPath) {
        await removeRelPathIfExists(vaultRoot, targetRoot, rec.relPath);
      }
      delete index[key];
      removedCount++;
    }

    if (removedCount > 0) {
      await writeSyncIndex(indexPath, index);
    }
    return { removedCount };
  });
}

export async function syncAllNotesToObsidian(
  accountId: number,
  overrideConfig?: Partial<ObsidianSyncConfig>,
): Promise<{
  syncedCount: number;
  skippedCount: number;
  removedCount: number;
  attachmentCount: number;
  vaultName: string;
  targetDir: string;
  vaultUri: string;
}> {
  const current = await readUserObsidianConfig(accountId);
  const cfg = sanitizeObsidianSyncConfig({
    ...current,
    ...(overrideConfig || {}),
  });

  const vaultRoot = await validateObsidianVaultDirectory(cfg.vaultPath);
  const notes = await prisma.notes.findMany({
    where: { accountId },
    include: {
      tags: { include: { tag: { select: { name: true } } } },
      attachments: { select: { path: true, name: true } },
    },
    orderBy: { id: 'asc' },
  });

  return await withVaultLock(vaultRoot, async () => {
    const targetRoot = resolveInsideVault(vaultRoot, cfg.targetSubfolder);
    await fs.mkdir(targetRoot, { recursive: true });
    const indexPath = path.join(targetRoot, INDEX_FILENAME);
    const index = await readSyncIndex(indexPath);

    const activeIds = new Set<string>();
    let syncedCount = 0;
    let skippedCount = 0;
    let attachmentCount = 0;
    let removedCount = 0;

    for (const note of notes) {
      const key = String(note.id);
      if (!shouldSyncBlinkoNote(note, cfg)) {
        skippedCount++;
        if (note.isRecycle && cfg.removeOnDelete && index[key]) {
          await removeRelPathIfExists(vaultRoot, targetRoot, index[key].relPath);
          delete index[key];
          removedCount++;
        }
        continue;
      }

      activeIds.add(key);
      const res = await writeNoteIntoVault({
        note,
        cfg,
        vaultRoot,
        index,
      });
      syncedCount++;
      attachmentCount += res.copiedAttachments;
    }

    if (cfg.removeOnDelete) {
      for (const existingId of Object.keys(index)) {
        if (!activeIds.has(existingId)) {
          await removeRelPathIfExists(vaultRoot, targetRoot, index[existingId].relPath);
          delete index[existingId];
          removedCount++;
        }
      }
    }

    await writeSyncIndex(indexPath, index);

    const vaultName = getObsidianVaultName(vaultRoot);
    const vaultUri = buildObsidianOpenUri(vaultName);
    const nowIso = new Date().toISOString();
    const summary = `已同步 ${syncedCount} 条笔记${attachmentCount > 0 ? `、${attachmentCount} 个附件` : ''}${removedCount > 0 ? `，清理 ${removedCount} 条` : ''}`;

    await writeUserObsidianConfig(accountId, {
      ...cfg,
      lastSyncAt: nowIso,
      lastSyncSummary: summary,
      lastError: null,
    });

    return {
      syncedCount,
      skippedCount,
      removedCount,
      attachmentCount,
      vaultName,
      targetDir: targetRoot,
      vaultUri,
    };
  });
}

export function scheduleNoteSyncToObsidian(noteId: number, accountId: number) {
  if (!noteId || !accountId) return;
  void syncSingleNoteToObsidian(noteId, accountId).catch(async (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[workbench-obsidian] Auto-sync failed:', msg);
    try {
      const cfg = await readUserObsidianConfig(accountId);
      await writeUserObsidianConfig(accountId, { ...cfg, lastError: msg });
    } catch {}
  });
}

export function scheduleNoteDeleteInObsidian(noteIds: number[], accountId: number) {
  if (!noteIds.length || !accountId) return;
  void removeNotesFromObsidian(noteIds, accountId).catch((err) => {
    console.warn('[workbench-obsidian] Delete sync failed:', err instanceof Error ? err.message : err);
  });
}
