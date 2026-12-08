export interface ObsidianSyncConfig {
  enabled: boolean;
  vaultPath: string;
  targetSubfolder: string;
  syncBlinkoNotes: boolean;
  syncLongNotes: boolean;
  syncTodoNotes: boolean;
  syncArchived: boolean;
  syncAttachments: boolean;
  includeFrontmatter: boolean;
  organizeByFolder: boolean;
  removeOnDelete: boolean;
  lastSyncAt: string | null;
  lastSyncSummary: string | null;
  lastError: string | null;
}

export const DEFAULT_OBSIDIAN_SYNC_CONFIG: ObsidianSyncConfig = {
  enabled: false,
  vaultPath: '',
  targetSubfolder: 'Blinko',
  syncBlinkoNotes: true,
  syncLongNotes: true,
  syncTodoNotes: true,
  syncArchived: true,
  syncAttachments: true,
  includeFrontmatter: true,
  organizeByFolder: true,
  removeOnDelete: false,
  lastSyncAt: null,
  lastSyncSummary: null,
  lastError: null,
};

export function sanitizeObsidianSubfolder(input: unknown): string {
  if (typeof input !== 'string') return 'Blinko';
  const cleaned = input
    .trim()
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.trim().replace(/[<>:"|?*#^\[\]\x00-\x1f]/g, '_'))
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || 'Blinko';
}

export function sanitizeObsidianFilename(input: string, fallback = 'Untitled'): string {
  const cleaned = (input || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/[\/\\:*?"<>|#^\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned || fallback;
}

export function sanitizeObsidianSyncConfig(raw: unknown): ObsidianSyncConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const strOr = (k: string, def: string) =>
    typeof obj[k] === 'string' ? (obj[k] as string).trim() : def;
  const boolOr = (k: string, def: boolean) =>
    typeof obj[k] === 'boolean' ? (obj[k] as boolean) : def;
  const nullableStr = (k: string) =>
    typeof obj[k] === 'string' && (obj[k] as string).trim() ? (obj[k] as string).trim() : null;

  return {
    enabled: boolOr('enabled', DEFAULT_OBSIDIAN_SYNC_CONFIG.enabled),
    vaultPath: strOr('vaultPath', DEFAULT_OBSIDIAN_SYNC_CONFIG.vaultPath).slice(0, 600),
    targetSubfolder: sanitizeObsidianSubfolder(obj.targetSubfolder),
    syncBlinkoNotes: boolOr('syncBlinkoNotes', DEFAULT_OBSIDIAN_SYNC_CONFIG.syncBlinkoNotes),
    syncLongNotes: boolOr('syncLongNotes', DEFAULT_OBSIDIAN_SYNC_CONFIG.syncLongNotes),
    syncTodoNotes: boolOr('syncTodoNotes', DEFAULT_OBSIDIAN_SYNC_CONFIG.syncTodoNotes),
    syncArchived: boolOr('syncArchived', DEFAULT_OBSIDIAN_SYNC_CONFIG.syncArchived),
    syncAttachments: boolOr('syncAttachments', DEFAULT_OBSIDIAN_SYNC_CONFIG.syncAttachments),
    includeFrontmatter: boolOr('includeFrontmatter', DEFAULT_OBSIDIAN_SYNC_CONFIG.includeFrontmatter),
    organizeByFolder: boolOr('organizeByFolder', DEFAULT_OBSIDIAN_SYNC_CONFIG.organizeByFolder),
    removeOnDelete: boolOr('removeOnDelete', DEFAULT_OBSIDIAN_SYNC_CONFIG.removeOnDelete),
    lastSyncAt: nullableStr('lastSyncAt'),
    lastSyncSummary: nullableStr('lastSyncSummary'),
    lastError: nullableStr('lastError'),
  };
}

export function formatIsoDateYmd(value?: Date | string | null): string {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function extractObsidianNoteTitle(content: string, noteId: number): string {
  const lines = (content || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Strip leading heading markers
    if (/^#{1,6}\s+/.test(line)) {
      const heading = line.replace(/^#{1,6}\s+/, '').trim();
      if (heading) return sanitizeObsidianFilename(heading, `笔记-${noteId}`);
    }
  }

  for (const line of lines) {
    // Skip pure hashtag lines or blockquote metadata if there is better body text
    if (/^(?:#[^\s#]+\s*)+$/.test(line)) continue;
    const stripped = line
      .replace(/^>\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .trim();
    if (stripped) return sanitizeObsidianFilename(stripped, `笔记-${noteId}`);
  }

  return `笔记-${noteId}`;
}

export function getBlinkoNoteTypeLabel(type: number): 'blinko' | 'note' | 'todo' {
  if (type === 0) return 'blinko';
  if (type === 2) return 'todo';
  return 'note';
}

export function shouldSyncBlinkoNote(
  note: { type: number; isArchived?: boolean; isRecycle?: boolean },
  cfg: ObsidianSyncConfig,
): boolean {
  if (note.isRecycle) return false;
  if (note.isArchived && !cfg.syncArchived) return false;
  if (note.type === 0) return cfg.syncBlinkoNotes;
  if (note.type === 2) return cfg.syncTodoNotes;
  return cfg.syncLongNotes;
}

export function resolveObsidianNoteFolder(params: {
  type: number;
  content: string;
  organizeByFolder: boolean;
  targetSubfolder: string;
}): string {
  const base = sanitizeObsidianSubfolder(params.targetSubfolder);
  if (!params.organizeByFolder) return base;

  const content = params.content || '';
  if (/#(?:AI提纯|本地提纯|网页剪藏|RSS收藏)(?=$|[\s,，。；;])/.test(content)) {
    return `${base}/RSS与网页`;
  }
  if (params.type === 0) return `${base}/闪念`;
  if (params.type === 2) return `${base}/待办`;
  return `${base}/笔记`;
}

export function buildObsidianNoteRelativePath(params: {
  id: number;
  type: number;
  content: string;
  createdAt?: Date | string | null;
  organizeByFolder: boolean;
  targetSubfolder: string;
}): string {
  const folder = resolveObsidianNoteFolder(params);
  const datePart = formatIsoDateYmd(params.createdAt);
  const titlePart = extractObsidianNoteTitle(params.content, params.id);
  return `${folder}/${datePart} ${titlePart} (B${params.id}).md`;
}

export function buildObsidianOpenUri(vaultName: string, relFilePath?: string | null): string {
  const cleanVault = vaultName.trim();
  if (!cleanVault) return '';
  if (relFilePath && relFilePath.trim()) {
    const normalizedFile = relFilePath.trim().replace(/^\/+/, '');
    return `obsidian://open?vault=${encodeURIComponent(cleanVault)}&file=${encodeURIComponent(normalizedFile)}`;
  }
  return `obsidian://open?vault=${encodeURIComponent(cleanVault)}`;
}

export function renderObsidianMarkdownNote(params: {
  id: number;
  type: number;
  content: string;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
  isArchived?: boolean;
  isTop?: boolean;
  tags?: string[];
  includeFrontmatter: boolean;
  attachmentLinks?: Array<{ originalPath: string; relativeAssetPath: string; name: string }>;
}): string {
  let body = (params.content || '').replace(/\r\n/g, '\n');

  const extraAttachments: Array<{ relativeAssetPath: string; name: string }> = [];
  for (const att of params.attachmentLinks || []) {
    if (!att.originalPath || !att.relativeAssetPath) continue;
    const encodedTarget = encodeURI(att.relativeAssetPath);
    if (body.includes(att.originalPath)) {
      body = body.split(att.originalPath).join(encodedTarget);
    } else {
      extraAttachments.push({
        relativeAssetPath: encodedTarget,
        name: att.name || 'attachment',
      });
    }
  }

  if (extraAttachments.length > 0) {
    const lines = ['', '## 附件', ''];
    for (const att of extraAttachments) {
      const isImage = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(att.name || att.relativeAssetPath);
      lines.push(
        isImage
          ? `![${sanitizeObsidianFilename(att.name, 'image')}](${att.relativeAssetPath})`
          : `- [${att.name}](${att.relativeAssetPath})`,
      );
    }
    body = `${body.trimEnd()}\n${lines.join('\n')}`;
  }

  if (!params.includeFrontmatter) {
    return `${body.trimEnd()}\n`;
  }

  const createdIso = params.createdAt ? new Date(params.createdAt).toISOString() : new Date().toISOString();
  const updatedIso = params.updatedAt ? new Date(params.updatedAt).toISOString() : createdIso;
  const cleanTags = Array.from(
    new Set(
      (params.tags || [])
        .map((t) => String(t || '').trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  );

  const fmLines: string[] = [
    '---',
    `blinko_id: ${params.id}`,
    `blinko_type: ${JSON.stringify(getBlinkoNoteTypeLabel(params.type))}`,
    `created: ${JSON.stringify(createdIso)}`,
    `updated: ${JSON.stringify(updatedIso)}`,
    `archived: ${Boolean(params.isArchived)}`,
    `pinned: ${Boolean(params.isTop)}`,
  ];

  if (cleanTags.length > 0) {
    fmLines.push('tags:');
    for (const tag of cleanTags) {
      fmLines.push(`  - ${JSON.stringify(tag)}`);
    }
  }

  fmLines.push('---', '');

  return `${fmLines.join('\n')}${body.trimStart()}`.trimEnd() + '\n';
}
