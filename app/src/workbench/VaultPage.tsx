import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Chip,
  Input,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Select,
  SelectItem,
  Spinner,
  Switch,
  Tab,
  Tabs,
  Textarea,
  Tooltip,
} from '@heroui/react';
import copy from 'copy-to-clipboard';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { showTipsDialog } from '@/components/Common/TipsDialog';
import { DialogStandaloneStore } from '@/store/module/DialogStandalone';
import {
  createVaultBundle,
  decryptVaultEntry,
  decryptVaultGroups,
  DEFAULT_VAULT_GROUPS,
  deriveKekAndVerifier,
  encryptVaultEntry,
  encryptVaultGroups,
  evaluatePasswordStrength,
  exportEncryptedBackup,
  generateStrongPassword,
  importEncryptedBackup,
  normalizeRecoveryKey,
  parsePasswordCsv,
  rewrapDekWithNewMaster,
  unwrapDekWithKek,
  VaultCustomField,
  VaultEntryPayload,
} from '@shared/workbench/vaultCrypto';
import { SiteFavicon } from './components/SiteFavicon';

interface DecryptedVaultRecord extends VaultEntryPayload {
  id: number;
  updatedAt: string | Date;
}

export const VaultPage: React.FC = () => {
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [vaultStatus, setVaultStatus] = useState<{
    initialized: boolean;
    autoLockMinutes: number;
    lockedUntil: string | null;
    kdfParams: { t: number; m: number; p: number } | null;
    masterSalt: string | null;
    recoverySalt: string | null;
  } | null>(null);

  // In-memory only session keys (NEVER persisted to localStorage / sessionStorage)
  const dekRef = useRef<CryptoKey | null>(null);
  const verifierRef = useRef<string | null>(null);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [records, setRecords] = useState<DecryptedVaultRecord[]>([]);
  const [customGroups, setCustomGroups] = useState<string[]>([...DEFAULT_VAULT_GROUPS]);
  const [autoLockMinutes, setAutoLockMinutes] = useState<1 | 5 | 15 | 60>(5);

  // Setup wizard state
  const [setupPw, setSetupPw] = useState('');
  const [setupPwConfirm, setSetupPwConfirm] = useState('');
  const [setupLockMins, setSetupLockMins] = useState<1 | 5 | 15 | 60>(5);
  const [creatingVault, setCreatingVault] = useState(false);
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null);
  const [confirmedSavedRecovery, setConfirmedSavedRecovery] = useState(false);

  // Unlock & Recovery state
  const [unlockMode, setUnlockMode] = useState<'master' | 'recovery'>('master');
  const [unlockPw, setUnlockPw] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetNewPwConfirm, setResetNewPwConfirm] = useState('');

  // Clipboard 30s countdown state
  const [clipCountdown, setClipCountdown] = useState<number>(0);
  const clipTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Vault main filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<'all' | 'login' | 'note'>('all');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  // Entry editor modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formType, setFormType] = useState<'login' | 'note'>('login');
  const [formTitle, setFormTitle] = useState('');
  const [formGroup, setFormGroup] = useState('默认');
  const [formTags, setFormTags] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showFormPw, setShowFormPw] = useState(false);
  const [formNotes, setFormNotes] = useState('');
  const [formCustomFields, setFormCustomFields] = useState<VaultCustomField[]>([]);
  const [savingEntry, setSavingEntry] = useState(false);
  const [showInlineGroupAdd, setShowInlineGroupAdd] = useState(false);
  const [inlineGroupInput, setInlineGroupInput] = useState('');

  // Group manager modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [editingGroupName, setEditingGroupName] = useState<string | null>(null);
  const [renameGroupInput, setRenameGroupInput] = useState('');
  const [groupBusy, setGroupBusy] = useState(false);

  // Password Generator modal
  const [genOpen, setGenOpen] = useState(false);
  const [genLen, setGenLen] = useState(20);
  const [genUpper, setGenUpper] = useState(true);
  const [genLower, setGenLower] = useState(true);
  const [genNums, setGenNums] = useState(true);
  const [genSyms, setGenSyms] = useState(true);
  const [genNoAmb, setGenNoAmb] = useState(true);
  const [genValue, setGenValue] = useState(() =>
    generateStrongPassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeAmbiguous: true,
    }),
  );

  // Import / Export modal
  const [ioOpen, setIoOpen] = useState(false);
  const [ioTab, setIoTab] = useState<'csv' | 'export' | 'restore'>('csv');
  const [csvText, setCsvText] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [restoreJson, setRestoreJson] = useState('');
  const [restorePass, setRestorePass] = useState('');
  const [ioBusy, setIoBusy] = useState(false);
  const csvFileRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);

  // Security Settings modal
  const [secOpen, setSecOpen] = useState(false);
  const [oldMasterInput, setOldMasterInput] = useState('');
  const [newMasterInput, setNewMasterInput] = useState('');
  const [newMasterConfirm, setNewMasterConfirm] = useState('');
  const [changingMaster, setChangingMaster] = useState(false);

  const lockVaultNow = useCallback((silent = false) => {
    dekRef.current = null;
    verifierRef.current = null;
    setIsUnlocked(false);
    setRecords([]);
    setCustomGroups([...DEFAULT_VAULT_GROUPS]);
    setRevealedIds({});
    setEditorOpen(false);
    setGroupModalOpen(false);
    setIoOpen(false);
    setSecOpen(false);
    if (!silent) {
      RootStore.Get(ToastPlugin).success('密码保险箱已锁定');
    }
  }, []);

  const fetchVaultStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await api.workbench.vault.getStatus.query();
      setVaultStatus(res);
      if (res.autoLockMinutes) {
        setAutoLockMinutes(res.autoLockMinutes as 1 | 5 | 15 | 60);
      }
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '读取保险箱状态失败');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    fetchVaultStatus();
    return () => {
      // Lock immediately on component unmount / route leave if desired?
      // Wipe keys on unmount so decrypted records never linger in memory
      dekRef.current = null;
      verifierRef.current = null;
      if (clipTimerRef.current) clearInterval(clipTimerRef.current);
    };
  }, [fetchVaultStatus]);

  // Idle auto-lock watchdog
  useEffect(() => {
    if (!isUnlocked) return;
    let idleTimeout: ReturnType<typeof setTimeout>;

    const resetTimer = () => {
      clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => {
        lockVaultNow(true);
        RootStore.Get(ToastPlugin).success(`已闲置 ${autoLockMinutes} 分钟，保险箱自动锁定`);
      }, autoLockMinutes * 60 * 1000);
    };

    resetTimer();
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      clearTimeout(idleTimeout);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isUnlocked, autoLockMinutes, lockVaultNow]);

  const copySecretWithAutoClear = (secret: string, label = '密码') => {
    if (!secret) return;
    copy(secret);
    if (clipTimerRef.current) clearInterval(clipTimerRef.current);
    setClipCountdown(30);
    RootStore.Get(ToastPlugin).success(`${label}已复制（30 秒后自动清空剪贴板）`);

    clipTimerRef.current = setInterval(() => {
      setClipCountdown((prev) => {
        if (prev <= 1) {
          if (clipTimerRef.current) clearInterval(clipTimerRef.current);
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText('').catch(() => {});
          } else {
            copy(' ');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const persistEncryptedGroups = async (nextGroups: string[], dek?: CryptoKey) => {
    const activeDek = dek || dekRef.current;
    if (!activeDek || !verifierRef.current) return;
    const enc = await encryptVaultGroups(activeDek, nextGroups);
    await api.workbench.vault.saveGroups.mutate({
      masterClientVerifier: verifierRef.current,
      iv: enc.iv,
      encryptedPayload: enc.encryptedPayload,
    });
    setCustomGroups(nextGroups);
  };

  const decryptServerItems = async (
    dek: CryptoKey,
    rawItems: any[],
    encryptedGroupsIv?: string | null,
    encryptedGroupsPayload?: string | null,
  ) => {
    const out: DecryptedVaultRecord[] = [];
    for (const item of rawItems) {
      try {
        const plain = await decryptVaultEntry(dek, item.iv, item.encryptedPayload);
        out.push({
          ...plain,
          id: item.id,
          updatedAt: item.updatedAt,
        });
      } catch (err) {
        console.warn('Skipping undecryptable vault item:', item.id, err);
      }
    }

    let baseGroups = [...DEFAULT_VAULT_GROUPS];
    if (encryptedGroupsIv && encryptedGroupsPayload) {
      try {
        baseGroups = await decryptVaultGroups(dek, encryptedGroupsIv, encryptedGroupsPayload);
      } catch (err) {
        console.warn('Failed to decrypt custom groups, falling back to defaults:', err);
      }
    }

    const mergedGroups = Array.from(new Set([...baseGroups]));
    for (const rec of out) {
      if (rec.group && !mergedGroups.includes(rec.group)) {
        mergedGroups.push(rec.group);
      }
    }

    setRecords(out);
    setCustomGroups(mergedGroups);
  };

  // Setup new vault
  const handleSetupVault = async () => {
    if (setupPw.length < 8) {
      RootStore.Get(ToastPlugin).error('主密码至少需要 8 位字符');
      return;
    }
    if (setupPw !== setupPwConfirm) {
      RootStore.Get(ToastPlugin).error('两次输入的主密码不一致');
      return;
    }
    setCreatingVault(true);
    try {
      const bundle = await createVaultBundle(setupPw);
      await api.workbench.vault.setup.mutate({
        ...bundle.serverPayload,
        autoLockMinutes: setupLockMins,
      });
      dekRef.current = bundle.dekKey;
      verifierRef.current = bundle.serverPayload.masterClientVerifier;
      setAutoLockMinutes(setupLockMins);
      setCustomGroups([...DEFAULT_VAULT_GROUPS]);
      setPendingRecoveryKey(bundle.recoveryKeyFormatted);
      setConfirmedSavedRecovery(false);
      setSetupPw('');
      setSetupPwConfirm('');
      await fetchVaultStatus();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '初始化保险箱失败');
    } finally {
      setCreatingVault(false);
    }
  };

  const handleDownloadRecoveryKey = () => {
    if (!pendingRecoveryKey) return;
    const text = [
      '=== 私人工作台 · 密码保险箱恢复密钥 ===',
      `生成时间：${new Date().toLocaleString('zh-CN')}`,
      '',
      `恢复密钥：${pendingRecoveryKey}`,
      '',
      '重要说明：本保险箱采用浏览器端零知识加密，服务端无法获知您的主密码。',
      '请将此文件存放在离线安全位置（如打印或加密U盘），切勿明文留在公开云盘。',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'workbench-vault-recovery-key.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Unlock with Master Password
  const handleUnlock = async () => {
    if (!unlockPw || !vaultStatus?.masterSalt || !vaultStatus.kdfParams || unlocking) return;
    setUnlocking(true);
    try {
      const { kekKey, clientVerifier } = await deriveKekAndVerifier(
        unlockPw,
        vaultStatus.masterSalt,
        vaultStatus.kdfParams,
      );
      const res = await api.workbench.vault.unlock.mutate({
        masterClientVerifier: clientVerifier,
      });
      const dek = await unwrapDekWithKek(kekKey, res.wrappedDekByMaster);
      dekRef.current = dek;
      verifierRef.current = clientVerifier;
      setAutoLockMinutes(res.autoLockMinutes as 1 | 5 | 15 | 60);
      await decryptServerItems(
        dek,
        res.items,
        res.encryptedGroupsIv,
        res.encryptedGroupsPayload,
      );
      setUnlockPw('');
      setIsUnlocked(true);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '主密码错误或解锁失败');
      await fetchVaultStatus();
    } finally {
      setUnlocking(false);
    }
  };

  // Reset Master Password via 24-char Recovery Key
  const handleRecoveryReset = async () => {
    if (!recoveryInput.trim() || !vaultStatus?.recoverySalt || !vaultStatus.kdfParams || unlocking) return;
    if (resetNewPw.length < 8) {
      RootStore.Get(ToastPlugin).error('新主密码长度至少需要 8 位');
      return;
    }
    if (resetNewPw !== resetNewPwConfirm) {
      RootStore.Get(ToastPlugin).error('两次输入的新主密码不一致');
      return;
    }
    setUnlocking(true);
    try {
      const normalizedRec = normalizeRecoveryKey(recoveryInput);
      const { kekKey: recKek, clientVerifier: recoveryClientVerifier } = await deriveKekAndVerifier(
        normalizedRec,
        vaultStatus.recoverySalt,
        vaultStatus.kdfParams,
      );

      const prep = await api.workbench.vault.prepareRecovery.mutate({
        recoveryClientVerifier,
      });

      const rewrapped = await rewrapDekWithNewMaster(
        recKek,
        prep.wrappedDekByRecovery,
        resetNewPw,
        vaultStatus.kdfParams,
      );

      const done = await api.workbench.vault.completeRecovery.mutate({
        recoveryClientVerifier,
        newMasterSalt: rewrapped.newMasterSalt,
        newWrappedDekByMaster: rewrapped.newWrappedDekByMaster,
        newMasterClientVerifier: rewrapped.newMasterClientVerifier,
      });

      dekRef.current = rewrapped.dekKey;
      verifierRef.current = rewrapped.newMasterClientVerifier;
      await decryptServerItems(
        rewrapped.dekKey,
        done.items,
        done.encryptedGroupsIv,
        done.encryptedGroupsPayload,
      );
      setRecoveryInput('');
      setResetNewPw('');
      setResetNewPwConfirm('');
      setUnlockMode('master');
      setIsUnlocked(true);
      await fetchVaultStatus();
      RootStore.Get(ToastPlugin).success('主密码已重设，保险箱已解锁');
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '恢复密钥验证失败');
      await fetchVaultStatus();
    } finally {
      setUnlocking(false);
    }
  };

  // Group Management (Add / Rename / Delete)
  const handleAddGroup = async (rawName: string): Promise<string | null> => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      RootStore.Get(ToastPlugin).error('分组名称不能为空');
      return null;
    }
    if (trimmed.length > 40) {
      RootStore.Get(ToastPlugin).error('分组名称不能超过 40 个字符');
      return null;
    }
    if (customGroups.includes(trimmed)) {
      RootStore.Get(ToastPlugin).error(`分组「${trimmed}」已存在`);
      return null;
    }
    setGroupBusy(true);
    try {
      const next = [...customGroups, trimmed];
      await persistEncryptedGroups(next);
      RootStore.Get(ToastPlugin).success(`已添加分组「${trimmed}」`);
      return trimmed;
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '添加分组失败');
      return null;
    } finally {
      setGroupBusy(false);
    }
  };

  const handleRenameGroup = async (oldName: string, rawNewName: string) => {
    const newName = rawNewName.trim();
    if (!newName) {
      RootStore.Get(ToastPlugin).error('分组名称不能为空');
      return;
    }
    if (newName.length > 40) {
      RootStore.Get(ToastPlugin).error('分组名称不能超过 40 个字符');
      return;
    }
    if (newName === oldName) {
      setEditingGroupName(null);
      return;
    }
    if (customGroups.includes(newName)) {
      RootStore.Get(ToastPlugin).error(`分组「${newName}」已存在`);
      return;
    }
    if (!dekRef.current || !verifierRef.current) {
      lockVaultNow();
      return;
    }

    setGroupBusy(true);
    try {
      const affected = records.filter((r) => r.group === oldName);
      if (affected.length > 0) {
        const updatedBatch = await Promise.all(
          affected.map(async (rec) => {
            const { id, updatedAt, ...payload } = rec;
            const enc = await encryptVaultEntry(dekRef.current!, {
              ...payload,
              group: newName,
            });
            return { id, iv: enc.iv, encryptedPayload: enc.encryptedPayload };
          }),
        );
        await api.workbench.vault.batchUpdateItems.mutate({
          masterClientVerifier: verifierRef.current,
          items: updatedBatch,
        });
        setRecords((prev) =>
          prev.map((r) => (r.group === oldName ? { ...r, group: newName } : r)),
        );
      }

      const nextGroups = customGroups.map((g) => (g === oldName ? newName : g));
      await persistEncryptedGroups(nextGroups);
      if (selectedGroup === oldName) setSelectedGroup(newName);
      if (formGroup === oldName) setFormGroup(newName);
      setEditingGroupName(null);
      setRenameGroupInput('');
      RootStore.Get(ToastPlugin).success(
        affected.length > 0
          ? `已重命名为「${newName}」，同步更新 ${affected.length} 条记录`
          : `已重命名为「${newName}」`,
      );
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '重命名分组失败');
    } finally {
      setGroupBusy(false);
    }
  };

  const handleDeleteGroup = (targetName: string) => {
    if (customGroups.length <= 1) {
      RootStore.Get(ToastPlugin).error('至少需要保留 1 个分组');
      return;
    }
    const fallbackGroup =
      targetName !== '默认' && customGroups.includes('默认')
        ? '默认'
        : customGroups.find((g) => g !== targetName) || '默认';
    const affectedCount = records.filter((r) => r.group === targetName).length;

    showTipsDialog({
      size: 'sm',
      title: '确认删除分组',
      content:
        affectedCount > 0
          ? `确定要删除分组「${targetName}」吗？该分组下的 ${affectedCount} 条记录会自动移至「${fallbackGroup}」，账号数据不会丢失。`
          : `确定要删除分组「${targetName}」吗？`,
      onConfirm: async () => {
        if (!dekRef.current || !verifierRef.current) return;
        setGroupBusy(true);
        try {
          const affected = records.filter((r) => r.group === targetName);
          if (affected.length > 0) {
            const updatedBatch = await Promise.all(
              affected.map(async (rec) => {
                const { id, updatedAt, ...payload } = rec;
                const enc = await encryptVaultEntry(dekRef.current!, {
                  ...payload,
                  group: fallbackGroup,
                });
                return { id, iv: enc.iv, encryptedPayload: enc.encryptedPayload };
              }),
            );
            await api.workbench.vault.batchUpdateItems.mutate({
              masterClientVerifier: verifierRef.current,
              items: updatedBatch,
            });
            setRecords((prev) =>
              prev.map((r) => (r.group === targetName ? { ...r, group: fallbackGroup } : r)),
            );
          }

          const nextGroups = customGroups.filter((g) => g !== targetName);
          await persistEncryptedGroups(nextGroups);
          if (selectedGroup === targetName) setSelectedGroup('all');
          if (formGroup === targetName) setFormGroup(fallbackGroup);
          RootStore.Get(DialogStandaloneStore).close();
          RootStore.Get(ToastPlugin).success(
            affectedCount > 0
              ? `已删除分组「${targetName}」，${affectedCount} 条记录已移至「${fallbackGroup}」`
              : `已删除分组「${targetName}」`,
          );
        } catch (err: any) {
          RootStore.Get(ToastPlugin).error(err?.message || '删除分组失败');
        } finally {
          setGroupBusy(false);
        }
      },
    });
  };

  // Create / Edit Entry
  const openCreateEntry = (type: 'login' | 'note' = 'login') => {
    setEditingId(null);
    setFormType(type);
    setFormTitle('');
    setFormGroup(selectedGroup !== 'all' ? selectedGroup : customGroups[0] || '默认');
    setShowInlineGroupAdd(false);
    setInlineGroupInput('');
    setFormTags('');
    setFormUrl('');
    setFormUsername('');
    setFormPassword('');
    setShowFormPw(false);
    setFormNotes('');
    setFormCustomFields([]);
    setEditorOpen(true);
  };

  const openEditEntry = (rec: DecryptedVaultRecord) => {
    setEditingId(rec.id);
    setFormType(rec.type);
    setFormTitle(rec.title);
    setFormGroup(rec.group || customGroups[0] || '默认');
    setShowInlineGroupAdd(false);
    setInlineGroupInput('');
    setFormTags(rec.tags.join(', '));
    setFormUrl(rec.url || '');
    setFormUsername(rec.username || '');
    setFormPassword(rec.password || '');
    setShowFormPw(false);
    setFormNotes(rec.notes || '');
    setFormCustomFields(rec.customFields || []);
    setEditorOpen(true);
  };

  const handleSaveEntry = async () => {
    if (!dekRef.current || !verifierRef.current) {
      lockVaultNow();
      return;
    }
    if (!formTitle.trim() || savingEntry) return;
    setSavingEntry(true);
    try {
      const payload: VaultEntryPayload = {
        type: formType,
        title: formTitle.trim(),
        group: formGroup.trim() || '默认',
        tags: formTags
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
        url: formType === 'login' ? formUrl.trim() : '',
        username: formType === 'login' ? formUsername.trim() : '',
        password: formType === 'login' ? formPassword : '',
        notes: formNotes,
        customFields: formCustomFields.filter((f) => f.label.trim() || f.value.trim()),
      };

      const encrypted = await encryptVaultEntry(dekRef.current, payload);
      const saved = await api.workbench.vault.upsertItem.mutate({
        masterClientVerifier: verifierRef.current,
        id: editingId ?? undefined,
        iv: encrypted.iv,
        encryptedPayload: encrypted.encryptedPayload,
      });

      setRecords((prev) => {
        const nextRec: DecryptedVaultRecord = {
          ...payload,
          id: saved.id,
          updatedAt: saved.updatedAt,
        };
        if (editingId) {
          return prev.map((r) => (r.id === editingId ? nextRec : r));
        }
        return [nextRec, ...prev];
      });
      setEditorOpen(false);
      RootStore.Get(ToastPlugin).success(editingId ? '记录已加密保存' : '新记录已加密存入保险箱');
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存失败');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleDeleteEntry = (rec: DecryptedVaultRecord) => {
    showTipsDialog({
      size: 'sm',
      title: '永久删除机密记录',
      content: `确定要从保险箱中永久删除「${rec.title}」吗？此操作不可恢复。`,
      onConfirm: async () => {
        if (!verifierRef.current) return;
        await api.workbench.vault.deleteItem.mutate({
          masterClientVerifier: verifierRef.current,
          id: rec.id,
        });
        setRecords((prev) => prev.filter((r) => r.id !== rec.id));
        RootStore.Get(DialogStandaloneStore).close();
        RootStore.Get(ToastPlugin).success('记录已永久删除');
      },
    });
  };

  // Password Generator refresh
  const refreshGeneratedPassword = (overrides?: Partial<{
    len: number;
    upper: boolean;
    lower: boolean;
    nums: boolean;
    syms: boolean;
    noAmb: boolean;
  }>) => {
    const pw = generateStrongPassword({
      length: overrides?.len ?? genLen,
      uppercase: overrides?.upper ?? genUpper,
      lowercase: overrides?.lower ?? genLower,
      numbers: overrides?.nums ?? genNums,
      symbols: overrides?.syms ?? genSyms,
      excludeAmbiguous: overrides?.noAmb ?? genNoAmb,
    });
    setGenValue(pw);
    return pw;
  };

  // Import CSV
  const handleImportCsv = async () => {
    if (!dekRef.current || !verifierRef.current || !csvText.trim() || ioBusy) return;
    setIoBusy(true);
    try {
      const parsed = parsePasswordCsv(csvText);
      if (parsed.length === 0) {
        throw new Error('未能从 CSV 中解析出有效账号记录（支持 Chrome / Bitwarden 导出格式）');
      }
      const encryptedBatch = await Promise.all(
        parsed.map((entry) => encryptVaultEntry(dekRef.current!, entry)),
      );
      await api.workbench.vault.batchImportItems.mutate({
        masterClientVerifier: verifierRef.current,
        items: encryptedBatch,
      });

      const importedGroups = Array.from(
        new Set([...customGroups, ...parsed.map((e) => e.group).filter(Boolean)]),
      );
      if (importedGroups.length > customGroups.length) {
        await persistEncryptedGroups(importedGroups);
      }

      // Reload fresh items from server
      const restoredGroups = Array.from(
        new Set([...customGroups, ...entries.map((e) => e.group).filter(Boolean)]),
      );
      if (restoredGroups.length > customGroups.length) {
        await persistEncryptedGroups(restoredGroups);
      }

      const refreshed = await api.workbench.vault.unlock.mutate({
        masterClientVerifier: verifierRef.current,
      });
      await decryptServerItems(
        dekRef.current,
        refreshed.items,
        refreshed.encryptedGroupsIv,
        refreshed.encryptedGroupsPayload,
      );
      setCsvText('');
      setIoOpen(false);
      RootStore.Get(ToastPlugin).success(`成功加密导入 ${parsed.length} 条记录`);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || 'CSV 导入失败');
    } finally {
      setIoBusy(false);
    }
  };

  // Export Encrypted Backup
  const handleExportBackup = async () => {
    if (backupPass.length < 8) {
      RootStore.Get(ToastPlugin).error('请设置至少 8 位的备份文件加密密码');
      return;
    }
    setIoBusy(true);
    try {
      const cleanEntries: VaultEntryPayload[] = records.map(({ id, updatedAt, ...rest }) => rest);
      const jsonStr = await exportEncryptedBackup(cleanEntries, backupPass);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vault-encrypted-backup-${new Date().toISOString().slice(0, 10)}.workbench-vault.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupPass('');
      RootStore.Get(ToastPlugin).success('加密备份已下载');
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '导出失败');
    } finally {
      setIoBusy(false);
    }
  };

  // Restore Encrypted Backup
  const handleRestoreBackup = async () => {
    if (!dekRef.current || !verifierRef.current || !restoreJson.trim() || !restorePass || ioBusy) return;
    setIoBusy(true);
    try {
      const entries = await importEncryptedBackup(restoreJson, restorePass);
      const encryptedBatch = await Promise.all(
        entries.map((entry) => encryptVaultEntry(dekRef.current!, entry)),
      );
      await api.workbench.vault.batchImportItems.mutate({
        masterClientVerifier: verifierRef.current,
        items: encryptedBatch,
      });
      const restoredGroups = Array.from(
        new Set([...customGroups, ...entries.map((e) => e.group).filter(Boolean)]),
      );
      if (restoredGroups.length > customGroups.length) {
        await persistEncryptedGroups(restoredGroups);
      }

      const refreshed = await api.workbench.vault.unlock.mutate({
        masterClientVerifier: verifierRef.current,
      });
      await decryptServerItems(
        dekRef.current,
        refreshed.items,
        refreshed.encryptedGroupsIv,
        refreshed.encryptedGroupsPayload,
      );
      setRestoreJson('');
      setRestorePass('');
      setIoOpen(false);
      RootStore.Get(ToastPlugin).success(`成功恢复 ${entries.length} 条加密记录`);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '解密备份失败（请检查备份密码）');
    } finally {
      setIoBusy(false);
    }
  };

  // Update Auto-lock & Change Master Password
  const handleChangeAutoLock = async (mins: 1 | 5 | 15 | 60) => {
    if (!verifierRef.current) return;
    try {
      await api.workbench.vault.updateAutoLock.mutate({
        masterClientVerifier: verifierRef.current,
        autoLockMinutes: mins,
      });
      setAutoLockMinutes(mins);
      RootStore.Get(ToastPlugin).success(`自动锁定时长已设为 ${mins} 分钟`);
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '更新设置失败');
    }
  };

  const handleChangeMasterPassword = async () => {
    if (!vaultStatus?.masterSalt || !vaultStatus.kdfParams || changingMaster) return;
    if (newMasterInput.length < 8) {
      RootStore.Get(ToastPlugin).error('新主密码至少需要 8 位');
      return;
    }
    if (newMasterInput !== newMasterConfirm) {
      RootStore.Get(ToastPlugin).error('两次输入的新主密码不一致');
      return;
    }
    setChangingMaster(true);
    try {
      const { kekKey: oldKek, clientVerifier: oldVerifier } = await deriveKekAndVerifier(
        oldMasterInput,
        vaultStatus.masterSalt,
        vaultStatus.kdfParams,
      );
      const unlockRes = await api.workbench.vault.unlock.mutate({
        masterClientVerifier: oldVerifier,
      });
      const rewrapped = await rewrapDekWithNewMaster(
        oldKek,
        unlockRes.wrappedDekByMaster,
        newMasterInput,
        vaultStatus.kdfParams,
      );
      await api.workbench.vault.changeMasterPassword.mutate({
        oldMasterClientVerifier: oldVerifier,
        newMasterSalt: rewrapped.newMasterSalt,
        newWrappedDekByMaster: rewrapped.newWrappedDekByMaster,
        newMasterClientVerifier: rewrapped.newMasterClientVerifier,
      });
      dekRef.current = rewrapped.dekKey;
      verifierRef.current = rewrapped.newMasterClientVerifier;
      setOldMasterInput('');
      setNewMasterInput('');
      setNewMasterConfirm('');
      setSecOpen(false);
      await fetchVaultStatus();
      RootStore.Get(ToastPlugin).success('主密码已更新');
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '修改主密码失败（请确认原主密码正确）');
    } finally {
      setChangingMaster(false);
    }
  };

  const allGroups = useMemo(() => {
    const set = new Set<string>(customGroups);
    records.forEach((r) => {
      if (r.group) set.add(r.group);
    });
    return Array.from(set);
  }, [customGroups, records]);

  const groupCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of records) {
      const g = r.group || '默认';
      map[g] = (map[g] || 0) + 1;
    }
    return map;
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (selectedGroup !== 'all' && r.group !== selectedGroup) return false;
      if (selectedType !== 'all' && r.type !== selectedType) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q) ||
        r.username.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q) ||
        r.tags.some((t) => t.toLowerCase().includes(q)) ||
        r.customFields.some((f) => f.label.toLowerCase().includes(q))
      );
    });
  }, [records, selectedGroup, selectedType, searchQuery]);

  if (loadingStatus) {
    return (
      <div className="py-20 flex justify-center">
        <Spinner size="lg" />
      </div>
    );
  }

  // One-time Recovery Key Display Modal Step right after setup
  if (pendingRecoveryKey) {
    return (
      <div className="w-full max-w-lg mx-auto px-4 py-10">
        <div className="rounded-2xl border-2 border-warning/60 bg-background p-6 shadow-xl flex flex-col gap-4">
          <div className="flex items-center gap-2.5 text-warning">
            <Icon icon="solar:shield-warning-bold" width={28} height={28} />
            <h1 className="text-lg font-bold text-foreground">请立即保存你的一次性恢复密钥</h1>
          </div>

          <p className="text-xs text-default-600 leading-relaxed">
            密码保险箱采用<strong>端到端零知识加密</strong>，服务器不保存主密码也无法解密数据。一旦忘记主密码，<strong>只有这串 24 位恢复密钥</strong>能帮你找回所有数据（此密钥仅展示这一次）：
          </p>

          <div className="rounded-xl bg-default-100 border border-default-300 p-4 text-center font-mono font-bold text-base tracking-wider select-all">
            {pendingRecoveryKey}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="flat"
              onPress={() => {
                copy(pendingRecoveryKey);
                RootStore.Get(ToastPlugin).success('恢复密钥已复制，请粘贴至离线安全处');
              }}
              className="flex-1"
            >
              复制恢复密钥
            </Button>
            <Button
              size="sm"
              color="warning"
              variant="flat"
              onPress={handleDownloadRecoveryKey}
              className="flex-1"
            >
              下载离线密钥文件 (.txt)
            </Button>
          </div>

          <Checkbox
            size="sm"
            isSelected={confirmedSavedRecovery}
            onValueChange={setConfirmedSavedRecovery}
          >
            <span className="text-xs">我已将 24 位恢复密钥抄写或离线妥善保管</span>
          </Checkbox>

          <Button
            color="primary"
            isDisabled={!confirmedSavedRecovery}
            onPress={() => {
              setPendingRecoveryKey(null);
              setIsUnlocked(true);
            }}
          >
            进入密码保险箱
          </Button>
        </div>
      </div>
    );
  }

  // First-time Vault Setup View
  if (!vaultStatus?.initialized) {
    const pwStrength = evaluatePasswordStrength(setupPw);
    return (
      <div className="w-full max-w-md mx-auto px-4 py-10">
        <div className="rounded-2xl border border-default-200/80 bg-background/95 p-6 shadow-lg flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-warning/15 text-warning">
              <Icon icon="solar:shield-keyhole-linear" width={26} height={26} />
            </div>
            <div>
              <h1 className="text-lg font-bold">初始化密码保险箱</h1>
              <p className="text-xs text-default-400">浏览器本地 Argon2id + AES-256-GCM 加密</p>
            </div>
          </div>

          <Input
            type="password"
            label="设置独立主密码（至少 8 位，建议与登录密码不同）"
            value={setupPw}
            onValueChange={setSetupPw}
          />
          {setupPw && (
            <div className="flex items-center justify-between text-xs -mt-2 px-1">
              <span className="text-default-400">主密码强度</span>
              <Chip size="sm" color={pwStrength.color} variant="flat" className="h-5 text-[11px]">
                {pwStrength.label}
              </Chip>
            </div>
          )}

          <Input
            type="password"
            label="确认独立主密码"
            value={setupPwConfirm}
            onValueChange={setSetupPwConfirm}
          />

          <Select
            label="闲置自动锁定时长"
            selectedKeys={[String(setupLockMins)]}
            onSelectionChange={(keys) => {
              const v = Number(Array.from(keys)[0]);
              if (v === 1 || v === 5 || v === 15 || v === 60) setSetupLockMins(v);
            }}
          >
            <SelectItem key="1">1 分钟</SelectItem>
            <SelectItem key="5">5 分钟（默认）</SelectItem>
            <SelectItem key="15">15 分钟</SelectItem>
            <SelectItem key="60">60 分钟</SelectItem>
          </Select>

          <Button
            color="primary"
            isLoading={creatingVault}
            isDisabled={setupPw.length < 8 || setupPw !== setupPwConfirm}
            onPress={handleSetupVault}
          >
            创建加密保险箱并生成恢复密钥
          </Button>
        </div>
      </div>
    );
  }

  // Locked Screen View
  if (!isUnlocked) {
    return (
      <div className="w-full max-w-md mx-auto px-4 py-12">
        <div className="rounded-2xl border border-default-200/80 bg-background/95 p-6 shadow-lg flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-warning/15 text-warning">
              <Icon icon="solar:lock-password-linear" width={26} height={26} />
            </div>
            <div>
              <h1 className="text-lg font-bold">密码保险箱已锁定</h1>
              <p className="text-xs text-default-400">请输入独立主密码在本地解密数据</p>
            </div>
          </div>

          {vaultStatus.lockedUntil && (
            <div className="rounded-xl bg-danger/10 border border-danger/30 p-3 text-xs text-danger">
              因连续输错密码次数过多，当前已暂停解锁至{' '}
              {new Date(vaultStatus.lockedUntil).toLocaleTimeString('zh-CN')}
            </div>
          )}

          {unlockMode === 'master' ? (
            <>
              <Input
                type="password"
                label="独立主密码"
                placeholder="输入主密码解锁..."
                value={unlockPw}
                onValueChange={setUnlockPw}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleUnlock();
                  }
                }}
              />

              <Button
                color="primary"
                isLoading={unlocking}
                isDisabled={!unlockPw}
                onPress={handleUnlock}
              >
                解锁保险箱
              </Button>

              <button
                type="button"
                onClick={() => setUnlockMode('recovery')}
                className="text-xs text-default-400 hover:text-primary text-center cursor-pointer pt-1"
              >
                忘记主密码？使用 24 位恢复密钥重设
              </button>
            </>
          ) : (
            <>
              <Input
                label="24 位恢复密钥"
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                value={recoveryInput}
                onValueChange={setRecoveryInput}
                classNames={{ input: 'font-mono uppercase' }}
              />
              <Input
                type="password"
                label="设置新主密码（至少 8 位）"
                value={resetNewPw}
                onValueChange={setResetNewPw}
              />
              <Input
                type="password"
                label="确认新主密码"
                value={resetNewPwConfirm}
                onValueChange={setResetNewPwConfirm}
              />

              <Button
                color="warning"
                isLoading={unlocking}
                isDisabled={!recoveryInput.trim() || resetNewPw.length < 8}
                onPress={handleRecoveryReset}
              >
                验证恢复密钥并重设主密码
              </Button>

              <button
                type="button"
                onClick={() => setUnlockMode('master')}
                className="text-xs text-default-400 hover:text-primary text-center cursor-pointer pt-1"
              >
                返回主密码解锁
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // Unlocked Vault Main View
  const formPwStrength = evaluatePasswordStrength(formPassword);
  const genStrength = evaluatePasswordStrength(genValue);

  return (
    <div className="w-full max-w-6xl mx-auto px-3 md:px-6 pb-20 md:pb-10 pt-1 flex flex-col gap-4 z-[1]">
      {/* Top Bar */}
      <div className="rounded-2xl border border-default-200/80 bg-background/90 backdrop-blur-md p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-success/15 text-success">
            <Icon icon="solar:shield-check-bold" width={22} height={22} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base md:text-lg font-bold">端到端加密保险箱</h1>
              <Chip size="sm" color="success" variant="flat" className="h-5 text-[11px]">
                已解锁 · {autoLockMinutes} 分钟无操作自动锁定
              </Chip>
              {clipCountdown > 0 && (
                <Chip size="sm" color="warning" variant="flat" className="h-5 text-[11px]">
                  剪贴板 {clipCountdown}s 后清空
                </Chip>
              )}
            </div>
            <p className="text-xs text-default-400">
              共 {records.length} 条机密记录 · 数据仅在浏览器内存中解密，不参与 AI 索引
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" color="primary" onPress={() => openCreateEntry('login')}>
            + 添加账号
          </Button>
          <Button size="sm" color="secondary" variant="flat" onPress={() => openCreateEntry('note')}>
            + 安全笔记
          </Button>
          <Button
            size="sm"
            variant="flat"
            onPress={() => {
              refreshGeneratedPassword();
              setGenOpen(true);
            }}
          >
            密码生成器
          </Button>
          <Button size="sm" variant="flat" onPress={() => setGroupModalOpen(true)}>
            管理分组 ({allGroups.length})
          </Button>
          <Button size="sm" variant="flat" onPress={() => setIoOpen(true)}>
            导入 / 导出
          </Button>
          <Button size="sm" variant="flat" onPress={() => setSecOpen(true)}>
            安全设置
          </Button>
          <Button
            size="sm"
            color="danger"
            variant="flat"
            onPress={() => lockVaultNow(false)}
            startContent={<Icon icon="solar:lock-keyhole-minimalistic-bold" width={15} height={15} />}
          >
            立即锁定
          </Button>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Input
          size="sm"
          value={searchQuery}
          onValueChange={setSearchQuery}
          placeholder="在已解密记录中搜索名称、网址、账号、标签或备注..."
          startContent={<Icon icon="lets-icons:search" width={17} height={17} className="text-default-400" />}
          isClearable
          onClear={() => setSearchQuery('')}
          className="w-full md:max-w-sm"
        />

        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            size="sm"
            variant="light"
            color="primary"
            selectedKey={selectedType}
            onSelectionChange={(k) => setSelectedType(k as any)}
          >
            <Tab key="all" title="全部类型" />
            <Tab key="login" title="网站账号" />
            <Tab key="note" title="安全笔记" />
          </Tabs>
        </div>
      </div>

      {/* Group Filter Pills & Manage Trigger */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedGroup('all')}
          className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
            selectedGroup === 'all'
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-background/80 border-default-200 text-default-600 hover:bg-default-100'
          }`}
        >
          全部 ({records.length})
        </button>
        {allGroups.map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setSelectedGroup(g)}
            className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              selectedGroup === g
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-background/80 border-default-200 text-default-600 hover:bg-default-100'
            }`}
          >
            {g}
            {(groupCounts[g] || 0) > 0 ? ` (${groupCounts[g]})` : ''}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setGroupModalOpen(true)}
          className="px-3 py-1 rounded-full text-xs font-medium border border-dashed border-primary/50 text-primary hover:bg-primary/10 transition-colors cursor-pointer"
        >
          + 添加 / 编辑分组
        </button>
      </div>

      {/* Records Grid */}
      {filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-default-200 bg-background/60 py-14 text-center flex flex-col items-center gap-3">
          <Icon icon="solar:shield-keyhole-linear" width={40} height={40} className="text-default-300" />
          <p className="text-sm text-default-400">
            {records.length === 0
              ? '保险箱还没有记录，可点击右上角添加账号、安全笔记或从 Chrome / Bitwarden CSV 导入'
              : '没有匹配的搜索结果'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredRecords.map((rec) => {
            const isRevealed = !!revealedIds[String(rec.id)];
            return (
              <div
                key={rec.id}
                className="rounded-2xl border border-default-200/70 bg-background/90 p-4 shadow-sm flex flex-col gap-3 hover:border-primary/40 transition-all"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {rec.type === 'note' ? (
                      <div className="w-9 h-9 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                        <Icon icon="solar:document-text-linear" width={20} height={20} />
                      </div>
                    ) : (
                      <SiteFavicon title={rec.title} url={rec.url} size={32} />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-bold truncate">{rec.title}</h3>
                        <Chip size="sm" variant="flat" className="h-5 text-[11px]">
                          {rec.group || '默认'}
                        </Chip>
                      </div>
                      {rec.url ? (
                        <a
                          href={/^https?:\/\//i.test(rec.url) ? rec.url : `https://${rec.url}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-primary hover:underline truncate block"
                        >
                          {rec.url}
                        </a>
                      ) : (
                        <span className="text-xs text-default-400">
                          {rec.type === 'note' ? '机密安全笔记' : '无网址'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <Tooltip content="编辑">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        className="min-w-7 w-7 h-7"
                        onPress={() => openEditEntry(rec)}
                      >
                        <Icon icon="hugeicons:edit-02" width={15} height={15} />
                      </Button>
                    </Tooltip>
                    <Tooltip content="永久删除">
                      <Button
                        isIconOnly
                        size="sm"
                        variant="light"
                        color="danger"
                        className="min-w-7 w-7 h-7"
                        onPress={() => handleDeleteEntry(rec)}
                      >
                        <Icon icon="hugeicons:delete-02" width={15} height={15} />
                      </Button>
                    </Tooltip>
                  </div>
                </div>

                {rec.type === 'login' && (
                  <div className="flex flex-col gap-1.5 rounded-xl bg-default-50/70 p-2.5 text-xs">
                    {rec.username && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-default-400 shrink-0">账号</span>
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-mono truncate">{rec.username}</span>
                          <Button
                            size="sm"
                            variant="light"
                            className="h-6 px-2 text-[11px] min-w-0"
                            onPress={() => {
                              copy(rec.username);
                              RootStore.Get(ToastPlugin).success('已复制账号');
                            }}
                          >
                            复制
                          </Button>
                        </div>
                      </div>
                    )}

                    {rec.password && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-default-400 shrink-0">密码</span>
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-mono truncate">
                            {isRevealed ? rec.password : '••••••••••••'}
                          </span>
                          <Button
                            isIconOnly
                            size="sm"
                            variant="light"
                            className="h-6 w-6 min-w-6"
                            onPress={() =>
                              setRevealedIds((p) => ({ ...p, [rec.id]: !isRevealed }))
                            }
                          >
                            <Icon icon="hugeicons:view" width={14} height={14} />
                          </Button>
                          <Button
                            size="sm"
                            color="primary"
                            variant="flat"
                            className="h-6 px-2 text-[11px] min-w-0"
                            onPress={() => copySecretWithAutoClear(rec.password, '密码')}
                          >
                            复制
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {rec.notes && (
                  <div className="rounded-xl bg-default-50/70 p-2.5 text-xs flex flex-col gap-1">
                    <div className="flex items-center justify-between text-default-400">
                      <span>{rec.type === 'note' ? '安全笔记内容' : '备注'}</span>
                      <div className="flex items-center gap-1">
                        {rec.type === 'note' && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((p) => ({ ...p, [`note-${rec.id}`]: !p[`note-${rec.id}`] }))
                            }
                            className="hover:text-foreground cursor-pointer"
                          >
                            {revealedIds[`note-${rec.id}`] ? '隐藏' : '显示'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => copySecretWithAutoClear(rec.notes, '内容')}
                          className="text-primary hover:underline cursor-pointer ml-1"
                        >
                          复制
                        </button>
                      </div>
                    </div>
                    <div className="whitespace-pre-wrap break-words font-mono text-default-700 max-h-28 overflow-y-auto">
                      {rec.type === 'note' && !revealedIds[`note-${rec.id}`]
                        ? '••••••••••••••••••••••••'
                        : rec.notes}
                    </div>
                  </div>
                )}

                {rec.customFields.length > 0 && (
                  <div className="flex flex-col gap-1 text-xs border-t border-default-100 pt-2">
                    {rec.customFields.map((cf) => {
                      const cfKey = `${rec.id}-${cf.id}`;
                      const showCf = !cf.hidden || !!revealedIds[cfKey];
                      return (
                        <div key={cf.id} className="flex items-center justify-between gap-2">
                          <span className="text-default-400 truncate">{cf.label}</span>
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="font-mono truncate">
                              {showCf ? cf.value : '••••••••'}
                            </span>
                            {cf.hidden && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedIds((p) => ({ ...p, [cfKey]: !p[cfKey] }))
                                }
                                className="text-default-400 hover:text-foreground cursor-pointer px-1"
                              >
                                {showCf ? '隐' : '显'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => copySecretWithAutoClear(cf.value, cf.label)}
                              className="text-primary hover:underline cursor-pointer"
                            >
                              复制
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {rec.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {rec.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-md bg-default-100 text-default-500 text-[11px]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Record Modal */}
      <Modal isOpen={editorOpen} onOpenChange={setEditorOpen} size="xl" scrollBehavior="inside">
        <ModalContent>
          <ModalHeader className="text-base font-bold">
            {editingId ? '编辑加密记录' : '新增加密记录'}
          </ModalHeader>
          <ModalBody className="flex flex-col gap-3">
            <Tabs
              size="sm"
              color="primary"
              selectedKey={formType}
              onSelectionChange={(k) => setFormType(k as 'login' | 'note')}
            >
              <Tab key="login" title="网站 / 应用账号" />
              <Tab key="note" title="安全笔记（银行卡 / API Key / 助记词）" />
            </Tabs>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
              <Input
                label="名称 *"
                placeholder={formType === 'login' ? '例如：GitHub / 招商银行' : '例如：OpenAI 生产环境 Key'}
                value={formTitle}
                onValueChange={setFormTitle}
              />
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <Select
                    label="分组"
                    selectedKeys={allGroups.includes(formGroup) ? [formGroup] : []}
                    onSelectionChange={(keys) => {
                      const v = Array.from(keys)[0];
                      if (v) setFormGroup(String(v));
                    }}
                    className="flex-1"
                  >
                    {allGroups.map((g) => (
                      <SelectItem key={g}>{g}</SelectItem>
                    ))}
                  </Select>
                  <Tooltip content="快捷新建分组">
                    <Button
                      isIconOnly
                      variant="flat"
                      className="h-14 w-10 shrink-0"
                      onPress={() => setShowInlineGroupAdd((prev) => !prev)}
                    >
                      +
                    </Button>
                  </Tooltip>
                </div>
                {showInlineGroupAdd && (
                  <div className="flex items-center gap-1.5">
                    <Input
                      size="sm"
                      placeholder="新分组名称..."
                      value={inlineGroupInput}
                      onValueChange={setInlineGroupInput}
                      onKeyDown={async (e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          const created = await handleAddGroup(inlineGroupInput);
                          if (created) {
                            setFormGroup(created);
                            setInlineGroupInput('');
                            setShowInlineGroupAdd(false);
                          }
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      color="primary"
                      isLoading={groupBusy}
                      onPress={async () => {
                        const created = await handleAddGroup(inlineGroupInput);
                        if (created) {
                          setFormGroup(created);
                          setInlineGroupInput('');
                          setShowInlineGroupAdd(false);
                        }
                      }}
                    >
                      确定
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {formType === 'login' && (
              <>
                <Input
                  label="网址 URL"
                  placeholder="https://..."
                  value={formUrl}
                  onValueChange={setFormUrl}
                />
                <Input
                  label="用户名 / 邮箱 / 手机号"
                  value={formUsername}
                  onValueChange={setFormUsername}
                />
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-end gap-2">
                    <Input
                      type={showFormPw ? 'text' : 'password'}
                      label="密码"
                      value={formPassword}
                      onValueChange={setFormPassword}
                      classNames={{ input: 'font-mono' }}
                      className="flex-1"
                      endContent={
                        <button
                          type="button"
                          onClick={() => setShowFormPw(!showFormPw)}
                          className="text-xs text-default-400 hover:text-foreground cursor-pointer"
                        >
                          {showFormPw ? '隐藏' : '显示'}
                        </button>
                      }
                    />
                    <Button
                      variant="flat"
                      color="secondary"
                      onPress={() => {
                        const pw = refreshGeneratedPassword();
                        setFormPassword(pw);
                        setShowFormPw(true);
                      }}
                    >
                      随机生成
                    </Button>
                  </div>
                  {formPassword && (
                    <div className="flex items-center justify-between text-xs px-1">
                      <span className="text-default-400">当前密码强度</span>
                      <Chip size="sm" color={formPwStrength.color} variant="flat" className="h-5 text-[11px]">
                        {formPwStrength.label}
                      </Chip>
                    </div>
                  )}
                </div>
              </>
            )}

            <Textarea
              label={formType === 'note' ? '机密笔记正文' : '备注（可选）'}
              minRows={formType === 'note' ? 5 : 2}
              value={formNotes}
              onValueChange={setFormNotes}
              placeholder="支持多行文本，将在浏览器本地加密存储..."
            />

            <Input
              label="标签（多个标签用逗号分隔）"
              placeholder="例如：重要, 2FA, 公司"
              value={formTags}
              onValueChange={setFormTags}
            />

            {/* Custom Fields */}
            <div className="flex flex-col gap-2 border-t border-default-200 pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-default-600">自定义字段（安全问题、PIN 码、API Key 等）</span>
                <Button
                  size="sm"
                  variant="flat"
                  onPress={() =>
                    setFormCustomFields((prev) => [
                      ...prev,
                      { id: `cf-${Date.now()}`, label: '', value: '', hidden: true },
                    ])
                  }
                >
                  + 添加字段
                </Button>
              </div>
              {formCustomFields.map((cf, idx) => (
                <div key={cf.id} className="flex items-center gap-2">
                  <Input
                    size="sm"
                    placeholder="字段名"
                    value={cf.label}
                    onValueChange={(v) =>
                      setFormCustomFields((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: v } : item)),
                      )
                    }
                    className="w-1/3"
                  />
                  <Input
                    size="sm"
                    type={cf.hidden ? 'password' : 'text'}
                    placeholder="字段值"
                    value={cf.value}
                    onValueChange={(v) =>
                      setFormCustomFields((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, value: v } : item)),
                      )
                    }
                    className="flex-1"
                  />
                  <Checkbox
                    size="sm"
                    isSelected={cf.hidden}
                    onValueChange={(v) =>
                      setFormCustomFields((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, hidden: v } : item)),
                      )
                    }
                  >
                    <span className="text-xs">密文</span>
                  </Checkbox>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="light"
                    color="danger"
                    onPress={() =>
                      setFormCustomFields((prev) => prev.filter((_, i) => i !== idx))
                    }
                  >
                    <Icon icon="hugeicons:delete-02" width={14} height={14} />
                  </Button>
                </div>
              ))}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setEditorOpen(false)}>
              取消
            </Button>
            <Button
              color="primary"
              isLoading={savingEntry}
              isDisabled={!formTitle.trim()}
              onPress={handleSaveEntry}
            >
              加密保存
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Standalone Strong Password Generator Modal */}
      <Modal isOpen={genOpen} onOpenChange={setGenOpen} size="md">
        <ModalContent>
          <ModalHeader className="text-base font-bold">随机强密码生成器</ModalHeader>
          <ModalBody className="flex flex-col gap-3.5">
            <div className="rounded-xl border border-default-200 bg-default-50 p-3 flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-sm break-all">{genValue}</span>
              <Chip size="sm" color={genStrength.color} variant="flat" className="shrink-0">
                {genStrength.label}
              </Chip>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs text-default-600 shrink-0 w-20">长度：{genLen} 位</span>
              <input
                type="range"
                min={8}
                max={64}
                value={genLen}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setGenLen(n);
                  refreshGeneratedPassword({ len: n });
                }}
                className="flex-1"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <Checkbox
                size="sm"
                isSelected={genUpper}
                onValueChange={(v) => {
                  setGenUpper(v);
                  refreshGeneratedPassword({ upper: v });
                }}
              >
                大写字母 (A-Z)
              </Checkbox>
              <Checkbox
                size="sm"
                isSelected={genLower}
                onValueChange={(v) => {
                  setGenLower(v);
                  refreshGeneratedPassword({ lower: v });
                }}
              >
                小写字母 (a-z)
              </Checkbox>
              <Checkbox
                size="sm"
                isSelected={genNums}
                onValueChange={(v) => {
                  setGenNums(v);
                  refreshGeneratedPassword({ nums: v });
                }}
              >
                数字 (0-9)
              </Checkbox>
              <Checkbox
                size="sm"
                isSelected={genSyms}
                onValueChange={(v) => {
                  setGenSyms(v);
                  refreshGeneratedPassword({ syms: v });
                }}
              >
                特殊符号 (!@#$...)
              </Checkbox>
              <Checkbox
                size="sm"
                isSelected={genNoAmb}
                onValueChange={(v) => {
                  setGenNoAmb(v);
                  refreshGeneratedPassword({ noAmb: v });
                }}
                className="col-span-2"
              >
                排除易混淆字符 (0, O, 1, l, I)
              </Checkbox>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="flat" onPress={() => refreshGeneratedPassword()}>
              换一个
            </Button>
            <Button
              color="primary"
              onPress={() => {
                copySecretWithAutoClear(genValue, '随机强密码');
                setGenOpen(false);
              }}
            >
              复制密码
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Import / Export Modal */}
      <Modal isOpen={ioOpen} onOpenChange={setIoOpen} size="lg">
        <ModalContent>
          <ModalHeader className="text-base font-bold">导入与加密备份导出</ModalHeader>
          <ModalBody className="flex flex-col gap-3.5">
            <Tabs
              size="sm"
              color="primary"
              selectedKey={ioTab}
              onSelectionChange={(k) => setIoTab(k as any)}
            >
              <Tab key="csv" title="导入 Chrome / Bitwarden CSV" />
              <Tab key="export" title="导出加密备份" />
              <Tab key="restore" title="恢复加密备份" />
            </Tabs>

            {ioTab === 'csv' && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-default-500">
                  CSV 文件仅在当前浏览器内存中解析并逐条用 AES-256-GCM 加密后上传，明文不会发往服务器。导入完成后请及时彻底删除本机明文 CSV 文件。
                </p>
                <div>
                  <input
                    ref={csvFileRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => typeof r.result === 'string' && setCsvText(r.result);
                      r.readAsText(f);
                    }}
                  />
                  <Button size="sm" variant="flat" onPress={() => csvFileRef.current?.click()}>
                    选择 .csv 文件
                  </Button>
                </div>
                <Textarea
                  minRows={4}
                  maxRows={8}
                  value={csvText}
                  onValueChange={setCsvText}
                  placeholder="选择 CSV 文件或粘贴内容..."
                  classNames={{ input: 'font-mono text-xs' }}
                />
                <Button
                  color="primary"
                  isLoading={ioBusy}
                  isDisabled={!csvText.trim()}
                  onPress={handleImportCsv}
                >
                  本地加密并导入
                </Button>
              </div>
            )}

            {ioTab === 'export' && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-default-500">
                  将当前全部 {records.length} 条记录使用 Argon2id + AES-256-GCM 打包为加密备份文件（绝不导出明文）。
                </p>
                <Input
                  type="password"
                  label="设置备份文件加密密码（至少 8 位）"
                  value={backupPass}
                  onValueChange={setBackupPass}
                />
                <Button
                  color="primary"
                  isLoading={ioBusy}
                  isDisabled={backupPass.length < 8 || records.length === 0}
                  onPress={handleExportBackup}
                >
                  下载加密备份 (.workbench-vault.json)
                </Button>
              </div>
            )}

            {ioTab === 'restore' && (
              <div className="flex flex-col gap-3">
                <div>
                  <input
                    ref={backupFileRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const r = new FileReader();
                      r.onload = () => typeof r.result === 'string' && setRestoreJson(r.result);
                      r.readAsText(f);
                    }}
                  />
                  <Button size="sm" variant="flat" onPress={() => backupFileRef.current?.click()}>
                    选择加密备份文件 (.json)
                  </Button>
                </div>
                <Input
                  type="password"
                  label="输入该备份文件的加密密码"
                  value={restorePass}
                  onValueChange={setRestorePass}
                />
                <Button
                  color="secondary"
                  isLoading={ioBusy}
                  isDisabled={!restoreJson.trim() || !restorePass}
                  onPress={handleRestoreBackup}
                >
                  解密并恢复到保险箱
                </Button>
              </div>
            )}
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setIoOpen(false)}>
              关闭
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Security Settings Modal */}
      <Modal isOpen={secOpen} onOpenChange={setSecOpen} size="md">
        <ModalContent>
          <ModalHeader className="text-base font-bold">保险箱安全设置</ModalHeader>
          <ModalBody className="flex flex-col gap-4">
            <Select
              label="闲置自动锁定时长"
              selectedKeys={[String(autoLockMinutes)]}
              onSelectionChange={(keys) => {
                const v = Number(Array.from(keys)[0]);
                if (v === 1 || v === 5 || v === 15 || v === 60) {
                  handleChangeAutoLock(v);
                }
              }}
            >
              <SelectItem key="1">1 分钟</SelectItem>
              <SelectItem key="5">5 分钟（默认）</SelectItem>
              <SelectItem key="15">15 分钟</SelectItem>
              <SelectItem key="60">60 分钟</SelectItem>
            </Select>

            <div className="border-t border-default-200 pt-3 flex flex-col gap-2.5">
              <div className="text-xs font-bold text-default-600">修改独立主密码（无需重加密数据，仅重封主密钥）</div>
              <Input
                type="password"
                size="sm"
                label="当前主密码"
                value={oldMasterInput}
                onValueChange={setOldMasterInput}
              />
              <Input
                type="password"
                size="sm"
                label="新主密码（至少 8 位）"
                value={newMasterInput}
                onValueChange={setNewMasterInput}
              />
              <Input
                type="password"
                size="sm"
                label="确认新主密码"
                value={newMasterConfirm}
                onValueChange={setNewMasterConfirm}
              />
              <Button
                size="sm"
                color="primary"
                isLoading={changingMaster}
                isDisabled={!oldMasterInput || newMasterInput.length < 8}
                onPress={handleChangeMasterPassword}
              >
                更新主密码
              </Button>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setSecOpen(false)}>
              完成
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* Group Management Modal */}
      <Modal
        isOpen={groupModalOpen}
        onOpenChange={(open) => {
          setGroupModalOpen(open);
          if (!open) {
            setEditingGroupName(null);
            setRenameGroupInput('');
          }
        }}
        size="md"
        scrollBehavior="inside"
      >
        <ModalContent>
          <ModalHeader className="text-base font-bold">管理保险箱分组</ModalHeader>
          <ModalBody className="flex flex-col gap-3.5">
            <p className="text-xs text-default-400">
              所有分组名称同样经由您的主密钥加密存储。重命名或删除分组时，关联的记录会自动迁移，不会丢失数据。
            </p>

            <div className="flex items-center gap-2">
              <Input
                size="sm"
                placeholder="输入新分组名称（例如：云服务、银行卡）..."
                value={newGroupInput}
                onValueChange={setNewGroupInput}
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    const created = await handleAddGroup(newGroupInput);
                    if (created) setNewGroupInput('');
                  }
                }}
                className="flex-1"
              />
              <Button
                size="sm"
                color="primary"
                isLoading={groupBusy}
                isDisabled={!newGroupInput.trim()}
                onPress={async () => {
                  const created = await handleAddGroup(newGroupInput);
                  if (created) setNewGroupInput('');
                }}
              >
                添加分组
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              {allGroups.map((g) => {
                const count = groupCounts[g] || 0;
                const isEditing = editingGroupName === g;
                return (
                  <div
                    key={g}
                    className="flex items-center justify-between gap-2 rounded-xl border border-default-200/80 px-3 py-2 bg-default-50/40"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <Input
                          size="sm"
                          value={renameGroupInput}
                          onValueChange={setRenameGroupInput}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault();
                              handleRenameGroup(g, renameGroupInput);
                            }
                          }}
                          className="flex-1"
                        />
                        <Button
                          size="sm"
                          color="primary"
                          isLoading={groupBusy}
                          onPress={() => handleRenameGroup(g, renameGroupInput)}
                        >
                          保存
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          onPress={() => {
                            setEditingGroupName(null);
                            setRenameGroupInput('');
                          }}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-medium truncate">{g}</span>
                          <Chip size="sm" variant="flat" className="h-5 text-[11px]">
                            {count} 条
                          </Chip>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Tooltip content="重命名分组">
                            <Button
                              isIconOnly
                              size="sm"
                              variant="light"
                              isDisabled={groupBusy}
                              onPress={() => {
                                setEditingGroupName(g);
                                setRenameGroupInput(g);
                              }}
                              className="min-w-7 w-7 h-7"
                            >
                              <Icon icon="hugeicons:edit-02" width={14} height={14} />
                            </Button>
                          </Tooltip>
                          <Tooltip content={allGroups.length <= 1 ? '至少保留一个分组' : '删除分组'}>
                            <Button
                              isIconOnly
                              size="sm"
                              variant="light"
                              color="danger"
                              isDisabled={groupBusy || allGroups.length <= 1}
                              onPress={() => handleDeleteGroup(g)}
                              className="min-w-7 w-7 h-7"
                            >
                              <Icon icon="hugeicons:delete-02" width={14} height={14} />
                            </Button>
                          </Tooltip>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setGroupModalOpen(false)}>
              完成
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
};

export default VaultPage;
