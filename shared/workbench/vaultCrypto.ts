import { argon2idAsync } from '@noble/hashes/argon2';

export interface KdfParams {
  t: number;
  m: number;
  p: number;
}

export const DEFAULT_KDF_PARAMS: KdfParams = {
  t: 3,
  m: 32768, // 32 MiB memory-hard Argon2id
  p: 1,
};

export const DEFAULT_VAULT_GROUPS = ['默认', '工作', '金融', '开发', '社交', '服务器'];

export interface VaultCustomField {
  id: string;
  label: string;
  value: string;
  hidden: boolean;
}

export interface VaultEntryPayload {
  type: 'login' | 'note';
  title: string;
  url: string;
  username: string;
  password: string;
  notes: string;
  group: string;
  tags: string[];
  customFields: VaultCustomField[];
}

export interface VaultPublicMeta {
  kdfParams: KdfParams;
  masterSalt: string;
  wrappedDekByMaster: string;
  recoverySalt: string;
  wrappedDekByRecovery: string;
}

const RECOVERY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 unambiguous chars

function getWebCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto;
  }
  throw new Error('当前环境不支持 WebCrypto 加密接口（请使用 HTTPS 或 localhost 访问）');
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  getWebCrypto().getRandomValues(buf);
  return buf;
}

export function generateRecoveryKey(): string {
  const rnd = randomBytes(24);
  let raw = '';
  for (let i = 0; i < 24; i++) {
    raw += RECOVERY_ALPHABET[rnd[i] % 32];
  }
  return raw.match(/.{1,4}/g)!.join('-');
}

