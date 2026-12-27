import React, { useEffect, useRef } from 'react';
import {
  FiClipboard,
  FiCopy,
  FiGrid,
  FiPenTool,
  FiPlus,
  FiScissors,
  FiTag,
  FiTrash2,
} from 'react-icons/fi';

export interface ContractContextMenuState {
  x: number;
  y: number;
  pageId: string;
  blockId: string;
  cellCoord?: { row: number; col: number };
  selectedText: string;
  isTokenTarget?: boolean;
}

interface ContractContextMenuProps {
  menu: ContractContextMenuState | null;
  onClose: () => void;
  onCut: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onDeleteSelection: () => void;
  onAssignField: () => void;
  onInsertTable: () => void;
  onAddTableRow?: () => void;
  onAddTableCol?: () => void;
  onOpenSignPlace: () => void;
  onOpenPageFooter: () => void;
}

export const ContractContextMenu: React.FC<ContractContextMenuProps> = ({
  menu,
  onClose,
  onCut,
  onCopy,
  onPaste,
  onDeleteSelection,
  onAssignField,
  onInsertTable,
  onAddTableRow,
  onAddTableCol,
  onOpenSignPlace,
  onOpenPageFooter,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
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
  }, [menu, onClose]);

  if (!menu) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const menuW = 248;
  const estH = menu.cellCoord ? 360 : 295;
  const left = Math.max(10, Math.min(menu.x, vw - menuW - 12));
  const top = Math.max(10, Math.min(menu.y, vh - estH - 12));

  const hasSel = menu.selectedText.trim().length > 0;
  const assignLabel = hasSel
    ? `Assign "${menu.selectedText.trim().slice(0, 16)}${menu.selectedText.trim().length > 16 ? '…' : ''}"`
    : 'Assign field here';

  return (
    <div
      ref={menuRef}
      className="contract-context-menu"
      style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
      role="menu"
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        className="contract-ctx-item"
        disabled={!hasSel}
        onMouseDown={(e) => {
          e.preventDefault();
          onCut();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiScissors />
          <span>Cut</span>
        </span>
        <kbd>⌘X</kbd>
      </button>

      <button
        type="button"
        className="contract-ctx-item"
        disabled={!hasSel}
        onMouseDown={(e) => {
          e.preventDefault();
          onCopy();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiCopy />
          <span>Copy</span>
        </span>
        <kbd>⌘C</kbd>
      </button>

      <button
        type="button"
        className="contract-ctx-item"
        onMouseDown={(e) => {
          e.preventDefault();
          onPaste();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiClipboard />
          <span>Paste</span>
        </span>
        <kbd>⌘V</kbd>
      </button>

      <button
        type="button"
        className="contract-ctx-item"
        disabled={!hasSel}
        onMouseDown={(e) => {
          e.preventDefault();
          onDeleteSelection();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiTrash2 />
          <span>Delete</span>
        </span>
      </button>

      <div className="contract-ctx-divider" />

      {!menu.isTokenTarget && (
        <button
          type="button"
          className="contract-ctx-item"
          onMouseDown={(e) => {
            e.preventDefault();
            onAssignField();
            onClose();
          }}
        >
          <span className="contract-ctx-left">
            <FiTag />
            <span>{assignLabel}</span>
          </span>
        </button>
      )}

      <button
        type="button"
        className="contract-ctx-item"
        onMouseDown={(e) => {
          e.preventDefault();
          onInsertTable();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiGrid />
          <span>Insert table below</span>
        </span>
      </button>

      {menu.cellCoord && (
        <>
          <button
            type="button"
            className="contract-ctx-item"
            onMouseDown={(e) => {
              e.preventDefault();
              onAddTableRow?.();
              onClose();
            }}
          >
            <span className="contract-ctx-left">
              <FiPlus />
              <span>Insert row below</span>
            </span>
          </button>
          <button
            type="button"
            className="contract-ctx-item"
            onMouseDown={(e) => {
              e.preventDefault();
              onAddTableCol?.();
              onClose();
            }}
          >
            <span className="contract-ctx-left">
              <FiPlus />
              <span>Insert column right</span>
            </span>
          </button>
        </>
      )}

      <div className="contract-ctx-divider" />

      <button
        type="button"
        className="contract-ctx-item"
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenSignPlace();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <FiPenTool />
          <span>Sign Place</span>
        </span>
      </button>

      <button
        type="button"
        className="contract-ctx-item"
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpenPageFooter();
          onClose();
        }}
      >
        <span className="contract-ctx-left">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <line x1="7" y1="16" x2="17" y2="16" strokeWidth="2.5" />
          </svg>
          <span>Page Footer</span>
        </span>
      </button>
    </div>
  );
};
