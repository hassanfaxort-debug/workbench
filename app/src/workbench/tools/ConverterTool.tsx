import React, { useEffect, useMemo, useState } from 'react';
import { Input, Select, SelectItem, Tab, Tabs } from '@heroui/react';
import { api } from '@/lib/trpc';

const UNIT_CATEGORIES: Record<
  string,
  { label: string; units: Record<string, { name: string; toBase: (v: number) => number; fromBase: (b: number) => number }> }
> = {
  length: {
    label: '长度',
    units: {
      m: { name: '米 (m)', toBase: (v) => v, fromBase: (b) => b },
      km: { name: '千米 (km)', toBase: (v) => v * 1000, fromBase: (b) => b / 1000 },
      cm: { name: '厘米 (cm)', toBase: (v) => v / 100, fromBase: (b) => b * 100 },
      mm: { name: '毫米 (mm)', toBase: (v) => v / 1000, fromBase: (b) => b * 1000 },
      in: { name: '英寸 (in)', toBase: (v) => v * 0.0254, fromBase: (b) => b / 0.0254 },
      ft: { name: '英尺 (ft)', toBase: (v) => v * 0.3048, fromBase: (b) => b / 0.3048 },
      mi: { name: '英里 (mi)', toBase: (v) => v * 1609.344, fromBase: (b) => b / 1609.344 },
    },
  },
  weight: {
    label: '重量',
    units: {
      kg: { name: '千克 (kg)', toBase: (v) => v, fromBase: (b) => b },
      g: { name: '克 (g)', toBase: (v) => v / 1000, fromBase: (b) => b * 1000 },
      jin: { name: '市斤', toBase: (v) => v * 0.5, fromBase: (b) => b / 0.5 },
      lb: { name: '磅 (lb)', toBase: (v) => v * 0.45359237, fromBase: (b) => b / 0.45359237 },
      oz: { name: '盎司 (oz)', toBase: (v) => v * 0.02834952, fromBase: (b) => b / 0.02834952 },
    },
  },
  temperature: {
    label: '温度',
    units: {
      c: { name: '摄氏度 (°C)', toBase: (v) => v, fromBase: (b) => b },
      f: { name: '华氏度 (°F)', toBase: (v) => ((v - 32) * 5) / 9, fromBase: (b) => (b * 9) / 5 + 32 },
      k: { name: '开尔文 (K)', toBase: (v) => v - 273.15, fromBase: (b) => b + 273.15 },
    },
  },
  storage: {
    label: '数据容量',
    units: {
      B: { name: 'Bytes (B)', toBase: (v) => v, fromBase: (b) => b },
      KB: { name: 'KB', toBase: (v) => v * 1024, fromBase: (b) => b / 1024 },
      MB: { name: 'MB', toBase: (v) => v * 1024 ** 2, fromBase: (b) => b / 1024 ** 2 },
      GB: { name: 'GB', toBase: (v) => v * 1024 ** 3, fromBase: (b) => b / 1024 ** 3 },
      TB: { name: 'TB', toBase: (v) => v * 1024 ** 4, fromBase: (b) => b / 1024 ** 4 },
    },
  },
};

const CURRENCIES = [
  { code: 'CNY', label: '人民币 (CNY)' },
  { code: 'USD', label: '美元 (USD)' },
  { code: 'HKD', label: '港币 (HKD)' },
  { code: 'EUR', label: '欧元 (EUR)' },
  { code: 'JPY', label: '日元 (JPY)' },
  { code: 'GBP', label: '英镑 (GBP)' },
  { code: 'SGD', label: '新加坡元 (SGD)' },
  { code: 'AUD', label: '澳元 (AUD)' },
  { code: 'CAD', label: '加元 (CAD)' },
  { code: 'KRW', label: '韩元 (KRW)' },
];

