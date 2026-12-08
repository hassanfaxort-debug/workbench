import React from 'react';
import { JsonTool } from './JsonTool';
import { TimestampTool } from './TimestampTool';
import { CodecTool } from './CodecTool';
import { QrCodeTool } from './QrCodeTool';
import { CalculatorTool } from './CalculatorTool';
import { ConverterTool } from './ConverterTool';
import { ColorTool } from './ColorTool';

export interface BuiltinToolDefinition {
  key: string;
  title: string;
  description: string;
  icon: string;
  keywords: string[];
  component: React.FC;
}

export const BUILTIN_TOOL_REGISTRY: BuiltinToolDefinition[] = [
  {
    key: 'json',
    title: 'JSON 格式化',
    description: 'JSON 格式化、压缩单行与语法错误校验',
    icon: 'solar:code-square-linear',
    keywords: ['json', 'format', '格式化', '压缩', '校验'],
    component: JsonTool,
  },
  {
    key: 'timestamp',
    title: '时间戳转换',
    description: '秒/毫秒时间戳与多时区日期双向转换',
    icon: 'solar:clock-circle-linear',
    keywords: ['timestamp', 'time', 'date', '时间戳', '日期', '时区'],
    component: TimestampTool,
  },
  {
    key: 'codec',
    title: 'Base64 / URL',
    description: 'UTF-8 Base64 与 URL 编码解码',
    icon: 'solar:transfer-horizontal-linear',
    keywords: ['base64', 'url', 'encode', 'decode', '编码', '解码'],
    component: CodecTool,
  },
  {
    key: 'qrcode',
    title: '二维码生成',
    description: '生成高清自定义颜色二维码并下载 PNG',
    icon: 'solar:qr-code-linear',
    keywords: ['qr', 'qrcode', '二维码', '扫码'],
    component: QrCodeTool,
  },
  {
    key: 'calculator',
    title: '科学计算器',
    description: '支持复杂算式、科学函数与历史记录回填',
    icon: 'solar:calculator-minimalistic-linear',
    keywords: ['calc', 'calculator', 'math', '计算器', '算式'],
    component: CalculatorTool,
  },
  {
    key: 'converter',
    title: '单位与汇率',
    description: '多币种实时汇率与长度/重量/温度/存储单位换算',
    icon: 'solar:dollar-minimalistic-linear',
    keywords: ['unit', 'currency', 'fx', '汇率', '单位', '换算', '美元', '人民币'],
    component: ConverterTool,
  },
  {
    key: 'color',
    title: '颜色与取色',
    description: 'HEX / RGB / HSL 互转与浏览器屏幕吸管取色',
    icon: 'solar:pallete-2-linear',
    keywords: ['color', 'hex', 'rgb', 'hsl', 'eyedropper', '颜色', '取色'],
    component: ColorTool,
  },
];

export const BUILTIN_TOOL_MAP = new Map(
  BUILTIN_TOOL_REGISTRY.map((item) => [item.key, item]),
);
