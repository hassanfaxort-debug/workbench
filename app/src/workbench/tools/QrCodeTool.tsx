import React, { useRef, useState } from 'react';
import { Button, Input, Select, SelectItem, Textarea } from '@heroui/react';
import { QRCodeCanvas } from 'qrcode.react';

export const QrCodeTool: React.FC = () => {
  const [text, setText] = useState('https://github.com');
  const [size, setSize] = useState(220);
  const [level, setLevel] = useState<'L' | 'M' | 'Q' | 'H'>('M');
  const [fgColor, setFgColor] = useState('#111827');
  const [bgColor, setBgColor] = useState('#ffffff');
  const wrapRef = useRef<HTMLDivElement>(null);

  const handleDownload = () => {
    const canvas = wrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `qrcode-${Date.now()}.png`;
    a.click();
  };

  return (
    <div className="flex flex-col gap-3.5">
      <Textarea
        label="二维码内容（网址或文本）"
        minRows={3}
        value={text}
        onValueChange={setText}
        placeholder="输入需要生成二维码的链接或文字..."
      />

      <div className="grid grid-cols-2 gap-2.5">
        <Input
          type="number"
          size="sm"
          label="像素尺寸"
          value={String(size)}
          onValueChange={(v) => setSize(Math.min(512, Math.max(120, Number(v) || 220)))}
        />
        <Select
          size="sm"
          label="容错级别"
          selectedKeys={[level]}
          onSelectionChange={(keys) => {
            const v = Array.from(keys)[0];
            if (v) setLevel(v as any);
          }}
        >
          <SelectItem key="L">L (7%)</SelectItem>
          <SelectItem key="M">M (15%)</SelectItem>
          <SelectItem key="Q">Q (25%)</SelectItem>
          <SelectItem key="H">H (30%)</SelectItem>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-xs">
        <label className="flex items-center justify-between rounded-xl border border-default-200 px-3 py-2">
          <span>前景色</span>
          <input type="color" value={fgColor} onChange={(e) => setFgColor(e.target.value)} />
        </label>
        <label className="flex items-center justify-between rounded-xl border border-default-200 px-3 py-2">
          <span>背景色</span>
          <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
        </label>
      </div>

      <div
        ref={wrapRef}
        className="flex flex-col items-center justify-center rounded-2xl border border-default-200 bg-white p-5 gap-3"
      >
        <QRCodeCanvas
          value={text || ' '}
          size={size}
          level={level}
          fgColor={fgColor}
          bgColor={bgColor}
          includeMargin
        />
      </div>

      <Button color="primary" onPress={handleDownload} isDisabled={!text.trim()}>
        下载二维码图片 (PNG)
      </Button>
    </div>
  );
};
