import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiArrowUp,
  FiArrowDown,
  FiCopy,
  FiTrash2,
  FiPlus,
  FiTag,
  FiGrid,
  FiLock,
  FiSearch,
} from 'react-icons/fi';
import type {
  ContractBlock,
  ContractDocument,
  ContractField,
  ContractTableBlock,
  ContractTextBlock,
} from '../types';
import {
  collectReferencedKeys,
  formatFieldDisplayValue,
  formatPageNumberLabel,
  getDisplayPageTitle,
  getNormalizedColumnWidths,
  hydrateEditorHtml,
  isTableCellHeader,
  parseTextWithTokens,
  resolveTextTokens,
  serializeCellHtml,
  serializeEditorHtml,
} from '../utils/templateEngine';
import { getContractSheetBottomPadding } from '../utils/pdfExporter';

export interface SelectionCursorTarget {
  blockId: string;
  blockType: 'text' | 'table';
  selectedText: string;
  cellCoord?: { row: number; col: number };
}

export interface TokenRemovalTarget {
  key: string;
  blockId?: string;
  cellCoord?: { row: number; col: number };
  scope?: 'footer';
  occurrenceIndex?: number;
}

function getTokenOccurrenceIndex(
  container: HTMLElement | null,
  tokenEl: HTMLElement | null,
  key: string
): number {
  if (!container || !tokenEl) return 0;
  const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-token-key]')).filter(
    (el) => el.getAttribute('data-token-key') === key
  );
  const idx = nodes.indexOf(tokenEl);
  return idx >= 0 ? idx : 0;
}

export interface TableSelectionRange {
  blockId: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

function placeCaretAtEnd(el: HTMLElement) {
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  } catch {
    // Ignore selection errors on detached nodes
  }
}

interface TextBlockEditorProps {
  block: ContractTextBlock;
  fields: ContractField[];
  isActive: boolean;
  lockBodyMode: boolean;
  showTagKeys: boolean;
  onFocusBlock: () => void;
  onChangeHtml: (serializedHtml: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (tokenKey: string) => void;
  onRequestRemoveToken: (target: TokenRemovalTarget) => void;
}

const TextBlockEditor: React.FC<TextBlockEditorProps> = ({
  block,
  fields,
  lockBodyMode,
  showTagKeys,
  onFocusBlock,
  onChangeHtml,
  onSelectionCapture,
  onClickToken,
  onRequestRemoveToken,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSerializedRef = useRef<string>('');
  const lastShowTagKeysRef = useRef<boolean>(showTagKeys);
  const isEditingLocallyRef = useRef<boolean>(false);

  // Sync hydrated HTML whenever stored content, field values, or tag display mode changes
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const canonicalStored = serializeEditorHtml(block.contentHtml);
    const currentDomSerialized = serializeEditorHtml(el.innerHTML);
    const tagModeChanged = lastShowTagKeysRef.current !== showTagKeys;
    lastShowTagKeysRef.current = showTagKeys;

    // If DOM already matches stored content (active typing or execCommand formatting), refresh token pills only so selection stays intact
    if (
      !tagModeChanged &&
      (currentDomSerialized === canonicalStored ||
        (isEditingLocallyRef.current && lastSerializedRef.current === canonicalStored))
    ) {
      lastSerializedRef.current = canonicalStored;
      const tokenSpans = el.querySelectorAll<HTMLElement>('[data-token-key]');
      const fieldMap = new Map(fields.map((f) => [f.key, f]));
      tokenSpans.forEach((span) => {
        const key = span.getAttribute('data-token-key');
        if (!key) return;
        const field = fieldMap.get(key);
        const labelEl = span.querySelector('.contract-token-label') || span;
        if (showTagKeys) {
          labelEl.textContent = `{{${key}}}`;
        } else if (field?.type === 'list') {
          const count = (field.listItems || []).filter((x) => x.trim()).length;
          labelEl.textContent = `${field.label} (${count} items)`;
        } else {
          labelEl.textContent = field ? formatFieldDisplayValue(field) : `[${key}]`;
        }
      });
      return;
    }

    const wasFocused = document.activeElement === el;
    const contentChanged = lastSerializedRef.current !== canonicalStored;
    lastSerializedRef.current = canonicalStored;
    el.innerHTML = hydrateEditorHtml(canonicalStored, fields, showTagKeys);
    if (wasFocused && contentChanged) {
      placeCaretAtEnd(el);
    }
  }, [block.contentHtml, fields, showTagKeys]);

  const emitHtmlChange = () => {
    const el = editorRef.current;
    if (!el) return;
    isEditingLocallyRef.current = true;
    const serialized = serializeEditorHtml(el.innerHTML);
    lastSerializedRef.current = serialized;
    onChangeHtml(serialized);
    requestAnimationFrame(() => {
      isEditingLocallyRef.current = false;
    });
  };

