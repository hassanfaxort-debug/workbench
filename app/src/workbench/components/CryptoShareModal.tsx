import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Chip,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
  Spinner,
  Switch,
} from '@heroui/react';
import copy from 'copy-to-clipboard';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import type {
  CryptoChangeDiffItem,
  CryptoShareMode,
} from '../../../../shared/workbench/cryptoTracker';

interface ShareRequestItem {
  id: number;
  guestName: string;
  note: string;
  status: string;
  diffSummary: CryptoChangeDiffItem[];
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

interface CryptoShareConfigState {
  platformId: number;
  platformName: string;
  share: {
    id: number;
    shareToken: string;
    isActive: boolean;
    mode: CryptoShareMode;
    revision: number;
    ownerSyncedRev: number;
    hasUnsyncedUpdates: boolean;
  } | null;
  requests: ShareRequestItem[];
}

interface CryptoShareModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  platformId: number | null;
  platformName: string;
  onUpdated: () => Promise<void> | void;
}

const MODE_OPTIONS: Array<{
  value: CryptoShareMode;
  badge: string;
  title: string;
  desc: string;
  icon: string;
}> = [
  {
    value: 'view',
    badge: '模式 A',
    title: '只能查看',
    desc: '获得链接的人仅可浏览该平台的币种汇总与收发明细，支持切换时区查看当日汇总，无法添加或修改',
    icon: 'solar:eye-linear',
  },
  {
    value: 'approval',
    badge: '模式 B',
    title: '可以添加与编辑，但需要经过我的同意',
    desc: '协作者可在链接页面调整追踪币种、添加/同步钱包地址或清理流水并提交申请，你可在下方逐条核对变动后点同意生效',
    icon: 'solar:checklist-minimalistic-linear',
  },
  {
    value: 'edit',
    badge: '模式 C',
    title: '可以随意添加和修改',
    desc: '获得链接的人可直接添加/同步钱包地址、调整追踪币种或清理流水，保存后立即同步到你的该平台账本',
    icon: 'solar:pen-linear',
  },
];

