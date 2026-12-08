import React, { useState } from 'react';
import { Button, Input } from '@heroui/react';
import copy from 'copy-to-clipboard';
import { RootStore } from '@/store';
import { ToastPlugin } from '@/store/module/Toast/Toast';

// Safe recursive-descent math expression evaluator (no eval / Function)
function evaluateMath(expr: string): number {
  const s = expr.replace(/\s+/g, '').replace(/×/g, '*').replace(/÷/g, '/');
  if (!s) throw new Error('空表达式');
  let pos = 0;

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/' || s[pos] === '%')) {
      const op = s[pos++];
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('除数不能为 0');
        left /= right;
      } else left %= right;
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    if (pos < s.length && s[pos] === '^') {
      pos++;
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (s[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (s[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (s[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (s[pos] !== ')') throw new Error('括号不匹配');
      pos++;
      return val;
    }

    const fnMatch = s.slice(pos).match(/^(sqrt|sin|cos|tan|log|ln|abs|pi|e)/i);
    if (fnMatch) {
      const name = fnMatch[1].toLowerCase();
      pos += name.length;
      if (name === 'pi') return Math.PI;
      if (name === 'e') return Math.E;
      if (s[pos] !== '(') throw new Error(`函数 ${name} 后需跟括号`);
      pos++;
      const arg = parseExpr();
      if (s[pos] !== ')') throw new Error('括号不匹配');
      pos++;
      switch (name) {
        case 'sqrt': return Math.sqrt(arg);
        case 'sin': return Math.sin(arg);
        case 'cos': return Math.cos(arg);
        case 'tan': return Math.tan(arg);
        case 'log': return Math.log10(arg);
        case 'ln': return Math.log(arg);
        case 'abs': return Math.abs(arg);
      }
    }

    const numMatch = s.slice(pos).match(/^\d+(\.\d+)?/);
    if (!numMatch) throw new Error(`非法字符: "${s[pos] || '末尾'}"`);
    pos += numMatch[0].length;
    return Number(numMatch[0]);
  };

  const result = parseExpr();
  if (pos < s.length) throw new Error(`多余字符: "${s.slice(pos)}"`);
  if (!Number.isFinite(result)) throw new Error('计算结果溢出或非法');
  return Number(result.toPrecision(12));
}

const KEYS = [
  '(', ')', '^', '/',
  '7', '8', '9', '*',
  '4', '5', '6', '-',
  '1', '2', '3', '+',
  '0', '.', '%', '=',
];

export const CalculatorTool: React.FC = () => {
  const [expr, setExpr] = useState('');
  const [result, setResult] = useState<string>('');
  const [history, setHistory] = useState<Array<{ expr: string; res: string }>>([]);

  const runCalc = () => {
    if (!expr.trim()) return;
    try {
      const val = String(evaluateMath(expr));
      setResult(val);
      setHistory((prev) => [{ expr: expr.trim(), res: val }, ...prev.slice(0, 19)]);
    } catch (err: any) {
      setResult(`错误：${err?.message || '非法表达式'}`);
    }
  };

  const appendToken = (t: string) => {
    if (t === '=') {
      runCalc();
      return;
    }
    setExpr((prev) => prev + t);
  };

  return (
    <div className="flex flex-col gap-3">
      <Input
        label="数学表达式（支持 + - * / % ^ 括号 及 sqrt/sin/cos/log/pi）"
        value={expr}
        onValueChange={setExpr}
        placeholder="例如：(1280 * 1.13) / 12 + sqrt(144)"
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            runCalc();
          }
        }}
        classNames={{ input: 'font-mono text-sm' }}
      />

      {result && (
        <div
          onClick={() => {
            if (!result.startsWith('错误')) {
              copy(result);
              RootStore.Get(ToastPlugin).success(`已复制结果：${result}`);
            }
          }}
          className="rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 flex items-center justify-between cursor-pointer"
        >
          <span className="text-xs text-default-500">结果（点击复制）</span>
          <span className="font-mono font-bold text-lg text-primary">{result}</span>
        </div>
      )}

      <div className="grid grid-cols-4 gap-1.5">
        {KEYS.map((k) => (
          <Button
            key={k}
            size="sm"
            color={k === '=' ? 'primary' : 'default'}
            variant={k === '=' ? 'solid' : 'flat'}
            onPress={() => appendToken(k)}
            className="font-mono font-bold text-sm"
          >
            {k}
          </Button>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <Button size="sm" variant="light" onPress={() => setExpr((p) => p.slice(0, -1))}>
          退格 ⌫
        </Button>
        <Button size="sm" variant="light" color="danger" onPress={() => { setExpr(''); setResult(''); }}>
          清空 AC
        </Button>
      </div>

      {history.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-default-200 pt-2.5">
          <div className="flex items-center justify-between text-xs text-default-400">
            <span>计算历史（点击回填）</span>
            <button
              type="button"
              onClick={() => setHistory([])}
              className="hover:text-danger cursor-pointer"
            >
              清空历史
            </button>
          </div>
          <div className="max-h-[180px] overflow-y-auto flex flex-col gap-1">
            {history.map((h, i) => (
              <div
                key={i}
                onClick={() => {
                  setExpr(h.expr);
                  setResult(h.res);
                }}
                className="flex items-center justify-between rounded-lg bg-default-50 hover:bg-default-100 px-2.5 py-1.5 text-xs font-mono cursor-pointer"
              >
                <span className="truncate text-default-600">{h.expr}</span>
                <span className="font-bold text-foreground ml-2">= {h.res}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
