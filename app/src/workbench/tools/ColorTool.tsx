import React, { useState } from 'react';
import { Button, Input } from '@heroui/react';
import copy from 'copy-to-clipboard';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';
import { Icon } from '@/components/Common/Iconify/icons';

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const num = parseInt(full, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hn = ((h % 360) + 360) % 360 / 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  if (sn === 0) {
    const gray = Math.round(ln * 255);
    return { r: gray, g: gray, b: gray };
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  };
}

export const ColorTool: React.FC = () => {
  const [hex, setHex] = useState('#6366F1');
  const [rgb, setRgb] = useState({ r: 99, g: 102, b: 241 });
  const [hsl, setHsl] = useState({ h: 239, s: 84, l: 67 });
  const [swatches, setSwatches] = useState<string[]>(['#6366F1', '#10B981', '#F59E0B', '#EF4444', '#0EA5E9']);

  const applyHex = (nextHex: string, recordSwatch = false) => {
    setHex(nextHex);
    const parsed = hexToRgb(nextHex);
    if (parsed) {
      setRgb(parsed);
      setHsl(rgbToHsl(parsed.r, parsed.g, parsed.b));
      if (recordSwatch) {
        const norm = rgbToHex(parsed.r, parsed.g, parsed.b);
        setSwatches((prev) => [norm, ...prev.filter((c) => c !== norm)].slice(0, 10));
      }
    }
  };

  const applyRgb = (nextRgb: { r: number; g: number; b: number }) => {
    setRgb(nextRgb);
    const nextHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
    setHex(nextHex);
    setHsl(rgbToHsl(nextRgb.r, nextRgb.g, nextRgb.b));
  };

  const applyHsl = (nextHsl: { h: number; s: number; l: number }) => {
    setHsl(nextHsl);
    const nextRgb = hslToRgb(nextHsl.h, nextHsl.s, nextHsl.l);
    setRgb(nextRgb);
    setHex(rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b));
  };

  const supportsEyeDropper = typeof window !== 'undefined' && 'EyeDropper' in window;

  const handlePickScreenColor = async () => {
    if (!supportsEyeDropper) {
      RootStore.Get(ToastPlugin).error('当前浏览器不支持 EyeDropper 屏幕吸色（建议使用 Chrome / Edge）');
      return;
    }
    try {
      // @ts-ignore
      const dropper = new window.EyeDropper();
      const res = await dropper.open();
      if (res?.sRGBHex) {
        applyHex(res.sRGBHex.toUpperCase(), true);
      }
    } catch {
      // User cancelled picker
    }
  };

  const copyVal = (v: string) => {
    copy(v);
    RootStore.Get(ToastPlugin).success(`已复制：${v}`);
  };

  const rgbStr = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
  const hslStr = `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center gap-3">
        <label
          className="w-16 h-16 rounded-2xl border border-default-300 shadow-inner cursor-pointer shrink-0 overflow-hidden"
          style={{ backgroundColor: hexToRgb(hex) ? hex : '#000000' }}
        >
          <input
            type="color"
            value={hexToRgb(hex) ? rgbToHex(rgb.r, rgb.g, rgb.b) : '#000000'}
            onChange={(e) => applyHex(e.target.value.toUpperCase(), true)}
            className="opacity-0 w-full h-full cursor-pointer"
          />
        </label>

        <div className="flex flex-col gap-1.5 flex-1">
          <Button
            size="sm"
            color="primary"
            variant="flat"
            onPress={handlePickScreenColor}
            startContent={<Icon icon="solar:pipette-linear" width={16} height={16} />}
          >
            {supportsEyeDropper ? '屏幕吸管取色' : '屏幕取色（需 Chrome/Edge）'}
          </Button>
          <span className="text-[11px] text-default-400">点击左侧色块也可打开系统调色盘</span>
        </div>
      </div>

      {/* HEX */}
      <div className="flex items-end gap-2">
        <Input
          size="sm"
          label="HEX"
          value={hex}
          onValueChange={(v) => applyHex(v)}
          classNames={{ input: 'font-mono' }}
          className="flex-1"
        />
        <Button size="sm" variant="flat" onPress={() => copyVal(rgbToHex(rgb.r, rgb.g, rgb.b))}>
          复制
        </Button>
      </div>

      {/* RGB */}
      <div className="flex items-end gap-1.5">
        <Input
          size="sm"
          type="number"
          label="R"
          value={String(rgb.r)}
          onValueChange={(v) => applyRgb({ ...rgb, r: Number(v) || 0 })}
        />
        <Input
          size="sm"
          type="number"
          label="G"
          value={String(rgb.g)}
          onValueChange={(v) => applyRgb({ ...rgb, g: Number(v) || 0 })}
        />
        <Input
          size="sm"
          type="number"
          label="B"
          value={String(rgb.b)}
          onValueChange={(v) => applyRgb({ ...rgb, b: Number(v) || 0 })}
        />
        <Button size="sm" variant="flat" onPress={() => copyVal(rgbStr)}>
          复制
        </Button>
      </div>

      {/* HSL */}
      <div className="flex items-end gap-1.5">
        <Input
          size="sm"
          type="number"
          label="H (0-360)"
          value={String(hsl.h)}
          onValueChange={(v) => applyHsl({ ...hsl, h: Number(v) || 0 })}
        />
        <Input
          size="sm"
          type="number"
          label="S (%)"
          value={String(hsl.s)}
          onValueChange={(v) => applyHsl({ ...hsl, s: Number(v) || 0 })}
        />
        <Input
          size="sm"
          type="number"
          label="L (%)"
          value={String(hsl.l)}
          onValueChange={(v) => applyHsl({ ...hsl, l: Number(v) || 0 })}
        />
        <Button size="sm" variant="flat" onPress={() => copyVal(hslStr)}>
          复制
        </Button>
      </div>

      {/* Recent Swatches */}
      <div className="flex flex-col gap-1.5 pt-1">
        <span className="text-xs text-default-400">常用/最近色板</span>
        <div className="flex flex-wrap gap-2">
          {swatches.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => applyHex(c)}
              title={c}
              className="w-7 h-7 rounded-lg border border-default-300 cursor-pointer hover:scale-110 transition-transform"
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