export const CryptoShareModal: React.FC<CryptoShareModalProps> = ({
  isOpen,
  onOpenChange,
  platformId,
  platformName,
  onUpdated,
}) => {
  const toast = RootStore.Get(ToastPlugin);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<CryptoShareConfigState | null>(null);

  const loadConfig = useCallback(async () => {
    if (!platformId || !isOpen) return;
    setLoading(true);
    try {
      const res = await api.workbench.crypto.getShareConfig.query({
        platformId,
      });
      setConfig(res as CryptoShareConfigState);
    } catch (err: any) {
      toast.error(err?.message || '获取平台分享配置失败');
    } finally {
      setLoading(false);
    }
  }, [platformId, isOpen, toast]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleUpsert = async (
    isActive: boolean,
    mode: CryptoShareMode,
    regenerateToken = false,
  ) => {
    if (!platformId) return;
    setSaving(true);
    try {
      await api.workbench.crypto.upsertShare.mutate({
        platformId,
        isActive,
        mode,
        regenerateToken,
      });
      await loadConfig();
      await onUpdated();
      toast.success(
        regenerateToken
          ? '已重新生成平台分享链接'
          : isActive
            ? '分享设置已保存并同步'
            : '已关闭该平台分享链接',
      );
    } catch (err: any) {
      toast.error(err?.message || '更新分享配置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (
    requestId: number,
    action: 'approve' | 'reject',
  ) => {
    setSaving(true);
    try {
      await api.workbench.crypto.reviewRequest.mutate({ requestId, action });
      await loadConfig();
      await onUpdated();
      toast.success(
        action === 'approve'
          ? '已同意并合并该协作修改到平台数据'
          : '已拒绝该修改申请',
      );
    } catch (err: any) {
      toast.error(err?.message || '审批操作失败');
    } finally {
      setSaving(false);
    }
  };

  const share = config?.share ?? null;
  const shareUrl = share?.shareToken
    ? `${window.location.origin}/crypto-share/${share.shareToken}`
    : '';
  const requests = config?.requests ?? [];
  const pendingReqs = requests.filter((r) => r.status === 'pending');
  const historyReqs = requests.filter((r) => r.status !== 'pending');
  const currentMode: CryptoShareMode = share?.mode ?? 'view';
  const currentActive = share?.isActive ?? false;

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      size="2xl"
      scrollBehavior="inside"
    >
      <ModalContent>
        {(onClose) => (
          <>
            <ModalHeader className="flex items-center gap-2 text-base">
              <Icon
                icon="solar:share-linear"
                width="18"
                height="18"
                className="text-primary"
              />
              <span>分享平台「{platformName}」</span>
              {pendingReqs.length > 0 && (
                <Chip size="sm" color="warning" variant="flat">
                  {pendingReqs.length} 条待审批
                </Chip>
              )}
            </ModalHeader>

            <ModalBody className="gap-4">
              {loading && !config ? (
                <div className="py-10 flex justify-center">
                  <Spinner />
                </div>
              ) : (
                <>
                  {/* Link Switch & Copy Box */}
                  <div className="rounded-xl border border-default-200 bg-default-50/70 p-3.5 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-foreground">
                          开启平台外部分享链接
                        </div>
                        <div className="text-xs text-desc">
                          可分别设置每个平台的查看/协作权限（A / B / C 平台互不干扰）
                        </div>
                      </div>
                      <Switch
                        isSelected={currentActive}
                        isDisabled={saving}
                        onValueChange={(v) =>
                          void handleUpsert(v, currentMode)
                        }
                      />
                    </div>

                    {share && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-default-200 bg-background text-xs font-mono text-foreground outline-none"
                        />
                        <Button
                          size="sm"
                          color="primary"
                          variant="flat"
                          isDisabled={!currentActive}
                          startContent={
                            <Icon
                              icon="solar:copy-linear"
                              width="14"
                              height="14"
                            />
                          }
                          onPress={() => {
                            copy(shareUrl);
                            toast.success('已复制平台分享链接');
                          }}
                        >
                          复制链接
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          isDisabled={saving}
                          onPress={() =>
                            void handleUpsert(currentActive, currentMode, true)
                          }
                        >
                          重置链接
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Google Sheets 3 Permission Modes */}
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-foreground">
                      选择访客查看与编辑权限（参考谷歌表格三模式）
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {MODE_OPTIONS.map((opt) => {
                        const selected = currentMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={saving}
                            onClick={() =>
                              void handleUpsert(
                                share ? currentActive : true,
                                opt.value,
                              )
                            }
                            className={`text-left rounded-xl border p-3 transition-all cursor-pointer flex items-start gap-3 ${
                              selected
                                ? 'border-primary bg-primary/[0.06] ring-1 ring-primary'
                                : 'border-default-200 bg-background hover:border-default-300'
                            }`}
                          >
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                selected
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-default-100 text-desc'
                              }`}
                            >
                              <Icon icon={opt.icon} width="17" height="17" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <Chip
                                  size="sm"
                                  variant="flat"
                                  color={selected ? 'primary' : 'default'}
                                  className="h-5 text-[10px]"
                                >
                                  {opt.badge}
                                </Chip>
                                <span className="text-xs font-semibold text-foreground">
                                  {opt.title}
                                </span>
                              </div>
                              <p className="text-[11px] text-desc mt-1">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pending Approval Queue */}
                  {pendingReqs.length > 0 && (
                    <div className="flex flex-col gap-2 border-t border-default-200 pt-3">
                      <div className="text-xs font-semibold text-warning flex items-center gap-1.5">
                        <Icon
                          icon="solar:checklist-minimalistic-linear"
                          width="15"
                          height="15"
                        />
                        <span>待你审批的协作修改 ({pendingReqs.length})</span>
                      </div>

                      {pendingReqs.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-xl border border-warning/40 bg-warning/[0.05] p-3 flex flex-col gap-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-foreground">
                              {req.guestName}{' '}
                              <span className="text-desc font-normal">
                                · {new Date(req.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                color="danger"
                                variant="light"
                                isDisabled={saving}
                                onPress={() => void handleReview(req.id, 'reject')}
                              >
                                拒绝
                              </Button>
                              <Button
                                size="sm"
                                color="success"
                                isDisabled={saving}
                                startContent={
                                  <Icon
                                    icon="solar:check-circle-linear"
                                    width="14"
                                    height="14"
                                  />
                                }
                                onPress={() => void handleReview(req.id, 'approve')}
                              >
                                同意并合并
                              </Button>
                            </div>
                          </div>
                          {req.note && (
                            <div className="text-xs text-desc">
                              备注：{req.note}
                            </div>
                          )}
                          <div className="flex flex-col gap-1 bg-background rounded-lg p-2 border border-default-200 max-h-40 overflow-y-auto">
                            {req.diffSummary.map((d, idx) => (
                              <div
                                key={idx}
                                className="text-[11px] flex flex-wrap items-center gap-1.5"
                              >
                                <span className="font-medium text-foreground">
                                  {d.label}:
                                </span>
                                {d.before && (
                                  <span className="line-through text-rose-500">
                                    {d.before}
                                  </span>
                                )}
                                {d.before && d.after && (
                                  <span className="text-desc">→</span>
                                )}
                                {d.after && (
                                  <span className="text-emerald-600 font-semibold">
                                    {d.after}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {historyReqs.length > 0 && (
                    <div className="flex flex-col gap-1.5 border-t border-default-200 pt-2">
                      <div className="text-[11px] text-desc font-medium">
                        最近审批记录
                      </div>
                      {historyReqs.slice(0, 5).map((req) => (
                        <div
                          key={req.id}
                          className="text-[11px] text-desc flex items-center justify-between gap-2 px-2 py-1 rounded bg-default-100/60"
                        >
                          <span className="truncate">
                            {req.guestName}（{req.diffSummary.length} 处改动）
                            {req.note ? ` · ${req.note}` : ''}
                          </span>
                          <Chip
                            size="sm"
                            variant="flat"
                            color={
                              req.status === 'approved' ? 'success' : 'default'
                            }
                            className="h-4 text-[10px]"
                          >
                            {req.status === 'approved' ? '已同意' : '已拒绝'}
                          </Chip>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </ModalBody>

            <ModalFooter>
              <Button variant="flat" onPress={onClose}>
                关闭
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
