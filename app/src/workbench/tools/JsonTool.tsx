import React, { useState } from 'react';
import { Button, Chip, Textarea } from '@heroui/react';
import copy from 'copy-to-clipboard';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';

export const JsonTool: React.FC = () => {
  const [input, setInput] = useState('{\n  "workbench": "Blinko",\n  "features": ["RSS", "Todo", "Vault", "Tools"]\n}');
  const [indent, setIndent] = useState<2 | 4>(2);
  const [error, setError] = useState<string | null>(null);
  const [validMsg, setValidMsg] = useState<string | null>('JSON 格式合法');

  const validateAndFormat = (spaces?: number) => {
    try {
      const parsed = JSON.parse(input);
      setError(null);
      setValidMsg('JSON 格式校验通过');
      if (spaces !== undefined) {
        setInput(JSON.stringify(parsed, null, spaces));
      }
    } catch (err: any) {
      setValidMsg(null);
      setError(err?.message || '无效的 JSON 语法');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" color="primary" onPress={() => validateAndFormat(indent)}>
          格式化 ({indent} 空格)
        </Button>
        <Button
          size="sm"
          variant="flat"
          onPress={() => {
            const next = indent === 2 ? 4 : 2;
            setIndent(next);
            validateAndFormat(next);
          }}
        >
          切换 2/4 缩进
        </Button>
        <Button size="sm" variant="flat" onPress={() => validateAndFormat(0)}>
          压缩单行
        </Button>
        <Button size="sm" variant="flat" color="secondary" onPress={() => validateAndFormat()}>
          仅校验
        </Button>
        <Button
          size="sm"
          variant="flat"
          onPress={() => {
            copy(input);
            RootStore.Get(ToastPlugin).success('已复制 JSON');
          }}
        >
          复制
        </Button>
        <Button size="sm" variant="light" color="danger" onPress={() => { setInput(''); setError(null); setValidMsg(null); }}>
          清空
        </Button>
      </div>

      {error && (
        <Chip color="danger" variant="flat" className="max-w-full whitespace-normal h-auto py-1 text-xs">
          语法错误：{error}
        </Chip>
      )}
      {!error && validMsg && input.trim() && (
        <Chip color="success" variant="flat" size="sm" className="text-xs">
          ✓ {validMsg}
        </Chip>
      )}

      <Textarea
        minRows={14}
        maxRows={24}
        value={input}
        onValueChange={(v) => {
          setInput(v);
          setError(null);
          setValidMsg(null);
        }}
        placeholder="粘贴或输入 JSON 字符串..."
        classNames={{ input: 'font-mono text-xs leading-relaxed' }}
      />
    </div>
  );
};
