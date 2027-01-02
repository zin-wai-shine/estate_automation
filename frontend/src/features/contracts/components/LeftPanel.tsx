import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiArrowDown,
  FiArrowUp,
  FiChevronsDown,
  FiChevronsUp,
  FiPlus,
  FiTrash2,
} from 'react-icons/fi';
import type { ContractDocument } from '../types';
import { getDisplayPageTitle } from '../utils/templateEngine';

export type AddPagePosition = 'above' | 'below' | 'first' | 'last';

interface LeftPanelProps {
  doc: ContractDocument;
  activePageId: string;
  onSelectPage: (pageId: string) => void;
  onAddPage: (position: AddPagePosition) => void;
  onMovePage: (pageId: string, toIndex: number) => void;
  onDeletePage: (pageId: string) => void;
}

export const LeftPanel: React.FC<LeftPanelProps> = ({
  doc,
  activePageId,
  onSelectPage,
  onAddPage,
  onMovePage,
  onDeletePage,
}) => {
  const [addMenuCoords, setAddMenuCoords] = useState<{ x: number; y: number } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ pageId: string; x: number; y: number } | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const addCardRef = useRef<HTMLButtonElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement | null>(null);

  const activePageIdx = Math.max(
    0,
    doc.pages.findIndex((p) => p.id === activePageId)
  );
  const activePageNum = activePageIdx + 1;

  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activePageId]);

  useEffect(() => {
    if (!addMenuCoords) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        addMenuRef.current &&
        !addMenuRef.current.contains(target) &&
        !addCardRef.current?.contains(target)
      ) {
        setAddMenuCoords(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuCoords(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [addMenuCoords]);

  useEffect(() => {
    if (!ctxMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) {
        setCtxMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCtxMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [ctxMenu]);

  const handleChooseAdd = (position: AddPagePosition) => {
    setAddMenuCoords(null);
    onAddPage(position);
  };

  const ctxPageIdx = ctxMenu ? doc.pages.findIndex((p) => p.id === ctxMenu.pageId) : -1;
  const ctxPage = ctxPageIdx >= 0 ? doc.pages[ctxPageIdx] : null;

  return (
    <aside className="contract-left-panel">
      <div className="contract-nav-panel">
        <div className="contract-nav-header">
          <div className="contract-panel-card-title">
            <span>Pages</span>
            <span className="contract-pages-count-badge">{doc.pages.length}</span>
          </div>
        </div>

        <div className="contract-page-thumbs-list">
          <button
            ref={addCardRef}
            type="button"
            className={`contract-page-thumb-card contract-page-add-card ${addMenuCoords ? 'is-open' : ''}`}
            aria-label="Add new page"
            aria-expanded={Boolean(addMenuCoords)}
            onClick={(e) => {
              e.stopPropagation();
              setCtxMenu(null);
              if (addMenuCoords) {
                setAddMenuCoords(null);
                return;
              }
              const rect = e.currentTarget.getBoundingClientRect();
              const x = Math.min(rect.right + 10, window.innerWidth - 170);
              const y = Math.max(10, Math.min(rect.top, window.innerHeight - 175));
              setAddMenuCoords({ x, y });
            }}
          >
            <div className="contract-page-thumb-paper contract-page-add-paper">
              <FiPlus />
            </div>
            <span className="contract-page-thumb-label contract-page-add-label">
              New Page
            </span>
          </button>

          {doc.pages.map((page, idx) => {
            const isActive = page.id === activePageId;
            return (
              <button
                key={page.id}
                ref={isActive ? activeThumbRef : undefined}
                type="button"
                className={`contract-page-thumb-card ${isActive ? 'is-active' : ''} ${!page.visible ? 'is-hidden' : ''}`}
                data-page-card-id={page.id}
                onClick={() => {
                  setCtxMenu(null);
                  setAddMenuCoords(null);
                  onSelectPage(page.id);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setAddMenuCoords(null);
                  const x = Math.max(8, Math.min(e.clientX, window.innerWidth - 224));
                  const y = Math.max(8, Math.min(e.clientY, window.innerHeight - 230));
                  setCtxMenu({ pageId: page.id, x, y });
                }}
              >
                <div className="contract-page-thumb-paper">
                  <span className="is-heading" />
                  <span />
                  <span />
                  <span className="is-short" />
                </div>
                <span className="contract-page-thumb-label">
                  {getDisplayPageTitle(page.title, idx)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {addMenuCoords &&
        createPortal(
          <div
            ref={addMenuRef}
            className="contract-add-page-menu"
            style={{ top: addMenuCoords.y, left: addMenuCoords.x }}
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => handleChooseAdd('above')}
            >
              <FiArrowUp /> Above Page {activePageNum}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleChooseAdd('below')}
            >
              <FiArrowDown /> Below Page {activePageNum}
            </button>
            <div className="contract-add-page-divider" />
            <button
              type="button"
              role="menuitem"
              onClick={() => handleChooseAdd('first')}
            >
              <FiChevronsUp /> At First
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => handleChooseAdd('last')}
            >
              <FiChevronsDown /> At Last
            </button>
          </div>,
          document.body
        )}

      {ctxMenu &&
        ctxPage &&
        createPortal(
          <div
            ref={ctxMenuRef}
            className="contract-context-menu contract-page-context-menu"
            style={{ top: ctxMenu.y, left: ctxMenu.x, width: '210px' }}
            role="menu"
          >
            <div className="contract-page-ctx-title">
              {getDisplayPageTitle(ctxPage.title, ctxPageIdx)}
            </div>

            <button
              type="button"
              className="contract-ctx-item"
              disabled={ctxPageIdx <= 0}
              onClick={() => {
                onMovePage(ctxPage.id, ctxPageIdx - 1);
                setCtxMenu(null);
              }}
            >
              <span className="contract-ctx-left">
                <FiArrowUp />
                <span>Move Up</span>
              </span>
            </button>

            <button
              type="button"
              className="contract-ctx-item"
              disabled={ctxPageIdx >= doc.pages.length - 1}
              onClick={() => {
                onMovePage(ctxPage.id, ctxPageIdx + 1);
                setCtxMenu(null);
              }}
            >
              <span className="contract-ctx-left">
                <FiArrowDown />
                <span>Move Down</span>
              </span>
            </button>

            {doc.pages.length > 1 && (
              <div className="contract-page-move-block">
                <span className="contract-page-move-label">Move to Position</span>
                <div className="contract-page-move-pills">
                  {doc.pages.map((_, slotIdx) => {
                    const isCurrent = slotIdx === ctxPageIdx;
                    return (
                      <button
                        key={slotIdx}
                        type="button"
                        className={`contract-page-slot-pill ${isCurrent ? 'is-current' : ''}`}
                        disabled={isCurrent}
                        onClick={() => {
                          onMovePage(ctxPage.id, slotIdx);
                          setCtxMenu(null);
                        }}
                        title={`Move to Page ${slotIdx + 1}`}
                      >
                        {slotIdx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="contract-ctx-divider" />

            <button
              type="button"
              className="contract-ctx-item is-danger"
              disabled={doc.pages.length <= 1}
              onClick={() => {
                onDeletePage(ctxPage.id);
                setCtxMenu(null);
              }}
            >
              <span className="contract-ctx-left">
                <FiTrash2 />
                <span>Remove Page</span>
              </span>
            </button>
          </div>,
          document.body
        )}
    </aside>
  );
};
