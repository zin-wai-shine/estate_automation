import React, { useEffect, useRef, useState } from 'react';
import { FiGrid, FiMinus, FiPlus } from 'react-icons/fi';
import type { ContractTableHeaderPosition } from '../types';
import { DEFAULT_TABLE_STYLE } from '../utils/templateEngine';

export interface NewTableConfig {
  rows: number;
  cols: number;
  headerPosition: ContractTableHeaderPosition;
  gridMode: 'all' | 'horizontal' | 'outer';
  borderRadius: number;
  caption?: string;
}

interface InsertTablePopoverProps {
  open: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onInsert: (config: NewTableConfig) => void;
}

const MATRIX_ROWS = 6;
const MATRIX_COLS = 6;

export const InsertTablePopover: React.FC<InsertTablePopoverProps> = ({
  open,
  triggerRef,
  onClose,
  onInsert,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(2);
  const [hoverDim, setHoverDim] = useState<{ r: number; c: number } | null>(null);
  const [headerPosition, setHeaderPosition] = useState<ContractTableHeaderPosition>('left');
  const [gridMode, setGridMode] = useState<'all' | 'horizontal' | 'outer'>(
    DEFAULT_TABLE_STYLE.gridMode
  );
  const [borderRadius, setBorderRadius] = useState<number>(DEFAULT_TABLE_STYLE.borderRadius);
  const [caption, setCaption] = useState('');

  useEffect(() => {
    if (!open) {
      setHoverDim(null);
      return;
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, triggerRef]);

  if (!open) return null;

  const displayRows = hoverDim ? hoverDim.r : rows;
  const displayCols = hoverDim ? hoverDim.c : cols;

  return (
    <div
      ref={popoverRef}
      className="contract-header-dropdown-card contract-table-insert-dropdown"
      role="dialog"
      aria-label="Insert Table"
    >
      <div className="contract-page-num-head">
        <span className="contract-dropdown-title">
          <FiGrid /> Insert Table
        </span>
        <span className="contract-table-dim-pill">
          {displayRows} × {displayCols}
        </span>
      </div>

      {/* Visual Matrix Selector */}
      <div
        className="contract-table-matrix"
        onMouseLeave={() => setHoverDim(null)}
        aria-label="Select table dimensions"
      >
        {Array.from({ length: MATRIX_ROWS }).map((_, rIdx) =>
          Array.from({ length: MATRIX_COLS }).map((__, cIdx) => {
            const r = rIdx + 1;
            const c = cIdx + 1;
            const active = r <= displayRows && c <= displayCols;
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                className={`contract-table-matrix-cell ${active ? 'is-active' : ''}`}
                onMouseEnter={() => setHoverDim({ r, c })}
                onClick={() => {
                  setRows(r);
                  setCols(c);
                  setHoverDim(null);
                }}
                aria-label={`${r} rows by ${c} columns`}
              />
            );
          })
        )}
      </div>

      {/* Exact Row / Col Steppers */}
      <div className="contract-table-stepper-grid">
        <div className="contract-table-stepper-item">
          <span>Rows</span>
          <div className="contract-table-mini-stepper">
            <button
              type="button"
              disabled={rows <= 1}
              onClick={() => setRows((v) => Math.max(1, v - 1))}
              aria-label="Decrease rows"
            >
              <FiMinus />
            </button>
            <strong>{rows}</strong>
            <button
              type="button"
              disabled={rows >= 20}
              onClick={() => setRows((v) => Math.min(20, v + 1))}
              aria-label="Increase rows"
            >
              <FiPlus />
            </button>
          </div>
        </div>

        <div className="contract-table-stepper-item">
          <span>Cols</span>
          <div className="contract-table-mini-stepper">
            <button
              type="button"
              disabled={cols <= 1}
              onClick={() => setCols((v) => Math.max(1, v - 1))}
              aria-label="Decrease columns"
            >
              <FiMinus />
            </button>
            <strong>{cols}</strong>
            <button
              type="button"
              disabled={cols >= 10}
              onClick={() => setCols((v) => Math.min(10, v + 1))}
              aria-label="Increase columns"
            >
              <FiPlus />
            </button>
          </div>
        </div>
      </div>

      {/* Header Position */}
      <div className="contract-select-stack">
        <span>Header</span>
        <div className="contract-seg-mini full" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          {(
            [
              { id: 'top', label: 'Top' },
              { id: 'left', label: 'Left' },
              { id: 'right', label: 'Right' },
              { id: 'none', label: 'None' },
            ] as const
          ).map((hp) => (
            <button
              key={hp.id}
              type="button"
              className={headerPosition === hp.id ? 'is-active' : ''}
              onClick={() => setHeaderPosition(hp.id)}
            >
              {hp.label}
            </button>
          ))}
        </div>
      </div>

      {/* Borders & Radius */}
      <div className="contract-table-style-row">
        <div className="contract-select-stack" style={{ flex: 1 }}>
          <span>Grid</span>
          <div className="contract-seg-mini full" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'horizontal', label: 'Lines' },
                { id: 'outer', label: 'Outer' },
              ] as const
            ).map((gm) => (
              <button
                key={gm.id}
                type="button"
                className={gridMode === gm.id ? 'is-active' : ''}
                onClick={() => setGridMode(gm.id)}
              >
                {gm.label}
              </button>
            ))}
          </div>
        </div>

        <div className="contract-select-stack" style={{ width: '106px' }}>
          <span>Radius</span>
          <div className="contract-seg-mini full" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {[0, 6, 10].map((rad) => (
              <button
                key={rad}
                type="button"
                className={borderRadius === rad ? 'is-active' : ''}
                onClick={() => setBorderRadius(rad)}
              >
                {rad}
              </button>
            ))}
          </div>
        </div>
      </div>

      <input
        type="text"
        className="contract-footer-new-input"
        placeholder="Optional table title..."
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onInsert({
              rows,
              cols,
              headerPosition,
              gridMode,
              borderRadius,
              caption: caption.trim() || undefined,
            });
            onClose();
          }
        }}
      />

      <button
        type="button"
        className="contract-primary-action-btn"
        style={{ width: '100%' }}
        onClick={() => {
          onInsert({
            rows,
            cols,
            headerPosition,
            gridMode,
            borderRadius,
            caption: caption.trim() || undefined,
          });
          onClose();
        }}
      >
        <FiPlus /> Insert {rows} × {cols} Table
      </button>
    </div>
  );
};