  const captureCaret = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !editorRef.current) return;
    const range = sel.getRangeAt(0);
    if (!editorRef.current.contains(range.commonAncestorContainer)) return;
    const selectedText = sel.toString().trim();
    onSelectionCapture(
      { blockId: block.id, blockType: 'text', selectedText },
      range.cloneRange(),
      selectedText
    );
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    onFocusBlock();
    const target = e.target as HTMLElement;
    const removeEl = target.closest('[data-remove-token-key]') as HTMLElement | null;
    if (removeEl) {
      e.preventDefault();
      e.stopPropagation();
      const remKey = removeEl.getAttribute('data-remove-token-key');
      if (remKey) {
        const tokenEl = removeEl.closest('[data-token-key]') as HTMLElement | null;
        const container = (e.currentTarget as HTMLElement) || editorRef.current;
        const occurrenceIndex = getTokenOccurrenceIndex(container, tokenEl, remKey);
        onRequestRemoveToken({ key: remKey, blockId: block.id, occurrenceIndex });
      }
      return;
    }
    const tokenEl = target.closest('[data-token-key]') as HTMLElement | null;
    if (tokenEl) {
      const key = tokenEl.getAttribute('data-token-key');
      if (key) onClickToken(key);
      return;
    }
    captureCaret();
  };

  if (lockBodyMode) {
    // Locked Fill Mode: Render clean resolved output with clickable tokens for quick jump to right form
    const cleanHtml = block.contentHtml;
    const fieldMap = new Map(fields.map((f) => [f.key, f]));
    const interactiveHtml = serializeEditorHtml(cleanHtml).replace(
      /\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g,
      (_m, key: string) => {
        const field = fieldMap.get(key);
        if (field?.type === 'list') {
          const items = (field.listItems || []).filter((x) => x.trim());
          if (items.length === 0) {
            return `<span class="contract-preview-token" data-token-key="${key}">[${field.label}]</span>`;
          }
          return `<ul class="contract-resolved-list contract-preview-list-token" data-token-key="${key}">${items
            .map((it) => `<li>${it.replace(/</g, '&lt;')}</li>`)
            .join('')}</ul>`;
        }
        const val = field ? formatFieldDisplayValue(field) : `[${key}]`;
        return `<span class="contract-preview-token" data-token-key="${key}">${val.replace(/</g, '&lt;')}</span>`;
      }
    );

    return (
      <div
        className="contract-text-block-editor is-locked"
        onClick={handleClick}
        dangerouslySetInnerHTML={{ __html: interactiveHtml }}
      />
    );
  }

  const isVisuallyEmpty = useMemo(() => {
    const plain = (block.contentHtml || '')
      .replace(/<br\s*\/?>/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();
    return plain.length === 0;
  }, [block.contentHtml]);

  return (
    <div
      ref={editorRef}
      data-block-editor-id={block.id}
      data-empty={isVisuallyEmpty ? 'true' : undefined}
      className="contract-text-block-editor"
      contentEditable
      suppressContentEditableWarning
      onFocus={() => {
        onFocusBlock();
        captureCaret();
      }}
      onInput={(e) => {
        if ((e.currentTarget as HTMLElement).getAttribute('data-formatting') === '1') return;
        emitHtmlChange();
        captureCaret();
      }}
      onKeyUp={captureCaret}
      onMouseUp={captureCaret}
      onClick={handleClick}
    />
  );
};

interface TableBlockViewProps {
  block: ContractTableBlock;
  doc: ContractDocument;
  isActive: boolean;
  showTagKeys: boolean;
  selectionRange: TableSelectionRange | null;
  activeCell: { row: number; col: number } | null;
  rangeSelectMode: boolean;
  onFocusTable: () => void;
  onSelectCell: (row: number, col: number, shiftKey: boolean) => void;
  onUpdateCellText: (row: number, col: number, newText: string) => void;
  onUpdateColumnWidths: (widths: number[]) => void;
  onUpdateCaption: (caption: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (fieldKey: string) => void;
  onRequestRemoveToken: (target: TokenRemovalTarget) => void;
}

interface EditableCellContentProps {
  cellEditorId: string;
  blockId: string;
  rowIdx: number;
  colIdx: number;
  rawText: string;
  displayText: string;
  fields: ContractField[];
  showTagKeys: boolean;
  isHeaderCell: boolean;
  editable: boolean;
  align?: 'left' | 'center' | 'right';
  fontWeight: number;
  fontSize: number;
  color: string;
  onChangeText: (text: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (tokenKey: string) => void;
  onRequestRemoveToken: (target: TokenRemovalTarget) => void;
}

const EditableCellContent: React.FC<EditableCellContentProps> = ({
  cellEditorId,
  blockId,
  rowIdx,
  colIdx,
  rawText,
  displayText,
  fields,
  showTagKeys,
  isHeaderCell,
  editable,
  align = 'left',
  fontWeight,
  fontSize,
  color,
  onChangeText,
  onSelectionCapture,
  onClickToken,
  onRequestRemoveToken,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastRawRef = useRef<string>('');
  const isEditingLocallyRef = useRef<boolean>(false);
  const hasTokens = /\{\{\s*[a-zA-Z0-9_\u0E00-\u0E7F]+\s*\}\}/.test(rawText || '');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const canonical = rawText || '';

    if (isEditingLocallyRef.current && lastRawRef.current === canonical) {
      const tokenSpans = el.querySelectorAll<HTMLElement>('[data-token-key]');
      const fieldMap = new Map(fields.map((f) => [f.key, f]));
      tokenSpans.forEach((span) => {
        const key = span.getAttribute('data-token-key');
        if (!key) return;
        const field = fieldMap.get(key);
        const labelEl = span.querySelector('.contract-token-label') || span;
        if (showTagKeys) {
          labelEl.textContent = `{{${key}}}`;
        } else if (field?.type === 'list') {
          const count = (field.listItems || []).filter((x) => x.trim()).length;
          labelEl.textContent = `${field.label} (${count} items)`;
        } else {
          labelEl.textContent = field ? formatFieldDisplayValue(field) : `[${key}]`;
        }
      });
      return;
    }

    const wasFocused = document.activeElement === el;
    const contentChanged = lastRawRef.current !== canonical;
    lastRawRef.current = canonical;
    if (hasTokens) {
      el.innerHTML = hydrateEditorHtml(canonical, fields, showTagKeys);
    } else {
      el.textContent = canonical;
    }
    if (wasFocused && contentChanged) {
      placeCaretAtEnd(el);
    }
  }, [rawText, fields, showTagKeys, hasTokens]);

