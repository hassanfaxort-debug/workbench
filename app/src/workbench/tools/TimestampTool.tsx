import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Select, SelectItem } from '@heroui/react';
import copy from 'copy-to-clipboard';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';

const TIMEZONES = [
  { key: 'Asia/Shanghai', label: '北京时间 (UTC+8)' },
  { key: 'UTC', label: 'UTC 标准时间' },
  { key: 'America/Los_Angeles', label: '美西时间 (Los Angeles)' },
  { key: 'America/New_York', label: '美东时间 (New York)' },
  { key: 'Europe/London', label: '伦敦时间 (London)' },
  { key: 'Asia/Tokyo', label: '东京时间 (UTC+9)' },
];

function formatInTz(ms: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(ms));
  } catch {
    return '无效时间戳';
  }
}

export const TimestampTool: React.FC = () => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [paused, setPaused] = useState(false);
  const [tz, setTz] = useState('Asia/Shanghai');

  const [tsInput, setTsInput] = useState(() => String(Math.floor(Date.now() / 1000)));
  const [dateInput, setDateInput] = useState(() => {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  });

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [paused]);

  const parsedTsResult = useMemo(() => {
    const raw = tsInput.trim();
    if (!raw || Number.isNaN(Number(raw))) return '请输入有效数字时间戳';
    const num = Number(raw);
    const ms = raw.length <= 10 ? num * 1000 : num;
    return `${formatInTz(ms, tz)}  (ISO: ${new Date(ms).toISOString()})`;
  }, [tsInput, tz]);

  const parsedDateResult = useMemo(() => {
    const raw = dateInput.trim();
    if (!raw) return null;
    const ms = Date.parse(raw.replace(' ', 'T'));
    if (Number.isNaN(ms)) return null;
    return { sec: Math.floor(ms / 1000), ms };
  }, [dateInput]);

  const copyText = (val: string) => {
    copy(val);
    RootStore.Get(ToastPlugin).success(`已复制：${val}`);
  };

  return (
    <div className="flex flex-col gap-4 text-sm">
      {/* Live Clock */}
      <div className="rounded-xl border border-default-200 p-3 bg-default-50/60 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-default-500">当前实时时间戳</span>
          <Button size="sm" variant="light" className="h-6 px-2 text-xs" onPress={() => setPaused(!paused)}>
            {paused ? '继续刷新' : '暂停'}
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div
            onClick={() => copyText(String(Math.floor(nowMs / 1000)))}
            className="rounded-lg bg-background p-2 border border-default-200 cursor-pointer hover:border-primary"
          >
            <div className="text-[11px] text-default-400">秒 (s) · 点击复制</div>
            <div className="font-mono font-bold text-primary">{Math.floor(nowMs / 1000)}</div>
          </div>
          <div
            onClick={() => copyText(String(nowMs))}
            className="rounded-lg bg-background p-2 border border-default-200 cursor-pointer hover:border-primary"
          >
            <div className="text-[11px] text-default-400">毫秒 (ms) · 点击复制</div>
            <div className="font-mono font-bold text-secondary">{nowMs}</div>
          </div>
        </div>
      </div>

      {/* Timezone selector */}
      <Select
        size="sm"
        label="目标显示时区"
        selectedKeys={[tz]}
        onSelectionChange={(keys) => {
          const v = Array.from(keys)[0];
          if (v) setTz(String(v));
        }}
      >
        {TIMEZONES.map((z) => (
          <SelectItem key={z.key}>{z.label}</SelectItem>
        ))}
      </Select>

      {/* Timestamp -> Date */}
      <div className="flex flex-col gap-2 rounded-xl border border-default-200 p-3">
        <div className="text-xs font-semibold text-default-600">时间戳 → 日期时间（自动识别 10 位秒 / 13 位毫秒）</div>
        <Input
          size="sm"
          value={tsInput}
          onValueChange={setTsInput}
          placeholder="输入 10 位或 13 位时间戳"
          classNames={{ input: 'font-mono' }}
        />
        <div
          onClick={() => copyText(parsedTsResult)}
          className="rounded-lg bg-default-50 p-2 text-xs font-mono break-all cursor-pointer hover:bg-default-100"
        >
          {parsedTsResult}
        </div>
      </div>

      {/* Date -> Timestamp */}
      <div className="flex flex-col gap-2 rounded-xl border border-default-200 p-3">
        <div className="text-xs font-semibold text-default-600">日期时间 → 时间戳</div>
        <Input
          size="sm"
          value={dateInput}
          onValueChange={setDateInput}
          placeholder="YYYY-MM-DD HH:mm:ss"
          classNames={{ input: 'font-mono' }}
        />
        {parsedDateResult ? (
          <div className="grid grid-cols-2 gap-2 text-xs font-mono">
            <div
              onClick={() => copyText(String(parsedDateResult.sec))}
              className="rounded-lg bg-default-50 p-2 cursor-pointer hover:bg-default-100"
            >
              秒：{parsedDateResult.sec}
            </div>
            <div
              onClick={() => copyText(String(parsedDateResult.ms))}
              className="rounded-lg bg-default-50 p-2 cursor-pointer hover:bg-default-100"
            >
              毫秒：{parsedDateResult.ms}
            </div>
          </div>
        ) : (
          <div className="text-xs text-danger">日期格式无法解析（示例：2026-12-06 12:30:00）</div>
        )}
      </div>
    </div>
  );
};
