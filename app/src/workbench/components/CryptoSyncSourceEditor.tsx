import React from 'react';
import { Input } from '@heroui/react';
import {
  CRYPTO_SYNC_SOURCE_PRESETS,
  type CryptoAssetSyncConfig,
  type CryptoSyncProtocol,
  type CryptoSyncSourcePreset,
} from '../../../../shared/workbench/cryptoTracker';

interface CryptoSyncSourceEditorProps {
  value: CryptoAssetSyncConfig;
  onChange: (next: CryptoAssetSyncConfig, presetMeta?: CryptoSyncSourcePreset) => void;
  allowAuto?: boolean;
  compact?: boolean;
}

const PROTOCOL_LABELS: Record<CryptoSyncProtocol, string> = {
  auto: '自动识别（按币种代号与网络）',
  btc_esplora: 'Bitcoin / Esplora (Mempool / Blockstream / 自建)',
  evm_blockscout: 'EVM 浏览器 API (Blockscout v2 · ETH/ERC-20)',
  evm_rpc: '通用 EVM JSON-RPC (Arbitrum / Base / BSC / Polygon)',
  tron_trongrid: '波场 TRON / TRC-20 (TronGrid v1)',
  solana_rpc: 'Solana / SPL 代币 (Solana JSON-RPC)',
  manual: '仅手动记账（不连接链上）',
};

export const CryptoSyncSourceEditor: React.FC<CryptoSyncSourceEditorProps> = ({
  value,
  onChange,
  allowAuto = true,
  compact = false,
}) => {
  const protocol = value.protocol || 'auto';
  const showEndpoints = protocol !== 'auto' && protocol !== 'manual';
  const showContract =
    protocol === 'evm_blockscout' ||
    protocol === 'evm_rpc' ||
    protocol === 'tron_trongrid' ||
    protocol === 'solana_rpc';

  const handleApplyPreset = (presetId: string) => {
    const found = CRYPTO_SYNC_SOURCE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    onChange({ ...found.syncConfig }, found);
  };

  return (
    <div
      className={`rounded-xl border border-default-200/90 bg-default-50/70 flex flex-col gap-2 ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-foreground">
          链上追踪数据源配置（支持预置或自填节点 / 合约）
        </span>

        <select
          aria-label="选择追踪来源快捷预设"
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) {
              handleApplyPreset(e.target.value);
              e.target.value = '';
            }
          }}
          className="h-7 px-2 rounded-lg border border-primary/40 bg-primary/5 text-[11px] font-medium text-primary outline-none cursor-pointer max-w-[260px]"
        >
          <option value="">✨ 一键套用常用预设（含各链 USDC）...</option>
          {CRYPTO_SYNC_SOURCE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-desc">同步协议</span>
          <select
            aria-label="同步协议"
            value={protocol}
            onChange={(e) =>
              onChange({
                ...value,
                protocol: e.target.value as CryptoSyncProtocol,
              })
            }
            className="h-8 px-2 rounded-lg border border-default-200 bg-background text-xs outline-none focus:border-primary cursor-pointer"
          >
            {(Object.keys(PROTOCOL_LABELS) as CryptoSyncProtocol[])
              .filter((k) => allowAuto || k !== 'auto')
              .map((k) => (
                <option key={k} value={k}>
                  {PROTOCOL_LABELS[k]}
                </option>
              ))}
          </select>
        </div>

        {showEndpoints && (
          <Input
            size="sm"
            label="API / RPC 接口 URL"
            placeholder={
              protocol === 'btc_esplora'
                ? '默认 https://mempool.space/api'
                : protocol === 'evm_blockscout'
                  ? 'https://eth.blockscout.com/api/v2'
                  : protocol === 'tron_trongrid'
                    ? 'https://api.trongrid.io/v1'
                    : protocol === 'solana_rpc'
                      ? 'https://api.mainnet-beta.solana.com'
                      : 'https://arb1.arbitrum.io/rpc'
            }
            value={value.apiUrl ?? ''}
            onValueChange={(v) => onChange({ ...value, apiUrl: v })}
            className="font-mono"
          />
        )}
      </div>

      {showContract && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Input
            size="sm"
            label="代币合约 / Mint 地址（原生币留空）"
            placeholder="例如 USDC ERC-20: 0xA0b86991... / TRC-20: TEkxiTeh..."
            value={value.contractAddress ?? ''}
            onValueChange={(v) => onChange({ ...value, contractAddress: v })}
            className="font-mono"
          />
          <Input
            size="sm"
            label="浏览器地址前缀（选填）"
            placeholder="例如 https://etherscan.io/address/"
            value={value.explorerBaseUrl ?? ''}
            onValueChange={(v) => onChange({ ...value, explorerBaseUrl: v })}
            className="font-mono"
          />
        </div>
      )}

      {showEndpoints && (
        <Input
          size="sm"
          label="API Key / Auth Token（选填，私有节点或 TronGrid Pro 使用）"
          placeholder="公网免费接口通常无需填写"
          value={value.apiKey ?? ''}
          onValueChange={(v) => onChange({ ...value, apiKey: v })}
          className="font-mono"
        />
      )}
    </div>
  );
};