  const captureCaret = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !ref.current) return;
    const range = sel.getRangeAt(0);
    if (!ref.current.contains(range.commonAncestorContainer)) return;
    const selectedText = sel.toString().trim();
    onSelectionCapture(
      { blockId, blockType: 'table', selectedText, cellCoord: { row: rowIdx, col: colIdx } },
      range.cloneRange(),
      selectedText
    );
  };

  if (!editable) {
    if (hasTokens) {
      return (
        <span
          className={`contract-cell-editable ${isHeaderCell ? 'is-on-header' : ''}`}
          style={{ color, textAlign: align, fontWeight, fontSize: `${fontSize}px` }}
          onClick={(e) => {
            const removeEl = (e.target as HTMLElement).closest('[data-remove-token-key]') as HTMLElement | null;
            const remKey = removeEl?.getAttribute('data-remove-token-key');
            if (remKey) {
              e.preventDefault();
              e.stopPropagation();
              const tokenEl = removeEl?.closest('[data-token-key]') as HTMLElement | null;
              const occurrenceIndex = getTokenOccurrenceIndex(
                e.currentTarget as HTMLElement,
                tokenEl,
                remKey
              );
              onRequestRemoveToken({
                key: remKey,
                blockId,
                cellCoord: { row: rowIdx, col: colIdx },
                occurrenceIndex,
              });
              return;
            }
            const tokenEl = (e.target as HTMLElement).closest('[data-token-key]') as HTMLElement | null;
            const key = tokenEl?.getAttribute('data-token-key');
            if (key) {
              e.stopPropagation();
              onClickToken(key);
            }
          }}
          dangerouslySetInnerHTML={{
            __html: hydrateEditorHtml(rawText, fields, showTagKeys),
          }}
        />
      );
    }
    return (
      <span
        className="contract-cell-editable"
        style={{ color, textAlign: align, fontWeight, fontSize: `${fontSize}px` }}
      >
        {displayText || '\u00A0'}
      </span>
    );
  }

  return (
    <div
      ref={ref}
      data-cell-editor-id={cellEditorId}
      contentEditable
      suppressContentEditableWarning
      className={`contract-cell-editable ${isHeaderCell ? 'is-on-header' : ''}`}
      style={{ color, textAlign: align, fontWeight, fontSize: `${fontSize}px` }}
      onMouseDown={(e) => {
        const removeEl = (e.target as HTMLElement).closest('[data-remove-token-key]') as HTMLElement | null;
        if (removeEl) {
          e.preventDefault();
          e.stopPropagation();
          const remKey = removeEl.getAttribute('data-remove-token-key');
          if (remKey) {
            const tokenEl = removeEl.closest('[data-token-key]') as HTMLElement | null;
            const occurrenceIndex = getTokenOccurrenceIndex(ref.current, tokenEl, remKey);
            onRequestRemoveToken({
              key: remKey,
              blockId,
              cellCoord: { row: rowIdx, col: colIdx },
              occurrenceIndex,
            });
          }
        }
      }}
      onFocus={captureCaret}
      onMouseUp={captureCaret}
      onKeyUp={captureCaret}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const tokenEl = target.closest('[data-token-key]') as HTMLElement | null;
        if (tokenEl && !target.closest('[data-remove-token-key]')) {
          const key = tokenEl.getAttribute('data-token-key');
          if (key) onClickToken(key);
        }
      }}
      onInput={() => {
        if (!ref.current) return;
        isEditingLocallyRef.current = true;
        const nextText = serializeCellHtml(ref.current.innerHTML).replace(/\n$/, '');
        lastRawRef.current = nextText;
        onChangeText(nextText);
        requestAnimationFrame(() => {
          isEditingLocallyRef.current = false;
        });
        captureCaret();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          (e.currentTarget as HTMLDivElement).blur();
        }
      }}
    />
  );
};

