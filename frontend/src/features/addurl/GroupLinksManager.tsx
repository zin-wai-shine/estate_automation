import React, { useEffect, useMemo, useState } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import { DataTable } from '../../components/ui/DataTable';
import { Select } from '../../components/ui/Select';
import {
  FiPlus,
  FiCheck,
  FiCopy,
  FiTrash2,
  FiEdit2,
  FiExternalLink,
  FiUsers,
  FiCheckCircle,
} from 'react-icons/fi';
import {
  fetchGroupLinks,
  createGroupLinks,
  resolveGroupLinkNames,
  updateGroupLink,
  deleteGroupLink,
  bulkDeleteGroupLinks,
  clearAllGroupLinks,
  parseMultipleGroupUrls,
  splitAllGroupUrlsRaw,
  extractGroupLinkIdentity,
  type GroupLinkItem,
} from '../../services/urlGroupService';

interface GroupLinksManagerProps {
  onCountChange?: (count: number) => void;
}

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
  });
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60000);
  let relative = 'Just now';
  if (diffMins >= 60 * 24) relative = `${Math.floor(diffMins / (60 * 24))}d ago`;
  else if (diffMins >= 60) relative = `${Math.floor(diffMins / 60)}h ago`;
  else if (diffMins >= 1) relative = `${diffMins}m ago`;
  return { formatted, relative };
};