export function normalizeRecoveryKey(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await getWebCrypto().subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function deriveKekAndVerifier(
  secret: string,
  saltBase64: string,
  params: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<{ kekKey: CryptoKey; clientVerifier: string }> {
  const salt = base64ToBytes(saltBase64);
  const secretBytes = new TextEncoder().encode(secret);
  const derived = await argon2idAsync(secretBytes, salt, {
    t: params.t,
    m: params.m,
    p: params.p,
    dkLen: 64,
  });

  const kekRaw = derived.slice(0, 32);
  const authSeed = derived.slice(32, 64);

  const prefix = new TextEncoder().encode('workbench-vault-auth-v1:');
  const combined = new Uint8Array(prefix.length + authSeed.length);
  combined.set(prefix, 0);
  combined.set(authSeed, prefix.length);
  const clientVerifier = await sha256Hex(combined);

  const kekKey = await getWebCrypto().subtle.importKey(
    'raw',
    kekRaw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  // Zero out temporary raw key buffers
  kekRaw.fill(0);
  authSeed.fill(0);
  derived.fill(0);

  return { kekKey, clientVerifier };
}

async function aesGcmEncryptBytes(key: CryptoKey, plaintext: Uint8Array): Promise<{ iv: string; ciphertext: string }> {
  const iv = randomBytes(12);
  const encrypted = await getWebCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

async function aesGcmDecryptBytes(key: CryptoKey, ivBase64: string, ciphertextBase64: string): Promise<Uint8Array> {
  const iv = base64ToBytes(ivBase64);
  const ciphertext = base64ToBytes(ciphertextBase64);
  const decrypted = await getWebCrypto().subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext,
  );
  return new Uint8Array(decrypted);
}

async function wrapDekBytes(kekKey: CryptoKey, dekRaw: Uint8Array): Promise<string> {
  const { iv, ciphertext } = await aesGcmEncryptBytes(kekKey, dekRaw);
  return `${iv}.${ciphertext}`;
}

async function unwrapDekToCryptoKey(kekKey: CryptoKey, wrapped: string, extractable = false): Promise<{ dekKey: CryptoKey; dekRaw?: Uint8Array }> {
  const parts = wrapped.split('.');
  if (parts.length !== 2) throw new Error('密钥信封格式损坏');
  const dekRaw = await aesGcmDecryptBytes(kekKey, parts[0], parts[1]);
  const dekKey = await getWebCrypto().subtle.importKey(
    'raw',
    dekRaw,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
  if (!extractable) {
    dekRaw.fill(0);
    return { dekKey };
  }
  return { dekKey, dekRaw };
}

export async function unwrapDekWithKek(kekKey: CryptoKey, wrapped: string): Promise<CryptoKey> {
  const { dekKey } = await unwrapDekToCryptoKey(kekKey, wrapped, false);
  return dekKey;
}

export async function rewrapDekWithNewMaster(
  unwrapKek: CryptoKey,
  wrappedDek: string,
  newMasterPassword: string,
  kdfParams: KdfParams = DEFAULT_KDF_PARAMS,
) {
  if (newMasterPassword.length < 8) {
    throw new Error('新主密码长度至少需要 8 位');
  }
  const parts = wrappedDek.split('.');
  if (parts.length !== 2) throw new Error('密钥信封格式损坏');
  const rawDek = await aesGcmDecryptBytes(unwrapKek, parts[0], parts[1]);

  const newMasterSalt = bytesToBase64(randomBytes(16));
  const newMasterDerived = await deriveKekAndVerifier(newMasterPassword, newMasterSalt, kdfParams);
  const newWrappedDekByMaster = await wrapDekBytes(newMasterDerived.kekKey, rawDek);
  const dekKey = await getWebCrypto().subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  rawDek.fill(0);

  return {
    dekKey,
    newMasterSalt,
    newWrappedDekByMaster,
    newMasterClientVerifier: newMasterDerived.clientVerifier,
  };
}

export async function createVaultBundle(
  masterPassword: string,
  kdfParams: KdfParams = DEFAULT_KDF_PARAMS,
) {
  if (masterPassword.length < 8) {
    throw new Error('主密码长度至少需要 8 位');
  }

  const dekRaw = randomBytes(32);
  const masterSalt = bytesToBase64(randomBytes(16));
  const recoverySalt = bytesToBase64(randomBytes(16));
  const recoveryKeyFormatted = generateRecoveryKey();
  const recoveryNormalized = normalizeRecoveryKey(recoveryKeyFormatted);

  const [masterDerived, recoveryDerived] = await Promise.all([
    deriveKekAndVerifier(masterPassword, masterSalt, kdfParams),
    deriveKekAndVerifier(recoveryNormalized, recoverySalt, kdfParams),
  ]);

  const [wrappedDekByMaster, wrappedDekByRecovery] = await Promise.all([
    wrapDekBytes(masterDerived.kekKey, dekRaw),
    wrapDekBytes(recoveryDerived.kekKey, dekRaw),
  ]);

  const dekKey = await getWebCrypto().subtle.importKey(
    'raw',
    dekRaw,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  dekRaw.fill(0);

  return {
    dekKey,
    recoveryKeyFormatted,
    serverPayload: {
      kdfParams,
      masterSalt,
      wrappedDekByMaster,
      masterClientVerifier: masterDerived.clientVerifier,
      recoverySalt,
      wrappedDekByRecovery,
      recoveryClientVerifier: recoveryDerived.clientVerifier,
    },
  };
}

export async function unlockVaultWithMaster(
  masterPassword: string,
  meta: VaultPublicMeta,
): Promise<{ dekKey: CryptoKey; masterClientVerifier: string }> {
  const { kekKey, clientVerifier } = await deriveKekAndVerifier(
    masterPassword,
    meta.masterSalt,
    meta.kdfParams,
  );
  const { dekKey } = await unwrapDekToCryptoKey(kekKey, meta.wrappedDekByMaster, false);
  return { dekKey, masterClientVerifier: clientVerifier };
}

export async function resetMasterWithRecoveryKey(
  recoveryKeyInput: string,
  newMasterPassword: string,
  meta: VaultPublicMeta,
) {
  if (newMasterPassword.length < 8) {
    throw new Error('新主密码长度至少需要 8 位');
  }
  const normalizedRecovery = normalizeRecoveryKey(recoveryKeyInput);
  const { kekKey: recKek, clientVerifier: recoveryClientVerifier } = await deriveKekAndVerifier(
    normalizedRecovery,
    meta.recoverySalt,
    meta.kdfParams,
  );

  const { dekKey, dekRaw } = await unwrapDekToCryptoKey(recKek, meta.wrappedDekByRecovery, false);
  // Re-unwrap raw bytes once solely to re-wrap under new master KEK, then wipe
  const parts = meta.wrappedDekByRecovery.split('.');
  const rawDek = await aesGcmDecryptBytes(recKek, parts[0], parts[1]);

  const newMasterSalt = bytesToBase64(randomBytes(16));
  const newMasterDerived = await deriveKekAndVerifier(
    newMasterPassword,
    newMasterSalt,
    meta.kdfParams,
  );
  const newWrappedDekByMaster = await wrapDekBytes(newMasterDerived.kekKey, rawDek);
  rawDek.fill(0);
  if (dekRaw) dekRaw.fill(0);

  return {
    dekKey,
    recoveryClientVerifier,
    newMasterSalt,
    newWrappedDekByMaster,
    newMasterClientVerifier: newMasterDerived.clientVerifier,
  };
}

export async function changeMasterPasswordWithOld(
  oldMasterPassword: string,
  newMasterPassword: string,
  meta: VaultPublicMeta,
) {
  if (newMasterPassword.length < 8) {
    throw new Error('新主密码长度至少需要 8 位');
  }
  const { kekKey: oldKek, clientVerifier: oldMasterClientVerifier } = await deriveKekAndVerifier(
    oldMasterPassword,
    meta.masterSalt,
    meta.kdfParams,
  );
  const parts = meta.wrappedDekByMaster.split('.');
  const rawDek = await aesGcmDecryptBytes(oldKek, parts[0], parts[1]);

  const newMasterSalt = bytesToBase64(randomBytes(16));
  const newMasterDerived = await deriveKekAndVerifier(
    newMasterPassword,
    newMasterSalt,
    meta.kdfParams,
  );
  const newWrappedDekByMaster = await wrapDekBytes(newMasterDerived.kekKey, rawDek);
  const dekKey = await getWebCrypto().subtle.importKey(
    'raw',
    rawDek,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  rawDek.fill(0);

  return {
    dekKey,
    oldMasterClientVerifier,
    newMasterSalt,
    newWrappedDekByMaster,
    newMasterClientVerifier: newMasterDerived.clientVerifier,
  };
}

export async function encryptVaultEntry(
  dekKey: CryptoKey,
  entry: VaultEntryPayload,
): Promise<{ iv: string; encryptedPayload: string }> {
  const bytes = new TextEncoder().encode(JSON.stringify(entry));
  const { iv, ciphertext } = await aesGcmEncryptBytes(dekKey, bytes);
  return { iv, encryptedPayload: ciphertext };
}

export async function decryptVaultEntry(
  dekKey: CryptoKey,
  iv: string,
  encryptedPayload: string,
): Promise<VaultEntryPayload> {
  const bytes = await aesGcmDecryptBytes(dekKey, iv, encryptedPayload);
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  return {
    type: parsed.type === 'note' ? 'note' : 'login',
    title: String(parsed.title || ''),
    url: String(parsed.url || ''),
    username: String(parsed.username || ''),
    password: String(parsed.password || ''),
    notes: String(parsed.notes || ''),
    group: String(parsed.group || '默认'),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String) : [],
    customFields: Array.isArray(parsed.customFields) ? parsed.customFields : [],
  };
}

export async function encryptVaultGroups(
  dekKey: CryptoKey,
  groups: string[],
): Promise<{ iv: string; encryptedPayload: string }> {
  const cleaned = Array.from(
    new Set(groups.map((g) => g.trim()).filter(Boolean)),
  );
  const bytes = new TextEncoder().encode(JSON.stringify(cleaned));
  const { iv, ciphertext } = await aesGcmEncryptBytes(dekKey, bytes);
  return { iv, encryptedPayload: ciphertext };
}

export async function encryptJsonPayload<T>(
  dekKey: CryptoKey,
  data: T,
): Promise<{ iv: string; encryptedPayload: string }> {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const { iv, ciphertext } = await aesGcmEncryptBytes(dekKey, bytes);
  return { iv, encryptedPayload: ciphertext };
}

export async function decryptJsonPayload<T>(
  dekKey: CryptoKey,
  iv: string,
  encryptedPayload: string,
): Promise<T> {
  const bytes = await aesGcmDecryptBytes(dekKey, iv, encryptedPayload);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export async function decryptVaultGroups(
  dekKey: CryptoKey,
  iv: string,
  encryptedPayload: string,
): Promise<string[]> {
  const bytes = await aesGcmDecryptBytes(dekKey, iv, encryptedPayload);
  const parsed = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(parsed)) return [...DEFAULT_VAULT_GROUPS];
  const cleaned = Array.from(
    new Set(parsed.map((g) => String(g).trim()).filter(Boolean)),
  );
  return cleaned.length > 0 ? cleaned : [...DEFAULT_VAULT_GROUPS];
}

export async function exportEncryptedBackup(
  entries: VaultEntryPayload[],
  backupPassword: string,
  kdfParams: KdfParams = DEFAULT_KDF_PARAMS,
): Promise<string> {
  if (backupPassword.length < 8) {
    throw new Error('备份加密密码长度至少需要 8 位');
  }
  const salt = bytesToBase64(randomBytes(16));
  const { kekKey } = await deriveKekAndVerifier(backupPassword, salt, kdfParams);
  const plainBytes = new TextEncoder().encode(
    JSON.stringify({
      exportedAt: new Date().toISOString(),
      count: entries.length,
      entries,
    }),
  );
  const { iv, ciphertext } = await aesGcmEncryptBytes(kekKey, plainBytes);
  return JSON.stringify(
    {
      format: 'workbench-vault-backup',
      version: 1,
      kdfParams,
      salt,
      iv,
      ciphertext,
    },
    null,
    2,
  );
}

export async function importEncryptedBackup(
  backupJson: string,
  backupPassword: string,
): Promise<VaultEntryPayload[]> {
  const pkg = JSON.parse(backupJson);
  if (pkg?.format !== 'workbench-vault-backup' || !pkg.salt || !pkg.iv || !pkg.ciphertext) {
    throw new Error('不是有效的加密备份文件');
  }
  const { kekKey } = await deriveKekAndVerifier(
    backupPassword,
    pkg.salt,
    pkg.kdfParams || DEFAULT_KDF_PARAMS,
  );
  const plainBytes = await aesGcmDecryptBytes(kekKey, pkg.iv, pkg.ciphertext);
  const data = JSON.parse(new TextDecoder().decode(plainBytes));
  if (!Array.isArray(data?.entries)) throw new Error('备份内容损坏');
  return data.entries;
}

// RFC 4180 compliant CSV parser supporting Chrome & Bitwarden password exports
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const text = csvText.replace(/^\uFEFF/, ''); // strip BOM

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(field);
        field = '';
        if (row.some((cell) => cell.trim() !== '')) {
          rows.push(row);
        }
        row = [];
      } else {
        field += ch;
      }
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) {
      rows.push(row);
    }
  }
  return rows;
}

export function parsePasswordCsv(csvText: string): VaultEntryPayload[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));

  // Bitwarden CSV columns: folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password
  // Chrome CSV columns: name,url,username,password,note
  const nameIdx = idx(['name', 'title']);
  const urlIdx = idx(['url', 'login_uri', 'website']);
  const userIdx = idx(['username', 'login_username', 'user']);
  const passIdx = idx(['password', 'login_password']);
  const noteIdx = idx(['note', 'notes', 'extra']);
  const folderIdx = idx(['folder', 'group', 'category']);
  const typeIdx = idx(['type']);
  const fieldsIdx = idx(['fields']);

  const entries: VaultEntryPayload[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r];
    const get = (i: number) => (i >= 0 && i < cols.length ? cols[i].trim() : '');

    const rawType = get(typeIdx).toLowerCase();
    const isSecureNote = rawType === 'note' || rawType === 'securenote';
    const url = get(urlIdx);
    const title = get(nameIdx) || (url ? url.replace(/^https?:\/\//, '').split('/')[0] : '未命名条目');
    const username = get(userIdx);
    const password = get(passIdx);
    const notes = get(noteIdx);
    const group = get(folderIdx) || '导入记录';

    const customFields: VaultCustomField[] = [];
    const rawFields = get(fieldsIdx);
    if (rawFields) {
      rawFields.split('\n').forEach((line, fi) => {
        const sep = line.indexOf(':');
        if (sep > 0) {
          customFields.push({
            id: `cf-${r}-${fi}`,
            label: line.slice(0, sep).trim(),
            value: line.slice(sep + 1).trim(),
            hidden: false,
          });
        }
      });
    }

    if (!title && !username && !password && !notes) continue;

    entries.push({
      type: isSecureNote || (!username && !password && notes) ? 'note' : 'login',
      title,
      url,
      username,
      password,
      notes,
      group,
      tags: ['CSV导入'],
      customFields,
    });
  }

  return entries;
}

