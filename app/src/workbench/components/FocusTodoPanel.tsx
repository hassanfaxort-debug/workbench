import React, { useCallback, useEffect, useState } from 'react';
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
  Tab,
  Tabs,
  Tooltip,
} from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import dayjs from '@/lib/dayjs';

type TodoFilter = 'focus' | 'upcoming' | 'high' | 'all' | 'completed';
type RecurrenceType = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

const PRIORITY_META: Record<
  number,
  { label: string; color: 'default' | 'primary' | 'warning' | 'danger' }
> = {
  0: { label: '普通', color: 'default' },
  1: { label: '低优', color: 'primary' },
  2: { label: '中优', color: 'warning' },
  3: { label: '高优', color: 'danger' },
};

const RECURRENCE_LABELS: Record<string, string> = {
  none: '不重复',
  daily: '每天',
  weekdays: '工作日',
  weekly: '每周',
  monthly: '每月',
};

interface FocusTodoPanelProps {
  compact?: boolean;
}

export const FocusTodoPanel: React.FC<FocusTodoPanelProps> = ({ compact = false }) => {
  const [filter, setFilter] = useState<TodoFilter>('focus');
  const [todos, setTodos] = useState<any[]>([]);
  const [stats, setStats] = useState({
    activeCount: 0,
    focusCount: 0,
    overdueCount: 0,
    completedTodayCount: 0,
  });
  const [loading, setLoading] = useState(true);

  // Quick add state
  const [newContent, setNewContent] = useState('');
  const [newPriority, setNewPriority] = useState<number>(2);
  const [newDueDate, setNewDueDate] = useState<string>(dayjs().format('YYYY-MM-DD'));
  const [newRecurrence, setNewRecurrence] = useState<RecurrenceType>('none');
  const [creating, setCreating] = useState(false);

  // Edit modal state
  const [editingTodo, setEditingTodo] = useState<any | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editPriority, setEditPriority] = useState<number>(0);
  const [editDueDate, setEditDueDate] = useState<string>('');
  const [editRecurrence, setEditRecurrence] = useState<RecurrenceType>('none');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, statsRes] = await Promise.all([
        api.workbench.todo.list.query({ filter }),
        api.workbench.todo.stats.query(),
      ]);
      setTodos(listRes || []);
      if (statsRes) setStats(statsRes);
    } catch (err: any) {
      console.error('Failed to load todos:', err);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddTodo = async () => {
    const trimmed = newContent.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    try {
      await api.workbench.todo.upsert.mutate({
        content: trimmed,
        priority: newPriority,
        dueDate: newDueDate || null,
        recurrence: newRecurrence,
      });
      setNewContent('');
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success('已添加待办');
      await loadData();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '添加待办失败');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleComplete = async (todo: any) => {
    const nextCompleted = !todo.isArchived;
    try {
      const res = await api.workbench.todo.toggleComplete.mutate({
        id: todo.id,
        completed: nextCompleted,
      });
      RootStore.Get(BlinkoStore).updateTicker++;
      if (res.spawnedNextId) {
        RootStore.Get(ToastPlugin).success('已完成，并自动生成下一期重复待办');
      }
      await loadData();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '操作失败');
    }
  };

  const handleTogglePin = async (todo: any) => {
    try {
      await api.workbench.todo.updateMeta.mutate({
        id: todo.id,
        isTop: !todo.isTop,
      });
      await loadData();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '置顶操作失败');
    }
  };

  const openEditModal = (todo: any) => {
    setEditingTodo(todo);
    setEditContent(todo.content || '');
    setEditPriority(todo.priority ?? 0);
    setEditDueDate(todo.dueDate ? dayjs(todo.dueDate).format('YYYY-MM-DD') : '');
    setEditRecurrence((todo.recurrence as RecurrenceType) || 'none');
  };

  const handleSaveEdit = async () => {
    if (!editingTodo || !editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await api.workbench.todo.upsert.mutate({
        id: editingTodo.id,
        content: editContent.trim(),
        priority: editPriority,
        dueDate: editDueDate || null,
        recurrence: editRecurrence,
        isTop: editingTodo.isTop,
      });
      setEditingTodo(null);
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success('待办已更新');
      await loadData();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存失败');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteTodo = async (id: number) => {
    try {
      await api.workbench.todo.remove.mutate({ id });
      RootStore.Get(BlinkoStore).updateTicker++;
      RootStore.Get(ToastPlugin).success('已移入回收站');
      await loadData();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '删除失败');
    }
  };

  const formatDueBadge = (dueDate: string | Date | null | undefined, completed: boolean) => {
    if (!dueDate) return null;
    const due = dayjs(dueDate);
    const today = dayjs().startOf('day');
    const diffDays = due.startOf('day').diff(today, 'day');

    if (completed) {
      return { text: due.format('MM/DD'), color: 'default' as const };
    }
    if (diffDays < 0) {
      return { text: `逾期 ${Math.abs(diffDays)} 天`, color: 'danger' as const };
    }
    if (diffDays === 0) {
      return { text: '今天到期', color: 'warning' as const };
    }
    if (diffDays === 1) {
      return { text: '明天', color: 'primary' as const };
    }
    return { text: due.format('MM/DD'), color: 'default' as const };
  };

  return (
    <div className="rounded-2xl border border-default-200/70 bg-background/90 backdrop-blur-md p-4 md:p-5 shadow-sm flex flex-col gap-3.5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-xl bg-primary/10 text-primary">
            <Icon icon="solar:bill-check-linear" width={20} height={20} />
          </div>
          <div>
            <h2 className="text-base font-bold leading-tight">
              {compact ? '今日焦点与待办' : '轻量增强待办'}
            </h2>
            <p className="text-xs text-default-400">
              待处理 {stats.activeCount} · 今日焦点 {stats.focusCount}
              {stats.overdueCount > 0 ? ` · 逾期 ${stats.overdueCount}` : ''}
              {stats.completedTodayCount > 0 ? ` · 今日已完成 ${stats.completedTodayCount}` : ''}
            </p>
          </div>
        </div>

        <Tabs
          size="sm"
          selectedKey={filter}
          onSelectionChange={(k) => setFilter(k as TodoFilter)}
          variant="light"
          color="primary"
        >
          <Tab key="focus" title="今日焦点" />
          <Tab key="upcoming" title="即将到期" />
          <Tab key="high" title="高优先级" />
          <Tab key="all" title="全部" />
          <Tab key="completed" title="已完成" />
        </Tabs>
      </div>

      {/* Quick Add Row */}
      <div className="flex flex-col gap-2 rounded-xl bg-default-50/70 p-2.5 border border-default-200/60">
        <div className="flex items-center gap-2">
          <Input
            size="sm"
            variant="flat"
            value={newContent}
            onValueChange={setNewContent}
            placeholder="新增待办事项（回车快速创建，可带 #标签）..."
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleAddTodo();
              }
            }}
            className="flex-1"
          />
          <Button
            size="sm"
            color="primary"
            isLoading={creating}
            isDisabled={!newContent.trim()}
            onPress={handleAddTodo}
          >
            添加
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1">
            <span className="text-default-500">优先级:</span>
            {[0, 1, 2, 3].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setNewPriority(p)}
                className={`px-2 py-0.5 rounded-md border text-xs transition-all cursor-pointer ${
                  newPriority === p
                    ? 'border-primary bg-primary/15 text-primary font-semibold'
                    : 'border-default-200 text-default-500 hover:bg-default-100'
                }`}
              >
                {PRIORITY_META[p].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-default-500">截止:</span>
            <input
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
              className="px-2 py-0.5 rounded-md border border-default-200 bg-background text-xs"
            />
            {newDueDate && (
              <button
                type="button"
                onClick={() => setNewDueDate('')}
                className="text-default-400 hover:text-danger text-xs cursor-pointer"
              >
                清除
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            <span className="text-default-500">重复:</span>
            <select
              value={newRecurrence}
              onChange={(e) => setNewRecurrence(e.target.value as RecurrenceType)}
              className="px-2 py-0.5 rounded-md border border-default-200 bg-background text-xs"
            >
              {Object.entries(RECURRENCE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Todo List */}
      <div className={`flex flex-col gap-1.5 ${compact ? 'max-h-[340px]' : ''} overflow-y-auto pr-0.5`}>
        {loading ? (
          <div className="py-8 flex justify-center">
            <Spinner size="sm" />
          </div>
        ) : todos.length === 0 ? (
          <div className="py-8 text-center text-default-400 text-sm">
            {filter === 'focus'
              ? '今日焦点已清空，享受专注的一天！'
              : '当前筛选下暂无待办事项'}
          </div>
        ) : (
          todos.map((todo) => {
            const pMeta = PRIORITY_META[todo.priority ?? 0] || PRIORITY_META[0];
            const dueBadge = formatDueBadge(todo.dueDate, todo.isArchived);
            const firstLine = (todo.content || '').split('\n')[0];

            return (
              <div
                key={todo.id}
                className={`group flex items-start justify-between gap-2 rounded-xl px-3 py-2 border transition-all ${
                  todo.isArchived
                    ? 'border-default-100 bg-default-50/40 opacity-65'
                    : 'border-default-200/60 bg-background hover:border-primary/40'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <Checkbox
                    size="sm"
                    isSelected={!!todo.isArchived}
                    onValueChange={() => handleToggleComplete(todo)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm break-words ${
                        todo.isArchived ? 'line-through text-default-400' : 'text-foreground font-medium'
                      }`}
                    >
                      {todo.isTop && (
                        <Icon
                          icon="solar:pin-bold"
                          width={14}
                          height={14}
                          className="inline text-warning mr-1 -mt-0.5"
                        />
                      )}
                      {firstLine}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      {(todo.priority ?? 0) > 0 && (
                        <Chip size="sm" variant="flat" color={pMeta.color} className="h-5 text-[11px]">
                          {pMeta.label}
                        </Chip>
                      )}
                      {dueBadge && (
                        <Chip size="sm" variant="flat" color={dueBadge.color} className="h-5 text-[11px]">
                          {dueBadge.text}
                        </Chip>
                      )}
                      {todo.recurrence && todo.recurrence !== 'none' && (
                        <Chip size="sm" variant="bordered" className="h-5 text-[11px]">
                          ↻ {RECURRENCE_LABELS[todo.recurrence] || todo.recurrence}
                        </Chip>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                  <Tooltip content={todo.isTop ? '取消置顶' : '置顶焦点'}>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      onPress={() => handleTogglePin(todo)}
                      className="min-w-7 w-7 h-7"
                    >
                      <Icon
                        icon="solar:pin-linear"
                        width={15}
                        height={15}
                        className={todo.isTop ? 'text-warning' : 'text-default-400'}
                      />
                    </Button>
                  </Tooltip>
                  <Tooltip content="编辑待办">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      onPress={() => openEditModal(todo)}
                      className="min-w-7 w-7 h-7"
                    >
                      <Icon icon="hugeicons:edit-02" width={15} height={15} className="text-default-500" />
                    </Button>
                  </Tooltip>
                  <Tooltip content="删除">
                    <Button
                      isIconOnly
                      size="sm"
                      variant="light"
                      color="danger"
                      onPress={() => handleDeleteTodo(todo.id)}
                      className="min-w-7 w-7 h-7"
                    >
                      <Icon icon="hugeicons:delete-02" width={15} height={15} />
                    </Button>
                  </Tooltip>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Edit Modal */}
      <Modal isOpen={!!editingTodo} onOpenChange={(open) => !open && setEditingTodo(null)} size="md">
        <ModalContent>
          <ModalHeader className="text-base font-bold">编辑待办事项</ModalHeader>
          <ModalBody className="flex flex-col gap-3">
            <Input
              label="待办内容"
              value={editContent}
              onValueChange={setEditContent}
              placeholder="输入待办内容（支持 #标签）"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="优先级"
                selectedKeys={[String(editPriority)]}
                onSelectionChange={(keys) => {
                  const v = Array.from(keys)[0];
                  if (v !== undefined) setEditPriority(Number(v));
                }}
              >
                <SelectItem key="0">普通</SelectItem>
                <SelectItem key="1">低优</SelectItem>
                <SelectItem key="2">中优</SelectItem>
                <SelectItem key="3">高优</SelectItem>
              </Select>

              <Input
                type="date"
                label="截止日期"
                value={editDueDate}
                onValueChange={setEditDueDate}
              />

              <Select
                label="重复规则"
                selectedKeys={[editRecurrence]}
                onSelectionChange={(keys) => {
                  const v = Array.from(keys)[0];
                  if (v) setEditRecurrence(v as RecurrenceType);
                }}
              >
                <SelectItem key="none">不重复</SelectItem>
                <SelectItem key="daily">每天</SelectItem>
                <SelectItem key="weekdays">工作日</SelectItem>
                <SelectItem key="weekly">每周</SelectItem>
                <SelectItem key="monthly">每月</SelectItem>
              </Select>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button variant="light" onPress={() => setEditingTodo(null)}>
              取消
            </Button>
            <Button color="primary" isLoading={savingEdit} onPress={handleSaveEdit}>
              保存修改
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
};
