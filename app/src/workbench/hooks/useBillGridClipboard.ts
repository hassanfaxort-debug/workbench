import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import copyToClipboard from 'copy-to-clipboard';
import toast from 'react-hot-toast';
import {
  applySheetClipboardPaste,
  extractSheetSelectionBuffer,
  parseClipboardGridText,
  parseInternalClipboardJson,
  WORKBENCH_CLIPBOARD_MIME,
  type BillColumn,
  type BillRow,
  type BillViewPrefs,
  type SheetCellBounds,
  type SheetClipboardBuffer,
  type SheetEvalResult,
  type SheetPasteResult,
} from '../../../../shared/workbench/sheetFormula';

export interface ClipboardMarqueeState {
  bounds: SheetCellBounds;
  isCut: boolean;
  sheetId: string | null;
}

export interface UseBillGridClipboardOptions {
  gridRef: React.RefObject<HTMLDivElement | null>;
  columns: BillColumn[];
  rows: BillRow[];
  evaluated: SheetEvalResult;
  selectionBounds: SheetCellBounds;
  viewPrefs: BillViewPrefs;
  currentSheetId?: string | null;
  canEdit: boolean;
  editingCell: { r: number; c: number } | null;
  isDisabled?: boolean;
  maskHiddenCellsOnCopy?: boolean;
  skipMaskedTargetsOnPaste?: boolean;
  onCommitPaste: (
    result: SheetPasteResult,
    isCut: boolean,
    sourceBuffer: SheetClipboardBuffer | null,
  ) => void;
  onSelectAll?: () => void;
  onUserActivity?: () => void;
}

// Module-level shared buffer preserves formulas across sheet/tab switches in the same SPA session.
let sharedClipboardBuffer: SheetClipboardBuffer | null = null;

function isExternalEditableElement(el: EventTarget | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.hasAttribute('data-wb-clip-proxy')) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest('input, textarea, select, [contenteditable="true"]'));
}

function isModalDialogOpen(): boolean {
  return Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));
}

function raceTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => {
      window.setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

async function readClipboardTextIfPermitted(): Promise<string | null> {
  if (!navigator.clipboard?.readText) return null;
  // Query permission first so browsers/headless runtimes never block or hang on a hidden prompt.
  if (navigator.permissions?.query) {
    try {
      const status = await raceTimeout(
        navigator.permissions.query({ name: 'clipboard-read' as PermissionName }),
        150,
        null as PermissionStatus | null,
      );
      if (!status || status.state !== 'granted') {
        return null;
      }
    } catch {
      return null;
    }
  } else {
    return null;
  }

  try {
    return await raceTimeout(navigator.clipboard.readText(), 250, null);
  } catch {
    return null;
  }
}

export function useBillGridClipboard(options: UseBillGridClipboardOptions) {
  const {
    gridRef,
    columns,
    rows,
    evaluated,
    selectionBounds,
    viewPrefs,
    currentSheetId = null,
    canEdit,
    editingCell,
    isDisabled = false,
    maskHiddenCellsOnCopy = false,
    skipMaskedTargetsOnPaste = false,
    onCommitPaste,
    onSelectAll,
    onUserActivity,
  } = options;

  const proxyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preparedBufferRef = useRef<SheetClipboardBuffer | null>(null);
  const [clipboardMarquee, setClipboardMarquee] =
    useState<ClipboardMarqueeState | null>(null);

  const pendingFallbackTimerRef = useRef<number | null>(null);
  const lastNativeOpRef = useRef<{ op: 'copy' | 'cut' | 'paste'; at: number }>({
    op: 'copy',
    at: 0,
  });

  const latestRef = useRef({
    columns,
    rows,
    evaluated,
    selectionBounds,
    viewPrefs,
    currentSheetId,
    canEdit,
    editingCell,
    isDisabled,
    maskHiddenCellsOnCopy,
    skipMaskedTargetsOnPaste,
    onCommitPaste,
    onSelectAll,
    onUserActivity,
  });
  latestRef.current = {
    columns,
    rows,
    evaluated,
    selectionBounds,
    viewPrefs,
    currentSheetId,
    canEdit,
    editingCell,
    isDisabled,
    maskHiddenCellsOnCopy,
    skipMaskedTargetsOnPaste,
    onCommitPaste,
    onSelectAll,
    onUserActivity,
  };

  useEffect(() => {
    const proxy = document.createElement('textarea');
    proxy.setAttribute('aria-hidden', 'true');
    proxy.setAttribute('data-wb-clip-proxy', 'true');
    proxy.tabIndex = -1;
    proxy.style.cssText =
      'position:fixed;top:0;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
    document.body.appendChild(proxy);
    proxyTextareaRef.current = proxy;
    return () => {
      proxyTextareaRef.current = null;
      proxy.remove();
    };
  }, []);

  const restoreGridFocusIfProxied = useCallback(() => {
    const proxy = proxyTextareaRef.current;
    if (proxy && document.activeElement === proxy) {
      gridRef.current?.focus({ preventScroll: true });
    }
  }, [gridRef]);

  const clearPendingFallback = useCallback(() => {
    if (pendingFallbackTimerRef.current !== null) {
      window.clearTimeout(pendingFallbackTimerRef.current);
      pendingFallbackTimerRef.current = null;
    }
  }, []);

  const canInterceptGridClipboard = useCallback(
    (target: EventTarget | null, checkTextSelection: boolean): boolean => {
      const curr = latestRef.current;
      if (curr.isDisabled || curr.editingCell) return false;
      if (isModalDialogOpen()) return false;
      if (
        isExternalEditableElement(target) ||
        isExternalEditableElement(document.activeElement)
      ) {
        return false;
      }

      if (checkTextSelection) {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.toString().length > 0) {
          const anchorNode = sel.anchorNode;
          const insideProxy = Boolean(
            anchorNode && proxyTextareaRef.current?.contains(anchorNode),
          );
          const insideGrid = Boolean(
            anchorNode && gridRef.current?.contains(anchorNode),
          );
          if (!insideGrid && !insideProxy) return false;
        }
      }
      return true;
    },
    [gridRef],
  );

  const buildSelectionBuffer = useCallback((isCut: boolean): SheetClipboardBuffer | null => {
    const curr = latestRef.current;
    return extractSheetSelectionBuffer(
      curr.columns,
      curr.rows,
      curr.evaluated,
      curr.selectionBounds,
      {
        hiddenRowIds: curr.viewPrefs.hiddenRowIds,
        hiddenColIds: curr.viewPrefs.hiddenColIds,
        hiddenCellKeys: curr.viewPrefs.hiddenCellKeys,
        maskHiddenCells: curr.maskHiddenCellsOnCopy,
        isCut,
        sourceSheetId: curr.currentSheetId,
      },
    );
  }, []);

  const commitCopyOrCutBuffer = useCallback(
    (buf: SheetClipboardBuffer, isCut: boolean, nativeEvent?: ClipboardEvent): boolean => {
      const curr = latestRef.current;
      curr.onUserActivity?.();
      sharedClipboardBuffer = buf;
      preparedBufferRef.current = null;
      setClipboardMarquee({
        bounds: buf.sourceBounds,
        isCut,
        sheetId: curr.currentSheetId ?? null,
      });

      if (nativeEvent?.clipboardData) {
        nativeEvent.preventDefault();
        nativeEvent.clipboardData.setData('text/plain', buf.tsvText);
        try {
          nativeEvent.clipboardData.setData(
            WORKBENCH_CLIPBOARD_MIME,
            JSON.stringify(buf),
          );
        } catch {
          // Some browsers restrict custom MIME types; sharedClipboardBuffer + TSV still preserve formulas.
        }
      } else {
        const writeFallback = () => {
          copyToClipboard(buf.tsvText);
          restoreGridFocusIfProxied();
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(buf.tsvText).catch(writeFallback);
        } else {
          writeFallback();
        }
      }

      restoreGridFocusIfProxied();

      const rowCount = buf.rows.length;
      const colCount = buf.rows[0]?.length ?? 0;
      const totalCells = rowCount * colCount;
      const shapeSuffix =
        rowCount > 1 || colCount > 1 ? ` (${rowCount}×${colCount})` : '';
      toast.success(
        `已${isCut ? '剪切' : '复制'} ${totalCells} 个单元格${shapeSuffix}`,
      );
      return true;
    },
    [restoreGridFocusIfProxied],
  );

  const executeCopyOrCut = useCallback(
    (isCut: boolean, nativeEvent?: ClipboardEvent): boolean => {
      const curr = latestRef.current;
      if (isCut && !curr.canEdit) {
        toast.error('当前为只读模式，不可剪切单元格');
        return false;
      }

      const buf = preparedBufferRef.current ?? buildSelectionBuffer(isCut);
      if (!buf) {
        toast.error('当前选区没有可复制的可见单元格');
        return false;
      }
      return commitCopyOrCutBuffer(buf, isCut, nativeEvent);
    },
    [buildSelectionBuffer, commitCopyOrCutBuffer],
  );

  const finalizePaste = useCallback(
    (
      pasteSource:
        | { kind: 'internal'; buffer: SheetClipboardBuffer }
        | { kind: 'text'; grid: string[][] },
    ) => {
      const curr = latestRef.current;
      if (!curr.canEdit) {
        toast.error('当前为只读模式，无法粘贴修改');
        return;
      }

      const result = applySheetClipboardPaste(
        curr.columns,
        curr.rows,
        curr.selectionBounds,
        pasteSource,
        {
          hiddenRowIds: curr.viewPrefs.hiddenRowIds,
          hiddenColIds: curr.viewPrefs.hiddenColIds,
          hiddenCellKeys: curr.viewPrefs.hiddenCellKeys,
          skipMaskedTargets: curr.skipMaskedTargetsOnPaste,
          currentSheetId: curr.currentSheetId,
        },
      );

      if (!result) return;
      if (result.appliedCount === 0 && result.skippedMaskedCount > 0) {
        toast.error('目标区域为已隐藏保护的单元格，无法粘贴覆盖');
        return;
      }
      if (result.appliedCount === 0) return;

      curr.onUserActivity?.();
      const sourceBuf =
        pasteSource.kind === 'internal' ? pasteSource.buffer : null;
      const wasCut = Boolean(sourceBuf?.isCut);

      curr.onCommitPaste(result, wasCut, sourceBuf);

      if (wasCut) {
        setClipboardMarquee(null);
        if (sharedClipboardBuffer) {
          sharedClipboardBuffer = {
            ...sharedClipboardBuffer,
            isCut: false,
          };
        }
      }

      const extras: string[] = [];
      if (result.addedRowCount > 0) {
        extras.push(`新增 ${result.addedRowCount} 行`);
      }
      if (result.skippedMaskedCount > 0) {
        extras.push(`跳过 ${result.skippedMaskedCount} 个隐藏单元格`);
      }
      if (result.ignoredColsCount > 0) {
        extras.push('超出右侧列部分已忽略');
      }
      toast.success(
        `已粘贴 ${result.appliedCount} 个单元格${extras.length > 0 ? `（${extras.join('，')}）` : ''}`,
      );
    },
    [],
  );

  const executePasteFromNativeEvent = useCallback(
    (e: ClipboardEvent) => {
      const cd = e.clipboardData;
      if (!cd) {
        restoreGridFocusIfProxied();
        return;
      }
      const customRaw = cd.getData(WORKBENCH_CLIPBOARD_MIME);
      const plainText = cd.getData('text/plain');

      if (customRaw) {
        const parsed = parseInternalClipboardJson(customRaw);
        if (parsed && (!plainText || plainText === parsed.tsvText)) {
          e.preventDefault();
          restoreGridFocusIfProxied();
          finalizePaste({ kind: 'internal', buffer: parsed });
          return;
        }
      }

      if (
        sharedClipboardBuffer &&
        (plainText === sharedClipboardBuffer.tsvText || !plainText)
      ) {
        e.preventDefault();
        restoreGridFocusIfProxied();
        finalizePaste({ kind: 'internal', buffer: sharedClipboardBuffer });
        return;
      }

      const grid = parseClipboardGridText(plainText);
      if (grid.length > 0) {
        e.preventDefault();
        restoreGridFocusIfProxied();
        finalizePaste({ kind: 'text', grid });
        return;
      }

      restoreGridFocusIfProxied();
    },
    [finalizePaste, restoreGridFocusIfProxied],
  );

  const executePasteFallback = useCallback(async () => {
    const curr = latestRef.current;
    restoreGridFocusIfProxied();

    if (!curr.canEdit) {
      toast.error('当前为只读模式，无法粘贴修改');
      return;
    }

    // Check if the browser inserted text directly into the hidden proxy textarea before restoring focus
    const proxy = proxyTextareaRef.current;
    if (proxy && proxy.value) {
      const proxyVal = proxy.value;
      proxy.value = '';
      if (
        sharedClipboardBuffer &&
        proxyVal === sharedClipboardBuffer.tsvText
      ) {
        finalizePaste({ kind: 'internal', buffer: sharedClipboardBuffer });
        return;
      }
      const grid = parseClipboardGridText(proxyVal);
      if (grid.length > 0) {
        finalizePaste({ kind: 'text', grid });
        return;
      }
    }

    // Safely read system clipboard only if permission is already granted (no hangs or popups)
    const plainText = await readClipboardTextIfPermitted();
    if (plainText !== null) {
      if (
        sharedClipboardBuffer &&
        plainText === sharedClipboardBuffer.tsvText
      ) {
        finalizePaste({ kind: 'internal', buffer: sharedClipboardBuffer });
        return;
      }
      const grid = parseClipboardGridText(plainText);
      if (grid.length > 0) {
        finalizePaste({ kind: 'text', grid });
        return;
      }
    }

    if (sharedClipboardBuffer) {
      finalizePaste({ kind: 'internal', buffer: sharedClipboardBuffer });
      return;
    }

    toast('请先复制单元格或使用 ⌘/Ctrl+V 粘贴系统剪贴板文本');
  }, [finalizePaste, restoreGridFocusIfProxied]);

  const clearClipboardMarquee = useCallback(() => {
    setClipboardMarquee(null);
    preparedBufferRef.current = null;
    if (sharedClipboardBuffer?.isCut) {
      sharedClipboardBuffer = { ...sharedClipboardBuffer, isCut: false };
    }
  }, []);

  useEffect(() => {
    const onNativeCopy = (e: ClipboardEvent) => {
      if (!canInterceptGridClipboard(e.target, true)) return;
      clearPendingFallback();
      lastNativeOpRef.current = { op: 'copy', at: performance.now() };
      executeCopyOrCut(false, e);
    };

    const onNativeCut = (e: ClipboardEvent) => {
      if (!canInterceptGridClipboard(e.target, true)) return;
      clearPendingFallback();
      lastNativeOpRef.current = { op: 'cut', at: performance.now() };
      executeCopyOrCut(true, e);
    };

    const onNativePaste = (e: ClipboardEvent) => {
      if (!canInterceptGridClipboard(e.target, false)) return;
      clearPendingFallback();
      lastNativeOpRef.current = { op: 'paste', at: performance.now() };
      executePasteFromNativeEvent(e);
    };

    const onWindowKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!latestRef.current.editingCell) {
          clearClipboardMarquee();
        }
        return;
      }

      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const lower = e.key.toLowerCase();

      if (lower === 'a') {
        if (!canInterceptGridClipboard(e.target, false)) return;
        if (latestRef.current.onSelectAll) {
          e.preventDefault();
          latestRef.current.onSelectAll();
        }
        return;
      }

      if (lower !== 'c' && lower !== 'x' && lower !== 'v') return;
      const op = lower === 'c' ? 'copy' : lower === 'x' ? 'cut' : 'paste';
      if (!canInterceptGridClipboard(e.target, op !== 'paste')) return;

      const proxy = proxyTextareaRef.current;
      if (op === 'copy' || op === 'cut') {
        const isCut = op === 'cut';
        if (isCut && !latestRef.current.canEdit) {
          e.preventDefault();
          toast.error('当前为只读模式，不可剪切单元格');
          return;
        }
        const buf = buildSelectionBuffer(isCut);
        preparedBufferRef.current = buf;
        if (buf && proxy) {
          // Focus and select proxy textarea so Chrome/Safari native Cmd+C/X copies cleanly to OS clipboard.
          proxy.value = buf.tsvText;
          proxy.focus({ preventScroll: true });
          if (buf.tsvText.length > 0) {
            proxy.select();
          }
        }
      } else if (op === 'paste' && proxy) {
        if (!latestRef.current.canEdit) {
          e.preventDefault();
          toast.error('当前为只读模式，无法粘贴修改');
          return;
        }
        // Focus empty proxy textarea so Chrome/Safari native Cmd+V fires paste event with external OS text.
        proxy.value = '';
        proxy.focus({ preventScroll: true });
      }

      clearPendingFallback();
      const armedAt = performance.now();
      pendingFallbackTimerRef.current = window.setTimeout(() => {
        pendingFallbackTimerRef.current = null;
        const last = lastNativeOpRef.current;
        if (
          last.op === op &&
          last.at >= armedAt - 5 &&
          performance.now() - last.at < 80
        ) {
          restoreGridFocusIfProxied();
          return;
        }
        if (op === 'copy') {
          executeCopyOrCut(false);
        } else if (op === 'cut') {
          executeCopyOrCut(true);
        } else {
          void executePasteFallback();
        }
      }, 35);
    };

    window.addEventListener('copy', onNativeCopy);
    window.addEventListener('cut', onNativeCut);
    window.addEventListener('paste', onNativePaste);
    window.addEventListener('keydown', onWindowKeyDown);
    return () => {
      clearPendingFallback();
      window.removeEventListener('copy', onNativeCopy);
      window.removeEventListener('cut', onNativeCut);
      window.removeEventListener('paste', onNativePaste);
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, [
    buildSelectionBuffer,
    canInterceptGridClipboard,
    clearClipboardMarquee,
    clearPendingFallback,
    executeCopyOrCut,
    executePasteFallback,
    executePasteFromNativeEvent,
    restoreGridFocusIfProxied,
  ]);

  const isCellInClipboardMarquee = useCallback(
    (
      origRowIdx: number,
      origColIdx: number,
    ): { active: boolean; isCut: boolean } => {
      if (
        !clipboardMarquee ||
        (clipboardMarquee.sheetId !== null &&
          clipboardMarquee.sheetId !== (currentSheetId ?? null))
      ) {
        return { active: false, isCut: false };
      }
      const { minR, maxR, minC, maxC } = clipboardMarquee.bounds;
      const active =
        origRowIdx >= minR &&
        origRowIdx <= maxR &&
        origColIdx >= minC &&
        origColIdx <= maxC;
      return { active, isCut: clipboardMarquee.isCut };
    },
    [clipboardMarquee, currentSheetId],
  );

  return {
    clipboardMarquee,
    copySelection: () => {
      const ok = executeCopyOrCut(false);
      gridRef.current?.focus({ preventScroll: true });
      return ok;
    },
    cutSelection: () => {
      const ok = executeCopyOrCut(true);
      gridRef.current?.focus({ preventScroll: true });
      return ok;
    },
    pasteAtSelection: async () => {
      await executePasteFallback();
      gridRef.current?.focus({ preventScroll: true });
    },
    clearClipboardMarquee,
    isCellInClipboardMarquee,
  };
}
