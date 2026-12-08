import React, { useState, useEffect, useMemo } from 'react';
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
                  fontSize: '0.875rem',
                  fontWeight: 700,
                  color: 'var(--accent-primary)',
                  fontFamily: 'monospace',
                  letterSpacing: '0.05em',
                }}
              >
                {serialDisplay}
              </span>
              <span
                style={{
                  fontSize: '0.6875rem',
                  color: 'var(--text-muted)',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  padding: '0.1rem 0.45rem',
                  borderRadius: '0.25rem',
                  fontWeight: 500,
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
            onClick={() => setViewingGroup(row.original)}
            style={{
              height: '30px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
              padding: '0 0.75rem',
              fontSize: '0.75rem',
              fontWeight: 600,
              borderRadius: '0.375rem',
              border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-secondary)',
              color: 'var(--text-primary)',
              cursor: 'pointer',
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
              onClick={() => handleCopyLinks(group)}
              style={{
                height: '30px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                padding: '0 0.875rem',
                fontSize: '0.75rem',
                fontWeight: 600,
                borderRadius: '0.375rem',
                border: isCopied ? '1px solid #10B981' : '1px solid var(--border-color)',
                backgroundColor: isCopied ? 'rgba(16, 185, 129, 0.15)' : 'var(--bg-secondary)',
                color: isCopied ? '#10B981' : 'var(--text-primary)',
                cursor: 'pointer',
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
            onClick={() => handleDeleteGroup(row.original.id)}
            title="Delete Group"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: '0.25rem',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '0.25rem',
            }}
          >
            <FiTrash2 style={{ fontSize: '0.875rem' }} />
          </button>
        ),
      },
    ],
    [copiedId]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Section Tabs: Property URLs vs Group Links inside General URL */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '0.875rem',
          borderBottom: '1px solid var(--border-color)',
          paddingBottom: '0.75rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setActiveSection('property')}
            style={{
              height: '36px',
              padding: '0 0.95rem',
              borderRadius: '0.5rem',
              border: activeSection === 'property' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
              backgroundColor: activeSection === 'property' ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-surface)',
              color: activeSection === 'property' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
            }}
          >
            <FiLink size={14} />
            <span>Property URLs</span>
            <span
              style={{
                fontSize: '0.6875rem',
                padding: '0.08rem 0.45rem',
                borderRadius: '999px',
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: activeSection === 'property' ? 'var(--accent-primary)' : 'var(--text-muted)',
              }}
            >
              {urlGroups.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('groups')}
            style={{
              height: '36px',
              padding: '0 0.95rem',
              borderRadius: '0.5rem',
              border: activeSection === 'groups' ? '1px solid var(--accent-primary)' : '1px solid var(--border-color)',
              backgroundColor: activeSection === 'groups' ? 'rgba(59, 130, 246, 0.14)' : 'var(--bg-surface)',
              color: activeSection === 'groups' ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
            }}
          >
            <span>Group Links</span>
            <span
              style={{
                fontSize: '0.6875rem',
                padding: '0.08rem 0.45rem',
                borderRadius: '999px',
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: activeSection === 'groups' ? 'var(--accent-primary)' : 'var(--text-muted)',
              }}
            >
              {groupLinksCount}
            </span>
          </button>
        </div>

        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {activeSection === 'property'
            ? 'Grouped post batches for workflow extraction'
            : 'Saved Facebook group destinations for Group Post selection'}
        </div>
      </div>

      {activeSection === 'groups' ? (
        <GroupLinksManager onCountChange={setGroupLinksCount} />
      ) : (
        <>
      {/* Top Header Toolbar */}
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

        {/* Action Buttons Bar */}
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {urlGroups.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              leftIcon={<FiTrash2 />}
              onClick={handleClearAll}
              style={{ height: '34px', fontSize: '0.78125rem', color: 'var(--text-muted)' }}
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

      {/* Alert Notification Toast */}
      {notification && (
        <div
          style={{
            padding: '0.75rem 1rem',
            borderRadius: '0.5rem',
            backgroundColor: 'var(--status-info-bg)',
            color: 'var(--status-info)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            border: '1px solid var(--border-color)',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <FiCheckCircle style={{ flexShrink: 0 }} />
          <span>{notification}</span>
        </div>
      )}

      {/* Property URLs Data Table (with Search, Sort & Pagination) */}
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
                      padding: '0.625rem 0.875rem',
                      borderRadius: '0.375rem',
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border-color)',
                      gap: '0.5rem',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden', flex: 1 }}>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          fontWeight: 700,
                          color: 'var(--text-muted)',
                          fontFamily: 'monospace',
                          width: '20px',
                        }}
                      >
                        {String(i + 1).padStart(2, '0')}
                      </span>
                      <span
                        style={{
                          fontSize: '0.8125rem',
                          color: 'var(--text-primary)',
                          fontFamily: 'monospace',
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
                        color: 'var(--accent-primary)',
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        flexShrink: 0,
                      }}
                    >
                      <span>Open</span>
                      <FiExternalLink />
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
                  padding: '0.625rem 0.75rem',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '0.375rem',
                  fontSize: '0.75rem',
                  fontFamily: 'monospace',
                  lineHeight: 1.4,
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewingGroup(null)}
              >
                Close
              </Button>

              <button
                type="button"
                onClick={() => handleCopyFromModal(viewingGroup)}
                style={{
                  height: '32px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  padding: '0 0.875rem',
                  fontSize: '0.78125rem',
                  fontWeight: 600,
                  borderRadius: '0.375rem',
                  border: viewModalCopied ? '1px solid #10B981' : '1px solid var(--accent-primary)',
                  backgroundColor: viewModalCopied ? 'rgba(16, 185, 129, 0.15)' : 'var(--accent-primary)',
                  color: viewModalCopied ? '#10B981' : '#FFFFFF',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {viewModalCopied ? (
                  <>
                    <FiCheck />
                    <span>Copied All Links!</span>
                  </>
                ) : (
                  <>
                    <FiCopy />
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
