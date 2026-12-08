import React, { useState } from 'react';
import { Button, Tab, Tabs, Textarea } from '@heroui/react';
import copy from 'copy-to-clipboard';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64: string): string {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export const CodecTool: React.FC = () => {
  const [mode, setMode] = useState<'base64' | 'url'>('base64');
  const [source, setSource] = useState('');
  const [output, setOutput] = useState('');

  const handleEncode = () => {
    try {
      setOutput(mode === 'base64' ? utf8ToBase64(source) : encodeURIComponent(source));
    } catch (err: any) {
      RootStore.Get(ToastPlugin).error(err?.message || '编码失败');
    }
  };

  const handleDecode = () => {
    try {
      setOutput(mode === 'base64' ? base64ToUtf8(source) : decodeURIComponent(source));
    } catch {
      RootStore.Get(ToastPlugin).error('解码失败：请检查输入内容是否为合法编码格式');
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Tabs
        size="sm"
        selectedKey={mode}
        onSelectionChange={(k) => setMode(k as 'base64' | 'url')}
        color="primary"
      >
        <Tab key="base64" title="Base64 编解码 (UTF-8)" />
        <Tab key="url" title="URL 编解码" />
      </Tabs>

      <Textarea
        label="输入内容"
        minRows={5}
        value={source}
        onValueChange={setSource}
        placeholder={mode === 'base64' ? '输入原始文本或 Base64 密文...' : '输入原始 URL 或编码后的字符串...'}
        classNames={{ input: 'font-mono text-xs' }}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" color="primary" onPress={handleEncode}>
          编码 ↓
        </Button>
        <Button size="sm" color="secondary" variant="flat" onPress={handleDecode}>
          解码 ↓
        </Button>
        <Button
          size="sm"
          variant="flat"
          onPress={() => {
            setSource(output);
            setOutput('');
          }}
          isDisabled={!output}
        >
          结果上移 ⇅
        </Button>
        <Button
          size="sm"
          variant="flat"
          isDisabled={!output}
          onPress={() => {
            copy(output);
            RootStore.Get(ToastPlugin).success('已复制结果');
          }}
        >
          复制结果
        </Button>
      </div>

      <Textarea
        label="转换结果"
        minRows={5}
        readOnly
        value={output}
        placeholder="转换结果将显示在这里..."
        classNames={{ input: 'font-mono text-xs' }}
      />
    </div>
  );
};
