import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, Chip, Input, Spinner, Switch } from '@heroui/react';
import { CollapsibleCard } from '@/components/Common/CollapsibleCard';
import { Item } from '@/components/BlinkoSettings/Item';
import { AvatarCropUploadModal } from '@/components/Common/AvatarCropUploadModal';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { getBlinkoFileUrl } from '@/lib/blinkoEndpoint';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { UserStore } from '@/store/user';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import dayjs from '@/lib/dayjs';
import {
  DEFAULT_DESKTOP_BRANDING,
  DEFAULT_DESKTOP_LOGO_URL,
  type DesktopBrandingConfig,
} from '../../../../shared/workbench/branding';

interface MacAppStatus {
  isMacPlatform: boolean;
  detected: boolean;
  writable: boolean;
  bundlePath: string | null;
}

function notifyMacNativeBranding(payload: {
  appName: string;
  logoBase64: string | null;
  isDefaultLogo: boolean;
}) {
  try {
    const webkitBridge = (window as any)?.webkit?.messageHandlers?.blinkoBranding;
    if (webkitBridge && typeof webkitBridge.postMessage === 'function') {
      webkitBridge.postMessage(payload);
    }
  } catch {}
}

export const DesktopBrandingSetting: React.FC = () => {
  const blinko = RootStore.Get(BlinkoStore);
  const user = RootStore.Get(UserStore);

  const [config, setConfig] = useState<DesktopBrandingConfig>(DEFAULT_DESKTOP_BRANDING);
  const [macApp, setMacApp] = useState<MacAppStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.workbench.branding.get.query();
      if (res?.config) setConfig(res.config);
      setMacApp(res?.macApp ?? null);
    } catch (err: any) {
      setErrorMsg(err?.message || '读取桌面品牌设置失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const resolvePreviewSrc = (rawUrl: string) => {
    const clean = rawUrl.trim() || DEFAULT_DESKTOP_LOGO_URL;
    if (clean.startsWith('/api/file/') || clean.startsWith('/api/s3file/')) {
      return getBlinkoFileUrl(clean, { token: user.tokenData.value?.token });
    }
    return clean;
  };

  const applyResultToUi = async (res: {
    config: DesktopBrandingConfig;
    macApp: MacAppStatus & { applied: boolean; error: string | null };
    livePayload: { appName: string; logoBase64: string | null; isDefaultLogo: boolean };
  }) => {
    setConfig(res.config);
    setMacApp({
      isMacPlatform: res.macApp.isMacPlatform,
      detected: res.macApp.detected,
      writable: res.macApp.writable,
      bundlePath: res.macApp.bundlePath,
    });

    notifyMacNativeBranding(res.livePayload);

    const nextConfig = await blinko.config.call();
    user.updateAppBranding(
      res.config.syncWebTitle ? res.config.appName : nextConfig?.customTitle,
      res.config.syncWebTitle ? nextConfig?.desktopBrandLogo : undefined,
    );

    if (res.macApp.error) {
      setErrorMsg(res.macApp.error);
    } else if (res.macApp.applied) {
      setStatusMsg(
        `已更新当前窗口、程序坞（Dock）图标及「${res.macApp.bundlePath}」安装包元数据；若 访达（Finder）/ 启动台（Launchpad）图标有系统缓存延迟，完全退出并重开一次应用即可刷新。`,
      );
    } else {
      setStatusMsg('品牌设置已保存，并已同步应用到网页标题与界面 Logo。');
    }
  };

  const handleSave = async () => {
    if (saving || resetting) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.workbench.branding.save.mutate({
        appName: config.appName,
        logoUrl: config.logoUrl,
        syncWebTitle: config.syncWebTitle,
      });
      await applyResultToUi(res);
      RootStore.Get(ToastPlugin).success('桌面 Logo 与名称已保存应用');
    } catch (err: any) {
      const msg = err?.message || '保存失败';
      setErrorMsg(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (saving || resetting) return;
    setResetting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.workbench.branding.reset.mutate();
      await applyResultToUi(res);
      RootStore.Get(ToastPlugin).success('已恢复默认 Blinko Workbench Logo 与名称');
    } catch (err: any) {
      const msg = err?.message || '恢复默认失败';
      setErrorMsg(msg);
      RootStore.Get(ToastPlugin).error(msg);
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <CollapsibleCard icon="solar:pallete-2-linear" title="桌面 Logo 与名称">
        <div className="py-10 flex justify-center">
          <Spinner size="sm" />
        </div>
      </CollapsibleCard>
    );
  }

  return (
    <CollapsibleCard icon="solar:pallete-2-linear" title="桌面 Logo 与名称">
      <Card shadow="none" className="flex flex-col p-4 bg-background gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-default-100">
          <div className="flex flex-wrap items-center gap-2">
            <Chip
              size="sm"
              variant="flat"
              color={macApp?.detected ? (macApp.writable ? 'success' : 'warning') : 'default'}
            >
              {macApp?.detected
                ? macApp.writable
                  ? `已关联 macOS 桌面应用（可同步修改 .app）`
                  : `已检测到桌面应用（只读）`
                : '当前为 Web / 容器模式'}
            </Chip>
            {macApp?.bundlePath && (
              <span className="text-xs text-default-400 font-mono truncate max-w-[360px]">
                {macApp.bundlePath}
              </span>
            )}
          </div>
          {config.updatedAt && (
            <span className="text-xs text-default-400">
              上次更新：{dayjs(config.updatedAt).format('YYYY-MM-DD HH:mm')}
            </span>
          )}
        </div>

        {errorMsg && (
          <Alert color="danger" variant="faded" title={errorMsg} onClose={() => setErrorMsg(null)} />
        )}

        {statusMsg && (
          <Alert color="success" variant="faded" title={statusMsg} onClose={() => setStatusMsg(null)} />
        )}

        {/* macOS Desktop Preview Box */}
        <div
          className="rounded-2xl border border-default-200/80 bg-default-50/70 p-4 flex flex-col sm:flex-row items-center justify-between gap-4"
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            const file = e.dataTransfer?.files?.[0];
            if (file && file.type.startsWith('image/')) {
              e.preventDefault();
              setPendingFile(file);
              setCropOpen(true);
            }
          }}
        >
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-20 h-20 rounded-2xl border border-default-200 bg-background shadow-md overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={resolvePreviewSrc(config.logoUrl)}
                alt={config.appName || 'App Logo'}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-default-400 mb-0.5">桌面应用与窗口名称预览</div>
              <div className="text-lg font-bold truncate">
                {config.appName.trim() || 'Blinko Workbench'}
              </div>
              <div className="text-xs text-default-500 mt-1">
                支持拖入图片，或点击右侧按钮上传 / 截图框选裁剪为圆角正方形图标
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              color="primary"
              variant="flat"
              data-branding-upload-btn="true"
              onPress={() => {
                setPendingFile(null);
                setCropOpen(true);
              }}
              startContent={<Icon icon="solar:scissors-linear" width={16} height={16} />}
            >
              上传 / 截图 Logo
            </Button>
            {config.logoUrl !== DEFAULT_DESKTOP_LOGO_URL && (
              <Button
                variant="light"
                onPress={() => setConfig((prev) => ({ ...prev, logoUrl: DEFAULT_DESKTOP_LOGO_URL }))}
              >
                用回默认图
              </Button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input
            label="桌面版应用名称"
            labelPlacement="outside"
            placeholder="Blinko Workbench"
            maxLength={40}
            value={config.appName}
            onValueChange={(v) => setConfig((prev) => ({ ...prev, appName: v }))}
            description="会同步修改窗口标题、启动闪屏名称、菜单栏以及 macOS 应用显示名"
          />
          <Input
            label="Logo 图片路径或链接"
            labelPlacement="outside"
            placeholder="/logo.png"
            value={config.logoUrl}
            onValueChange={(v) => setConfig((prev) => ({ ...prev, logoUrl: v }))}
            description="点击上方按钮上传裁剪会自动填入，也可手动粘贴 /api/file/... 或 https://... 图片链接"
          />
        </div>

        <Item
          leftContent={
            <div>
              <div className="font-medium">同步到网页端标题、浏览器标签图标与登录页</div>
              <div className="text-xs text-default-400">
                开启后浏览器标签图标（Favicon）、页面标题、关于页与登录页也会一并显示自定义名称与 Logo
              </div>
            </div>
          }
          rightContent={
            <Switch
              isSelected={config.syncWebTitle}
              onValueChange={(v) => setConfig((prev) => ({ ...prev, syncWebTitle: v }))}
            />
          }
        />

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button
            variant="flat"
            color="default"
            isLoading={resetting}
            isDisabled={saving}
            onPress={handleReset}
            startContent={!resetting && <Icon icon="solar:restart-linear" width={16} height={16} />}
          >
            恢复默认
          </Button>
          <Button
            color="primary"
            isLoading={saving}
            isDisabled={resetting}
            onPress={handleSave}
          >
            保存并应用到桌面端
          </Button>
        </div>

        <AvatarCropUploadModal
          isOpen={cropOpen}
          initialFile={pendingFile}
          modalTitle="上传 / 截图设置桌面版 Logo"
          emptyPickerTitle="选择图片或屏幕截图，裁剪为桌面应用正方形图标"
          previewTitle="桌面图标预览"
          previewShape="rounded-square"
          filePrefix="desktop-logo"
          maxOutputSize={1024}
          onOpenChange={(open) => {
            setCropOpen(open);
            if (!open) setPendingFile(null);
          }}
          onUploaded={async ({ filePath }) => {
            setConfig((prev) => ({ ...prev, logoUrl: filePath }));
            RootStore.Get(ToastPlugin).success('Logo 已上传，点击「保存并应用到桌面端」立即生效');
          }}
        />
      </Card>
    </CollapsibleCard>
  );
};
