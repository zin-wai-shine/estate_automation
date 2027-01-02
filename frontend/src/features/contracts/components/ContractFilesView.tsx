import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiPlus,
  FiSearch,
  FiGrid,
  FiList,
  FiFileText,
  FiCopy,
  FiTrash2,
  FiDownload,
  FiEdit2,
  FiMoreHorizontal,
  FiX,
} from 'react-icons/fi';
import type { ContractDocument } from '../types';
import { collectReferencedKeys } from '../utils/templateEngine';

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

function formatRelativeDate(ts: number): string {
  if (!ts) return 'Recently';
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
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
  const [viewLayout, setViewLayout] = useState<'grid' | 'list'>('grid');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPlacement, setMenuPlacement] = useState<'outside-right' | 'inside-below'>('outside-right');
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

  useEffect(() => {
    if (!searchExpanded) {
      setSearchBarRect(null);
      return;
    }
    const updateRect = () => {
      const host = headerActionEl?.closest('header') || headerActionEl?.parentElement?.parentElement;
      if (host) {
        const r = host.getBoundingClientRect();
        setSearchBarRect({
          top: Math.max(0, r.top),
          left: Math.max(0, r.left),
          width: r.width,
          height: Math.max(52, r.height),
        });
      } else {
        setSearchBarRect({
          top: 0,
          left: 0,
          width: window.innerWidth,
          height: 56,
        });
      }
    };
    updateRect();
    window.addEventListener('resize', updateRect);
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.clearTimeout(id);
    };
  }, [searchExpanded, headerActionEl]);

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

  const navControls = (
    <div className="cf-nav-controls">
      <span className="cf-nav-count" title={`${sortedContracts.length} contract files`}>
        {sortedContracts.length}
      </span>

      <button
        type="button"
        className={`cf-nav-icon-btn ${query.trim() ? 'has-query' : ''}`}
        onClick={() => setSearchExpanded(true)}
        aria-label="Search contract files"
        title="Search files"
      >
        <FiSearch size={16} />
      </button>

      <div className="cf-nav-view-seg" role="group" aria-label="View layout">
        <button
          type="button"
          className={viewLayout === 'grid' ? 'is-active' : ''}
          onClick={() => setViewLayout('grid')}
          title="Grid view"
          aria-label="Grid view"
        >
          <FiGrid size={15} />
        </button>
        <button
          type="button"
          className={viewLayout === 'list' ? 'is-active' : ''}
          onClick={() => setViewLayout('list')}
          title="List view"
          aria-label="List view"
        >
          <FiList size={15} />
        </button>
      </div>
    </div>
  );

  const searchOverlay = searchExpanded && typeof document !== 'undefined' && createPortal(
    <div
      className="cf-nav-search-overlay"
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
            if (e.key === 'Escape') {
              setQuery('');
              setSearchExpanded(false);
            }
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
        onClick={() => {
          setQuery('');
          setSearchExpanded(false);
        }}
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
            <div className="contract-files-grid">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="contract-file-card contract-file-skeleton-card">
                  <div className="contract-file-preview">
                    <div className="contract-file-mini-paper ea-skeleton" />
                  </div>
                  <div className="contract-file-caption">
                    <span className="contract-file-skeleton-name ea-skeleton-muted" />
                  </div>
                </div>
              ))}
            </div>
          ) : (query.trim() && sortedContracts.length === 0) ||
          (viewLayout === 'list' && sortedContracts.length === 0) ? (
            <div className="contract-files-empty">
              <FiFileText className="contract-files-empty-icon" />
              <h3>{query.trim() ? 'No matching contract files' : 'No contracts created yet'}</h3>
              <p>
                {query.trim()
                  ? `No saved contracts match "${query.trim()}".`
                  : 'Create your first smart contract with editable fields, dynamic tables, and instant PDF/Word export.'}
              </p>
              {!query.trim() && (
                <button
                  type="button"
                  className="contract-files-primary-btn"
                  onClick={() => onCreateNewContract()}
                >
                  <FiPlus /> Create First Contract
                </button>
              )}
            </div>
          ) : viewLayout === 'grid' ? (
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
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const roomRight =
                              typeof window !== 'undefined' ? window.innerWidth - rect.right : 0;
                            setMenuPlacement(roomRight >= 190 ? 'outside-right' : 'inside-below');
                            setOpenMenuId(doc.id);
                          }}
                          title="File actions"
                        >
                          <FiMoreHorizontal />
                        </button>

                        {isMenuOpen && (
                          <div className={`contract-popover-menu contract-file-popover is-${menuPlacement}`}>
                            <button type="button" onClick={() => startRename(doc)}>
                              <FiEdit2 /> Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                onDuplicateContract(doc.id);
                              }}
                            >
                              <FiCopy /> Duplicate
                            </button>
                            <button
                              type="button"
                              disabled={busyExportId === doc.id}
                              onClick={() => handleCardExport(doc, 'pdf')}
                            >
                              <FiDownload /> Export PDF
                            </button>
                            <button
                              type="button"
                              disabled={busyExportId === doc.id}
                              onClick={() => handleCardExport(doc, 'docx')}
                            >
                              <FiFileText /> Export Word (.docx)
                            </button>
                            <div className="contract-popover-divider" />
                            <button
                              type="button"
                              className="is-danger"
                              onClick={() => {
                                setOpenMenuId(null);
                                onDeleteContract(doc.id);
                              }}
                            >
                              <FiTrash2 /> Delete
                            </button>
                          </div>
                        )}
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
          ) : (
            <div className="contract-files-list">
              {sortedContracts.map((doc) => {
                const usedCount = collectReferencedKeys(doc.pages).length;
                const pageCount = doc.pages.length;
                const isRenaming = renamingId === doc.id;

                return (
                  <div
                    key={doc.id}
                    className="contract-file-list-row"
                    onClick={() => {
                      if (!isRenaming) onOpenContract(doc.id);
                    }}
                  >
                    <div className="contract-file-list-main">
                      <span className="contract-file-list-icon">
                        <FiFileText />
                      </span>
                      <div className="contract-file-list-text">
                        {isRenaming ? (
                          <input
                            type="text"
                            autoFocus
                            className="contract-file-rename-input"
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
                          <strong>{doc.name || 'Untitled Contract'}</strong>
                        )}
                        <small>
                          {pageCount} {pageCount === 1 ? 'page' : 'pages'} · {usedCount}{' '}
                          {usedCount === 1 ? 'field' : 'fields'} · Updated{' '}
                          {formatRelativeDate(doc.updatedAt)}
                        </small>
                      </div>
                    </div>

                    <div
                      className="contract-file-list-actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="contract-toolbar-btn"
                        onClick={() => onOpenContract(doc.id)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => startRename(doc)}
                        title="Rename"
                      >
                        <FiEdit2 />
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => onDuplicateContract(doc.id)}
                        title="Duplicate"
                      >
                        <FiCopy />
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => handleCardExport(doc, 'pdf')}
                        title="Download PDF"
                      >
                        <FiDownload />
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action is-danger"
                        onClick={() => onDeleteContract(doc.id)}
                        title="Delete file"
                      >
                        <FiTrash2 />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
