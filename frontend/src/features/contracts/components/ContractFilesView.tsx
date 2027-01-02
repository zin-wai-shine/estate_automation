import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiPlus,
  FiSearch,
  FiFileText,
  FiCopy,
  FiTrash2,
  FiDownload,
  FiEdit2,
  FiMoreHorizontal,
  FiX,
} from 'react-icons/fi';
import type { ContractDocument } from '../types';

interface ContractFilesViewProps {
  contracts: ContractDocument[];
  isLoading?: boolean;
  onOpenContract: (docId: string) => void;
  onCreateNewContract: () => void;
  onDuplicateContract: (docId: string) => void;
  onRenameContract: (docId: string, nextName: string) => void;
  onDeleteContract: (docId: string) => void;
  onExportPdf: (doc: ContractDocument) => Promise<void>;
  onExportDocx: (doc: ContractDocument) => Promise<void>;
}

export const ContractFilesView: React.FC<ContractFilesViewProps> = ({
  contracts,
  isLoading = false,
  onOpenContract,
  onCreateNewContract,
  onDuplicateContract,
  onRenameContract,
  onDeleteContract,
  onExportPdf,
  onExportDocx,
}) => {
  const [query, setQuery] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchClosing, setSearchClosing] = useState(false);
  const searchCloseTimerRef = useRef<number | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; origin: string } | null>(null);
  const menuPortalRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [busyExportId, setBusyExportId] = useState<string | null>(null);
  const [headerActionEl, setHeaderActionEl] = useState<HTMLElement | null>(null);
  const [searchBarRect, setSearchBarRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncPortal = () => {
      setHeaderActionEl(document.getElementById('header-action-portal'));
    };
    syncPortal();
    window.addEventListener('resize', syncPortal);
    return () => window.removeEventListener('resize', syncPortal);
  }, []);

  const measureSearchRect = () => {
    const host = headerActionEl?.closest('header') || headerActionEl?.parentElement?.parentElement;
    if (host) {
      const r = host.getBoundingClientRect();
      return {
        top: Math.max(0, r.top),
        left: Math.max(0, r.left),
        width: r.width,
        height: Math.max(52, r.height),
      };
    }
    return {
      top: 0,
      left: 0,
      width: window.innerWidth,
      height: 56,
    };
  };

  useEffect(() => {
    if (!searchExpanded) {
      return;
    }
    const updateRect = () => {
      setSearchBarRect(measureSearchRect());
    };
    window.addEventListener('resize', updateRect);
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 260);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.clearTimeout(id);
    };
  }, [searchExpanded, headerActionEl]);

  useEffect(() => {
    if (!openMenuId) return;
    const closeMenu = () => {
      setOpenMenuId(null);
      setMenuPos(null);
    };
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (menuPortalRef.current?.contains(target)) return;
      if (menuTriggerRef.current?.contains(target)) return;
      closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown, { passive: true });
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', closeMenu, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', closeMenu, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [openMenuId]);

  const computeMenuPosition = (rect: DOMRect) => {
    const isMob = window.innerWidth <= 768;
    const menuW = isMob ? 206 : 196;
    const menuH = isMob ? 248 : 216;
    const pad = 12;
    const topPad = isMob ? 24 : 12;
    const bottomPad = isMob ? 34 : 16;
    const gap = 8;

    let left: number;
    let originX: 'left' | 'right';
    if (!isMob && window.innerWidth - rect.right - pad >= menuW + 10) {
      left = rect.right + 10;
      originX = 'left';
    } else {
      left = Math.max(pad, Math.min(rect.right - menuW, window.innerWidth - menuW - pad));
      originX = rect.right - left > menuW * 0.5 ? 'right' : 'left';
    }

    const spaceBelow = window.innerHeight - rect.bottom - bottomPad;
    const spaceAbove = rect.top - topPad;
    let top: number;
    let originY: 'top' | 'bottom';
    if (spaceBelow >= menuH) {
      top = rect.bottom + gap;
      originY = 'top';
    } else if (spaceAbove >= menuH || spaceAbove > spaceBelow) {
      top = rect.top - menuH - gap;
      originY = 'bottom';
    } else {
      top = window.innerHeight - menuH - bottomPad;
      originY = 'bottom';
    }
    top = Math.max(topPad, Math.min(top, window.innerHeight - menuH - bottomPad));
    return { top, left, origin: `${originY} ${originX}` };
  };

  const openMenuDoc = openMenuId ? contracts.find((c) => c.id === openMenuId) || null : null;

  const sortedContracts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...contracts]
      .filter((c) => {
        if (!q) return true;
        return (
          (c.name || '').toLowerCase().includes(q) ||
          (c.templateName || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [contracts, query]);

  const startRename = (doc: ContractDocument) => {
    setRenamingId(doc.id);
    setRenameDraft(doc.name || '');
    setOpenMenuId(null);
  };

  const commitRename = (docId: string) => {
    const clean = renameDraft.trim();
    if (clean) {
      onRenameContract(docId, clean);
    }
    setRenamingId(null);
  };

  const handleCardExport = async (doc: ContractDocument, type: 'pdf' | 'docx') => {
    setOpenMenuId(null);
    setBusyExportId(doc.id);
    try {
      if (type === 'pdf') await onExportPdf(doc);
      else await onExportDocx(doc);
    } finally {
      setBusyExportId(null);
    }
  };

  const openSearch = () => {
    if (searchCloseTimerRef.current) {
      window.clearTimeout(searchCloseTimerRef.current);
      searchCloseTimerRef.current = null;
    }
    setSearchBarRect(measureSearchRect());
    setSearchClosing(false);
    setSearchExpanded(true);
  };

  const closeSearch = () => {
    searchInputRef.current?.blur();
    setQuery('');
    setSearchClosing(true);
    if (searchCloseTimerRef.current) {
      window.clearTimeout(searchCloseTimerRef.current);
    }
    searchCloseTimerRef.current = window.setTimeout(() => {
      setSearchExpanded(false);
      setSearchClosing(false);
      setSearchBarRect(null);
      searchCloseTimerRef.current = null;
    }, 240);
  };

  useEffect(() => {
    return () => {
      if (searchCloseTimerRef.current) window.clearTimeout(searchCloseTimerRef.current);
    };
  }, []);

  const navControls = (
    <div className="cf-nav-controls">
      <button
        type="button"
        className={`cf-nav-icon-btn ${query.trim() ? 'has-query' : ''}`}
        onClick={openSearch}
        aria-label="Search contract files"
        title="Search files"
        style={
          searchExpanded && !searchClosing
            ? { opacity: 0, pointerEvents: 'none', transform: 'scale(0.82)' }
            : undefined
        }
      >
        <FiSearch size={17} />
      </button>
    </div>
  );

  const searchOverlay = (searchExpanded || searchClosing) && typeof document !== 'undefined' && createPortal(
    <div
      className={`cf-nav-search-overlay ${searchClosing ? 'is-closing' : 'is-open'}`}
      style={searchBarRect ? {
        top: `${searchBarRect.top}px`,
        left: `${searchBarRect.left}px`,
        width: `${searchBarRect.width}px`,
        height: `${searchBarRect.height}px`,
      } : undefined}
      role="search"
      aria-label="Search contract files"
    >
      <div className="cf-nav-search-field">
        <FiSearch size={16} className="cf-nav-search-icon" />
        <input
          ref={searchInputRef}
          type="text"
          placeholder="Search contract files..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeSearch();
          }}
        />
        {query && (
          <button
            type="button"
            className="cf-nav-search-clear"
            onClick={() => {
              setQuery('');
              searchInputRef.current?.focus();
            }}
            aria-label="Clear search"
          >
            <FiX size={13} />
          </button>
        )}
      </div>
      <button
        type="button"
        className="cf-nav-search-cancel"
        onClick={closeSearch}
      >
        Cancel
      </button>
    </div>,
    document.body
  );

  return (
    <div
      className="contract-files-page"
      onClick={() => setOpenMenuId(null)}
    >
      {headerActionEl && createPortal(navControls, headerActionEl)}
      {searchOverlay}

      <div className="contract-files-container">
        {/* Created Contract Files */}
        <section className="contract-files-section">
          {!headerActionEl && (
            <div className="contract-files-toolbar cf-toolbar-fallback">
              {navControls}
            </div>
          )}

          {isLoading ? (
            <div className="contract-files-grid" aria-busy="true" aria-label="Loading contracts">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="contract-file-card contract-file-skeleton-card">
                  <div className="contract-file-preview">
                    <div
                      className={`contract-file-mini-paper ${idx === 0 ? 'ea-skeleton-muted' : 'ea-skeleton'}`}
                    />
                  </div>
                  <div className="contract-file-caption">
                    <span
                      className="contract-file-skeleton-name ea-skeleton-muted"
                      style={{ width: idx === 0 ? '56%' : idx % 2 === 0 ? '74%' : '64%' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : query.trim() && sortedContracts.length === 0 ? (
            <div className="contract-files-empty">
              <FiFileText className="contract-files-empty-icon" />
              <h3>No matching contract files</h3>
              <p>No saved contracts match &ldquo;{query.trim()}&rdquo;.</p>
            </div>
          ) : (
            <div className="contract-files-grid">
              {!query.trim() && (
                <button
                  type="button"
                  className="contract-file-card contract-file-add-card"
                  onClick={() => onCreateNewContract()}
                >
                  <div className="contract-file-preview">
                    <div className="contract-file-mini-paper contract-file-add-paper">
                      <span className="contract-file-add-plus">
                        <FiPlus />
                      </span>
                    </div>
                  </div>
                  <div className="contract-file-caption">
                    <strong className="contract-file-name">New Contract</strong>
                  </div>
                </button>
              )}
              {sortedContracts.map((doc) => {
                const isMenuOpen = openMenuId === doc.id;
                const isRenaming = renamingId === doc.id;

                return (
                  <div
                    key={doc.id}
                    className={`contract-file-card ${isMenuOpen ? 'has-open-menu' : ''}`}
                    onClick={() => {
                      if (!isRenaming) onOpenContract(doc.id);
                    }}
                  >
                    {/* Vertical Document Card with Centered Icon + Top-Right Actions */}
                    <div className="contract-file-preview">
                      <div className="contract-file-mini-paper contract-file-icon-paper">
                        <span className="contract-file-doc-icon">
                          <FiFileText strokeWidth={1.5} />
                        </span>
                      </div>

                      <div
                        className="contract-file-menu-wrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className={`contract-tiny-action contract-file-more-btn ${isMenuOpen ? 'is-open' : ''}`}
                          onClick={(e) => {
                            if (isMenuOpen) {
                              setOpenMenuId(null);
                              setMenuPos(null);
                              return;
                            }
                            menuTriggerRef.current = e.currentTarget;
                            const rect = e.currentTarget.getBoundingClientRect();
                            setMenuPos(computeMenuPosition(rect));
                            setOpenMenuId(doc.id);
                          }}
                          aria-label="File actions"
                        >
                          <FiMoreHorizontal />
                        </button>
                      </div>
                    </div>

                    {/* Minimal File Name Directly Under the Vertical File */}
                    <div className="contract-file-caption">
                      {isRenaming ? (
                        <input
                          type="text"
                          autoFocus
                          className="contract-file-rename-input is-centered"
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(doc.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(doc.id);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                        />
                      ) : (
                        <strong className="contract-file-name" title={doc.name}>
                          {doc.name || 'Untitled Contract'}
                        </strong>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {openMenuDoc &&
        menuPos &&
        createPortal(
          <div
            ref={menuPortalRef}
            className="contract-popover-menu contract-file-popover"
            role="menu"
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              right: 'auto',
              transformOrigin: menuPos.origin,
              zIndex: 1300,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" role="menuitem" onClick={() => startRename(openMenuDoc)}>
              <span>Rename</span>
              <FiEdit2 />
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpenMenuId(null);
                setMenuPos(null);
                onDuplicateContract(openMenuDoc.id);
              }}
            >
              <span>Duplicate</span>
              <FiCopy />
            </button>
            <div className="contract-popover-divider" />
            <button
              type="button"
              role="menuitem"
              disabled={busyExportId === openMenuDoc.id}
              onClick={() => {
                setMenuPos(null);
                handleCardExport(openMenuDoc, 'pdf');
              }}
            >
              <span>Export PDF</span>
              <FiDownload />
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busyExportId === openMenuDoc.id}
              onClick={() => {
                setMenuPos(null);
                handleCardExport(openMenuDoc, 'docx');
              }}
            >
              <span>Export Word</span>
              <FiFileText />
            </button>
            <div className="contract-popover-divider" />
            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                setOpenMenuId(null);
                setMenuPos(null);
                onDeleteContract(openMenuDoc.id);
              }}
            >
              <span>Delete</span>
              <FiTrash2 />
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};