export const ConverterTool: React.FC = () => {
  const [tab, setTab] = useState<'fx' | 'unit'>('fx');

  // FX state
  const [ratesData, setRatesData] = useState<{
    rates: Record<string, number>;
    updatedAt: string;
    offlineFallback?: boolean;
  } | null>(null);
  const [fxAmount, setFxAmount] = useState('100');
  const [fromCur, setFromCur] = useState('USD');

  // Unit state
  const [unitCat, setUnitCat] = useState('length');
  const [unitVal, setUnitVal] = useState('1');
  const [fromUnit, setFromUnit] = useState('m');

  useEffect(() => {
    api.workbench.tools.exchangeRates.query().then((res) => setRatesData(res)).catch(() => {});
  }, []);

  useEffect(() => {
    const firstKey = Object.keys(UNIT_CATEGORIES[unitCat].units)[0];
    setFromUnit(firstKey);
  }, [unitCat]);

  const fxConversions = useMemo(() => {
    const num = Number(fxAmount);
    if (Number.isNaN(num) || !ratesData?.rates) return [];
    const baseRate = ratesData.rates[fromCur] || 1;
    const usdVal = num / baseRate;
    return CURRENCIES.filter((c) => c.code !== fromCur).map((c) => {
      const r = ratesData.rates[c.code] || 1;
      return {
        ...c,
        value: (usdVal * r).toFixed(c.code === 'JPY' || c.code === 'KRW' ? 2 : 4),
      };
    });
  }, [fxAmount, fromCur, ratesData]);

  const unitConversions = useMemo(() => {
    const num = Number(unitVal);
    const catObj = UNIT_CATEGORIES[unitCat];
    if (Number.isNaN(num) || !catObj || !catObj.units[fromUnit]) return [];
    const base = catObj.units[fromUnit].toBase(num);
    return Object.entries(catObj.units)
      .filter(([k]) => k !== fromUnit)
      .map(([k, u]) => ({
        key: k,
        name: u.name,
        value: Number(u.fromBase(base).toPrecision(8)).toString(),
      }));
  }, [unitCat, unitVal, fromUnit]);

  return (
    <div className="flex flex-col gap-3.5">
      <Tabs
        size="sm"
        color="primary"
        selectedKey={tab}
        onSelectionChange={(k) => setTab(k as 'fx' | 'unit')}
      >
        <Tab key="fx" title="实时汇率换算" />
        <Tab key="unit" title="常用单位换算" />
      </Tabs>

      {tab === 'fx' ? (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Input
              size="sm"
              type="number"
              label="金额"
              value={fxAmount}
              onValueChange={setFxAmount}
            />
            <Select
              size="sm"
              label="源币种"
              selectedKeys={[fromCur]}
              onSelectionChange={(keys) => {
                const v = Array.from(keys)[0];
                if (v) setFromCur(String(v));
              }}
            >
              {CURRENCIES.map((c) => (
                <SelectItem key={c.code}>{c.label}</SelectItem>
              ))}
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            {fxConversions.map((c) => (
              <div
                key={c.code}
                className="flex items-center justify-between rounded-xl border border-default-200/70 bg-default-50/50 px-3 py-2 text-xs"
              >
                <span className="text-default-600">{c.label}</span>
                <span className="font-mono font-bold text-sm">{c.value}</span>
              </div>
            ))}
          </div>

          {ratesData && (
            <div className="text-[11px] text-default-400">
              {ratesData.offlineFallback
                ? '当前使用离线参考汇率'
                : `汇率缓存更新时间：${new Date(ratesData.updatedAt).toLocaleString('zh-CN')}（每日自动更新）`}
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <Select
            size="sm"
            label="换算类别"
            selectedKeys={[unitCat]}
            onSelectionChange={(keys) => {
              const v = Array.from(keys)[0];
              if (v) setUnitCat(String(v));
            }}
          >
            {Object.entries(UNIT_CATEGORIES).map(([k, v]) => (
              <SelectItem key={k}>{v.label}</SelectItem>
            ))}
          </Select>

          <div className="grid grid-cols-2 gap-2">
            <Input
              size="sm"
              type="number"
              label="数值"
              value={unitVal}
              onValueChange={setUnitVal}
            />
            <Select
              size="sm"
              label="源单位"
              selectedKeys={[fromUnit]}
              onSelectionChange={(keys) => {
                const v = Array.from(keys)[0];
                if (v) setFromUnit(String(v));
              }}
            >
              {Object.entries(UNIT_CATEGORIES[unitCat].units).map(([k, u]) => (
                <SelectItem key={k}>{u.name}</SelectItem>
              ))}
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            {unitConversions.map((u) => (
              <div
                key={u.key}
                className="flex items-center justify-between rounded-xl border border-default-200/70 bg-default-50/50 px-3 py-2 text-xs"
              >
                <span className="text-default-600">{u.name}</span>
                <span className="font-mono font-bold text-sm">{u.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
