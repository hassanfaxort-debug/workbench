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
  BillChangeDiffItem,
  BillColumn,
  BillRow,
  BillShareMode,
  BillViewPrefs,
} from '../../../../shared/workbench/sheetFormula';
import { getBillSession } from '../billSession';

interface ShareRequestItem {
  id: number;
  guestName: string;
  note: string;
  status: string;
  proposedTitle: string;
  diffSummary: unknown;
  reviewNote: string | null;
  createdAt: string | Date;
  reviewedAt: string | Date | null;
}

interface ShareConfigState {
  exists: boolean;
  shareToken?: string;
  isActive?: boolean;
  mode?: BillShareMode;
  revision?: number;
  requests?: ShareRequestItem[];
}

export interface ApprovedSnapshotPayload {
  sheetId: number;
  title: string;
  columns: BillColumn[];
  rows: BillRow[];
  viewPrefs: BillViewPrefs;
  revision: number;
}

interface BillShareModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  sheetId: number | null;
  title: string;
  columns: BillColumn[];
  rows: BillRow[];
  viewPrefs: BillViewPrefs;
  currencyCode: string;
  onApprovedApply: (snapshot: ApprovedSnapshotPayload) => Promise<void> | void;
  onShareMetaUpdated?: () => void;
}

const MODE_OPTIONS: Array<{
  value: BillShareMode;
  badge: string;
  title: string;
  desc: string;
  icon: string;
}> = [
  {
    value: 'view',
    badge: '模式 A',
    title: '只能查看',
    desc: '获得链接的人仅可浏览表格与实时公式计算，无法改动数据；你隐藏的行/列/单元格也会严格保密',
    icon: 'solar:eye-linear',
  },
  {
    value: 'approval',
    badge: '模式 B',
    title: '可以编辑，但需要经过我的同意',
    desc: '参考 Google 表格建议模式：协作者可自由编辑并提交修改申请，查看差异对照后经你批准才生效',
    icon: 'solar:checklist-minimalistic-linear',
  },
  {
    value: 'edit',
    badge: '模式 C',
    title: '可以随意编辑',
    desc: '获得链接的人可直接修改单元格、公式并保存，内容会直接同步到你的表格',
    icon: 'solar:pen-linear',
  },
];

