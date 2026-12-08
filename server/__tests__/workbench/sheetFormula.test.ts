import { describe, expect, test } from 'bun:test';
import {
  applySheetClipboardPaste,
  clampBillColumnWidth,
  colIndexToLetter,
  computeBillSummary,
  computeSheetDiffSummary,
  createStarterBillSheetData,
  DEFAULT_BILL_CURRENCIES,
  estimateAutoFitColumnWidth,
  evaluateSheet,
  exportSheetToCsv,
  extractSheetSelectionBuffer,
  formatCurrencyAmount,
  getDefaultBillViewPrefs,
  insertBillRowSmart,
  letterToColIndex,
  makeHiddenCellKey,
  parseClipboardGridText,
  parseCsvToSheet,
  parseNumericValue,
  reorderBillColumnsWithFormulas,
  reorderBillRowsWithFormulas,
  sanitizeBillViewPrefs,
  serializeRangeToTsv,
  shiftFormulaReferences,
  type BillColumn,
  type BillRow,
} from '../../../shared/workbench/sheetFormula';

describe('sheetFormula Excel engine', () => {
  test('column letter conversions A..Z..AA', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(6)).toBe('G');
    expect(colIndexToLetter(25)).toBe('Z');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(letterToColIndex('A')).toBe(0);
    expect(letterToColIndex('G')).toBe(6);
    expect(letterToColIndex('aa')).toBe(26);
  });

  test('evaluates arithmetic, cell refs, ranges, SUMIF, IF, ROUND, ABS', () => {
    const cols: BillColumn[] = [
      { id: 'c1', key: 'flow', title: '收支', type: 'flow' },
      { id: 'c2', key: 'unitPrice', title: '单价', type: 'currency' },
      { id: 'c3', key: 'qty', title: '数量', type: 'number' },
      { id: 'c4', key: 'amount', title: '金额', type: 'currency' },
      { id: 'c5', key: 'note', title: '备注', type: 'text' },
    ];
    const rows: BillRow[] = [
      { id: 'r1', cells: { flow: '支出', unitPrice: 12.5, qty: 3, amount: '=B1*C1', note: '=IF(D1>30,"偏高","正常")' } },
      { id: 'r2', cells: { flow: '支出', unitPrice: 20, qty: 2, amount: '=B2*C2', note: '=ROUND(D2/3, 2)' } },
      { id: 'r3', cells: { flow: '收入', unitPrice: 1000, qty: 1, amount: '=B3*C3', note: '=ABS(-15)' } },
      { id: 'r4', cells: { flow: '统计', unitPrice: '', qty: '', amount: '=SUM(D1:D2)', note: '=AVERAGE(D1:D2)' } },
      { id: 'r5', cells: { flow: '统计', unitPrice: '', qty: '', amount: '=SUMIF(A1:A3,"支出",D1:D3)', note: '=COUNTIF(A1:A3,"支出")' } },
      { id: 'r6', cells: { flow: '统计', unitPrice: '', qty: '', amount: '=MAX(D1:D3)-MIN(D1:D3)', note: '=COUNT(D1:D3)' } },
    ];

    const res = evaluateSheet(cols, rows);
    expect(res.coordMap['D1'].numValue).toBe(37.5);
    expect(res.coordMap['E1'].display).toBe('偏高');
    expect(res.coordMap['D2'].numValue).toBe(40);
    expect(res.coordMap['E2'].numValue).toBe(13.33);
    expect(res.coordMap['D3'].numValue).toBe(1000);
    expect(res.coordMap['E3'].numValue).toBe(15);
    expect(res.coordMap['D4'].numValue).toBe(77.5);
    expect(res.coordMap['E4'].numValue).toBe(38.75);
    expect(res.coordMap['D5'].numValue).toBe(77.5);
    expect(res.coordMap['E5'].numValue).toBe(2);
    expect(res.coordMap['D6'].numValue).toBe(962.5);
    expect(res.coordMap['E6'].numValue).toBe(3);
  });

  test('detects cycles (#CIRC!) and division by zero (#DIV/0!)', () => {
    const cols: BillColumn[] = [
      { id: 'c1', key: 'a', title: 'A', type: 'number' },
      { id: 'c2', key: 'b', title: 'B', type: 'number' },
    ];
    const rows: BillRow[] = [
      { id: 'r1', cells: { a: '=B1+1', b: '=A1+1' } },
      { id: 'r2', cells: { a: '=10/0', b: '=SUM(A2)' } },
    ];

    const res = evaluateSheet(cols, rows);
    expect(res.coordMap['A1'].error).toBe('#CIRC!');
    expect(res.coordMap['B1'].error).toBe('#CIRC!');
    expect(res.coordMap['A2'].error).toBe('#DIV/0!');
    expect(res.coordMap['B2'].error).toBe('#DIV/0!');
  });

  test('starter template evaluates totals accurately without double-counting summary rows', () => {
    const starter = createStarterBillSheetData('2026-12');
    const evaluated = evaluateSheet(starter.columns, starter.rows);
    expect(evaluated.coordMap['G1'].numValue).toBe(15000);
    expect(evaluated.coordMap['G3'].numValue).toBe(160);
    expect(evaluated.coordMap['G4'].numValue).toBe(137);
    expect(evaluated.coordMap['G6'].numValue).toBe(3597);
    expect(evaluated.coordMap['G7'].numValue).toBe(15000);
    expect(evaluated.coordMap['G8'].numValue).toBe(11403);

    const summary = computeBillSummary(starter.columns, starter.rows, evaluated);
    expect(summary.totalIncome).toBe(15000);
    expect(summary.totalExpense).toBe(3597);
    expect(summary.netBalance).toBe(11403);
    expect(summary.entryCount).toBe(5);
  });

  test('exports and imports CSV preserving values', () => {
    const starter = createStarterBillSheetData('2026-12');
    const csv = exportSheetToCsv(starter.columns, starter.rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const parsed = parseCsvToSheet(csv);
    expect(parsed.columns.length).toBe(8);
    expect(parsed.rows.length).toBe(8);
    expect(parsed.rows[0].cells['amount']).toBe('15000');
  });

  test('insertBillRowSmart inserts before trailing summary rows and shifts/expands formulas', () => {
    const starter = createStarterBillSheetData('2026-12');
    const nextRows = insertBillRowSmart(starter.columns, starter.rows, {
      id: 'row_added',
      cells: {
        date: '2026-12-06',
        flow: '支出',
        category: '餐饮',
        item: '聚餐',
        unitPrice: '80',
        qty: '3',
        amount: '=E{ROW}*F{ROW}',
        note: '',
      },
    });
    expect(nextRows.length).toBe(9);
    expect(nextRows[5].cells.amount).toBe('=E6*F6');
    expect(nextRows[6].cells.amount).toBe('=SUMIF(B1:B6,"支出",G1:G6)');
    expect(nextRows[8].cells.amount).toBe('=G8-G7');
    const summary = computeBillSummary(starter.columns, nextRows);
    expect(summary.totalExpense).toBe(3837);
    expect(summary.netBalance).toBe(11163);
  });

  test('computeBillSummary handles 买进, 卖出 and custom flow types accurately', () => {
    const cols: BillColumn[] = [
      { id: 'c1', key: 'flow', title: '收支', type: 'flow' },
      { id: 'c2', key: 'item', title: '项目', type: 'text' },
      { id: 'c3', key: 'amount', title: '金额', type: 'currency' },
    ];
    const rows: BillRow[] = [
      { id: 'r1', cells: { flow: '买进', item: 'ETF 买入', amount: 2000 } },
      { id: 'r2', cells: { flow: '卖出', item: 'ETF 卖出', amount: 2600 } },
      { id: 'r3', cells: { flow: '分红', item: '季度派息', amount: 150 } },
      { id: 'r4', cells: { flow: '内部划转', item: '账户互转', amount: 500 } },
    ];
    const customFlows = [
      { id: 'f1', name: '支出', effect: 'outflow' as const, color: 'rose' as const },
      { id: 'f2', name: '收入', effect: 'inflow' as const, color: 'emerald' as const },
      { id: 'f3', name: '买进', effect: 'outflow' as const, color: 'amber' as const },
      { id: 'f4', name: '卖出', effect: 'inflow' as const, color: 'blue' as const },
      { id: 'f5', name: '分红', effect: 'inflow' as const, color: 'violet' as const },
      { id: 'f6', name: '内部划转', effect: 'neutral' as const, color: 'slate' as const },
    ];
    const summary = computeBillSummary(cols, rows, undefined, customFlows);
    expect(summary.totalExpense).toBe(2000);
    expect(summary.totalIncome).toBe(2750);
    expect(summary.netBalance).toBe(750);
    expect(summary.byFlowType['买进']).toBe(2000);
    expect(summary.byFlowType['卖出']).toBe(2600);
    expect(summary.byFlowType['分红']).toBe(150);
    expect(summary.byFlowType['内部划转']).toBe(500);
  });

  test('currency parsing & formatting for CNY, USD ($), USDT (U) and custom currencies', () => {
    expect(parseNumericValue('1500 U')).toBe(1500);
    expect(parseNumericValue('1,234.50 USDT')).toBe(1234.5);
    expect(parseNumericValue('$2,500.25')).toBe(2500.25);
    expect(parseNumericValue('¥88.8')).toBe(88.8);

    const [cny, usd, usdt] = DEFAULT_BILL_CURRENCIES;
    expect(formatCurrencyAmount(15000, cny)).toBe('¥15,000');
    expect(formatCurrencyAmount(15000, usd)).toBe('$15,000');
    expect(formatCurrencyAmount(15000, usdt)).toBe('15,000 U');
    expect(formatCurrencyAmount(-250, usd)).toBe('-$250');

    const starter = createStarterBillSheetData('2026-12');
    const colsUsd = starter.columns.map((c) =>
      c.type === 'currency' ? { ...c, currencyCode: 'USDT' } : c,
    );
    const evalUsd = evaluateSheet(colsUsd, starter.rows, DEFAULT_BILL_CURRENCIES);
    expect(evalUsd.coordMap['G1'].display).toBe('15,000 U');
  });

  test('reorders columns & rows while remapping Excel formulas accurately', () => {
    const starter = createStarterBillSheetData('2026-12');
    // Move col E ('unitPrice', idx 4) -> idx 1 (becomes Col B; old B,C,D shift right to C,D,E)
    const afterColMove = reorderBillColumnsWithFormulas(
      starter.columns,
      starter.rows,
      4,
      1,
    );
    expect(afterColMove.columns[1].key).toBe('unitPrice');
    expect(afterColMove.rows[0].cells.amount).toBe('=B1*F1');
    expect(afterColMove.rows[5].cells.amount).toBe('=SUMIF(C1:C5,"支出",G1:G5)');

    const evalColMoved = evaluateSheet(afterColMove.columns, afterColMove.rows);
    expect(evalColMoved.coordMap['G1'].numValue).toBe(15000);
    expect(evalColMoved.coordMap['G6'].numValue).toBe(3597);
    expect(evalColMoved.coordMap['G8'].numValue).toBe(11403);

    // Move row 0 (15000 income, idx 0 -> idx 3, becomes Row 4)
    const afterRowMove = reorderBillRowsWithFormulas(afterColMove.rows, 0, 3);
    expect(afterRowMove[3].cells.item).toBe('月度工资');
    expect(afterRowMove[3].cells.amount).toBe('=B4*F4');
    expect(afterRowMove[5].cells.amount).toBe('=SUMIF(C1:C5,"支出",G1:G5)');

    const evalRowMoved = evaluateSheet(afterColMove.columns, afterRowMove);
    expect(evalRowMoved.coordMap['G4'].numValue).toBe(15000);
    expect(evalRowMoved.coordMap['G6'].numValue).toBe(3597);
    expect(evalRowMoved.coordMap['G7'].numValue).toBe(15000);
    expect(evalRowMoved.coordMap['G8'].numValue).toBe(11403);
  });

  test('viewPrefs defaults to 15 rows and diff summary tracks cell & row edits', () => {
    const def = getDefaultBillViewPrefs();
    expect(def.rowLimit).toBe(15);
    expect(def.hiddenRowIds).toEqual([]);

    const sanitized = sanitizeBillViewPrefs({
      rowLimit: 50,
      hiddenRowIds: ['r1', 'r1'],
      hiddenCellKeys: [makeHiddenCellKey('r1', 'amount')],
    });
    expect(sanitized.rowLimit).toBe(50);
    expect(sanitized.hiddenRowIds).toEqual(['r1']);
    expect(sanitized.hiddenCellKeys).toEqual(['r1::amount']);

    const starter = createStarterBillSheetData('2026-12');
    const modifiedRows = starter.rows.map((r, i) =>
      i === 2 ? { ...r, cells: { ...r.cells, item: '商务午餐', unitPrice: '45' } } : r,
    );
    modifiedRows.push({
      id: 'new_r9',
      cells: { date: '2026-12-06', flow: '支出', category: '餐饮', item: '下午茶', amount: '50' },
    });
    const diffs = computeSheetDiffSummary(
      starter.columns,
      starter.rows,
      starter.columns,
      modifiedRows,
      starter.title,
      starter.title,
    );
    expect(diffs.some((d) => d.kind === 'cell' && d.label.includes('项目说明'))).toBe(true);
    expect(diffs.some((d) => d.kind === 'cell' && d.label.includes('单价'))).toBe(true);
    expect(diffs.some((d) => d.kind === 'row_added')).toBe(true);
  });

  test('shiftFormulaReferences handles relative refs, $ anchors, string literals, and cut bounds', () => {
    expect(shiftFormulaReferences('=E2*F2', 2, 0)).toBe('=E4*F4');
    expect(shiftFormulaReferences('=$E$1*F2+$G2', 3, 1)).toBe('=$E$1*G5+$G5');
    expect(
      shiftFormulaReferences('=SUMIF(B1:B5,"支出",G1:G5)', 2, 0),
    ).toBe('=SUMIF(B3:B7,"支出",G3:G7)');
    // Cut block rows 1..2 (0-based 0..1) cols E..G (4..6) moved down 2 rows: internal refs shift, external $ anchors stay
    expect(
      shiftFormulaReferences('=E2*F2+$A$10', 2, 0, {
        minR: 0,
        maxR: 1,
        minC: 4,
        maxC: 6,
      }),
    ).toBe('=E4*F4+$A$10');
    // Going out of bounds < row 1 returns #REF!
    expect(shiftFormulaReferences('=E1*F1', -1, 0)).toBe('=#REF!*#REF!');
  });

  test('clipboard extract/paste supports TSV round-trip, 1x1 multi-fill, auto row expansion, cut, and mask protection', () => {
    const tsv = serializeRangeToTsv([
      ['100', '备注\t含制表符'],
      ['第一行\n第二行', '200'],
    ]);
    expect(parseClipboardGridText(`${tsv}\r\n`)).toEqual([
      ['100', '备注\t含制表符'],
      ['第一行\n第二行', '200'],
    ]);
    expect(parseClipboardGridText('42\r\n')).toEqual([['42']]);

    const starter = createStarterBillSheetData('2026-12');
    const evaluated = evaluateSheet(starter.columns, starter.rows);

    // 1. Copy G1 (=E1*F1 = 15000) and paste fill into G2:G3
    const g1Buf = extractSheetSelectionBuffer(
      starter.columns,
      starter.rows,
      evaluated,
      { minR: 0, maxR: 0, minC: 6, maxC: 6 },
    )!;
    expect(g1Buf.tsvText).toBe('15000');
    expect(g1Buf.rows[0][0].raw).toBe('=E1*F1');

    const filled = applySheetClipboardPaste(
      starter.columns,
      starter.rows,
      { minR: 1, maxR: 2, minC: 6, maxC: 6 },
      { kind: 'internal', buffer: g1Buf },
    )!;
    expect(filled.appliedCount).toBe(2);
    expect(filled.rows[1].cells.amount).toBe('=E2*F2');
    expect(filled.rows[2].cells.amount).toBe('=E3*F3');

    // 2. Paste multi-row external TSV beyond bottom edge auto-appends rows
    const extPaste = applySheetClipboardPaste(
      starter.columns,
      starter.rows,
      { minR: starter.rows.length - 1, maxR: starter.rows.length - 1, minC: 3, maxC: 3 },
      { kind: 'text', grid: [['新增A', '50', '2'], ['新增B', '80', '3']] },
    )!;
    expect(extPaste.addedRowCount).toBe(1);
    expect(extPaste.rows.length).toBe(starter.rows.length + 1);
    expect(extPaste.rows[starter.rows.length - 1].cells.item).toBe('新增A');
    expect(extPaste.rows[starter.rows.length].cells.unitPrice).toBe('80');

    // 3. Cut & Paste clears source cells in same sheet
    const cutBuf = extractSheetSelectionBuffer(
      starter.columns,
      starter.rows,
      evaluated,
      { minR: 0, maxR: 0, minC: 3, maxC: 4 },
      { isCut: true },
    )!;
    const cutApplied = applySheetClipboardPaste(
      starter.columns,
      starter.rows,
      { minR: 1, maxR: 1, minC: 3, maxC: 4 },
      { kind: 'internal', buffer: cutBuf },
    )!;
    expect(cutApplied.rows[0].cells.item).toBe('');
    expect(cutApplied.rows[0].cells.unitPrice).toBe('');
    expect(cutApplied.rows[1].cells.item).toBe('月度工资');

    // 4. Share protection: maskHiddenCells redacts copied content & skipMaskedTargets blocks overwrite
    const maskedKey = makeHiddenCellKey(starter.rows[0].id, 'item');
    const maskedCopy = extractSheetSelectionBuffer(
      starter.columns,
      starter.rows,
      evaluated,
      { minR: 0, maxR: 0, minC: 3, maxC: 3 },
      { hiddenCellKeys: [maskedKey], maskHiddenCells: true },
    )!;
    expect(maskedCopy.tsvText).toBe('••••');

    const guardedPaste = applySheetClipboardPaste(
      starter.columns,
      starter.rows,
      { minR: 0, maxR: 0, minC: 3, maxC: 3 },
      { kind: 'text', grid: [['被篡改']] },
      { hiddenCellKeys: [maskedKey], skipMaskedTargets: true },
    )!;
    expect(guardedPaste.skippedMaskedCount).toBe(1);
    expect(guardedPaste.rows[0].cells.item).toBe('月度工资');
  });

  test('column width clamping & auto-fit width estimation', () => {
    expect(clampBillColumnWidth(20)).toBe(56);
    expect(clampBillColumnWidth(999)).toBe(600);
    expect(clampBillColumnWidth(185.6)).toBe(186);

    const starter = createStarterBillSheetData('2026-12');
    const evaluated = evaluateSheet(starter.columns, starter.rows);
    const itemWidth = estimateAutoFitColumnWidth(
      starter.columns[3],
      starter.rows,
      evaluated,
      3,
    );
    const qtyWidth = estimateAutoFitColumnWidth(
      starter.columns[5],
      starter.rows,
      evaluated,
      5,
    );
    expect(itemWidth).toBeGreaterThan(qtyWidth);
    expect(qtyWidth).toBeGreaterThanOrEqual(72);
  });
});
