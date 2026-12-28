import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiArrowUp,
  FiArrowDown,
  FiCopy,
  FiTrash2,
  FiPlus,
  FiTag,
  FiGrid,
  FiSearch,
  FiAlignLeft,
  FiAlignCenter,
  FiAlignRight,
  FiType,
  FiSquare,
} from 'react-icons/fi';
import type {
  ContractBlock,
  ContractDocument,
  ContractField,
  ContractSignBoxAlign,
  ContractTableBlock,
  ContractTextBlock,
} from '../types';
import {
  collectAllDocSignPlaceText,
  collectReferencedKeys,
  formatFieldDisplayValue,
  formatPageNumberLabel,
  getDisplayPageTitle,
  getEffectiveSignPlaceForPage,
  getFieldInlineCss,
  getFieldInlineStyle,
  getNormalizedColumnWidths,
  getTableCellPadding,
  hydrateEditorHtml,
  isTableCellHeader,
  parseTextWithTokens,
  resolveTextTokens,
  serializeCellHtml,
  serializeEditorHtml,
  shouldShowFooterOnPage,
} from '../utils/templateEngine';
import { getContractSheetBottomPadding } from '../utils/pdfExporter';

export interface SelectionCursorTarget {
  blockId: string;
  blockType: 'text' | 'table';
  selectedText: string;
  cellCoord?: { row: number; col: number };
}

export function isRangeInsideAssignedField(range: Range | null): boolean {
  if (!range) return false;
  const startEl =
    range.startContainer.nodeType === 1
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  const endEl =
    range.endContainer.nodeType === 1
      ? (range.endContainer as HTMLElement)
      : range.endContainer.parentElement;
  if (startEl?.closest('[data-token-key]') || endEl?.closest('[data-token-key]')) {
    return true;
  }
  if (!range.collapsed) {
    const frag = range.cloneContents();
    if (frag.querySelector('[data-token-key]')) {
      frag.querySelectorAll('[data-token-key]').forEach((el) => el.remove());
      if (!frag.textContent?.trim()) return true;
    }
  }
  return false;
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

/** Places a collapsed caret directly before or after an inline `[data-token-key]` pill. */
function placeCaretAtTokenBoundary(
  editorEl: HTMLElement,
  tokenEl: HTMLElement,
  edge: 'before' | 'after'
): Range | null {
  try {
    if (document.activeElement !== editorEl) {
      editorEl.focus({ preventScroll: true });
    }
    const range = document.createRange();
    if (edge === 'before') {
      const prev = tokenEl.previousSibling;
      if (prev && prev.nodeType === Node.TEXT_NODE) {
        range.setStart(prev, (prev.textContent || '').length);
      } else {
        range.setStartBefore(tokenEl);
      }
    } else {
      const next = tokenEl.nextSibling;
      if (next && next.nodeType === Node.TEXT_NODE) {
        range.setStart(next, 0);
      } else {
        range.setStartAfter(tokenEl);
      }
    }
    range.collapse(true);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    return range;
  } catch {
    return null;
  }
}

/**
 * Resolves whether a collapsed click hit a token's body (`inside`) or clicked directly
 * in front of / right after a `[data-token-key]` pill (including the left margin of a wrapped line).
 */
function resolveTokenEdgeClick(
  editorEl: HTMLElement,
  e: React.MouseEvent
): { tokenEl: HTMLElement; edge: 'before' | 'after' | 'inside' } | null {
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed) return null;

  const target = e.target as HTMLElement;
  const directToken = target.closest('[data-token-key]') as HTMLElement | null;
  if (directToken && editorEl.contains(directToken)) {
    const rects = directToken.getClientRects();
    const firstRect = rects[0];
    const lastRect = rects[rects.length - 1];
    if (
      firstRect &&
      e.clientX <= firstRect.left + 6 &&
      e.clientY >= firstRect.top - 4 &&
      e.clientY <= firstRect.bottom + 4
    ) {
      return { tokenEl: directToken, edge: 'before' };
    }
    if (
      lastRect &&
      e.clientX >= lastRect.right - 5 &&
      e.clientY >= lastRect.top - 4 &&
      e.clientY <= lastRect.bottom + 4
    ) {
      return { tokenEl: directToken, edge: 'after' };
    }
    return { tokenEl: directToken, edge: 'inside' };
  }

  const tokens = Array.from(editorEl.querySelectorAll<HTMLElement>('[data-token-key]'));
  for (const tok of tokens) {
    const firstRect = tok.getClientRects()[0];
    if (!firstRect) continue;
    if (e.clientY >= firstRect.top - 3 && e.clientY <= firstRect.bottom + 3) {
      if (e.clientX <= firstRect.left + 6 && firstRect.left - e.clientX <= 36) {
        const blk = tok.closest('p, div, h1, h2, h3, li, td') || editorEl;
        const blkRect = blk.getBoundingClientRect();
        if (firstRect.left - blkRect.left <= 24) {
          return { tokenEl: tok, edge: 'before' };
        }
      }
    }
  }
  return null;
}