export const BillShareModal: React.FC<BillShareModalProps> = ({
  isOpen,
  onOpenChange,
  sheetId,
  title,
  columns,
  rows,
  viewPrefs,
  currencyCode,
  onApprovedApply,
  onShareMetaUpdated,
}) => {
  const toast = RootStore.Get(ToastPlugin);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<ShareConfigState>({ exists: false });

  const loadConfig = useCallback(async () => {
    if (!sheetId || !isOpen) return;
    setLoading(true);
    try {
      const res = await api.workbench.billShare.getShareConfig.query({
        sheetId,
      });
      setConfig(res as ShareConfigState);
    } catch (err: any) {
      toast.error(err?.message || '获取分享配置失败');
    } finally {
      setLoading(false);
    }
  }, [sheetId, isOpen, toast]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const upsertConfig = async (
    nextActive: boolean,
    nextMode: BillShareMode,
    regenerateToken = false,
  ) => {
    if (!sheetId) return;
    setSaving(true);
    try {
      const sess = getBillSession();
      const saved = await api.workbench.billShare.upsertShare.mutate({
        sheetId,
        isActive: nextActive,
        mode: nextMode,
        title,
        columns,
        rows,
        viewPrefs,
        currencyCode,
        regenerateToken,
        ...(sess ? { clientVerifier: sess.clientVerifier } : {}),
      });
      setConfig(saved as ShareConfigState);
      onShareMetaUpdated?.();
      toast.success(
        regenerateToken
          ? '已重新生成分享链接（旧链接失效）'
          : nextActive
            ? '分享设置已生效并同步当前表格'
            : '已关闭该表格的外部分享链接',
      );
    } catch (err: any) {
      toast.error(err?.message || '保存分享设置失败');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (
    reqId: number,
    decision: 'approve' | 'reject',
  ) => {
    setSaving(true);
    try {
      const res = await api.workbench.billShare.reviewRequest.mutate({
        requestId: reqId,
        decision,
      });
      if (decision === 'approve' && res.approvedSnapshot) {
        await onApprovedApply(res.approvedSnapshot as ApprovedSnapshotPayload);
        toast.success('已同意并合并该协作者的修改');
      } else {
        toast.success('已拒绝该修改申请');
      }
      await loadConfig();
      onShareMetaUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || '审批操作失败');
    } finally {
      setSaving(false);
    }
  };

  const shareUrl = config.shareToken
    ? `${window.location.origin}/bill-share/${config.shareToken}`
    : '';
  const currentMode: BillShareMode = config.mode ?? 'view';
  const requests = config.requests ?? [];
  const pendingRequests = requests.filter((r) => r.status === 'pending');
  const historyRequests = requests.filter((r) => r.status !== 'pending');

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
            <ModalHeader className="text-base flex items-center gap-2">
              <Icon
                icon="solar:share-linear"
                width="18"
                height="18"
                className="text-primary"
              />
              <span>分享表格「{title}」（Google 表格协作模式）</span>
            </ModalHeader>
            <ModalBody className="gap-4">
              {loading ? (
                <div className="py-10 flex items-center justify-center">
                  <Spinner size="sm" />
                </div>
              ) : (
                <>
                  {/* Enable / Copy Link Section */}
                  <div className="rounded-2xl border border-default-200/80 bg-default-50/70 p-3.5 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-foreground">
                          开启链接分享
                        </div>
                        <div className="text-xs text-desc">
                          {config.exists && config.isActive
                            ? '当前任何人持此链接均可按下方权限访问'
                            : '开启后生成专属分享链接，你可以随时切换权限或关闭分享'}
                        </div>
                      </div>
                      <Switch
                        isSelected={Boolean(config.exists && config.isActive)}
                        isDisabled={saving}
                        onValueChange={(checked) =>
                          upsertConfig(checked, currentMode)
                        }
                      />
                    </div>

                    {config.exists && config.isActive && shareUrl && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <div
                          data-share-url={shareUrl}
                          className="flex-1 min-w-[220px] px-3 py-1.5 rounded-xl bg-background border border-default-200 font-mono text-xs text-foreground truncate select-all"
                        >
                          {shareUrl}
                        </div>
                        <Button
                          size="sm"
                          color="primary"
                          startContent={
                            <Icon
                              icon="solar:copy-linear"
                              width="14"
                              height="14"
                            />
                          }
                          onPress={() => {
                            copy(shareUrl);
                            toast.success('分享链接已复制到剪贴板');
                          }}
                        >
                          复制链接
                        </Button>
                        <Button
                          size="sm"
                          variant="flat"
                          onPress={() => window.open(shareUrl, '_blank')}
                        >
                          打开查看
                        </Button>
                        <Button
                          size="sm"
                          variant="light"
                          isLoading={saving}
                          onPress={() => upsertConfig(true, currentMode, true)}
                        >
                          重置链接
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* 3 Access Modes */}
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-foreground">
                      选择共享访问权限（三种模式随时切换）：
                    </div>
                    <div className="grid grid-cols-1 gap-2">
                      {MODE_OPTIONS.map((opt) => {
                        const selected = currentMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={saving}
                            onClick={() => upsertConfig(true, opt.value)}
                            className={`text-left rounded-xl border p-3 transition-all cursor-pointer flex items-start gap-3 ${
                              selected
                                ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/40'
                                : 'border-default-200 hover:border-primary/40 bg-background'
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
                                <span className="text-xs font-bold text-foreground">
                                  {opt.title}
                                </span>
                                {selected && config.isActive && (
                                  <span className="text-[11px] text-primary font-medium ml-auto">
                                    当前生效
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-desc mt-1 leading-relaxed">
                                {opt.desc}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pending Approval Queue (Mode B) */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-semibold text-foreground flex items-center gap-2">
                        <span>待审批修改申请</span>
                        {pendingRequests.length > 0 && (
                          <Chip
                            size="sm"
                            color="warning"
                            variant="flat"
                            className="h-5 text-[11px]"
                          >
                            {pendingRequests.length} 条待处理
                          </Chip>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="light"
                        onPress={loadConfig}
                        startContent={
                          <Icon
                            icon="solar:restart-linear"
                            width="13"
                            height="13"
                          />
                        }
                      >
                        刷新队列
                      </Button>
                    </div>

                    {pendingRequests.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-default-200 py-5 text-center text-xs text-desc">
                        暂无待审批的协作者修改申请
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {pendingRequests.map((req) => {
                          const diffs = Array.isArray(req.diffSummary)
                            ? (req.diffSummary as BillChangeDiffItem[])
                            : [];
                          return (
                            <div
                              key={req.id}
                              className="rounded-xl border border-amber-500/30 bg-amber-500/[0.04] p-3 flex flex-col gap-2"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="font-bold text-foreground">
                                    {req.guestName}
                                  </span>
                                  <span className="text-desc">
                                    提交了 {diffs.length} 处改动
                                  </span>
                                  {req.note && (
                                    <Chip
                                      size="sm"
                                      variant="flat"
                                      className="h-5 text-[11px]"
                                    >
                                      说明：{req.note}
                                    </Chip>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    size="sm"
                                    color="success"
                                    variant="flat"
                                    isLoading={saving}
                                    startContent={
                                      <Icon
                                        icon="solar:check-circle-linear"
                                        width="14"
                                        height="14"
                                      />
                                    }
                                    onPress={() =>
                                      handleReview(req.id, 'approve')
                                    }
                                  >
                                    同意并合并
                                  </Button>
                                  <Button
                                    size="sm"
                                    color="danger"
                                    variant="light"
                                    isLoading={saving}
                                    startContent={
                                      <Icon
                                        icon="solar:close-circle-linear"
                                        width="14"
                                        height="14"
                                      />
                                    }
                                    onPress={() =>
                                      handleReview(req.id, 'reject')
                                    }
                                  >
                                    拒绝
                                  </Button>
                                </div>
                              </div>

                              <div className="bg-background/90 rounded-lg border border-default-200/70 p-2 max-h-36 overflow-y-auto flex flex-col gap-1">
                                {diffs.map((d, idx) => (
                                  <div
                                    key={idx}
                                    className="text-[11px] flex flex-wrap items-center gap-1.5"
                                  >
                                    {d.coord && (
                                      <span className="font-mono px-1 rounded bg-default-100 text-desc">
                                        {d.coord}
                                      </span>
                                    )}
                                    <span className="font-medium text-foreground">
                                      {d.label}:
                                    </span>
                                    {d.before !== undefined && (
                                      <span className="line-through text-rose-500">
                                        {d.before}
                                      </span>
                                    )}
                                    {d.before !== undefined &&
                                      d.after !== undefined && (
                                        <span className="text-desc">→</span>
                                      )}
                                    {d.after !== undefined && (
                                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                        {d.after}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {historyRequests.length > 0 && (
                      <div className="pt-1 flex flex-col gap-1">
                        <div className="text-[11px] text-desc">
                          近期审批记录（{historyRequests.length}）
                        </div>
                        {historyRequests.slice(0, 5).map((req) => (
                          <div
                            key={req.id}
                            className="text-[11px] px-2.5 py-1.5 rounded-lg bg-default-100/60 flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              {req.guestName} · {req.note || '表格修改申请'}
                            </span>
                            <Chip
                              size="sm"
                              variant="flat"
                              color={
                                req.status === 'approved' ? 'success' : 'danger'
                              }
                              className="h-4 text-[10px]"
                            >
                              {req.status === 'approved' ? '已同意' : '已拒绝'}
                            </Chip>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </ModalBody>
            <ModalFooter>
              <Button color="primary" onPress={onClose}>
                关闭
              </Button>
            </ModalFooter>
          </>
        )}
      </ModalContent>
    </Modal>
  );
};
