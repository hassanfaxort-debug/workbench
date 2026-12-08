import { describe, expect, test } from 'bun:test';
import {
  changeMasterPasswordWithOld,
  createVaultBundle,
  decryptVaultEntry,
  decryptVaultGroups,
  encryptVaultEntry,
  encryptVaultGroups,
  evaluatePasswordStrength,
  exportEncryptedBackup,
  generateStrongPassword,
  importEncryptedBackup,
  parsePasswordCsv,
  resetMasterWithRecoveryKey,
  unlockVaultWithMaster,
  VaultEntryPayload,
} from '../../../shared/workbench/vaultCrypto';

const FAST_TEST_KDF = { t: 1, m: 4096, p: 1 };

describe('Vault Zero-Knowledge Cryptography', () => {
  test('creates vault, encrypts & decrypts login + secure note, and rejects wrong password or tampered ciphertext', async () => {
    const masterPw = 'MyS3cret#Master!2026';
    const bundle = await createVaultBundle(masterPw, FAST_TEST_KDF);

    expect(bundle.recoveryKeyFormatted).toHaveLength(29); // XXXX-XXXX-XXXX-XXXX-XXXX-XXXX
    expect(bundle.serverPayload.masterClientVerifier).toHaveLength(64);
    expect(bundle.serverPayload.wrappedDekByMaster).not.toContain(masterPw);

    const sampleEntry: VaultEntryPayload = {
      type: 'login',
      title: 'GitHub 主账号',
      url: 'https://github.com',
      username: 'woker@example.com',
      password: 'ghp_super_secret_password_🚀',
      notes: '绑定了硬件安全密钥',
      group: '开发',
      tags: ['核心', '代码'],
      customFields: [
        { id: 'f1', label: 'API Token', value: 'tok_live_987654', hidden: true },
      ],
    };

    const encrypted = await encryptVaultEntry(bundle.dekKey, sampleEntry);
    expect(encrypted.encryptedPayload).not.toContain('github.com');
    expect(encrypted.encryptedPayload).not.toContain('ghp_super_secret');

    // Unlock from public metadata with correct master password
    const unlocked = await unlockVaultWithMaster(masterPw, bundle.serverPayload);
    expect(unlocked.masterClientVerifier).toBe(bundle.serverPayload.masterClientVerifier);

    const decrypted = await decryptVaultEntry(
      unlocked.dekKey,
      encrypted.iv,
      encrypted.encryptedPayload,
    );
    expect(decrypted).toEqual(sampleEntry);

    // Wrong master password must fail AES-GCM unwrap authentication
    await expect(
      unlockVaultWithMaster('WrongPassword123!', bundle.serverPayload),
    ).rejects.toThrow();

    // Tampered ciphertext must fail AES-GCM authentication tag check
    const tampered =
      encrypted.encryptedPayload.slice(0, -4) +
      (encrypted.encryptedPayload.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    await expect(
      decryptVaultEntry(unlocked.dekKey, encrypted.iv, tampered),
    ).rejects.toThrow();
  });

  test('24-char recovery key resets forgotten master password without losing existing encrypted entries', async () => {
    const bundle = await createVaultBundle('OldMasterPass!99', FAST_TEST_KDF);
    const noteEntry: VaultEntryPayload = {
      type: 'note',
      title: '招商银行储蓄卡 & 助记词',
      url: '',
      username: '',
      password: '',
      notes: '卡号 6225 **** **** 8899\n开户行：深圳科技园支行',
      group: '金融',
      tags: ['银行卡'],
      customFields: [{ id: 'pin', label: '取款密码', value: '135790', hidden: true }],
    };

    const cipher = await encryptVaultEntry(bundle.dekKey, noteEntry);

    // User forgot OldMasterPass!99 -> uses lowercase/unformatted recovery key to reset
    const messyInput = bundle.recoveryKeyFormatted.toLowerCase().replace(/-/g, ' ');
    const resetRes = await resetMasterWithRecoveryKey(
      messyInput,
      'BrandNewMasterPass#2027',
      bundle.serverPayload,
    );

    expect(resetRes.recoveryClientVerifier).toBe(bundle.serverPayload.recoveryClientVerifier);

    const updatedMeta = {
      ...bundle.serverPayload,
      masterSalt: resetRes.newMasterSalt,
      wrappedDekByMaster: resetRes.newWrappedDekByMaster,
    };

    // Old master password no longer works
    await expect(unlockVaultWithMaster('OldMasterPass!99', updatedMeta)).rejects.toThrow();

    // New master password unlocks the exact same DEK and decrypts existing item
    const unlockedNew = await unlockVaultWithMaster('BrandNewMasterPass#2027', updatedMeta);
    const decrypted = await decryptVaultEntry(unlockedNew.dekKey, cipher.iv, cipher.encryptedPayload);
    expect(decrypted).toEqual(noteEntry);

    // Changing master password with old password also preserves DEK
    const rotated = await changeMasterPasswordWithOld(
      'BrandNewMasterPass#2027',
      'ThirdMasterPass$888',
      updatedMeta,
    );
    const decryptedAfterRotate = await decryptVaultEntry(
      rotated.dekKey,
      cipher.iv,
      cipher.encryptedPayload,
    );
    expect(decryptedAfterRotate).toEqual(noteEntry);
  });

  test('encrypted backup export & restore roundtrip and Chrome / Bitwarden CSV parser', async () => {
    const chromeCsv = `name,url,username,password,note
"OpenAI","https://platform.openai.com","dev@test.com","sk-123456","账单备注, 含逗号
第二行备注"`;

    const bitwardenCsv = `folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp
金融,1,note,服务器 SSH 密钥,"私钥备份","Region: ap-east-1",0,,,,
工作,0,login,Notion,团队空间,,0,https://www.notion.so,me@work.com,Notion#Pass1,`;

    const parsedChrome = parsePasswordCsv(chromeCsv);
    expect(parsedChrome).toHaveLength(1);
    expect(parsedChrome[0].title).toBe('OpenAI');
    expect(parsedChrome[0].notes).toContain('第二行备注');

    const parsedBw = parsePasswordCsv(bitwardenCsv);
    expect(parsedBw).toHaveLength(2);
    expect(parsedBw[0].type).toBe('note');
    expect(parsedBw[0].customFields[0]).toEqual({
      id: 'cf-1-0',
      label: 'Region',
      value: 'ap-east-1',
      hidden: false,
    });
    expect(parsedBw[1].type).toBe('login');
    expect(parsedBw[1].group).toBe('工作');

    const allEntries = [...parsedChrome, ...parsedBw];
    const backupText = await exportEncryptedBackup(allEntries, 'BackupPass!12345', FAST_TEST_KDF);
    expect(backupText).not.toContain('sk-123456');
    expect(backupText).not.toContain('Notion#Pass1');

    await expect(importEncryptedBackup(backupText, 'WrongBackupPass!')).rejects.toThrow();
    const restored = await importEncryptedBackup(backupText, 'BackupPass!12345');
    expect(restored).toEqual(allEntries);

    const generated = generateStrongPassword({
      length: 24,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeAmbiguous: true,
    });
    expect(generated).toHaveLength(24);
    expect(evaluatePasswordStrength(generated).score).toBe(4);
  });

  test('encrypts and decrypts custom vault groups without leaking names in ciphertext', async () => {
    const bundle = await createVaultBundle('GroupTestMaster#1', FAST_TEST_KDF);
    const groups = ['默认', '海外银行', '云服务控制台', '海外银行', '  '];
    const enc = await encryptVaultGroups(bundle.dekKey, groups);

    expect(enc.encryptedPayload).not.toContain('海外银行');
    expect(enc.encryptedPayload).not.toContain('云服务控制台');

    const dec = await decryptVaultGroups(bundle.dekKey, enc.iv, enc.encryptedPayload);
    expect(dec).toEqual(['默认', '海外银行', '云服务控制台']);
  });
});
