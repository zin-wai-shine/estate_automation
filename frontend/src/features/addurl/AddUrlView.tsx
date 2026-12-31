import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { type ColumnDef } from '@tanstack/react-table';
import type { Property } from '../../types';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import { DataTable } from '../../components/ui/DataTable';
import {
  FiPlus,
  FiExternalLink,
  FiCheck,
  FiEye,
  FiCopy,
  FiTrash2,
  FiZap,
  FiCheckCircle,
  FiCalendar,
  FiLink,
  FiSearch,
  FiX,
  FiChevronLeft,
  FiChevronRight,
} from 'react-icons/fi';
import {
  fetchUrlGroups,
  createUrlGroup,
  deleteUrlGroup,
  clearAllUrlGroups,
  fetchGroupLinks,
  type UrlGroupItem,
} from '../../services/urlGroupService';
import { GroupLinksManager } from './GroupLinksManager';

interface AddUrlViewProps {
  properties?: Property[];
  onAddProperty?: (url: string, extractedData?: Partial<Property>) => void;
  onProcessBatch?: (ids: number[]) => void;
}

export const formatOrParseUrls = (text: string): string[] => {
  if (!text) return [];
  const separated = text.replace(/([^\s])(https?:\/\/)/gi, '$1\n$2');
  const matches = separated.match(/https?:\/\/[^\s,;]+/gi);
  if (!matches) {
    return separated
      .split(/[\n\r,;]+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }
  return matches.map((u) => u.trim()).filter((u) => u.length > 0);
};

export const AddUrlView: React.FC<AddUrlViewProps> = () => {
  const [activeSection, setActiveSection] = useState<'property' | 'groups'>('property');
  const [groupLinksCount, setGroupLinksCount] = useState<number>(0);
  const [urlGroups, setUrlGroups] = useState<UrlGroupItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [rawUrlsText, setRawUrlsText] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);
  const [notification, setNotification] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [viewingGroup, setViewingGroup] = useState<UrlGroupItem | null>(null);
  const [viewModalCopied, setViewModalCopied] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [mobileSearch, setMobileSearch] = useState('');
  const [mobilePage, setMobilePage] = useState(0);
  const [headerActionEl, setHeaderActionEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const onResize = () => {
      setIsMobile(window.innerWidth <= 768);
      setHeaderActionEl(document.getElementById('header-action-portal'));
    };
    setHeaderActionEl(document.getElementById('header-action-portal'));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Load URL groups from the backend database table on mount
  const loadGroups = async () => {
    setIsLoading(true);
    try {
      const data = await fetchUrlGroups();
      setUrlGroups(data);
    } catch (err) {
      console.error('Failed to load URL groups:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadGroups();
    fetchGroupLinks()
      .then((list) => setGroupLinksCount(list.length))
      .catch(() => {});
  }, []);

  const sampleTestUrls = [
    'https://www.facebook.com/groups/bangkokcondos/posts/10892419401',
    'https://www.facebook.com/marketplace/item/92841028401',
    'https://www.facebook.com/groups/phromphongrentals/posts/8910243',
  ];

  const insertSampleTestUrls = () => {
    setRawUrlsText(sampleTestUrls.join('\n'));
  };

  const getValidUrls = (): string[] => {
    return formatOrParseUrls(rawUrlsText);
  };

  const handleTextareaChange = (val: string) => {
    if (/(https?:\/\/[^\s]+)(https?:\/\/)/i.test(val)) {
      const autoSplit = val.replace(/([^\s])(https?:\/\/)/gi, '$1\n$2');
      setRawUrlsText(autoSplit);
    } else {
      setRawUrlsText(val);
    }
  };

  const validUrls = getValidUrls();

  // Save multiple or single link together as ONE single row
  const handleSaveUrlGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const textToSave = rawUrlsText.trim();
    if (!textToSave) return;

    setIsSaving(true);
    try {
      const newGroup = await createUrlGroup(textToSave);
      setUrlGroups((prev) => [...prev, newGroup]);
      setIsModalOpen(false);
      setRawUrlsText('');

      const count = newGroup.url_count || validUrls.length || 1;
      setNotification(`Saved group #${newGroup.serial} with ${count} link${count === 1 ? '' : 's'} successfully!`);
      setTimeout(() => setNotification(''), 4000);
    } catch (err: any) {
      alert(err.message || 'Failed to save URL group');
    } finally {
      setIsSaving(false);
    }
  };

  // Copy all links in the group text to clipboard
  const handleCopyLinks = async (group: UrlGroupItem) => {
    try {
      await navigator.clipboard.writeText(group.raw_text);
      setCopiedId(group.id);
      setTimeout(() => setCopiedId(null), 2000);

      const count = group.url_count || 1;
      setNotification(`Copied all ${count} link${count === 1 ? '' : 's'} from Serial #${group.serial} to clipboard!`);
      setTimeout(() => setNotification(''), 3500);
    } catch (err) {
      console.error('Failed to copy to clipboard:', err);
    }
  };

  // Copy links from inside the View modal
  const handleCopyFromModal = async (group: UrlGroupItem) => {
    try {
      await navigator.clipboard.writeText(group.raw_text);
      setViewModalCopied(true);
      setTimeout(() => setViewModalCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const [pendingConfirmAction, setPendingConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Delete a specific row
  const handleDeleteGroup = (id: number) => {
    setPendingConfirmAction({
      title: 'Delete Saved Link Group',
      message: 'Are you sure you want to delete this saved link group?',
      confirmLabel: 'Confirm Delete',
      onConfirm: async () => {
        try {
          await deleteUrlGroup(id);
          setUrlGroups((prev) => prev.filter((g) => g.id !== id));
          if (viewingGroup?.id === id) setViewingGroup(null);
          setNotification('Link group deleted.');
          setTimeout(() => setNotification(''), 3000);
        } catch (err: any) {
          alert(err.message || 'Failed to delete');
        }
      },
    });
  };

  // Bulk clear all groups
  const handleClearAll = () => {
    if (urlGroups.length === 0) return;
    setPendingConfirmAction({
      title: 'Delete All Saved Link Groups',
      message: `Are you sure you want to delete all ${urlGroups.length} saved link group(s)?`,
      confirmLabel: 'Confirm Clear All',
      onConfirm: async () => {
        try {
          await clearAllUrlGroups();
          setUrlGroups([]);
          setNotification('All URL groups cleared.');
          setTimeout(() => setNotification(''), 3000);
        } catch (err: any) {
          alert(err.message || 'Failed to clear');
        }
      },
    });
  };

  // Format date helper
  const formatDate = (dateStr?: string): { formatted: string; relative: string } => {
    if (!dateStr) return { formatted: '-', relative: '' };
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return { formatted: dateStr, relative: '' };

    const formatted = date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const diffMs = Date.now() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    let relative = 'Just now';
    if (diffMins >= 60 * 24) {
      const days = Math.floor(diffMins / (60 * 24));
      relative = `${days}d ago`;
    } else if (diffMins >= 60) {
      const hrs = Math.floor(diffMins / 60);
      relative = `${hrs}h ago`;
    } else if (diffMins >= 1) {
      relative = `${diffMins}m ago`;
    }

    return { formatted, relative };
  };

  // Parse links array from urls_json or raw_text
  const getGroupUrlsList = (group: UrlGroupItem): string[] => {
    if (group.urls_json) {
      try {
        const parsed = JSON.parse(group.urls_json);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return formatOrParseUrls(group.raw_text);
  };

  const propertyTableColumns = useMemo<ColumnDef<UrlGroupItem, any>[]>(
    () => [
      {
        accessorKey: 'serial',
        header: 'Serial',
        meta: { width: '140px', nowrap: true },
        cell: ({ row }) => {
          const group = row.original;
          const serialDisplay = group.serial || String(row.index + 1).padStart(2, '0');
          const count = group.url_count || 1;
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span
                style={{
                  fontSize: '0.84375rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {serialDisplay}
              </span>
              <span
                style={{
                  fontSize: '0.6875rem',
                  color: 'var(--text-muted)',
                  backgroundColor: 'rgba(120, 120, 128, 0.16)',
                  padding: '0.14rem 0.52rem',
                  borderRadius: '9999px',
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {count} {count === 1 ? 'link' : 'links'}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Date',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const { formatted, relative } = formatDate(row.original.created_at);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.125rem' }}>
              <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatted}
              </span>
              {relative && (
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                  {relative}
                </span>
              )}
            </div>
          );
        },
      },
      {
        id: 'view',
        header: 'View',
        enableSorting: false,
        enableGlobalFilter: false,
        meta: { width: '130px', align: 'center', nowrap: true },
        cell: ({ row }) => (
          <button
            type="button"
            className="ea-url-pill-action"
            onClick={() => setViewingGroup(row.original)}
            style={{
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              padding: '0 0.85rem',
              fontSize: '0.75rem',
              fontWeight: 600,
              borderRadius: '9999px',
              border: '0.5px solid var(--border-color)',
              backgroundColor: 'rgba(120, 120, 128, 0.14)',
              color: 'var(--text-primary)',
              cursor: 'pointer',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
          >
            <FiEye style={{ fontSize: '0.875rem' }} />
            <span>View</span>
          </button>
        ),
      },
      {
        id: 'copy',
        header: 'Copy',
        enableSorting: false,
        enableGlobalFilter: false,
        meta: { width: '130px', align: 'center', nowrap: true },
        cell: ({ row }) => {
          const group = row.original;
          const isCopied = copiedId === group.id;
          return (
            <button
              type="button"
              className="ea-url-pill-action"
              onClick={() => handleCopyLinks(group)}
              style={{
                height: '30px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0 0.9rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                borderRadius: '9999px',
                border: isCopied ? '0.5px solid rgba(48, 209, 88, 0.35)' : '0.5px solid var(--border-color)',
                backgroundColor: isCopied ? 'var(--status-success-bg)' : 'rgba(120, 120, 128, 0.14)',
                color: isCopied ? 'var(--status-success)' : 'var(--text-primary)',
                cursor: 'pointer',
                transition: 'background-color 0.15s ease, color 0.15s ease',
              }}
            >
              {isCopied ? (
                <>
                  <FiCheck style={{ fontSize: '0.875rem' }} />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <FiCopy style={{ fontSize: '0.875rem' }} />
                  <span>Copy</span>
                </>
              )}
            </button>
          );
        },
      },
      {
        id: 'delete',
        header: '',
        enableSorting: false,
        enableGlobalFilter: false,
        meta: { width: '60px', align: 'center', nowrap: true },
        cell: ({ row }) => (
          <button
            type="button"
            className="ea-url-icon-btn is-danger"
            onClick={() => handleDeleteGroup(row.original.id)}
            title="Delete Group"
          >
            <FiTrash2 style={{ fontSize: '0.875rem' }} />
          </button>
        ),
      },
    ],
    [copiedId]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? '0.875rem' : '1.25rem', width: '100%', minWidth: 0 }}>
      {/* Section Tabs: Property URLs vs Group Links inside General URL */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.875rem',
          borderBottom: isMobile ? 'none' : '0.5px solid var(--border-color)',
          paddingBottom: isMobile ? 0 : '0.875rem',
        }}
      >
        <div
          role="tablist"
          aria-label="General URL sections"
          className="ea-url-seg-track"
          style={{
            display: isMobile ? 'grid' : 'inline-flex',
            gridTemplateColumns: isMobile ? '1fr 1fr' : undefined,
            width: isMobile ? '100%' : undefined,
            alignItems: 'center',
            gap: '2px',
            padding: '3px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(118, 118, 128, 0.2)',
            boxSizing: 'border-box',
          }}
        >
          {[
            { id: 'property' as const, label: 'Property URLs', count: urlGroups.length, icon: <FiLink size={13} /> },
            { id: 'groups' as const, label: 'Group Links', count: groupLinksCount, icon: null },
          ].map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`ea-url-seg-btn${active ? ' is-active' : ''}`}
                onClick={() => setActiveSection(tab.id)}
                style={{
                  height: isMobile ? '36px' : '30px',
                  padding: isMobile ? '0 0.7rem' : '0 0.9rem',
                  justifyContent: isMobile ? 'center' : undefined,
                  borderRadius: '9999px',
                  border: 'none',
                  fontSize: isMobile ? '0.8125rem' : '0.78125rem',
                  fontWeight: active ? 600 : 500,
                  letterSpacing: '-0.01em',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  whiteSpace: 'nowrap',
                  transition: 'background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease',
                }}
              >
                {tab.icon}
                <span>{tab.label}</span>
                <span
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    padding: '0.08rem 0.45rem',
                    borderRadius: '9999px',
                    backgroundColor: active ? 'rgba(120, 120, 128, 0.24)' : 'rgba(120, 120, 128, 0.16)',
                    color: active ? 'inherit' : 'var(--text-muted)',
                  }}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {!isMobile && (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {activeSection === 'property'
              ? 'Grouped post batches for workflow extraction'
              : 'Saved Facebook group destinations for Group Post selection'}
          </div>
        )}
      </div>

      {activeSection === 'groups' ? (
        <GroupLinksManager onCountChange={setGroupLinksCount} />
      ) : (
        <>
      {isMobile && activeSection === 'property' && headerActionEl && createPortal(
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          {urlGroups.length > 0 && (
            <button
              type="button"
              className="ea-prop-mob-header-icon"
              onClick={handleClearAll}
              aria-label="Clear all URL groups"
              title="Clear All"
            >
              <FiTrash2 size={16} />
            </button>
          )}
          <button
            type="button"
            className="ea-prop-mob-header-add"
            onClick={() => setIsModalOpen(true)}
          >
            <FiPlus size={16} />
            <span>Add</span>
          </button>
        </div>,
        headerActionEl
      )}

      {/* Top Header Toolbar (Desktop only; mobile actions live in top header bar) */}
      {!isMobile && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '0.875rem',
            width: '100%',
          }}
        >
          <div style={{ minWidth: '220px', flex: '1 1 240px' }}>
            <h3 style={{ fontSize: '1.125rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Property URLs
            </h3>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.125rem', marginBottom: 0 }}>
              Collect and store grouped post links. View and copy saved link batches directly.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            {urlGroups.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<FiTrash2 />}
                onClick={handleClearAll}
                style={{
                  height: '34px',
                  fontSize: '0.78125rem',
                  color: 'var(--text-secondary)',
                  flexShrink: 0,
                }}
              >
                Clear All
              </Button>
            )}

            <Button
              variant="primary"
              size="sm"
              leftIcon={<FiPlus />}
              onClick={() => setIsModalOpen(true)}
              style={{ height: '34px', whiteSpace: 'nowrap' }}
            >
              Add Property URL
            </Button>
          </div>
        </div>
      )}

      {/* Alert Notification Toast */}
      {notification && (
        <div
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '12px',
            backgroundColor: 'var(--status-info-bg)',
            color: 'var(--status-info)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            border: '0.5px solid var(--border-color)',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <FiCheckCircle style={{ flexShrink: 0 }} />
          <span>{notification}</span>
        </div>
      )}

      {/* Property URLs: Crisp Apple Mobile Cards vs Desktop DataTable */}
      {isMobile ? (
        (() => {
          const q = mobileSearch.trim().toLowerCase();
          const filtered = q
            ? urlGroups.filter(
                (g) =>
                  String(g.serial || '').toLowerCase().includes(q) ||
                  String(g.created_at || '').toLowerCase().includes(q) ||
                  String(g.raw_text || '').toLowerCase().includes(q)
              )
            : urlGroups;
          const pageSize = 10;
          const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
          const safePage = Math.min(mobilePage, totalPages - 1);
          const slice = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', width: '100%', paddingBottom: totalPages > 1 ? '92px' : undefined }}>
              <div className="ea-mob-search-pill">
                <FiSearch
                  size={15}
                  style={{
                    position: 'absolute',
                    left: '14px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--text-muted)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="text"
                  placeholder="Filter by serial, date, or URL..."
                  value={mobileSearch}
                  onChange={(e) => {
                    setMobileSearch(e.target.value);
                    setMobilePage(0);
                  }}
                />
                {mobileSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setMobileSearch('');
                      setMobilePage(0);
                    }}
                    style={{
                      position: 'absolute',
                      right: '8px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      width: '26px',
                      height: '26px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: 'rgba(120, 120, 128, 0.2)',
                      color: 'var(--text-secondary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <FiX size={13} />
                  </button>
                )}
              </div>

              {isLoading && urlGroups.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {[0, 1, 2].map((idx) => (
                    <div key={idx} className="ea-mob-card">
                      <div className="ea-mob-card-body">
                        <span className="ea-skeleton" style={{ width: '48%', height: '14px', borderRadius: '9999px' }} />
                        <span className="ea-skeleton-muted" style={{ width: '68%', height: '12px', borderRadius: '9999px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : slice.length === 0 ? (
                <div
                  className="ea-mob-card"
                  style={{ padding: '2.25rem 1rem', alignItems: 'center', textAlign: 'center', gap: '0.65rem' }}
                >
                  <FiLink size={24} style={{ color: 'var(--text-muted)' }} />
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {q ? 'No matching link batches' : 'No saved property URLs yet'}
                  </div>
                  {!q && (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<FiPlus />}
                      onClick={() => setIsModalOpen(true)}
                      style={{ height: '38px', marginTop: '4px' }}
                    >
                      Add URL Batch
                    </Button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {slice.map((group, idx) => {
                    const serialDisplay = group.serial || String(safePage * pageSize + idx + 1).padStart(2, '0');
                    const count = group.url_count || 1;
                    const { formatted, relative } = formatDate(group.created_at);
                    const isCopied = copiedId === group.id;
                    return (
                      <div key={group.id} className="ea-mob-card">
                        <div className="ea-mob-card-body">
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span
                                style={{
                                  fontSize: '0.875rem',
                                  fontWeight: 700,
                                  color: 'var(--accent-primary)',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                #{serialDisplay}
                              </span>
                              <span
                                style={{
                                  fontSize: '0.71875rem',
                                  fontWeight: 600,
                                  color: 'var(--text-secondary)',
                                  backgroundColor: 'rgba(120, 120, 128, 0.16)',
                                  padding: '2px 9px',
                                  borderRadius: '9999px',
                                  fontVariantNumeric: 'tabular-nums',
                                }}
                              >
                                {count} {count === 1 ? 'link' : 'links'}
                              </span>
                            </div>
                            {relative && (
                              <span style={{ fontSize: '0.71875rem', color: 'var(--text-muted)' }}>
                                {relative}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                            {formatted}
                          </div>
                        </div>

                        <div className="ea-mob-card-actions">
                          <button
                            type="button"
                            className="ea-mob-card-btn"
                            onClick={() => setViewingGroup(group)}
                          >
                            <FiEye size={14} />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            className={`ea-mob-card-btn${isCopied ? ' is-success' : ''}`}
                            onClick={() => handleCopyLinks(group)}
                          >
                            {isCopied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                            <span>{isCopied ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            className="ea-mob-card-icon-btn"
                            onClick={() => handleDeleteGroup(group.id)}
                            aria-label="Delete group"
                          >
                            <FiTrash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {totalPages > 1 && (
                <div className="ea-prop-mob-pager-dock">
                  <div className="ea-prop-mob-pager">
                    <span className="ea-prop-mob-pager-info">
                      <strong>{safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, filtered.length)}</strong> of <strong>{filtered.length}</strong>
                    </span>
                    <div className="ea-prop-mob-pager-controls">
                      <button
                        type="button"
                        className="ea-prop-mob-pager-btn"
                        disabled={safePage === 0}
                        onClick={() => {
                          setMobilePage((p) => Math.max(0, p - 1));
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        aria-label="Previous page"
                      >
                        <FiChevronLeft size={16} />
                      </button>
                      <span className="ea-prop-mob-pager-page">
                        {safePage + 1} / {totalPages}
                      </span>
                      <button
                        type="button"
                        className="ea-prop-mob-pager-btn"
                        disabled={safePage >= totalPages - 1}
                        onClick={() => {
                          setMobilePage((p) => Math.min(totalPages - 1, p + 1));
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        aria-label="Next page"
                      >
                        <FiChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        <DataTable
          data={urlGroups}
          columns={propertyTableColumns}
          getRowId={(g) => String(g.id)}
          isLoading={isLoading}
          loadingText="Loading saved links..."
          searchPlaceholder="Filter by serial, date, or URL..."
          enableSearch
          minTableWidth="680px"
          defaultPageSize={10}
          pageSizeOptions={[10, 25, 50, 100]}
          emptyContent={
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
              <FiLink style={{ fontSize: '2rem', color: 'var(--text-muted)' }} />
              <div>No saved property URLs yet.</div>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<FiPlus />}
                onClick={() => setIsModalOpen(true)}
                style={{ height: '32px', fontSize: '0.78125rem' }}
              >
                Add Property URL
              </Button>
            </div>
          }
        />
      )}

      {/* Add Property URLs Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => !isSaving && setIsModalOpen(false)}
        title="Add Property URLs"
        maxWidth="540px"
      >
        <form onSubmit={handleSaveUrlGroup} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: 1.4, margin: 0 }}>
            Paste one or multiple Facebook post links below (one link per line). All links will be saved together in a single row.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Facebook Post Link(s)
              </label>
              <button
                type="button"
                onClick={insertSampleTestUrls}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--accent-primary)',
                  fontSize: '0.71875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: 0,
                }}
              >
                <FiZap style={{ color: '#F59E0B' }} />
                <span>Insert Sample Facebook Test URLs</span>
              </button>
            </div>

            <textarea
              rows={6}
              placeholder={`https://facebook.com/groups/realestate/posts/101\nhttps://facebook.com/groups/realestate/posts/102`}
              value={rawUrlsText}
              onChange={(e) => handleTextareaChange(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '0.75rem 0.875rem',
                backgroundColor: 'var(--bg-secondary)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.5rem',
                outline: 'none',
                fontSize: '0.8125rem',
                fontFamily: 'monospace',
                lineHeight: 1.5,
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              {validUrls.length > 0 ? (
                <span style={{ color: 'var(--status-success)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                  <FiCheck /> {validUrls.length} {validUrls.length === 1 ? 'link' : 'links'} detected
                </span>
              ) : (
                <span>Paste links above or use sample test button</span>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.625rem' }}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsModalOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                leftIcon={<FiCheck />}
                disabled={isSaving || rawUrlsText.trim().length === 0}
              >
                {isSaving ? 'Saving...' : 'Save URLs'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* View Grouped Links Modal */}
      {viewingGroup && (
        <Modal
          isOpen={!!viewingGroup}
          onClose={() => setViewingGroup(null)}
          title={`Grouped Links — Serial ${viewingGroup.serial}`}
          maxWidth="640px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Modal Info Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                flexWrap: 'wrap',
                gap: '0.5rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span
                  style={{
                    fontSize: '1rem',
                    fontWeight: 700,
                    color: 'var(--accent-primary)',
                    fontFamily: 'monospace',
                  }}
                >
                  #{viewingGroup.serial}
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    color: '#10B981',
                    backgroundColor: 'rgba(16, 185, 129, 0.12)',
                    padding: '0.15rem 0.5rem',
                    borderRadius: '0.25rem',
                    fontWeight: 600,
                  }}
                >
                  {getGroupUrlsList(viewingGroup).length} Links in Group
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                <FiCalendar style={{ fontSize: '0.8125rem' }} />
                <span>{formatDate(viewingGroup.created_at).formatted}</span>
              </div>
            </div>

            {/* Individual Links List */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                List of URLs in this Batch
              </label>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  maxHeight: '260px',
                  overflowY: 'auto',
                  paddingRight: '0.25rem',
                }}
              >
                {getGroupUrlsList(viewingGroup).map((url, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.65rem 0.85rem',
                      borderRadius: '12px',
                      backgroundColor: 'rgba(118, 118, 128, 0.12)',
                      border: '0.5px solid var(--border-color)',
                      gap: '0.625rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden', flex: 1, minWidth: 0 }}>
                      <span
                        style={{
                          fontSize: '0.71875rem',
                          fontWeight: 700,
                          color: 'var(--accent-primary)',
                          fontVariantNumeric: 'tabular-nums',
                          flexShrink: 0,
                        }}
                      >
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span
                        style={{
                          fontSize: '0.78125rem',
                          color: 'var(--text-primary)',
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {url}
                      </span>
                    </div>

                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      title="Open link in new tab"
                      style={{
                        height: '28px',
                        padding: '0 10px',
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(var(--accent-rgb), 0.14)',
                        color: 'var(--accent-primary)',
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        fontSize: '0.71875rem',
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      <span>Open</span>
                      <FiExternalLink size={11} />
                    </a>
                  </div>
                ))}
              </div>
            </div>

            {/* Raw Text Box */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Raw Group Text
              </label>
              <textarea
                readOnly
                rows={4}
                value={viewingGroup.raw_text}
                style={{
                  width: '100%',
                  padding: '0.7rem 0.85rem',
                  backgroundColor: 'rgba(118, 118, 128, 0.12)',
                  color: 'var(--text-primary)',
                  border: '0.5px solid var(--border-color)',
                  borderRadius: '12px',
                  fontSize: '0.75rem',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  lineHeight: 1.5,
                  wordBreak: 'break-all',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Modal Footer */}
            <div className="ea-prop-sheet-footer" style={{ paddingTop: '0.25rem' }}>
              <button
                type="button"
                className="ea-prop-sheet-btn is-secondary"
                onClick={() => setViewingGroup(null)}
              >
                Close
              </button>

              <button
                type="button"
                className="ea-prop-sheet-btn is-primary"
                onClick={() => handleCopyFromModal(viewingGroup)}
                style={
                  viewModalCopied
                    ? { backgroundColor: 'var(--status-success-bg)', color: 'var(--status-success)', border: '0.5px solid rgba(48, 209, 88, 0.35)' }
                    : undefined
                }
              >
                {viewModalCopied ? (
                  <>
                    <FiCheck size={15} />
                    <span>Copied!</span>
                  </>
                ) : (
                  <>
                    <FiCopy size={15} />
                    <span>Copy All Links</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </Modal>
      )}
        </>
      )}

      <ConfirmActionModal
        isOpen={Boolean(pendingConfirmAction)}
        onClose={() => setPendingConfirmAction(null)}
        onConfirm={() => {
          const action = pendingConfirmAction;
          setPendingConfirmAction(null);
          if (action) void action.onConfirm();
        }}
        title={pendingConfirmAction?.title || 'Confirm Delete'}
        message={pendingConfirmAction?.message || ''}
        confirmLabel={pendingConfirmAction?.confirmLabel || 'Confirm Delete'}
      />
    </div>
  );
};
