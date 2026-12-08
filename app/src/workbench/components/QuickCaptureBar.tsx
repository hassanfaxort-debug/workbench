import React, { useState } from 'react';
import { Button, Chip, Textarea } from '@heroui/react';
import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { NoteType } from '@shared/lib/types';
import { RootStore } from '@/store';
import { BlinkoStore } from '@/store/blinkoStore';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { useNavigate } from 'react-router-dom';
import dayjs from '@/lib/dayjs';

interface QuickCaptureBarProps {
  onCaptured?: () => void;
}

export const QuickCaptureBar: React.FC<QuickCaptureBarProps> = ({ onCaptured }) => {
  const navigate = useNavigate();
  const [content, setContent] = useState('');
  const [noteType, setNoteType] = useState<NoteType>(NoteType.BLINKO);
  const [saving, setSaving] = useState(false);

  const greeting = (() => {
    const h = dayjs().hour();
    if (h < 6) return '夜深了';
    if (h < 12) return '早上好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  })();

  const chineseDate = (() => {
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const d = dayjs();
    return `${d.format('YYYY年MM月DD日')} ${weekdays[d.day()]}`;
  })();

  const handleSave = async () => {
    const trimmed = content.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await api.notes.upsert.mutate({
        content: trimmed,
        type: noteType,
      });
      setContent('');
      const blinko = RootStore.Get(BlinkoStore);
      blinko.updateTicker++;
      RootStore.Get(ToastPlugin).success(
        noteType === NoteType.BLINKO ? '已记入闪念' : '已存入知识库笔记',
      );
      onCaptured?.();
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-default-200/70 bg-background/90 backdrop-blur-md p-4 md:p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5">
          <span className="text-lg md:text-xl font-bold tracking-tight">{greeting}</span>
          <Chip size="sm" variant="flat" color="default" className="text-xs font-medium">
            {chineseDate}
          </Chip>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Button
            size="sm"
            variant="flat"
            onPress={() => navigate('/?path=blinko')}
            startContent={<Icon icon="basil:lightning-outline" width={15} height={15} />}
          >
            闪念流
          </Button>
          <Button
            size="sm"
            variant="flat"
            onPress={() => navigate('/?path=notes')}
            startContent={<Icon icon="hugeicons:note" width={15} height={15} />}
          >
            知识库
          </Button>
          <Button
            size="sm"
            variant="flat"
            color="secondary"
            onPress={() => navigate('/ai')}
            startContent={<Icon icon="hugeicons:ai-magic" width={15} height={15} />}
          >
            AI 问答
          </Button>
          <Button
            size="sm"
            variant="flat"
            color="warning"
            onPress={() => navigate('/vault')}
            startContent={<Icon icon="solar:shield-keyhole-linear" width={15} height={15} />}
          >
            保险箱
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <Textarea
          minRows={2}
          maxRows={6}
          value={content}
          onValueChange={setContent}
          placeholder={
            noteType === NoteType.BLINKO
              ? '随手记下一条灵感、摘录或想法（支持 Markdown 与 #标签，⌘ + Enter 快速保存）...'
              : '撰写一篇结构化知识库笔记（支持 Markdown 与 #标签，自动进入 AI RAG 索引）...'
          }
          variant="bordered"
          classNames={{
            inputWrapper: 'bg-default-50/50 border-default-200 hover:border-primary/60',
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              handleSave();
            }
          }}
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant={noteType === NoteType.BLINKO ? 'solid' : 'light'}
              color={noteType === NoteType.BLINKO ? 'primary' : 'default'}
              onPress={() => setNoteType(NoteType.BLINKO)}
              className="h-7 text-xs px-2.5"
            >
              闪念卡片
            </Button>
            <Button
              size="sm"
              variant={noteType === NoteType.NOTE ? 'solid' : 'light'}
              color={noteType === NoteType.NOTE ? 'primary' : 'default'}
              onPress={() => setNoteType(NoteType.NOTE)}
              className="h-7 text-xs px-2.5"
            >
              长文笔记
            </Button>
            <span className="hidden sm:inline text-xs text-default-400 ml-1">
              输入 <code className="px-1 py-0.5 rounded bg-default-100">#标签名</code> 自动归类
            </span>
          </div>

          <Button
            size="sm"
            color="primary"
            isLoading={saving}
            isDisabled={!content.trim()}
            onPress={handleSave}
            endContent={<Icon icon="solar:plain-2-linear" width={15} height={15} />}
          >
            快速记录
          </Button>
        </div>
      </div>
    </div>
  );
};
