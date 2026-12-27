import React, { useEffect, useRef, useState } from 'react';
import {
  FiCheck,
  FiChevronRight,
  FiCopy,
  FiDownload,
  FiFile,
  FiFileText,
  FiFolder,
  FiGrid,
  FiLayers,
  FiPlus,
} from 'react-icons/fi';

export type ContractPageViewMode = 'single' | 'scroll' | 'grid';

interface FileMenuPopoverProps {
  open: boolean;
  pageViewMode: ContractPageViewMode;
  exportingType: 'pdf' | 'docx' | null;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onAllFiles: () => void;
  onNewContract: () => void;
  onDuplicateContract: () => void;
  onChangePageView: (mode: ContractPageViewMode) => void;
  onExportPdf: () => void;
  onExportDocx: () => void;
}

const PAGE_VIEW_OPTIONS: Array<{
  id: ContractPageViewMode;
  label: string;
  icon: React.ReactNode;
}> = [
  { id: 'single', label: 'Single page', icon: <FiFile /> },
  { id: 'scroll', label: 'Scroll', icon: <FiLayers /> },
  { id: 'grid', label: 'Grid', icon: <FiGrid /> },
];

export const FileMenuPopover: React.FC<FileMenuPopoverProps> = ({
  open,
  pageViewMode,
  exportingType,
  triggerRef,
  onClose,
  onAllFiles,
  onNewContract,
  onDuplicateContract,
  onChangePageView,
  onExportPdf,
  onExportDocx,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [subMenu, setSubMenu] = useState<'page_view' | 'export' | null>(null);

  useEffect(() => {
    if (!open) {
      setSubMenu(null);
      return;
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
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

  const activeViewLabel =
    PAGE_VIEW_OPTIONS.find((o) => o.id === pageViewMode)?.label || 'Scroll';

  return (
    <div
      ref={menuRef}
      className="contract-file-dropdown-menu"
      role="menu"
      aria-label="File menu"
    >
      <button
        type="button"
        className="contract-file-menu-row"
        onMouseEnter={() => setSubMenu(null)}
        onClick={() => {
          onClose();
          onAllFiles();
        }}
      >
        <span className="contract-file-menu-left">
          <FiFolder />
          <span>All files</span>
        </span>
      </button>

      <button
        type="button"
        className="contract-file-menu-row"
        onMouseEnter={() => setSubMenu(null)}
        onClick={() => {
          onClose();
          onNewContract();
        }}
      >
        <span className="contract-file-menu-left">
          <FiPlus />
          <span>New contract</span>
        </span>
      </button>

      <button
        type="button"
        className="contract-file-menu-row"
        onMouseEnter={() => setSubMenu(null)}
        onClick={() => {
          onClose();
          onDuplicateContract();
        }}
      >
        <span className="contract-file-menu-left">
          <FiCopy />
          <span>Duplicate</span>
        </span>
      </button>

      <div className="contract-file-menu-divider" />

      {/* Page view row + side submenu */}
      <div
        className="contract-file-menu-subwrap"
        onMouseEnter={() => setSubMenu('page_view')}
      >
        <button
          type="button"
          className={`contract-file-menu-row ${subMenu === 'page_view' ? 'is-expanded' : ''}`}
          onClick={() =>
            setSubMenu((cur) => (cur === 'page_view' ? null : 'page_view'))
          }
        >
          <span className="contract-file-menu-left">
            <FiLayers />
            <span>Page view</span>
          </span>
          <span className="contract-file-menu-right">
            <em>{activeViewLabel}</em>
            <FiChevronRight />
          </span>
        </button>

        {subMenu === 'page_view' && (
          <div className="contract-file-submenu-flyout" role="menu">
            {PAGE_VIEW_OPTIONS.map((opt) => {
              const selected = opt.id === pageViewMode;
              return (
                <button
                  key={opt.id}
                  type="button"
                  className={`contract-file-menu-row ${selected ? 'is-selected' : ''}`}
                  onClick={() => {
                    onChangePageView(opt.id);
                    onClose();
                  }}
                >
                  <span className="contract-file-menu-left">
                    {opt.icon}
                    <span>{opt.label}</span>
                  </span>
                  {selected && (
                    <span className="contract-file-menu-check">
                      <FiCheck />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Export row + side submenu */}
      <div
        className="contract-file-menu-subwrap"
        onMouseEnter={() => setSubMenu('export')}
      >
        <button
          type="button"
          className={`contract-file-menu-row ${subMenu === 'export' ? 'is-expanded' : ''}`}
          onClick={() => setSubMenu((cur) => (cur === 'export' ? null : 'export'))}
        >
          <span className="contract-file-menu-left">
            <FiDownload />
            <span>Export</span>
          </span>
          <span className="contract-file-menu-right">
            <FiChevronRight />
          </span>
        </button>

        {subMenu === 'export' && (
          <div className="contract-file-submenu-flyout" role="menu">
            <button
              type="button"
              className="contract-file-menu-row"
              disabled={exportingType !== null}
              onClick={() => {
                onClose();
                onExportPdf();
              }}
            >
              <span className="contract-file-menu-left">
                <FiDownload />
                <span>{exportingType === 'pdf' ? 'Exporting PDF…' : 'PDF (.pdf)'}</span>
              </span>
            </button>

            <button
              type="button"
              className="contract-file-menu-row"
              disabled={exportingType !== null}
              onClick={() => {
                onClose();
                onExportDocx();
              }}
            >
              <span className="contract-file-menu-left">
                <FiFileText />
                <span>{exportingType === 'docx' ? 'Exporting Word…' : 'Word (.docx)'}</span>
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
