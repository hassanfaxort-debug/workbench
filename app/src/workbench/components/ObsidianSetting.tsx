import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Chip, Input, Spinner, Switch } from '@heroui/react';
import { CollapsibleCard } from '@/components/Common/CollapsibleCard';
import { Item } from '@/components/BlinkoSettings/Item';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import dayjs from '@/lib/dayjs';
import {
  DEFAULT_OBSIDIAN_SYNC_CONFIG,
  type ObsidianSyncConfig,
} from '../../../../shared/workbench/obsidian';
import { triggerCustomUri } from '../obsidianClient';

interface DetectedVault {
  id: string;
  name: string;
  path: string;
  isOpen: boolean;
  exists: boolean;
}

export const ObsidianSetting: React.FC = () => {
  const [config, setConfig] = useState<ObsidianSyncConfig>(DEFAULT_OBSIDIAN_SYNC_CONFIG);
  const [vaultName, setVaultName] = useState('');
  const [vaultUri, setVaultUri] = useState('');
  const [detectedVaults, setDetectedVaults] = useState<DetectedVault[]>([]);
  const [loading, setLoading] = useState(true);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cfgRes, detectRes] = await Promise.all([
        api.workbench.obsidian.getConfig.query(),
        api.workbench.obsidian.detectVaults.query(),
      ]);
      const detected = detectRes?.vaults || [];
      if (cfgRes?.config) {
        const nextCfg = { ...cfgRes.config };
        if (!nextCfg.vaultPath && detected.length > 0) {
          const preferred = detected.find((v: DetectedVault) => v.exists) || detected[0];
          if (preferred?.exists) {
            nextCfg.vaultPath = preferred.path;
          }
        }
        setConfig(nextCfg);
      }
      setVaultName(cfgRes?.vaultName || '');
      setVaultUri(cfgRes?.vaultUri || '');
      setDetectedVaults(detected);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取 Obsidian 联动设置失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleDetectVaults = async () => {
    setDetecting(true);
    setErrorMsg(null);
    try {
      const res = await api.workbench.obsidian.detectVaults.query();
      const list = res?.vaults || [];
      setDetectedVaults(list);
      if (list.length === 0) {
        RootStore.Get(ToastPlugin).warning('未自动检测到本机 Obsidian 仓库，请手动填写目录路径');
      } else {
        if (!config.vaultPath) {
          const preferred = list.find((v) => v.exists) || list[0];
          if (preferred) {
            setConfig((prev) => ({ ...prev, vaultPath: preferred.path }));
          }
        }
        RootStore.Get(ToastPlugin).success(`已检测到 ${list.length} 个本机 Obsidian 仓库`);
      }
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '检测失败');
    } finally {
      setDetecting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.workbench.obsidian.saveConfig.mutate({
        enabled: config.enabled,
        vaultPath: config.vaultPath,
        targetSubfolder: config.targetSubfolder,
        syncBlinkoNotes: config.syncBlinkoNotes,
        syncLongNotes: config.syncLongNotes,
        syncTodoNotes: config.syncTodoNotes,
        syncArchived: config.syncArchived,
        syncAttachments: config.syncAttachments,
        includeFrontmatter: config.includeFrontmatter,
        organizeByFolder: config.organizeByFolder,
        removeOnDelete: config.removeOnDelete,
      });
      setConfig(res.config);
      setVaultName(res.vaultName);
      setVaultUri(res.vaultUri);
      RootStore.Get(ToastPlugin).success('Obsidian 联动配置已保存');
    } catch (err: any) {
      const msg = err?.message || '保存失败';
      setErrorMsg(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setErrorMsg(null);
    setSyncBanner(null);
    try {
      const saved = await api.workbench.obsidian.saveConfig.mutate({
        enabled: config.enabled,
        vaultPath: config.vaultPath,
        targetSubfolder: config.targetSubfolder,
        syncBlinkoNotes: config.syncBlinkoNotes,
        syncLongNotes: config.syncLongNotes,
        syncTodoNotes: config.syncTodoNotes,
        syncArchived: config.syncArchived,
        syncAttachments: config.syncAttachments,
        includeFrontmatter: config.includeFrontmatter,
        organizeByFolder: config.organizeByFolder,
        removeOnDelete: config.removeOnDelete,
      });
      setConfig(saved.config);
      setVaultName(saved.vaultName);
      setVaultUri(saved.vaultUri);

      const res = await api.workbench.obsidian.syncAll.mutate();
      const summary = `同步完成：写入 ${res.syncedCount} 篇 Markdown 笔记${res.attachmentCount > 0 ? `，拷贝 ${res.attachmentCount} 个附件` : ''}${res.removedCount > 0 ? `，清理 ${res.removedCount} 篇已删除笔记` : ''}（目标目录：${res.targetDir}）`;
      setSyncBanner(summary);
      RootStore.Get(ToastPlugin).success(`已同步 ${res.syncedCount} 篇笔记到 ${res.vaultName}`);
      await loadAll();
    } catch (err: any) {
      const msg = err?.message || '全量同步失败';
      setErrorMsg(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setSyncingAll(false);
    }
  };

  if (loading) {
    return (
      <CollapsibleCard icon="hugeicons:file-link" title="Obsidian 联动">
        <div className="py-10 flex justify-center">
          <Spinner size="sm" />
        </div>
      </CollapsibleCard>
    );
  }

  return (
    <CollapsibleCard icon="hugeicons:file-link" title="Obsidian 联动">
      <Card shadow="none" className="flex flex-col p-4 bg-background gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-default-100">
          <div className="flex items-center gap-2 flex-wrap">
            <Chip
              size="sm"
              color={config.enabled && config.vaultPath ? 'success' : 'default'}
              variant="flat"
            >
              {config.enabled && config.vaultPath
                ? `自动同步已开启 · ${vaultName || '已绑定 Vault'}`
                : config.vaultPath
                  ? `已绑定 Vault（仅手动同步）`
                  : '尚未配置 Obsidian Vault'}
            </Chip>
            {config.lastSyncAt && (
              <span className="text-xs text-default-400">
                最近同步：{dayjs(config.lastSyncAt).format('YYYY-MM-DD HH:mm:ss')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="flat"
              color="primary"
              isLoading={detecting}
              onPress={handleDetectVaults}
              startContent={!detecting && <Icon icon="solar:folder-with-files-linear" width={16} height={16} />}
            >
              检测本机库
            </Button>
            {vaultUri && (
              <Button
                size="sm"
                variant="flat"
                color="secondary"
                onPress={() => triggerCustomUri(vaultUri)}
                startContent={<Icon icon="solar:arrow-right-up-linear" width={16} height={16} />}
              >
                打开 Obsidian
              </Button>
            )}
          </div>
        </div>

        {errorMsg && (
          <Alert color="danger" variant="faded" title={errorMsg} onClose={() => setErrorMsg(null)} />
        )}

        {syncBanner && (
          <Alert color="success" variant="faded" title={syncBanner} onClose={() => setSyncBanner(null)} />
        )}

        {config.lastError && !errorMsg && (
          <Alert color="warning" variant="faded" title={`上次自动同步异常：${config.lastError}`} />
        )}

        {detectedVaults.length > 0 && (
          <div className="rounded-xl bg-default-50 border border-default-200/70 p-3 flex flex-col gap-2">
            <div className="text-xs font-medium text-default-600">
              本机检测到的 Obsidian 仓库（点击填入）：
            </div>
            <div className="flex flex-wrap gap-2">
              {detectedVaults.map((v) => {
                const selected = config.vaultPath === v.path;
                return (
                  <Button
                    key={v.id}
                    size="sm"
                    variant={selected ? 'solid' : 'flat'}
                    color={selected ? 'primary' : 'default'}
                    isDisabled={!v.exists}
                    onPress={() => {
                      setConfig((prev) => ({ ...prev, vaultPath: v.path }));
                      setVaultName(v.name);
                    }}
                    className="h-auto py-1.5 px-2.5 text-left"
                  >
                    <div className="flex items-center gap-1.5 text-xs">
                      <Icon icon="solar:folder-check-bold" width={15} height={15} />
                      <span className="font-semibold">{v.name}</span>
                      {v.isOpen && <span className="opacity-75 text-[10px]">(当前打开)</span>}
                    </div>
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        <Item
          leftContent={
            <div>
              <div className="font-medium">开启自动同步</div>
              <div className="text-xs text-default-400">
                新增闪念、修改笔记或 RSS / 网页 AI 提纯入库时自动导出为 `.md`
              </div>
            </div>
          }
          rightContent={
            <Switch
              isSelected={config.enabled}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, enabled: v }))}
            />
          }
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 py-1">
          <Input
            label="Obsidian Vault 根目录路径"
            labelPlacement="outside"
            placeholder="/Users/woker/Documents/Obsidian Vault"
            value={config.vaultPath}
            onValueChange={(v) => setConfig((prev) => ({ ...prev, vaultPath: v }))}
            description="支持 ~/... 路径；直接填入或点击上方本机库自动填入"
          />
          <Input
            label="同步到库内子文件夹"
            labelPlacement="outside"
            placeholder="Blinko"
            value={config.targetSubfolder}
            onValueChange={(v) => setConfig((prev) => ({ ...prev, targetSubfolder: v }))}
            description="笔记与附件目录都会放在该子文件夹下，不干扰你原有文件"
          />
        </div>

        <Item
          leftContent={<>同步闪念卡片（Blinko）</>}
          rightContent={
            <Switch
              size="sm"
              isSelected={config.syncBlinkoNotes}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncBlinkoNotes: v }))}
            />
          }
        />

        <Item
          leftContent={<>同步长文笔记与 RSS 提纯文章（Note）</>}
          rightContent={
            <Switch
              size="sm"
              isSelected={config.syncLongNotes}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncLongNotes: v }))}
            />
          }
        />

        <Item
          leftContent={<>同步待办事项笔记（Todo）</>}
          rightContent={
            <Switch
              size="sm"
              isSelected={config.syncTodoNotes}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncTodoNotes: v }))}
            />
          }
        />

        <Item
          leftContent={<>包含已归档笔记</>}
          rightContent={
            <Switch
              size="sm"
              isSelected={config.syncArchived}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncArchived: v }))}
            />
          }
        />

        <Item
          leftContent={
            <div>
              <div>按类别分文件夹整理</div>
              <div className="text-xs text-default-400">
                开启后自动归类到 `闪念`、`笔记`、`待办`、`RSS与网页` 子目录
              </div>
            </div>
          }
          rightContent={
            <Switch
              size="sm"
              isSelected={config.organizeByFolder}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, organizeByFolder: v }))}
            />
          }
        />

        <Item
          leftContent={
            <div>
              <div>写入 YAML Frontmatter 元数据</div>
              <div className="text-xs text-default-400">
                在笔记顶部写入 `blinko_id`、`tags`、`created`、`updated` 属性供 Obsidian Bases / Dataview 查询
              </div>
            </div>
          }
          rightContent={
            <Switch
              size="sm"
              isSelected={config.includeFrontmatter}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, includeFrontmatter: v }))}
            />
          }
        />

        <Item
          leftContent={
            <div>
              <div>同步本地图片与附件到 Vault `assets/`</div>
              <div className="text-xs text-default-400">
                自动复制笔记里引用的本地图片/附件，并在 Markdown 中替换为相对路径
              </div>
            </div>
          }
          rightContent={
            <Switch
              size="sm"
              isSelected={config.syncAttachments}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncAttachments: v }))}
            />
          }
        />

        <Item
          leftContent={
            <div>
              <div>回收站 / 删除时移除 Vault 中对应的 `.md` 文件</div>
              <div className="text-xs text-default-400">
                默认关闭以防误删；若希望两边同步清理可开启
              </div>
            </div>
          }
          rightContent={
            <Switch
              size="sm"
              isSelected={config.removeOnDelete}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, removeOnDelete: v }))}
            />
          }
        />

        {config.lastSyncSummary && (
          <div className="text-xs text-default-500 bg-default-50 rounded-lg px-3 py-2">
            上次全量结果：{config.lastSyncSummary}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button
            variant="flat"
            color="secondary"
            isLoading={syncingAll}
            isDisabled={!config.vaultPath.trim() || saving}
            onPress={handleSyncAll}
            startContent={!syncingAll && <Icon icon="solar:refresh-circle-linear" width={18} height={18} />}
          >
            立即全量同步到 Obsidian
          </Button>
          <Button
            color="primary"
            isLoading={saving}
            isDisabled={syncingAll}
            onPress={handleSave}
          >
            保存设置
          </Button>
        </div>
      </Card>
    </CollapsibleCard>
  );
};