interface TextBlockEditorProps {
  block: ContractTextBlock;
  fields: ContractField[];
  isActive: boolean;
  onFocusBlock: () => void;
  onChangeHtml: (serializedHtml: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (tokenKey: string) => void;
}

const TextBlockEditor: React.FC<TextBlockEditorProps> = ({
  block,
  fields,
  onFocusBlock,
  onChangeHtml,
  onSelectionCapture,
  onClickToken,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSerializedRef = useRef<string>('');
  const isEditingLocallyRef = useRef<boolean>(false);

  // Sync hydrated HTML whenever stored content or field values change
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;

    const canonicalStored = serializeEditorHtml(block.contentHtml);
    const currentDomSerialized = serializeEditorHtml(el.innerHTML);

    // If DOM already matches stored content (active typing or execCommand formatting), refresh token pills only so selection stays intact
    if (
      currentDomSerialized === canonicalStored ||
      (isEditingLocallyRef.current && lastSerializedRef.current === canonicalStored)
    ) {
      lastSerializedRef.current = canonicalStored;
      const tokenSpans = el.querySelectorAll<HTMLElement>('[data-token-key]');
      const fieldMap = new Map(fields.map((f) => [f.key, f]));
      tokenSpans.forEach((span) => {
        const key = span.getAttribute('data-token-key');
        if (!key) return;
        const field = fieldMap.get(key);
        const labelEl = (span.querySelector('.contract-token-label') || span) as HTMLElement;
        if (field?.type === 'list') {
          const count = (field.listItems || []).filter((x) => x.trim()).length;
          labelEl.textContent = `${field.label} (${count} items)`;
        } else {
          labelEl.textContent = field ? formatFieldDisplayValue(field) : `[${key}]`;
        }
        labelEl.style.fontWeight = field?.bold ? '700' : '';
        labelEl.style.fontSize = field?.fontSize && field.fontSize > 0 ? `${field.fontSize}px` : '';
      });
      return;
    }

    const wasFocused = document.activeElement === el;
    const contentChanged = lastSerializedRef.current !== canonicalStored;
    lastSerializedRef.current = canonicalStored;
    el.innerHTML = hydrateEditorHtml(canonicalStored, fields);
    if (wasFocused && contentChanged) {
      placeCaretAtEnd(el);
    }
  }, [block.contentHtml, fields]);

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
    const selectedText = isRangeInsideAssignedField(range) ? '' : sel.toString().trim();
    onSelectionCapture(
      { blockId: block.id, blockType: 'text', selectedText },
      range.cloneRange(),
      selectedText
    );
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    onFocusBlock();
    const editorEl = editorRef.current;
    if (editorEl) {
      const hit = resolveTokenEdgeClick(editorEl, e);
      if (hit) {
        if (hit.edge === 'inside') {
          window.getSelection()?.removeAllRanges();
          onSelectionCapture({ blockId: block.id, blockType: 'text', selectedText: '' }, null, '');
          const key = hit.tokenEl.getAttribute('data-token-key');
          if (key) onClickToken(key);
          return;
        }
        placeCaretAtTokenBoundary(editorEl, hit.tokenEl, hit.edge);
        captureCaret();
        return;
      }
    }
    captureCaret();
  };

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
      onMouseDown={(e) => {
        if (e.button === 2 && (e.target as HTMLElement).closest('[data-token-key]')) {
          e.preventDefault();
        }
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
  selectionRange: TableSelectionRange | null;
  activeCell: { row: number; col: number } | null;
  rangeSelectMode: boolean;
  showCaptionInput: boolean;
  captionInputRef?: React.RefObject<HTMLInputElement | null>;
  onBlurCaption?: () => void;
  onFocusTable: () => void;
  onSelectCell: (row: number, col: number, shiftKey: boolean) => void;
  onUpdateCellText: (row: number, col: number, newText: string) => void;
  onUpdateColumnWidths: (widths: number[]) => void;
  onUpdateCaption: (caption: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (fieldKey: string) => void;
}

interface EditableCellContentProps {
  cellEditorId: string;
  blockId: string;
  rowIdx: number;
  colIdx: number;
  rawText: string;
  displayText: string;
  fields: ContractField[];
  isHeaderCell: boolean;
  editable: boolean;
  align?: 'left' | 'center' | 'right';
  fontWeight: number;
  fontSize: number;
  color: string;
  onChangeText: (text: string) => void;
  onSelectionCapture: (target: SelectionCursorTarget, range: Range | null, selectedText: string) => void;
  onClickToken: (tokenKey: string) => void;
}

const EditableCellContent: React.FC<EditableCellContentProps> = ({
  cellEditorId,
  blockId,
  rowIdx,
  colIdx,
  rawText,
  displayText,
  fields,
  isHeaderCell,
  editable,
  align = 'left',
  fontWeight,
  fontSize,
  color,
  onChangeText,
  onSelectionCapture,
  onClickToken,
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
        const labelEl = (span.querySelector('.contract-token-label') || span) as HTMLElement;
        if (field?.type === 'list') {
          const count = (field.listItems || []).filter((x) => x.trim()).length;
          labelEl.textContent = `${field.label} (${count} items)`;
        } else {
          labelEl.textContent = field ? formatFieldDisplayValue(field) : `[${key}]`;
        }
        labelEl.style.fontWeight = field?.bold ? '700' : '';
        labelEl.style.fontSize = field?.fontSize && field.fontSize > 0 ? `${field.fontSize}px` : '';
      });
      return;
    }

    const wasFocused = document.activeElement === el;
    const contentChanged = lastRawRef.current !== canonical;
    lastRawRef.current = canonical;
    if (hasTokens) {
      el.innerHTML = hydrateEditorHtml(canonical, fields);
    } else {
      el.textContent = canonical;
    }
    if (wasFocused && contentChanged) {
      placeCaretAtEnd(el);
    }
  }, [rawText, fields, hasTokens]);

  const captureCaret = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !ref.current) return;
    const range = sel.getRangeAt(0);
    if (!ref.current.contains(range.commonAncestorContainer)) return;
    const selectedText = isRangeInsideAssignedField(range) ? '' : sel.toString().trim();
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
            const tokenEl = (e.target as HTMLElement).closest('[data-token-key]') as HTMLElement | null;
            const key = tokenEl?.getAttribute('data-token-key');
            if (key) {
              e.stopPropagation();
              onClickToken(key);
            }
          }}
          dangerouslySetInnerHTML={{
            __html: hydrateEditorHtml(rawText, fields),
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
        if (e.button === 2 && (e.target as HTMLElement).closest('[data-token-key]')) {
          e.preventDefault();
        }
      }}
      onFocus={captureCaret}
      onMouseUp={captureCaret}
      onKeyUp={captureCaret}
      onClick={(e) => {
        const editorEl = ref.current;
        if (!editorEl) return;
        const hit = resolveTokenEdgeClick(editorEl, e);
        if (hit) {
          if (hit.edge === 'inside') {
            window.getSelection()?.removeAllRanges();
            onSelectionCapture(
              { blockId, blockType: 'table', selectedText: '', cellCoord: { row: rowIdx, col: colIdx } },
              null,
              ''
            );
            const key = hit.tokenEl.getAttribute('data-token-key');
            if (key) onClickToken(key);
            return;
          }
          placeCaretAtTokenBoundary(editorEl, hit.tokenEl, hit.edge);
          captureCaret();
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
  selectionRange,
  activeCell,
  rangeSelectMode,
  showCaptionInput,
  captionInputRef,
  onBlurCaption,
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

  const hasCaption = Boolean((block.caption || '').trim());

  return (
    <div
      className="contract-table-block-wrap"
      onClick={() => onFocusTable()}
    >
      {(hasCaption || showCaptionInput) && (
        <input
          ref={captionInputRef}
          type="text"
          className="contract-table-caption-input"
          value={block.caption || ''}
          placeholder="Table caption..."
          onChange={(e) => onUpdateCaption(e.target.value)}
          onBlur={() => onBlurCaption?.()}
          style={{
            color: doc.style.headingColor,
            fontSize: `${(ts.fontSize || 13) + 1}px`,
          }}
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
        {dividerOffsets.map((pct, dIdx) => (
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
                      isActive && activeCell?.row === rIdx && activeCell?.col === cIdx;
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
                    const cellPad = getTableCellPadding(ts);

                    return (
                      <td
                        key={cell.id}
                        colSpan={cell.colSpan || 1}
                        rowSpan={cell.rowSpan || 1}
                        className={`contract-paper-td ${isSingleActive ? 'is-cell-active' : ''} ${inRange ? 'is-cell-in-range' : ''}`}
                        style={{
                          padding: `${cellPad.y}px ${cellPad.x}px`,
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
                          isHeaderCell={isHeader}
                          editable={!rangeSelectMode}
                          align={cell.align || 'left'}
                          fontWeight={isHeader || cell.bold ? 600 : 400}
                          fontSize={ts.fontSize}
                          color={color}
                          onChangeText={(nextText) => onUpdateCellText(rIdx, cIdx, nextText)}
                          onSelectionCapture={onSelectionCapture}
                          onClickToken={onClickToken}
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
  pageViewMode?: 'single' | 'scroll' | 'grid';
  activePageId: string;
  selectedPageId?: string | null;
  activeBlockId: string | null;
  selectionRange: TableSelectionRange | null;
  activeCell: { row: number; col: number } | null;
  rangeSelectMode: boolean;
  floatingAssignPrompt: { text: string; top: number; left: number } | null;
  onFocusPage: (pageId: string) => void;
  onFocusBlock: (pageId: string, blockId: string) => void;
  onSelectWholeBlock?: (pageId: string, blockId: string) => void;
  onClearSelection: (selectedPageId?: string) => void;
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
  onAssignExistingFieldAtCursor: (fieldKey: string) => void;
  onOpenCreateFieldFromPicker: (prefillLabel?: string) => void;
  onQuickAssignFromSelection: () => void;
  onAutoOverflowPage: (
    pageId: string,
    overflowingBlockIds: string[],
    focusBlockId?: string | null
  ) => void;
  onSelectSignBox?: (boxId: string, pageId: string) => void;
  onUpdateSignBoxAlign?: (boxId: string, align: ContractSignBoxAlign, pageId: string) => void;
  onBlockContextMenu?: (
    e: React.MouseEvent,
    pageId: string,
    blockId: string,
    cellCoord?: { row: number; col: number },
    isTokenTarget?: boolean
  ) => void;
}

export const DocumentCanvas: React.FC<DocumentCanvasProps> = ({
  doc,
  zoom,
  pageViewMode = 'scroll',
  activePageId,
  selectedPageId = null,
  activeBlockId,
  selectionRange,
  activeCell,
  rangeSelectMode,
  floatingAssignPrompt,
  onFocusPage,
  onFocusBlock,
  onSelectWholeBlock,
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
  onAssignExistingFieldAtCursor,
  onOpenCreateFieldFromPicker,
  onQuickAssignFromSelection,
  onAutoOverflowPage,
  onSelectSignBox,
  onUpdateSignBoxAlign,
  onBlockContextMenu,
}) => {
  const scale = zoom / 100;
  const [pickerBlockId, setPickerBlockId] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [hoveredBlockId, setHoveredBlockId] = useState<string | null>(null);
  const [captionBlockId, setCaptionBlockId] = useState<string | null>(null);
  const captionInputRef = useRef<HTMLInputElement | null>(null);
  const lastOverflowSigRef = useRef<string>('');

  const pickerFieldItems = useMemo(() => {
    const extraTokens = [
      doc.style.showFooter ? doc.style.footerText : '',
      collectAllDocSignPlaceText(doc),
    ]
      .filter(Boolean)
      .join(' ');
    const usedKeySet = new Set(
      collectReferencedKeys(doc.pages, extraTokens || undefined)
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
  }, [doc]);

  useEffect(() => {
    setPickerBlockId(null);
    setPickerQuery('');
  }, [activeBlockId]);

  // Auto-paginate overflowing blocks/groups to the next page while keeping each group intact and the page footer fixed
  useEffect(() => {
    if (typeof window === 'undefined' || doc.pages.length === 0) return;
    const rafId = requestAnimationFrame(() => {
      const visiblePagesOnly = doc.pages.filter((p) => p.visible);
      let visIdx = -1;

      for (let pIdx = 0; pIdx < doc.pages.length; pIdx++) {
        const pg = doc.pages[pIdx];
        if (!pg.visible) continue;
        visIdx += 1;
        const bottomPad = getContractSheetBottomPadding(
          doc,
          pg,
          visIdx,
          visiblePagesOnly.length || doc.pages.length
        );
        const maxBodyBottom = 1123 - bottomPad + 2;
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
    doc.style.signPlace,
    onAutoOverflowPage,
  ]);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const activePageIdRef = useRef(activePageId);
  const scrollSyncedPageRef = useRef<string | null>(null);
  const ignoreScrollSyncUntilRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    activePageIdRef.current = activePageId;
    if (scrollSyncedPageRef.current === activePageId) {
      scrollSyncedPageRef.current = null;
    } else {
      // Skip scroll-based re-selection briefly while smooth scrollIntoView runs after a click
      ignoreScrollSyncUntilRef.current = Date.now() + 650;
    }
  }, [activePageId]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const syncActivePageFromScroll = React.useCallback(() => {
    const container = canvasRef.current;
    if (!container || pageViewMode === 'single' || doc.pages.length <= 1) return;
    if (Date.now() < ignoreScrollSyncUntilRef.current) return;

    const sheets = Array.from(
      container.querySelectorAll<HTMLElement>('.contract-paper-sheet[data-page-id]')
    );
    if (sheets.length === 0) return;

    const cRect = container.getBoundingClientRect();
    if (cRect.height <= 0) return;

    // Detect bottom-of-scroll clearly so the final page always selects when reached
    const nearBottom =
      container.scrollHeight > container.clientHeight + 8 &&
      container.scrollTop + container.clientHeight >= container.scrollHeight - 20;

    let bestPageId: string | null = null;
    if (nearBottom) {
      bestPageId = sheets[sheets.length - 1].dataset.pageId || null;
    } else {
      const focalY = cRect.top + cRect.height * 0.42;
      const focalX = cRect.left + cRect.width * 0.5;
      let bestDist = Infinity;

      for (const sheet of sheets) {
        const pid = sheet.dataset.pageId;
        if (!pid) continue;
        const rect = sheet.getBoundingClientRect();
        const dy =
          rect.top <= focalY && rect.bottom >= focalY
            ? 0
            : Math.min(Math.abs(rect.top - focalY), Math.abs(rect.bottom - focalY));
        const dx =
          pageViewMode === 'grid'
            ? rect.left <= focalX && rect.right >= focalX
              ? 0
              : Math.min(Math.abs(rect.left - focalX), Math.abs(rect.right - focalX)) * 0.35
            : 0;
        const dist = dy + dx;
        if (dist < bestDist) {
          bestDist = dist;
          bestPageId = pid;
        }
      }
    }

    if (bestPageId && bestPageId !== activePageIdRef.current) {
      scrollSyncedPageRef.current = bestPageId;
      activePageIdRef.current = bestPageId;
      onFocusPage(bestPageId);
    }
  }, [doc.pages.length, onFocusPage, pageViewMode]);

  React.useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    if (!el.dataset.wheelZoomActive) {
      el.style.setProperty('--contract-scale', String(scale));
    }
  }, [scale]);

  useEffect(() => {
    if (canvasRef.current) {
      canvasRef.current.scrollTop = 0;
    }
  }, [pageViewMode]);

  return (
    <div
      ref={canvasRef}
      className="contract-canvas-scroll"
      onScroll={() => {
        if (scrollRafRef.current !== null) return;
        scrollRafRef.current = requestAnimationFrame(() => {
          scrollRafRef.current = null;
          syncActivePageFromScroll();
        });
      }}
      onClick={(e) => {
        if (
          (e.target as HTMLElement).closest(
            '.contract-paper-block, .contract-floating-assign-bubble, .contract-sign-place-band, .contract-page-footer-band'
          )
        ) {
          return;
        }
        const paperOuter = (e.target as HTMLElement).closest<HTMLElement>(
          '.contract-paper-outer[data-page-outer-id]'
        );
        const clickedPageId = paperOuter?.dataset.pageOuterId;
        setPickerBlockId(null);
        setPickerQuery('');
        window.getSelection()?.removeAllRanges();
        if (clickedPageId) {
          onFocusPage(clickedPageId);
        }
        onClearSelection(clickedPageId);
      }}
      onContextMenu={(e) => {
        const activePg = doc.pages.find((p) => p.id === activePageId) || doc.pages[0];
        if (!activePg) return;
        const fallbackBlock =
          activePg.blocks.find((b) => b.id === activeBlockId) ||
          [...activePg.blocks].reverse().find((b) => b.visible) ||
          activePg.blocks[0];
        if (!fallbackBlock) return;
        onBlockContextMenu?.(e, activePg.id, fallbackBlock.id);
      }}
    >
      {floatingAssignPrompt && (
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

      <div className={`contract-pages-stack ${pageViewMode === 'grid' ? 'is-grid-view' : ''} ${pageViewMode === 'single' ? 'is-single-view' : ''}`}>
        {(() => {
          const visiblePagesOnly = doc.pages.filter((p) => p.visible);
          const totalVisibleCount = visiblePagesOnly.length || doc.pages.length;
          let visibleOrder = 0;

          return doc.pages.map((page, pageIdx) => {
            const isPageActive = page.id === activePageId;
            const isPageSelected = page.id === selectedPageId;
            const visibleBlocks = page.blocks.filter((b) => b.visible);
            if (page.visible) visibleOrder += 1;
            if (pageViewMode === 'single' && doc.pages.length > 1 && !isPageActive) {
              return null;
            }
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
            const currentVisIndex = page.visible ? visibleOrder - 1 : pageIdx;
            const sheetPaddingBottom = getContractSheetBottomPadding(
              doc,
              page,
              currentVisIndex,
              totalVisibleCount
            );
            const effectiveSignPlace = getEffectiveSignPlaceForPage(
              doc,
              page,
              currentVisIndex,
              totalVisibleCount
            );
            const showFooterOnThisPage = shouldShowFooterOnPage(doc.style, page.id);
            const rawFooterText = doc.style.footerText || '';
            const footerTokens = parseTextWithTokens(rawFooterText);
            const fieldMap = new Map(doc.fields.map((f) => [f.key, f]));

            return (
              <div
                key={page.id}
                data-page-outer-id={page.id}
                className={`contract-paper-outer ${!page.visible ? 'is-page-hidden' : ''} ${isPageSelected ? 'is-page-selected' : ''}`}
                onClick={() => onFocusPage(page.id)}
              >
                <div className="contract-paper-page-chip-row">
                  <span className={`contract-paper-page-chip ${isPageActive ? 'is-active' : ''}`}>
                    {getDisplayPageTitle(page.title, pageIdx)}
                    {!page.visible ? ' (Hidden in export)' : ''}
                  </span>
                </div>

                <div className="contract-paper-frame">
                  <div
                    className="contract-paper-sheet"
                    data-page-id={page.id}
                    onClick={(e) => {
                      const targetEl = e.target as HTMLElement;
                      if (targetEl.closest('[id^="contract-block-"]')) return;
                      const editors = Array.from(
                        e.currentTarget.querySelectorAll<HTMLElement>('[data-block-editor-id]')
                      );
                      for (const ed of editors) {
                        const hit = resolveTokenEdgeClick(ed, e);
                        if (hit && hit.edge !== 'inside') {
                          e.stopPropagation();
                          const blkId = ed.getAttribute('data-block-editor-id');
                          if (blkId) onFocusBlock(page.id, blkId);
                          placeCaretAtTokenBoundary(ed, hit.tokenEl, hit.edge);
                          return;
                        }
                      }
                    }}
                    onContextMenu={(e) => {
                      e.stopPropagation();
                      const targetEl = e.target as HTMLElement;
                      const blkEl = targetEl.closest('[id^="contract-block-"]') as HTMLElement | null;
                      const matchedBlockId = blkEl?.id.replace(/^contract-block-/, '');
                      const fallbackBlk =
                        [...visibleBlocks].reverse().find((b) => b.type === 'text') ||
                        visibleBlocks[visibleBlocks.length - 1] ||
                        page.blocks[0];
                      const resolvedBlockId = matchedBlockId || fallbackBlk?.id || '';
                      if (!resolvedBlockId) return;

                      const cellWrap = targetEl.closest('[data-cell-editor-id]') as HTMLElement | null;
                      let cellCoord: { row: number; col: number } | undefined;
                      if (cellWrap) {
                        const parts = (cellWrap.getAttribute('data-cell-editor-id') || '').split(':');
                        if (parts.length === 3) {
                          const r = parseInt(parts[1], 10);
                          const c = parseInt(parts[2], 10);
                          if (!Number.isNaN(r) && !Number.isNaN(c)) cellCoord = { row: r, col: c };
                        }
                      }
                      onBlockContextMenu?.(
                        e,
                        page.id,
                        resolvedBlockId,
                        cellCoord,
                        Boolean(targetEl.closest('[data-token-key]'))
                      );
                    }}
                    style={{
                      width: '794px',
                      minHeight: '1123px',
                      backgroundColor: doc.style.pageBg || '#FFFFFF',
                      color: doc.style.textColor || '#0A2540',
                      fontFamily: doc.style.fontFamily || 'Inter, sans-serif',
                      fontSize: `${doc.style.fontSize || 13.5}px`,
                      lineHeight: doc.style.lineHeight || 1.6,
                      padding: `${doc.style.paddingY || 44}px ${doc.style.paddingX || 48}px ${sheetPaddingBottom}px ${doc.style.paddingX || 48}px`,
                    }}
                  >
                  {effectiveSignPlace && (
                    <div
                      className="contract-sign-place-band"
                      style={{
                        left: horizontalInset,
                        right: horizontalInset,
                        bottom: showFooterOnThisPage || hasBottomNum ? '54px' : '26px',
                        gridTemplateColumns: `repeat(${Math.max(1, Math.min(4, effectiveSignPlace.columns || 2))}, minmax(0, 1fr))`,
                        fontSize: `${effectiveSignPlace.fontSize || 11.5}px`,
                        color: doc.style.textColor || '#0A2540',
                      }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {effectiveSignPlace.boxes.map((box) => {
                        const justifySelf =
                          box.align === 'left'
                            ? 'start'
                            : box.align === 'center'
                              ? 'center'
                              : 'end';
                        const nameSegs = parseTextWithTokens(box.nameText || '');
                        return (
                          <div
                            key={box.id}
                            className="contract-sign-box-item"
                            style={{ justifySelf }}
                            onClick={() => onSelectSignBox?.(box.id, page.id)}
                          >
                            <div
                              className="contract-sign-box-hover-bar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {(
                                [
                                  { id: 'left', icon: <FiAlignLeft />, label: 'Place Left' },
                                  { id: 'center', icon: <FiAlignCenter />, label: 'Place Center' },
                                  { id: 'right', icon: <FiAlignRight />, label: 'Place Right' },
                                ] as Array<{
                                  id: ContractSignBoxAlign;
                                  icon: React.ReactNode;
                                  label: string;
                                }>
                              ).map((al) => (
                                <button
                                  key={al.id}
                                  type="button"
                                  className={box.align === al.id ? 'is-active' : ''}
                                  title={al.label}
                                  onClick={() => onUpdateSignBoxAlign?.(box.id, al.id, page.id)}
                                >
                                  {al.icon}
                                </button>
                              ))}
                            </div>

                            {box.lineStyle === 'inline_signed' ? (
                              <div className="contract-sign-inline-row">
                                {box.prefixText ? <span>{box.prefixText}</span> : null}
                                <span className="contract-sign-dotted-fill" />
                                <span>{box.labelText}</span>
                              </div>
                            ) : (
                              <>
                                <div className="contract-sign-dotted-top" />
                                <div>{box.labelText}</div>
                              </>
                            )}

                            {box.nameText && box.nameText.trim().length > 0 && (
                              <div className="contract-sign-name-line">
                                {nameSegs.map((seg, sIdx) => {
                                  if (seg.type === 'text') {
                                    return <React.Fragment key={sIdx}>{seg.value}</React.Fragment>;
                                  }
                                  const fld = fieldMap.get(seg.value);
                                  const display = fld
                                    ? formatFieldDisplayValue(fld)
                                    : `[${seg.value}]`;
                                  return (
                                    <span
                                      key={sIdx}
                                      className="contract-sign-token-chip"
                                      style={getFieldInlineStyle(fld)}
                                      title="Click to edit field"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onClickToken(seg.value);
                                      }}
                                    >
                                      {display}
                                    </span>
                                  );
                                })}
                              </div>
                            )}

                            {box.showDateLine && (
                              <div className="contract-sign-date-line">
                                {box.dateLineText || '............ /............ /............'}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {showFooterOnThisPage && (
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
                        footerTokens.map((seg, sIdx) => {
                          if (seg.type === 'text') {
                            return <React.Fragment key={sIdx}>{seg.value}</React.Fragment>;
                          }
                          const key = seg.value;
                          const fld = fieldMap.get(key);
                          const display = fld
                            ? formatFieldDisplayValue(fld)
                            : `[${key}]`;
                          return (
                            <span
                              key={sIdx}
                              className="contract-inline-token"
                              data-token-key={key}
                              onClick={(e) => {
                                e.stopPropagation();
                                onClickToken(key);
                              }}
                            >
                              <span
                                className="contract-token-label"
                                style={getFieldInlineStyle(fld)}
                              >
                                {display}
                              </span>
                            </span>
                          );
                        })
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
                    const isBlockHovered = hoveredBlockId === block.id;
                    const showFloatingBar =
                      pickerBlockId === block.id ||
                      (hoveredBlockId ? isBlockHovered : isBlockActive);
                    const hasTableTarget = Boolean(
                      (isBlockActive && activeCell) ||
                        (selectionRange && selectionRange.blockId === block.id)
                    );
                    const showAssignTagBtn = block.type !== 'table' || hasTableTarget;
                    return (
                      <div
                        key={block.id}
                        id={`contract-block-${block.id}`}
                        className={`contract-paper-block ${isBlockActive ? 'is-active' : ''}`}
                        onMouseEnter={() => {
                          setHoveredBlockId(block.id);
                        }}
                        onMouseLeave={() => {
                          setHoveredBlockId((curr) => (curr === block.id ? null : curr));
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onFocusBlock(page.id, block.id);
                          if (block.type === 'text' && e.target === e.currentTarget) {
                            const editorEl = e.currentTarget.querySelector<HTMLElement>('[data-block-editor-id]');
                            if (editorEl) {
                              const hit = resolveTokenEdgeClick(editorEl, e);
                              if (hit && hit.edge !== 'inside') {
                                placeCaretAtTokenBoundary(editorEl, hit.tokenEl, hit.edge);
                              } else {
                                if (document.activeElement !== editorEl) {
                                  editorEl.focus({ preventScroll: true });
                                }
                                const edRect = editorEl.getBoundingClientRect();
                                const cx = Math.min(edRect.right - 2, Math.max(edRect.left + 2, e.clientX));
                                const cy = Math.min(edRect.bottom - 2, Math.max(edRect.top + 2, e.clientY));
                                const docCaret = document.caretRangeFromPoint?.(cx, cy);
                                if (docCaret && editorEl.contains(docCaret.startContainer)) {
                                  const s = window.getSelection();
                                  s?.removeAllRanges();
                                  s?.addRange(docCaret);
                                }
                              }
                            }
                          }
                        }}
                      >
                        {/* Grouped frosted action bar + Assign Setup Field Picker */}
                        {showFloatingBar && (
                          <div
                            className="contract-block-floating-bar"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {showAssignTagBtn && (
                              <>
                                <div className="contract-bar-group">
                                  <button
                                    type="button"
                                    className={`contract-bar-assign-btn ${pickerBlockId === block.id ? 'is-open' : ''}`}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      if (!isBlockActive) onFocusBlock(page.id, block.id);
                                      setPickerBlockId((curr) => (curr === block.id ? null : block.id));
                                      setPickerQuery('');
                                    }}
                                    title="Assign setup field at cursor"
                                  >
                                    <FiTag />
                                  </button>
                                </div>
                                <span className="contract-bar-divider" />
                              </>
                            )}

                            {block.type === 'table' && (
                              <>
                                <div className="contract-bar-group">
                                  <button
                                    type="button"
                                    className={
                                      captionBlockId === block.id || Boolean((block.caption || '').trim())
                                        ? 'is-open'
                                        : ''
                                    }
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      if (!isBlockActive) onFocusBlock(page.id, block.id);
                                      if (captionBlockId === block.id && !(block.caption || '').trim()) {
                                        setCaptionBlockId(null);
                                        return;
                                      }
                                      setCaptionBlockId(block.id);
                                      setTimeout(() => captionInputRef.current?.focus(), 20);
                                    }}
                                    title="Add or edit table caption"
                                  >
                                    <FiType />
                                  </button>
                                  <button
                                    type="button"
                                    className={
                                      isBlockActive && !activeCell && !selectionRange ? 'is-open' : ''
                                    }
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setPickerBlockId(null);
                                      onSelectWholeBlock?.(page.id, block.id);
                                    }}
                                    title="Select whole table"
                                  >
                                    <FiSquare />
                                  </button>
                                </div>
                                <span className="contract-bar-divider" />
                              </>
                            )}

                            <div className="contract-bar-group">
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
                            </div>

                            <span className="contract-bar-divider" />

                            <div className="contract-bar-group">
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
                            </div>

                            <span className="contract-bar-divider" />

                            <div className="contract-bar-group">
                              <button
                                type="button"
                                disabled={page.blocks.length <= 1}
                                onClick={() => onDeleteBlock(page.id, block.id)}
                                title="Delete block"
                              >
                                <FiTrash2 />
                              </button>
                            </div>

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
                            onFocusBlock={() => onFocusBlock(page.id, block.id)}
                            onChangeHtml={(html) => onUpdateTextBlock(page.id, block.id, html)}
                            onSelectionCapture={onSelectionCapture}
                            onClickToken={onClickToken}
                          />
                        ) : (
                          <TableBlockView
                            block={block}
                            doc={doc}
                            isActive={isBlockActive}
                            selectionRange={selectionRange}
                            activeCell={activeCell}
                            rangeSelectMode={rangeSelectMode}
                            showCaptionInput={captionBlockId === block.id}
                            captionInputRef={captionBlockId === block.id ? captionInputRef : undefined}
                            onBlurCaption={() => {
                              if (!(block.caption || '').trim()) {
                                setCaptionBlockId(null);
                              }
                            }}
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
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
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