const TableBlockView: React.FC<TableBlockViewProps> = ({
  block,
  doc,
  isActive,
  showTagKeys,
  selectionRange,
  activeCell,
  rangeSelectMode,
  onFocusTable,
  onSelectCell,
  onUpdateCellText,
  onUpdateColumnWidths,
  onUpdateCaption,
  onSelectionCapture,
  onClickToken,
  onRequestRemoveToken,
}) => {
  const ts = block.tableStyle;
  const rows = block.rows || [];
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [draggingDividerIdx, setDraggingDividerIdx] = useState<number | null>(null);

  const numCols = Math.max(...rows.map((r) => r.length), 1);
  const colWidths = getNormalizedColumnWidths(block.columnWidths, numCols);

  const isCellInSelection = (r: number, c: number) => {
    if (!selectionRange || selectionRange.blockId !== block.id) return false;
    const minR = Math.min(selectionRange.startRow, selectionRange.endRow);
    const maxR = Math.max(selectionRange.startRow, selectionRange.endRow);
    const minC = Math.min(selectionRange.startCol, selectionRange.endCol);
    const maxC = Math.max(selectionRange.startCol, selectionRange.endCol);
    return r >= minR && r <= maxR && c >= minC && c <= maxC;
  };

  const handleStartColResize = (dividerIdx: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onFocusTable();
    const shellEl = shellRef.current;
    if (!shellEl) return;
    const rect = shellEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    const startX = e.clientX;
    const startWidths = [...colWidths];
    setDraggingDividerIdx(dividerIdx);

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      const deltaPct = (dx / rect.width) * 100;
      const pairTotal = startWidths[dividerIdx] + startWidths[dividerIdx + 1];
      const nextLeft = Math.max(10, Math.min(pairTotal - 10, startWidths[dividerIdx] + deltaPct));
      const nextRight = Math.max(10, pairTotal - nextLeft);
      const updated = [...startWidths];
      updated[dividerIdx] = Math.round(nextLeft * 10) / 10;
      updated[dividerIdx + 1] = Math.round(nextRight * 10) / 10;
      onUpdateColumnWidths(updated);
    };

    const onUp = () => {
      setDraggingDividerIdx(null);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Cumulative boundary percentages for vertical column resize handles
  const dividerOffsets: number[] = [];
  let accum = 0;
  for (let i = 0; i < numCols - 1; i++) {
    accum += colWidths[i];
    dividerOffsets.push(accum);
  }

  return (
    <div
      className="contract-table-block-wrap"
      onClick={() => onFocusTable()}
    >
      {(block.caption !== undefined || !doc.lockBodyMode) && (
        <input
          type="text"
          className="contract-table-caption-input"
          value={block.caption || ''}
          readOnly={Boolean(doc.lockBodyMode)}
          placeholder={doc.lockBodyMode ? '' : 'Optional table title / caption...'}
          onChange={(e) => onUpdateCaption(e.target.value)}
          style={{ color: doc.style.headingColor }}
        />
      )}

      <div
        ref={shellRef}
        className="contract-table-rounded-shell"
        style={{
          border: `${ts.borderWidth}px solid ${ts.borderColor}`,
          borderRadius: `${ts.borderRadius}px`,
          overflow: draggingDividerIdx !== null ? 'visible' : 'hidden',
        }}
      >
        {!doc.lockBodyMode &&
          dividerOffsets.map((pct, dIdx) => (
            <div
              key={dIdx}
              className={`contract-col-resize-handle ${draggingDividerIdx === dIdx ? 'is-dragging' : ''} ${isActive ? 'is-table-active' : ''}`}
              style={{ left: `${pct}%` }}
              onMouseDown={(e) => handleStartColResize(dIdx, e)}
              title="Drag to resize columns"
            >
              {draggingDividerIdx === dIdx && (
                <span className="contract-col-width-badge">
                  {Math.round(colWidths[dIdx])}% / {Math.round(colWidths[dIdx + 1])}%
                </span>
              )}
            </div>
          ))}

        <table className="contract-paper-table">
          <colgroup>
            {colWidths.map((w, idx) => (
              <col key={idx} style={{ width: `${w}%` }} />
            ))}
          </colgroup>
          <tbody>
            {rows.map((row, rIdx) => {
              return (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => {
                    if (cell.mergedInto) return null;
                    const isHeader = isTableCellHeader(
                      ts,
                      rIdx,
                      cIdx,
                      row.length,
                      cell.colSpan || 1
                    );
                    const isSingleActive =
                      activeCell?.row === rIdx && activeCell?.col === cIdx;
                    const inRange = isCellInSelection(rIdx, cIdx);

                    const bg = cell.bg
                      ? cell.bg
                      : isHeader
                        ? ts.headerBg
                        : ts.striped && rIdx % 2 === 1
                          ? ts.stripedBg
                          : '#FFFFFF';

                    const color = cell.color
                      ? cell.color
                      : isHeader
                        ? ts.headerTextColor
                        : doc.style.textColor;

                    const borderRight =
                      ts.gridMode === 'all' && cIdx + (cell.colSpan || 1) < row.length
                        ? `${ts.borderWidth}px solid ${ts.borderColor}`
                        : 'none';

                    const borderBottom =
                      (ts.gridMode === 'all' || ts.gridMode === 'horizontal') &&
                      rIdx + (cell.rowSpan || 1) < rows.length
                        ? `${ts.borderWidth}px solid ${ts.borderColor}`
                        : 'none';

                    const displayVal = resolveTextTokens(cell.text, doc.fields);

                    return (
                      <td
                        key={cell.id}
                        colSpan={cell.colSpan || 1}
                        rowSpan={cell.rowSpan || 1}
                        className={`contract-paper-td ${isSingleActive ? 'is-cell-active' : ''} ${inRange ? 'is-cell-in-range' : ''}`}
                        style={{
                          padding: `${ts.cellPadding}px ${Math.round(ts.cellPadding * 1.25)}px`,
                          backgroundColor: bg,
                          color,
                          textAlign: cell.align || 'left',
                          fontWeight: isHeader || cell.bold ? 600 : 400,
                          fontSize: `${ts.fontSize}px`,
                          borderRight,
                          borderBottom,
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onFocusTable();
                          onSelectCell(rIdx, cIdx, e.shiftKey || rangeSelectMode);
                        }}
                      >
                        <EditableCellContent
                          cellEditorId={`${block.id}:${rIdx}:${cIdx}`}
                          blockId={block.id}
                          rowIdx={rIdx}
                          colIdx={cIdx}
                          rawText={cell.text}
                          displayText={displayVal}
                          fields={doc.fields}
                          showTagKeys={showTagKeys}
                          isHeaderCell={isHeader}
                          editable={!doc.lockBodyMode && !rangeSelectMode}
                          align={cell.align || 'left'}
                          fontWeight={isHeader || cell.bold ? 600 : 400}
                          fontSize={ts.fontSize}
                          color={color}
                          onChangeText={(nextText) => onUpdateCellText(rIdx, cIdx, nextText)}
                          onSelectionCapture={onSelectionCapture}
                          onClickToken={onClickToken}
                          onRequestRemoveToken={onRequestRemoveToken}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface DocumentCanvasProps {
  doc: ContractDocument;
  zoom: number;
  activePageId: string;
  activeBlockId: string | null;
  showTagKeys: boolean;
  selectionRange: TableSelectionRange | null;
  activeCell: { row: number; col: number } | null;
  rangeSelectMode: boolean;
  floatingAssignPrompt: { text: string; top: number; left: number } | null;
  onFocusPage: (pageId: string) => void;
  onFocusBlock: (pageId: string, blockId: string) => void;
  onClearSelection: () => void;
  onMoveBlock: (pageId: string, blockId: string, dir: -1 | 1) => void;
  onDuplicateBlock: (pageId: string, blockId: string) => void;
  onDeleteBlock: (pageId: string, blockId: string) => void;
  onAddBlockAfter: (pageId: string, afterBlockId: string, type: 'text' | 'table') => void;
  onUpdateTextBlock: (pageId: string, blockId: string, html: string) => void;
  onUpdateTableCell: (pageId: string, blockId: string, row: number, col: number, text: string) => void;
  onUpdateTableColumnWidths: (pageId: string, blockId: string, widths: number[]) => void;
  onUpdateTableCaption: (pageId: string, blockId: string, caption: string) => void;
  onSelectTableCell: (pageId: string, blockId: string, row: number, col: number, shiftKey: boolean) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (fieldKey: string) => void;
  onRequestRemoveToken: (target: TokenRemovalTarget) => void;
  onAssignExistingFieldAtCursor: (fieldKey: string) => void;
  onOpenCreateFieldFromPicker: (prefillLabel?: string) => void;
  onQuickAssignFromSelection: () => void;
  onAutoOverflowPage: (
    pageId: string,
    overflowingBlockIds: string[],
    focusBlockId?: string | null
  ) => void;
}

export const DocumentCanvas: React.FC<DocumentCanvasProps> = ({
  doc,
  zoom,
  activePageId,
  activeBlockId,
  showTagKeys,
  selectionRange,
  activeCell,
  rangeSelectMode,
  floatingAssignPrompt,
  onFocusPage,
  onFocusBlock,
  onClearSelection,
  onMoveBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onAddBlockAfter,
  onUpdateTextBlock,
  onUpdateTableCell,
  onUpdateTableColumnWidths,
  onUpdateTableCaption,
  onSelectTableCell,
  onSelectionCapture,
  onClickToken,
  onRequestRemoveToken,
  onAssignExistingFieldAtCursor,
  onOpenCreateFieldFromPicker,
  onQuickAssignFromSelection,
  onAutoOverflowPage,
}) => {
  const scale = zoom / 100;
  const [pickerBlockId, setPickerBlockId] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const lastOverflowSigRef = useRef<string>('');

  const pickerFieldItems = useMemo(() => {
    const usedKeySet = new Set(
      collectReferencedKeys(doc.pages, doc.style.showFooter ? doc.style.footerText : undefined)
    );
    const usedFields = doc.fields.filter((f) => usedKeySet.has(f.key));
    const seenLabels = new Set(usedFields.map((f) => f.label.trim().toLowerCase()));
    const uniqueUnusedFields: ContractField[] = [];

    for (const f of doc.fields) {
      if (usedKeySet.has(f.key)) continue;
      const normalized = f.label.trim().toLowerCase();
      if (seenLabels.has(normalized)) continue;
      seenLabels.add(normalized);
      uniqueUnusedFields.push(f);
    }

    return [
      ...usedFields.map((field) => ({ field, isUnused: false })),
      ...uniqueUnusedFields.map((field) => ({ field, isUnused: true })),
    ];
  }, [doc.fields, doc.pages, doc.style.showFooter, doc.style.footerText]);

  useEffect(() => {
    setPickerBlockId(null);
    setPickerQuery('');
  }, [activeBlockId]);

  // Auto-paginate overflowing blocks/groups to the next page while keeping each group intact and the page footer fixed
  useEffect(() => {
    if (typeof window === 'undefined' || doc.pages.length === 0) return;
    const rafId = requestAnimationFrame(() => {
      const bottomPad = getContractSheetBottomPadding(doc);
      const maxBodyBottom = 1123 - bottomPad + 2;

      for (let pIdx = 0; pIdx < doc.pages.length; pIdx++) {
        const pg = doc.pages[pIdx];
        if (!pg.visible) continue;
        const sheetEl = document.querySelector<HTMLElement>(
          `.contract-paper-sheet[data-page-id="${pg.id}"]`
        );
        if (!sheetEl) continue;

        const sheetRect = sheetEl.getBoundingClientRect();
        const visibleBlocks = pg.blocks.filter((b) => b.visible);
        if (visibleBlocks.length <= 1) continue;

        let overflowStartIdx = -1;
        for (let bIdx = 1; bIdx < visibleBlocks.length; bIdx++) {
          const blkEl = document.getElementById(`contract-block-${visibleBlocks[bIdx].id}`);
          if (!blkEl) continue;
          const bottomY = (blkEl.getBoundingClientRect().bottom - sheetRect.top) / (scale || 1);
          if (bottomY > maxBodyBottom) {
            overflowStartIdx = bIdx;
            break;
          }
        }

        if (overflowStartIdx > 0) {
          const overflowingIds = visibleBlocks.slice(overflowStartIdx).map((b) => b.id);
          const sig = `${doc.id}:${pg.id}:${overflowingIds.join(',')}:${doc.pages.length}`;
          if (lastOverflowSigRef.current === sig) return;
          lastOverflowSigRef.current = sig;

          const ae = document.activeElement as HTMLElement | null;
          let focusBlockId: string | null = null;
          if (ae) {
            for (const bid of overflowingIds) {
              const bEl = document.getElementById(`contract-block-${bid}`);
              if (bEl && bEl.contains(ae)) {
                focusBlockId = bid;
                break;
              }
            }
          }

          onAutoOverflowPage(pg.id, overflowingIds, focusBlockId);
          return;
        }
      }
      lastOverflowSigRef.current = '';
    });

    return () => cancelAnimationFrame(rafId);
  }, [
    doc.id,
    doc.pages,
    doc.fields,
    doc.style.fontSize,
    doc.style.lineHeight,
    doc.style.paddingY,
    doc.style.paddingX,
    doc.style.showFooter,
    doc.style.footerText,
    doc.style.showPageNumbers,
    doc.style.pageNumberPosition,
    scale,
    onAutoOverflowPage,
  ]);

  return (
    <div
      className="contract-canvas-scroll"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.contract-paper-block, .contract-floating-assign-bubble')) {
          return;
        }
        setPickerBlockId(null);
        setPickerQuery('');
        window.getSelection()?.removeAllRanges();
        onClearSelection();
      }}
    >
      {floatingAssignPrompt && !doc.lockBodyMode && (
        <button
          type="button"
          className="contract-floating-assign-bubble"
          style={{
            top: floatingAssignPrompt.top,
            left: floatingAssignPrompt.left,
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            onQuickAssignFromSelection();
          }}
        >
          <FiTag /> Assign &ldquo;{floatingAssignPrompt.text.slice(0, 18)}
          {floatingAssignPrompt.text.length > 18 ? '…' : ''}&rdquo;
        </button>
      )}

      {doc.lockBodyMode && (
        <div className="contract-lock-banner">
          <FiLock />
          <span>Default Form Mode active — Click any highlighted place or edit values in Assigned Fields.</span>
        </div>
      )}

      <div className="contract-pages-stack">
        {(() => {
          const visiblePagesOnly = doc.pages.filter((p) => p.visible);
          const totalVisibleCount = visiblePagesOnly.length || doc.pages.length;
          let visibleOrder = 0;

          return doc.pages.map((page, pageIdx) => {
            const isPageActive = page.id === activePageId;
            const visibleBlocks = page.blocks.filter((b) => b.visible);
            if (page.visible) visibleOrder += 1;
            const pageNumPos = doc.style.pageNumberPosition || 'bottom-right';
            const pageNumLabel =
              doc.style.showPageNumbers && page.visible
                ? formatPageNumberLabel(
                    visibleOrder,
                    totalVisibleCount,
                    doc.style.pageNumberFormat || 'current_total'
                  )
                : null;
            const horizontalInset = `${Math.max(24, doc.style.paddingX || 48)}px`;
            const hasBottomNum = Boolean(doc.style.showPageNumbers && pageNumPos.startsWith('bottom-'));
            const sheetPaddingBottom = getContractSheetBottomPadding(doc);
            const rawFooterText = doc.style.footerText || '';
            const footerTokens = parseTextWithTokens(rawFooterText);
            const fieldMap = new Map(doc.fields.map((f) => [f.key, f]));

            return (
              <div
                key={page.id}
                className={`contract-paper-outer ${!page.visible ? 'is-page-hidden' : ''}`}
                style={{
                  width: `${794 * scale}px`,
                  minHeight: `${1123 * scale}px`,
                }}
                onClick={() => onFocusPage(page.id)}
              >
                <div className="contract-paper-page-chip-row">
                  <span className={`contract-paper-page-chip ${isPageActive ? 'is-active' : ''}`}>
                    {getDisplayPageTitle(page.title, pageIdx)}
                    {!page.visible ? ' (Hidden in export)' : ''}
                  </span>
                </div>

                <div
                  className="contract-paper-sheet"
                  data-page-id={page.id}
                  style={{
                    width: '794px',
                    minHeight: '1123px',
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    backgroundColor: doc.style.pageBg || '#FFFFFF',
                    color: doc.style.textColor || '#0A2540',
                    fontFamily: doc.style.fontFamily || 'Inter, sans-serif',
                    fontSize: `${doc.style.fontSize || 13.5}px`,
                    lineHeight: doc.style.lineHeight || 1.6,
                    padding: `${doc.style.paddingY || 44}px ${doc.style.paddingX || 48}px ${sheetPaddingBottom}px ${doc.style.paddingX || 48}px`,
                  }}
                >
                  {doc.style.showFooter && (
                    <div
                      className="contract-page-footer-band"
                      style={{
                        left: horizontalInset,
                        right: horizontalInset,
                        textAlign: doc.style.footerAlign || 'left',
                        color: doc.style.textColor || '#0A2540',
                        paddingRight:
                          hasBottomNum && pageNumPos === 'bottom-right' ? '58px' : undefined,
                        paddingLeft:
                          hasBottomNum && pageNumPos === 'bottom-left' ? '58px' : undefined,
                      }}
                    >
                      {rawFooterText.trim().length === 0 ? (
                        'Page Footer'
                      ) : (
                        (() => {
                          const keyCounters: Record<string, number> = {};
                          return footerTokens.map((seg, sIdx) => {
                            if (seg.type === 'text') {
                              return <React.Fragment key={sIdx}>{seg.value}</React.Fragment>;
                            }
                            const key = seg.value;
                            const occIdx = keyCounters[key] || 0;
                            keyCounters[key] = occIdx + 1;
                            const fld = fieldMap.get(key);
                            const label = fld ? fld.label : key;
                            const display = showTagKeys
                              ? `{{${key}}}`
                              : fld
                                ? formatFieldDisplayValue(fld)
                                : `[${key}]`;
                            if (doc.lockBodyMode) {
                              return (
                                <span
                                  key={sIdx}
                                  className="contract-preview-token"
                                  data-token-key={key}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onClickToken(key);
                                  }}
                                >
                                  {display}
                                </span>
                              );
                            }
                            return (
                              <span
                                key={sIdx}
                                className="contract-inline-token"
                                data-token-key={key}
                                title={`Assigned Field: ${label} — Click to edit`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onClickToken(key);
                                }}
                              >
                                <span className="contract-token-label">{display}</span>
                                <button
                                  type="button"
                                  className="contract-token-remove-btn"
                                  title="Remove field from footer"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onRequestRemoveToken({
                                      key,
                                      scope: 'footer',
                                      occurrenceIndex: occIdx,
                                    });
                                  }}
                                >
                                  <svg
                                    width="9"
                                    height="9"
                                    viewBox="0 0 12 12"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M3 3l6 6M9 3l-6 6" />
                                  </svg>
                                </button>
                              </span>
                            );
                          });
                        })()
                      )}
                    </div>
                  )}
                  {pageNumLabel && (
                    <div
                      className={`contract-page-number-badge is-${pageNumPos}`}
                      style={{
                        color: doc.style.textColor || '#0A2540',
                        left: pageNumPos.endsWith('-left') ? horizontalInset : undefined,
                        right: pageNumPos.endsWith('-right') ? horizontalInset : undefined,
                      }}
                    >
                      {pageNumLabel}
                    </div>
                  )}
                {/* Brand Header Logo / Text on Page 1 */}
                {pageIdx === 0 && (doc.style.logoUrl || doc.style.logoText) && (
                  <div
                    className="contract-paper-brand-header"
                    style={{
                      justifyContent:
                        doc.style.logoPosition === 'left'
                          ? 'flex-start'
                          : doc.style.logoPosition === 'center'
                            ? 'center'
                            : 'flex-end',
                    }}
                  >
                    {doc.style.logoUrl ? (
                      <img
                        src={doc.style.logoUrl}
                        alt="Brand Logo"
                        style={{ height: `${doc.style.logoHeight || 34}px`, objectFit: 'contain' }}
                      />
                    ) : (
                      <span
                        className="contract-paper-brand-text"
                        style={{ color: doc.style.headingColor }}
                      >
                        {doc.style.logoText}
                      </span>
                    )}
                  </div>
                )}

                <div
                  className="contract-paper-blocks"
                  style={
                    {
                      '--paper-heading-color': doc.style.headingColor || '#0A2540',
                      '--paper-accent-color': doc.style.accentColor || '#2563EB',
                    } as React.CSSProperties
                  }
                >
                  {visibleBlocks.map((block: ContractBlock, bIdx) => {
                    const isBlockActive = block.id === activeBlockId;
                    return (
                      <div
                        key={block.id}
                        id={`contract-block-${block.id}`}
                        className={`contract-paper-block ${isBlockActive ? 'is-active' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onFocusBlock(page.id, block.id);
                        }}
                      >
                        {/* Dark compact block toolbar + Assign Setup Field Search Picker */}
                        {isBlockActive && !doc.lockBodyMode && (
                          <div
                            className="contract-block-floating-bar"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className={`contract-bar-assign-btn ${pickerBlockId === block.id ? 'is-open' : ''}`}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setPickerBlockId((curr) => (curr === block.id ? null : block.id));
                                setPickerQuery('');
                              }}
                              title="Assign setup field at cursor"
                            >
                              <FiTag />
                            </button>
                            <span className="contract-bar-divider" />
                            <button
                              type="button"
                              onClick={() => onAddBlockAfter(page.id, block.id, 'text')}
                              title="Add text block below"
                            >
                              <FiPlus />
                            </button>
                            <button
                              type="button"
                              onClick={() => onAddBlockAfter(page.id, block.id, 'table')}
                              title="Insert table below"
                            >
                              <FiGrid />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateBlock(page.id, block.id)}
                              title="Duplicate block"
                            >
                              <FiCopy />
                            </button>
                            <button
                              type="button"
                              disabled={bIdx === 0}
                              onClick={() => onMoveBlock(page.id, block.id, -1)}
                              title="Move block up"
                            >
                              <FiArrowUp />
                            </button>
                            <button
                              type="button"
                              disabled={bIdx === visibleBlocks.length - 1}
                              onClick={() => onMoveBlock(page.id, block.id, 1)}
                              title="Move block down"
                            >
                              <FiArrowDown />
                            </button>
                            <button
                              type="button"
                              disabled={page.blocks.length <= 1}
                              onClick={() => onDeleteBlock(page.id, block.id)}
                              title="Delete block"
                            >
                              <FiTrash2 />
                            </button>

                            {pickerBlockId === block.id && (
                              <div
                                className="contract-inline-picker-popover"
                                onMouseDown={(e) => e.stopPropagation()}
                              >
                                <div className="contract-picker-search-wrap">
                                  <FiSearch />
                                  <input
                                    type="text"
                                    autoFocus
                                    placeholder="Search setup fields..."
                                    value={pickerQuery}
                                    onChange={(e) => setPickerQuery(e.target.value)}
                                  />
                                </div>
                                <div className="contract-picker-list">
                                  {(() => {
                                    const q = pickerQuery.trim().toLowerCase();
                                    const filtered = pickerFieldItems.filter(({ field: f }) => {
                                      if (!q) return true;
                                      return (
                                        f.label.toLowerCase().includes(q) ||
                                        f.key.toLowerCase().includes(q) ||
                                        (f.value || '').toLowerCase().includes(q)
                                      );
                                    });

                                    if (filtered.length === 0) {
                                      return (
                                        <div className="contract-picker-empty">No matching fields found</div>
                                      );
                                    }

                                    return filtered.map(({ field: f, isUnused }) => (
                                      <button
                                        key={f.id}
                                        type="button"
                                        className="contract-picker-item"
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          onAssignExistingFieldAtCursor(f.key);
                                          setPickerBlockId(null);
                                        }}
                                      >
                                        <strong>
                                          {f.label}
                                          {isUnused && (
                                            <span style={{ opacity: 0.55, fontWeight: 500 }}> · Unused</span>
                                          )}
                                        </strong>
                                        <small>
                                          {f.type === 'list'
                                            ? `${(f.listItems || []).length} items`
                                            : f.value || f.placeholder || `{{${f.key}}}`}
                                        </small>
                                      </button>
                                    ));
                                  })()}
                                </div>
                                <button
                                  type="button"
                                  className="contract-picker-create-btn"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setPickerBlockId(null);
                                    onOpenCreateFieldFromPicker(pickerQuery);
                                  }}
                                >
                                  <FiPlus /> {pickerQuery.trim() ? `New Field "${pickerQuery.trim()}"` : 'Create New Field'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {block.type === 'text' ? (
                          <TextBlockEditor
                            block={block}
                            fields={doc.fields}
                            isActive={isBlockActive}
                            lockBodyMode={Boolean(doc.lockBodyMode)}
                            showTagKeys={showTagKeys}
                            onFocusBlock={() => onFocusBlock(page.id, block.id)}
                            onChangeHtml={(html) => onUpdateTextBlock(page.id, block.id, html)}
                            onSelectionCapture={onSelectionCapture}
                            onClickToken={onClickToken}
                            onRequestRemoveToken={onRequestRemoveToken}
                          />
                        ) : (
                          <TableBlockView
                            block={block}
                            doc={doc}
                            isActive={isBlockActive}
                            showTagKeys={showTagKeys}
                            selectionRange={selectionRange}
                            activeCell={activeCell}
                            rangeSelectMode={rangeSelectMode}
                            onFocusTable={() => onFocusBlock(page.id, block.id)}
                            onSelectCell={(r, c, shift) =>
                              onSelectTableCell(page.id, block.id, r, c, shift)
                            }
                            onUpdateCellText={(r, c, text) =>
                              onUpdateTableCell(page.id, block.id, r, c, text)
                            }
                            onUpdateColumnWidths={(widths) =>
                              onUpdateTableColumnWidths(page.id, block.id, widths)
                            }
                            onUpdateCaption={(cap) =>
                              onUpdateTableCaption(page.id, block.id, cap)
                            }
                            onSelectionCapture={onSelectionCapture}
                            onClickToken={onClickToken}
                            onRequestRemoveToken={onRequestRemoveToken}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
          });
        })()}
      </div>
    </div>
  );
};
