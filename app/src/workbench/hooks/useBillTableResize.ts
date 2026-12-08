import { useCallback, useEffect, useRef, useState } from 'react';
import type React from 'react';
import {
  clampBillColumnWidth,
  DEFAULT_BILL_COLUMN_WIDTH,
  estimateAutoFitColumnWidth,
  type BillColumn,
  type BillRow,
  type SheetEvalResult,
} from '../../../../shared/workbench/sheetFormula';

export interface ActiveColumnResize {
  colId: string;
  colIdx: number;
  width: number;
}

export interface UseBillColumnResizeOptions {
  columns: BillColumn[];
  rows: BillRow[];
  evaluated: SheetEvalResult;
  onCommitColumnWidth: (colIdx: number, width: number) => void;
}

export function useBillColumnResize(options: UseBillColumnResizeOptions) {
  const { rows, evaluated, onCommitColumnWidth } = options;
  const [resizingCol, setResizingCol] = useState<ActiveColumnResize | null>(
    null,
  );
  const cleanupRef = useRef<(() => void) | null>(null);
  const onCommitRef = useRef(onCommitColumnWidth);
  onCommitRef.current = onCommitColumnWidth;

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const getColumnWidth = useCallback(
    (col: BillColumn): number => {
      if (resizingCol && resizingCol.colId === col.id) {
        return resizingCol.width;
      }
      return clampBillColumnWidth(col.width, DEFAULT_BILL_COLUMN_WIDTH);
    },
    [resizingCol],
  );

  const startColumnResize = useCallback(
    (
      origColIdx: number,
      col: BillColumn,
      e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
    ) => {
      e.stopPropagation();
      e.preventDefault();
      cleanupRef.current?.();

      const startX = e.clientX;
      const initialW = clampBillColumnWidth(col.width, DEFAULT_BILL_COLUMN_WIDTH);
      let latestW = initialW;
      setResizingCol({ colId: col.id, colIdx: origColIdx, width: initialW });
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'col-resize';

      const onMove = (ev: PointerEvent | MouseEvent) => {
        const delta = ev.clientX - startX;
        latestW = clampBillColumnWidth(initialW + delta);
        setResizingCol({ colId: col.id, colIdx: origColIdx, width: latestW });
      };

      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', finish);
        document.body.style.cursor = prevCursor;
        cleanupRef.current = null;
        setResizingCol(null);
        if (latestW !== initialW) {
          onCommitRef.current(origColIdx, latestW);
        }
      };

      cleanupRef.current = finish;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', finish);
    },
    [],
  );

  const autoFitColumn = useCallback(
    (origColIdx: number, col: BillColumn, e?: React.MouseEvent) => {
      e?.stopPropagation();
      e?.preventDefault();
      const fitted = estimateAutoFitColumnWidth(col, rows, evaluated, origColIdx);
      onCommitRef.current(origColIdx, fitted);
    },
    [rows, evaluated],
  );

  return {
    resizingCol,
    getColumnWidth,
    startColumnResize,
    autoFitColumn,
  };
}

export interface UseBillTableWidthResizeOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  onCommitTableWidth: (widthPx: number | null) => void;
}

export function useBillTableWidthResize(
  options: UseBillTableWidthResizeOptions,
) {
  const { containerRef, onCommitTableWidth } = options;
  const [liveTableWidthPx, setLiveTableWidthPx] = useState<number | null>(null);
  const [isDraggingWidth, setIsDraggingWidth] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const onCommitRef = useRef(onCommitTableWidth);
  onCommitRef.current = onCommitTableWidth;

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const startTableWidthResize = useCallback(
    (e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>) => {
      e.stopPropagation();
      e.preventDefault();
      const el = containerRef.current;
      if (!el) return;
      cleanupRef.current?.();

      const rect = el.getBoundingClientRect();
      const parentRect = el.parentElement?.getBoundingClientRect();
      // When centered via mx-auto inside a wider parent, moving width by 2*delta keeps right edge pinned to cursor.
      const isCentered =
        Boolean(parentRect) &&
        rect.left - (parentRect?.left ?? 0) > 8 &&
        (parentRect?.right ?? 0) - rect.right > 8;
      const multiplier = isCentered ? 2 : 1;

      const startX = e.clientX;
      const startWidth = Math.round(rect.width);
      let latestWidth = startWidth;

      setIsDraggingWidth(true);
      setLiveTableWidthPx(startWidth);
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'ew-resize';

      const onMove = (ev: PointerEvent | MouseEvent) => {
        const raw = startWidth + (ev.clientX - startX) * multiplier;
        latestWidth = Math.max(560, Math.min(2600, Math.round(raw)));
        setLiveTableWidthPx(latestWidth);
      };

      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', finish);
        document.body.style.cursor = prevCursor;
        cleanupRef.current = null;
        setIsDraggingWidth(false);
        setLiveTableWidthPx(null);
        onCommitRef.current(latestWidth);
      };

      cleanupRef.current = finish;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', finish);
    },
    [containerRef],
  );

  return {
    isDraggingWidth,
    liveTableWidthPx,
    startTableWidthResize,
  };
}