export interface PasswordGenOptions {
  length: number;
  uppercase: boolean;
  lowercase: boolean;
  numbers: boolean;
  symbols: boolean;
  excludeAmbiguous: boolean;
}

export function generateStrongPassword(opts: PasswordGenOptions): string {
  let upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let lower = 'abcdefghijklmnopqrstuvwxyz';
  let nums = '0123456789';
  const syms = '!@#$%^&*-_=+?';

  if (opts.excludeAmbiguous) {
    upper = upper.replace(/[OI]/g, '');
    lower = lower.replace(/[l]/g, '');
    nums = nums.replace(/[01]/g, '');
  }

  const pools: string[] = [];
  if (opts.uppercase) pools.push(upper);
  if (opts.lowercase) pools.push(lower);
  if (opts.numbers) pools.push(nums);
  if (opts.symbols) pools.push(syms);
  if (pools.length === 0) pools.push(lower, nums);

  const allChars = pools.join('');
  const len = Math.max(6, Math.min(128, opts.length));
  const rnd = randomBytes(len + pools.length);
  const chars: string[] = [];

  // Guarantee at least one char from each selected pool
  for (let i = 0; i < pools.length && chars.length < len; i++) {
    const pool = pools[i];
    chars.push(pool[rnd[i] % pool.length]);
  }
  for (let i = chars.length; i < len; i++) {
    chars.push(allChars[rnd[i] % allChars.length]);
  }

  // Fisher-Yates shuffle using CSPRNG
  const shuffleRnd = randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleRnd[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function evaluatePasswordStrength(pw: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  color: 'danger' | 'warning' | 'primary' | 'success';
} {
  if (!pw) return { score: 0, label: '空', color: 'danger' };
  let poolSize = 0;
  if (/[a-z]/.test(pw)) poolSize += 26;
  if (/[A-Z]/.test(pw)) poolSize += 26;
  if (/\d/.test(pw)) poolSize += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) poolSize += 30;
  const entropy = pw.length * Math.log2(Math.max(poolSize, 10));

  if (entropy < 40) return { score: 1, label: '弱', color: 'danger' };
  if (entropy < 60) return { score: 2, label: '一般', color: 'warning' };
  if (entropy < 85) return { score: 3, label: '强', color: 'primary' };
  return { score: 4, label: '极强', color: 'success' };
}