export const GroupLinksManager: React.FC<GroupLinksManagerProps> = ({ onCountChange }) => {
  const [links, setLinks] = useState<GroupLinkItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const [notification, setNotification] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Add modal state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [rawGroupInput, setRawGroupInput] = useState('');
  const [addCategory, setAddCategory] = useState('General');
  const [addName, setAddName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [addErrorAlert, setAddErrorAlert] = useState('');
  const [resolvedNamesMap, setResolvedNamesMap] = useState<Record<string, string>>({});
  const [isResolvingNames, setIsResolvingNames] = useState(false);

  // Edit modal state
  const [editingItem, setEditingItem] = useState<GroupLinkItem | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editErrorAlert, setEditErrorAlert] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const notify = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(''), 3500);
  };

  const loadLinks = async () => {
    setIsLoading(true);
    try {
      const data = await fetchGroupLinks();
      setLinks(data);
      onCountChange?.(data.length);
    } catch (err) {
      console.error('Failed to load group links:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadLinks();
  }, []);

  const categoryOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    links.forEach((l) => {
      const cat = (l.category && l.category.trim()) || 'General';
      counts[cat] = (counts[cat] || 0) + 1;
    });
    const opts = Object.keys(counts).map((cat) => ({
      value: cat,
      label: `${cat} (${counts[cat]})`,
    }));
    return [
      { value: 'ALL', label: `All Categories (${links.length})` },
      ...opts,
    ];
  }, [links]);

  const categoryFilteredLinks = useMemo(() => {
    if (selectedCategory === 'ALL') return links;
    return links.filter((l) => (l.category || 'General') === selectedCategory);
  }, [links, selectedCategory]);

  // Auto-split pasted URLs cleanly inside the single multi-link input
  const rawInputUrls = useMemo(() => splitAllGroupUrlsRaw(rawGroupInput), [rawGroupInput]);
  const parsedPreviewUrls = useMemo(() => parseMultipleGroupUrls(rawGroupInput), [rawGroupInput]);

  // Detect duplicate Group IDs against already saved links AND within the pasted input itself
  const duplicateAnalysis = useMemo(() => {
    const savedByKey = new Map<string, GroupLinkItem>();
    for (const item of links) {
      const { key } = extractGroupLinkIdentity(item.url);
      if (key && !savedByKey.has(key)) {
        savedByKey.set(key, item);
      }
    }

    const seenInInput = new Set<string>();
    const savedMatches: Array<{ url: string; groupId: string; existing: GroupLinkItem }> = [];
    const inputDuplicates: Array<{ url: string; groupId: string }> = [];
    const duplicateKeyReason = new Map<string, string>();

    for (const u of rawInputUrls) {
      const { key, groupId } = extractGroupLinkIdentity(u);
      if (!key) continue;
      const labelId = groupId || u;
      const existing = savedByKey.get(key);
      if (existing) {
        savedMatches.push({ url: u, groupId: labelId, existing });
        duplicateKeyReason.set(key, `Already saved as "${existing.name || existing.url}"`);
      } else if (seenInInput.has(key)) {
        inputDuplicates.push({ url: u, groupId: labelId });
        duplicateKeyReason.set(key, 'Duplicate Group ID in pasted list');
      } else {
        seenInInput.add(key);
      }
    }

    const messages: string[] = [];
    if (savedMatches.length > 0) {
      const uniqueSavedIds = Array.from(new Set(savedMatches.map((m) => `${m.groupId} (${m.existing.name || 'Saved'})`)));
      messages.push(`Group ID already exists: ${uniqueSavedIds.join(', ')}`);
    }
    if (inputDuplicates.length > 0) {
      const uniqueDupIds = Array.from(new Set(inputDuplicates.map((d) => d.groupId)));
      messages.push(`Duplicate Group ID pasted multiple times: ${uniqueDupIds.join(', ')}`);
    }

    return {
      hasDuplicates: savedMatches.length > 0 || inputDuplicates.length > 0,
      savedMatches,
      inputDuplicates,
      duplicateKeyReason,
      alertText: messages.join('\n'),
    };
  }, [rawInputUrls, links]);

  // Auto-resolve real Facebook group / page names whenever links are pasted into the Add modal
  useEffect(() => {
    if (!isAddOpen || parsedPreviewUrls.length === 0) return;
    const missing = parsedPreviewUrls.filter((u) => !resolvedNamesMap[u]);
    if (missing.length === 0) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsResolvingNames(true);
      try {
        const fetched = await resolveGroupLinkNames(missing);
        if (!cancelled && fetched && Object.keys(fetched).length > 0) {
          setResolvedNamesMap((prev) => ({ ...prev, ...fetched }));
        }
      } finally {
        if (!cancelled) setIsResolvingNames(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAddOpen, parsedPreviewUrls]);

  const handleMultiInputChange = (val: string) => {
    setAddErrorAlert('');
    if (/([^\s])(https?:\/\/)/i.test(val)) {
      setRawGroupInput(val.replace(/([^\s])(https?:\/\/)/gi, '$1\n$2'));
    } else {
      setRawGroupInput(val);
    }
  };

  const handleCreateLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedPreviewUrls.length === 0 || isSaving) return;

    if (duplicateAnalysis.hasDuplicates) {
      const msg = `Cannot save: ${duplicateAnalysis.alertText}. Please remove the duplicate Group ID(s).`;
      setAddErrorAlert(msg);
      window.alert(msg);
      return;
    }

    setAddErrorAlert('');
    setIsSaving(true);
    try {
      const items = parsedPreviewUrls.map((u, idx) => {
        const preview = (resolvedNamesMap[u] || '').trim();
        const isPlaceholder = !preview || /^Group\s*[·#]/i.test(preview);
        return {
          url: u,
          name: parsedPreviewUrls.length === 1 && addName.trim()
            ? addName.trim()
            : (!isPlaceholder ? preview : undefined),
          _idx: idx,
        };
      }).map(({ url, name }) => ({ url, ...(name ? { name } : {}) }));

      const res = await createGroupLinks({
        items,
        category: addCategory.trim() || 'General',
        name: parsedPreviewUrls.length === 1 ? addName.trim() : undefined,
      });
      setLinks(res.data || []);
      onCountChange?.((res.data || []).length);
      setIsAddOpen(false);
      setRawGroupInput('');
      setAddName('');
      setAddErrorAlert('');
      const createdCount = res.created?.length || 0;
      const skippedCount = res.skipped || 0;
      notify(
        `Added ${createdCount} group link${createdCount === 1 ? '' : 's'}${skippedCount > 0 ? ` (${skippedCount} duplicate${skippedCount === 1 ? '' : 's'} skipped)` : ''}.`
      );
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to save group links';
      setAddErrorAlert(errMsg);
      window.alert(errMsg);
    } finally {
      setIsSaving(false);
    }
  };

  const openEditModal = (item: GroupLinkItem) => {
    setEditingItem(item);
    setEditName(item.name || '');
    setEditCategory(item.category || 'General');
    setEditUrl(item.url || '');
    setEditErrorAlert('');
  };

  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem || isUpdating) return;
    const nextIdentity = extractGroupLinkIdentity(editUrl);
    const conflict = nextIdentity.key
      ? links.find((l) => l.id !== editingItem.id && extractGroupLinkIdentity(l.url).key === nextIdentity.key)
      : undefined;
    if (conflict) {
      const msg = `Cannot save: Group ID "${nextIdentity.groupId || editUrl.trim()}" already exists in "${conflict.name || conflict.url}".`;
      setEditErrorAlert(msg);
      window.alert(msg);
      return;
    }

    setEditErrorAlert('');
    setIsUpdating(true);
    try {
      const updated = await updateGroupLink(editingItem.id, {
        name: editName.trim(),
        category: editCategory.trim() || 'General',
        url: editUrl.trim(),
      });
      setLinks((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setEditingItem(null);
      setEditErrorAlert('');
      notify(`Updated "${updated.name || updated.url}"`);
    } catch (err: any) {
      const errMsg = err?.message || 'Failed to update group link';
      setEditErrorAlert(errMsg);
      window.alert(errMsg);
    } finally {
      setIsUpdating(false);
    }
  };

  const [pendingConfirmAction, setPendingConfirmAction] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const handleDeleteOne = (id: number) => {
    setPendingConfirmAction({
      title: 'Delete Group Link',
      message: 'Are you sure you want to delete this saved group link?',
      confirmLabel: 'Confirm Delete',
      onConfirm: async () => {
        try {
          await deleteGroupLink(id);
          setLinks((prev) => {
            const next = prev.filter((x) => x.id !== id);
            onCountChange?.(next.length);
            return next;
          });
          setSelectedIds((prev) => prev.filter((x) => x !== id));
          notify('Group link deleted.');
        } catch (err: any) {
          alert(err?.message || 'Failed to delete group link');
        }
      },
    });
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    const idsToDelete = [...selectedIds];
    setPendingConfirmAction({
      title: 'Delete Selected Group Links',
      message: `Are you sure you want to delete ${idsToDelete.length} selected group link(s)?`,
      confirmLabel: 'Confirm Delete',
      onConfirm: async () => {
        try {
          await bulkDeleteGroupLinks(idsToDelete);
          const idSet = new Set(idsToDelete);
          setLinks((prev) => {
            const next = prev.filter((x) => !idSet.has(x.id));
            onCountChange?.(next.length);
            return next;
          });
          setSelectedIds([]);
          setSelectionResetKey((k) => k + 1);
          notify(`Deleted ${idSet.size} group link(s).`);
        } catch (err: any) {
          alert(err?.message || 'Failed to delete selected links');
        }
      },
    });
  };

  const handleClearAll = () => {
    if (links.length === 0) return;
    setPendingConfirmAction({
      title: 'Delete All Group Links',
      message: `Are you sure you want to delete ALL ${links.length} saved Facebook group link(s)?`,
      confirmLabel: 'Confirm Delete All',
      onConfirm: async () => {
        try {
          await clearAllGroupLinks();
          setLinks([]);
          onCountChange?.(0);
          setSelectedIds([]);
          setSelectionResetKey((k) => k + 1);
          notify('Cleared all saved group links.');
        } catch (err: any) {
          alert(err?.message || 'Failed to clear group links');
        }
      },
    });
  };

  const handleCopyOne = async (item: GroupLinkItem) => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId(null), 1600);
      notify('Copied group URL to clipboard.');
    } catch {}
  };

  const handleCopySelected = async () => {
    const target = selectedIds.length > 0
      ? links.filter((l) => selectedIds.includes(l.id))
      : categoryFilteredLinks;
    if (target.length === 0) return;
    try {
      await navigator.clipboard.writeText(target.map((t) => t.url).join('\n'));
      notify(`Copied ${target.length} group URL${target.length === 1 ? '' : 's'} to clipboard.`);
    } catch {}
  };

  const columns = useMemo<ColumnDef<GroupLinkItem, any>[]>(
    () => [
      {
        id: 'serial',
        header: 'Serial',
        accessorFn: (_row, index) => index + 1,
        meta: { width: '74px', nowrap: true },
        cell: ({ row }) => (
          <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--accent-primary)', fontFamily: 'monospace' }}>
            {String(row.index + 1).padStart(2, '0')}
          </span>
        ),
      },
      {
        accessorKey: 'name',
        header: 'Group Name',
        meta: { minWidth: '220px' },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.35 }}>
                {item.name || 'Facebook Group'}
              </span>
              <span
                style={{
                  alignSelf: 'flex-start',
                  fontSize: '0.65rem',
                  fontWeight: 600,
                  padding: '0.08rem 0.45rem',
                  borderRadius: '999px',
                  backgroundColor: 'rgba(24, 119, 242, 0.12)',
                  color: '#60A5FA',
                }}
              >
                {item.category || 'General'}
              </span>
            </div>
          );
        },
      },
      {
        accessorKey: 'url',
        header: 'Group URL',
        meta: { width: '132px', align: 'center', nowrap: true },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <a
              href={item.url}
              target="_blank"
              rel="noreferrer"
              title={item.url}
              style={{
                height: '28px',
                padding: '0 0.65rem',
                borderRadius: '0.375rem',
                border: '1px solid rgba(59, 130, 246, 0.3)',
                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                color: '#60A5FA',
                fontSize: '0.75rem',
                fontWeight: 600,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                transition: 'all 0.15s ease',
              }}
            >
              <FiExternalLink size={12} />
              <span>Open Link</span>
            </a>
          );
        },
      },
      {
        accessorKey: 'created_at',
        header: 'Added',
        meta: { width: '155px', nowrap: true },
        cell: ({ row }) => {
          const { formatted, relative } = formatDate(row.original.created_at);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.1rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }}>{formatted}</span>
              {relative && <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>{relative}</span>}
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        enableGlobalFilter: false,
        meta: { width: '118px', align: 'right', nowrap: true },
        cell: ({ row }) => {
          const item = row.original;
          const isCopied = copiedId === item.id;
          return (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                onClick={() => openEditModal(item)}
                title="Edit Group Link"
                aria-label="Edit Group Link"
                style={{
                  height: '28px',
                  width: '28px',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FiEdit2 size={13} />
              </button>
              <button
                type="button"
                onClick={() => handleCopyOne(item)}
                title="Copy URL"
                aria-label="Copy URL"
                style={{
                  height: '28px',
                  width: '28px',
                  borderRadius: '0.375rem',
                  border: isCopied ? '1px solid #10B981' : '1px solid var(--border-color)',
                  backgroundColor: isCopied ? 'rgba(16,185,129,0.14)' : 'var(--bg-secondary)',
                  color: isCopied ? '#10B981' : 'var(--text-primary)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {isCopied ? <FiCheck size={13} /> : <FiCopy size={13} />}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteOne(item.id)}
                title="Delete Group Link"
                aria-label="Delete Group Link"
                style={{
                  height: '28px',
                  width: '28px',
                  borderRadius: '0.375rem',
                  border: '1px solid transparent',
                  backgroundColor: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FiTrash2 size={13} />
              </button>
            </div>
          );
        },
      },
    ],
    [copiedId]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {notification && (
        <div
          style={{
            padding: '0.68rem 0.95rem',
            borderRadius: '0.5rem',
            backgroundColor: 'var(--status-info-bg)',
            color: 'var(--status-info)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            border: '1px solid var(--border-color)',
          }}
        >
          <FiCheckCircle style={{ flexShrink: 0 }} />
          <span>{notification}</span>
        </div>
      )}

      <DataTable
        data={categoryFilteredLinks}
        columns={columns}
        getRowId={(r) => String(r.id)}
        isLoading={isLoading}
        loadingText="Loading saved group links..."
        searchPlaceholder="Filter by group name, tag, or URL..."
        enableSearch
        enableRowSelection
        resetSelectionKey={selectionResetKey}
        onSelectedRowsChange={(rows) => setSelectedIds(rows.map((r) => r.id))}
        minTableWidth="760px"
        defaultPageSize={10}
        pageSizeOptions={[10, 25, 50, 100]}
        toolbarLeft={
          links.length > 0 ? (
            <Select
              options={categoryOptions}
              value={selectedCategory}
              onChange={setSelectedCategory}
              width="200px"
              height="34px"
              isSearchable={categoryOptions.length > 6}
              placeholder="All Categories"
            />
          ) : null
        }
        toolbarRight={
          <>
            {selectedIds.length > 0 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<FiCopy />}
                  onClick={handleCopySelected}
                  style={{ height: '34px', fontSize: '0.78125rem' }}
                >
                  Copy Selected ({selectedIds.length})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<FiTrash2 />}
                  onClick={handleBulkDelete}
                  style={{ height: '34px', fontSize: '0.78125rem', color: '#EF4444', borderColor: 'rgba(239,68,68,0.35)' }}
                >
                  Delete ({selectedIds.length})
                </Button>
              </>
            )}
            {links.length > 0 && selectedIds.length === 0 && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<FiCopy />}
                  onClick={handleCopySelected}
                  style={{ height: '34px', fontSize: '0.78125rem' }}
                >
                  Copy All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<FiTrash2 />}
                  onClick={handleClearAll}
                  style={{ height: '34px', fontSize: '0.78125rem', color: 'var(--text-muted)' }}
                >
                  Clear All
                </Button>
              </>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FiPlus />}
              onClick={() => setIsAddOpen(true)}
              style={{ height: '34px', whiteSpace: 'nowrap' }}
            >
              Add Group Links
            </Button>
          </>
        }
        emptyContent={
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
            <FiUsers style={{ fontSize: '2rem', color: 'var(--text-muted)' }} />
            <div>{links.length === 0 ? 'No saved group links yet.' : 'No group links match your filter.'}</div>
            {links.length === 0 && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<FiPlus />}
                onClick={() => setIsAddOpen(true)}
                style={{ height: '32px', fontSize: '0.78125rem' }}
              >
                Add Group Links
              </Button>
            )}
          </div>
        }
      />

      {/* Add Multiple Group Links Modal (auto-breaks multiple links into individual rows) */}
      <Modal
        isOpen={isAddOpen}
        onClose={() => !isSaving && setIsAddOpen(false)}
        title="Add Group Links"
        maxWidth="580px"
      >
        <form onSubmit={handleCreateLinks} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', lineHeight: 1.4, margin: 0 }}>
            Paste one or many Facebook group links into this box (separated by new lines, spaces, commas, or pasted together). Each link is automatically split into its own row.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: parsedPreviewUrls.length <= 1 ? '1fr 1fr' : '1fr', gap: '0.75rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Category / Tag
              </label>
              <input
                type="text"
                value={addCategory}
                onChange={(e) => setAddCategory(e.target.value)}
                placeholder="e.g. Bangkok Condo"
                style={{
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  outline: 'none',
                }}
              />
            </div>

            {parsedPreviewUrls.length <= 1 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Group Name (Optional)
                </label>
                <input
                  type="text"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Auto from group URL if blank"
                  style={{
                    height: '36px',
                    padding: '0 0.75rem',
                    borderRadius: '0.5rem',
                    border: '1px solid var(--border-color)',
                    backgroundColor: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    outline: 'none',
                  }}
                />
              </div>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Group Link(s)
            </label>
            <textarea
              rows={6}
              value={rawGroupInput}
              onChange={(e) => handleMultiInputChange(e.target.value)}
              placeholder={`https://www.facebook.com/groups/1894631904309673\nhttps://www.facebook.com/groups/562216224982995\nhttps://www.facebook.com/groups/1289857108710058`}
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

          {(duplicateAnalysis.hasDuplicates || addErrorAlert) && (
            <div
              style={{
                padding: '0.65rem 0.85rem',
                borderRadius: '0.5rem',
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.45)',
                color: '#F87171',
                fontSize: '0.78rem',
                fontWeight: 600,
                lineHeight: 1.45,
                whiteSpace: 'pre-line',
              }}
            >
              ⚠️ {addErrorAlert || `Duplicate Group ID found (${duplicateAnalysis.alertText}). Remove the duplicate group link(s) before saving.`}
            </div>
          )}

          {parsedPreviewUrls.length > 0 && (
            <div
              style={{
                padding: '0.65rem 0.75rem',
                borderRadius: '0.5rem',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                maxHeight: '168px',
                overflowY: 'auto',
                display: 'block',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: duplicateAnalysis.hasDuplicates ? '#F59E0B' : '#10B981',
                  marginBottom: '0.4rem',
                }}
              >
                <span>
                  {duplicateAnalysis.hasDuplicates ? '!' : '✓'} {parsedPreviewUrls.length} group link{parsedPreviewUrls.length === 1 ? '' : 's'} broken out{duplicateAnalysis.hasDuplicates ? ' (duplicates detected):' : ' & ready to save:'}
                </span>
                {isResolvingNames && (
                  <span style={{ fontSize: '0.6875rem', fontWeight: 500, color: '#60A5FA' }}>
                    Fetching group names...
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                {parsedPreviewUrls.map((u, idx) => {
                  const resolvedName = resolvedNamesMap[u];
                  const { key, groupId } = extractGroupLinkIdentity(u);
                  const dupReason = key ? duplicateAnalysis.duplicateKeyReason.get(key) : undefined;
                  return (
                    <div
                      key={u}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        flexShrink: 0,
                        padding: '0.28rem 0.45rem',
                        borderRadius: '0.35rem',
                        backgroundColor: dupReason ? 'rgba(239, 68, 68, 0.1)' : 'rgba(255,255,255,0.03)',
                        border: dupReason ? '1px solid rgba(239, 68, 68, 0.45)' : '1px solid var(--border-color)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0, flex: '1 1 auto' }}>
                        <span style={{ fontSize: '0.6875rem', fontWeight: 700, color: dupReason ? '#F87171' : 'var(--accent-primary)', fontFamily: 'monospace', flexShrink: 0 }}>
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            color: dupReason ? '#FCA5A5' : resolvedName ? 'var(--text-primary)' : 'var(--text-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={dupReason || undefined}
                        >
                          {dupReason
                            ? `Duplicate ID ${groupId || ''} — ${dupReason}`
                            : (resolvedName || (isResolvingNames ? 'Looking up group name...' : 'Facebook Group'))}
                        </span>
                      </div>
                      <span
                        title={u}
                        style={{
                          fontSize: '0.6875rem',
                          fontFamily: 'monospace',
                          color: 'var(--text-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: '215px',
                          flexShrink: 0,
                        }}
                      >
                        {u}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.625rem' }}>
            <Button type="button" variant="outline" size="sm" onClick={() => setIsAddOpen(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              leftIcon={<FiCheck />}
              disabled={isSaving || parsedPreviewUrls.length === 0}
            >
              {isSaving
                ? 'Saving...'
                : `Save ${parsedPreviewUrls.length || ''} Group Link${parsedPreviewUrls.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Group Link Modal */}
      {editingItem && (
        <Modal
          isOpen={!!editingItem}
          onClose={() => !isUpdating && setEditingItem(null)}
          title="Edit Group Link"
          maxWidth="480px"
        >
          <form onSubmit={handleUpdateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Group Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                style={{
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Category / Tag</label>
              <input
                type="text"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                style={{
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '0.5rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Group URL</label>
              <input
                type="text"
                value={editUrl}
                onChange={(e) => {
                  setEditUrl(e.target.value);
                  setEditErrorAlert('');
                }}
                required
                style={{
                  height: '36px',
                  padding: '0 0.75rem',
                  borderRadius: '0.5rem',
                  border: editErrorAlert ? '1px solid rgba(239, 68, 68, 0.55)' : '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  fontFamily: 'monospace',
                  outline: 'none',
                }}
              />
            </div>

            {editErrorAlert && (
              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: '0.5rem',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  color: '#F87171',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  lineHeight: 1.4,
                }}
              >
                ⚠️ {editErrorAlert}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.625rem' }}>
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingItem(null)} disabled={isUpdating}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" leftIcon={<FiCheck />} disabled={isUpdating}>
                {isUpdating ? 'Updating...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        </Modal>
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
