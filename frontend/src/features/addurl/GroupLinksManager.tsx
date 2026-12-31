import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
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
  FiRefreshCw,
  FiSquare,
  FiSliders,
  FiSearch,
  FiX,
  FiChevronLeft,
  FiChevronRight,
} from 'react-icons/fi';
import {
  fetchGroupLinks,
  createGroupLinks,
  resolveGroupLinkNames,
  updateGroupLink,
  deleteGroupLink,
  bulkDeleteGroupLinks,
  reorderGroupLinks,
  parseMultipleGroupUrls,
  splitAllGroupUrlsRaw,
  extractGroupLinkIdentity,
  formatGroupMemberCount,
  type GroupLinkItem,
  type GroupLinkReorderMode,
} from '../../services/urlGroupService';
import {
  fetchBrowserProfiles,
  formatBrowserProfileOptionLabel,
  type BrowserProfile,
} from '../browser-processing/browserAutomationService';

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
  const [serialOrderMode, setSerialOrderMode] = useState<string>('saved');
  const [isReorderingSerial, setIsReorderingSerial] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );
  const [mobileSearch, setMobileSearch] = useState('');
  const [mobilePage, setMobilePage] = useState(0);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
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

  // Member count sync state
  const [profilesList, setProfilesList] = useState<BrowserProfile[]>([]);
  const [syncProfileKey, setSyncProfileKey] = useState('');
  const [isSyncingMembers, setIsSyncingMembers] = useState(false);
  const [memberSyncProgress, setMemberSyncProgress] = useState<{
    status: string;
    current: number;
    total: number;
    updated: number;
    currentUrl?: string;
    error?: string;
  } | null>(null);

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
    fetchBrowserProfiles()
      .then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setProfilesList(list);
          setSyncProfileKey((prev) => prev || list[0].profile_key);
        }
      })
      .catch(() => {});

    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
    const unsubUpdated = bridge?.onGroupMemberCountUpdated?.((payload: any) => {
      const updatedRows: GroupLinkItem[] = Array.isArray(payload?.data) ? payload.data : [];
      if (updatedRows.length > 0) {
        const byId = new Map(updatedRows.map((u) => [u.id, u]));
        setLinks((prev) => prev.map((row) => byId.get(row.id) || row));
      } else {
        loadLinks();
      }
    });
    const unsubProgress = bridge?.onGroupMemberSyncProgress?.((prog: any) => {
      if (!prog) return;
      setMemberSyncProgress(prog);
      if (prog.status === 'done' || prog.status === 'stopped' || prog.status === 'error') {
        setIsSyncingMembers(false);
        if (prog.status === 'done') {
          notify(`Synced member counts (${prog.updated || 0} updated).`);
          loadLinks();
        } else if (prog.status === 'stopped') {
          notify(`Member sync stopped (${prog.updated || 0} updated).`);
          loadLinks();
        } else if (prog.error) {
          notify(prog.error);
        }
      }
    });
    return () => {
      unsubUpdated?.();
      unsubProgress?.();
    };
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

  const handleSerialOrderChange = async (nextMode: string) => {
    if (!nextMode || nextMode === 'saved' || isReorderingSerial) return;
    setSerialOrderMode(nextMode);
    setIsReorderingSerial(true);
    try {
      const reordered = await reorderGroupLinks({ mode: nextMode as GroupLinkReorderMode });
      setLinks(reordered);
      onCountChange?.(reordered.length);
      const labelMap: Record<string, string> = {
        members_desc: 'Members: Largest to Lowest',
        members_asc: 'Members: Lowest to Largest',
        name_asc: 'Group Name: A to Z',
        created_asc: 'Added Order: Oldest first',
      };
      notify(`Updated Serial order (${labelMap[nextMode] || nextMode}) — synced to Canvas too.`);
    } catch (err: any) {
      notify(err?.message || 'Failed to update serial order');
    } finally {
      setIsReorderingSerial(false);
    }
  };

  const serialIndexById = useMemo(() => {
    const map = new Map<number, number>();
    links.forEach((item, idx) => map.set(item.id, idx + 1));
    return map;
  }, [links]);

  const missingMemberCountUrls = useMemo(
    () =>
      categoryFilteredLinks
        .filter((l) => !formatGroupMemberCount(l.member_count, l.member_count_num))
        .map((l) => l.url),
    [categoryFilteredLinks]
  );

  const handleSyncMembers = async () => {
    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
    if (!bridge?.syncGroupMemberCounts) {
      notify(
        bridge?.isElectron
          ? 'Please quit (Cmd+Q) and reopen Desktop app to enable Member Count Sync.'
          : 'Desktop app required to sync Facebook group member counts.'
      );
      return;
    }

    const targetUrls =
      selectedIds.length > 0
        ? links.filter((l) => selectedIds.includes(l.id)).map((l) => l.url)
        : missingMemberCountUrls.length > 0
        ? missingMemberCountUrls
        : categoryFilteredLinks.map((l) => l.url);

    if (targetUrls.length === 0) {
      notify('No group links to sync.');
      return;
    }

    const matchedProf = profilesList.find((p) => p.profile_key === syncProfileKey);
    setIsSyncingMembers(true);
    setMemberSyncProgress({
      status: 'running',
      current: 0,
      total: targetUrls.length,
      updated: 0,
      currentUrl: '',
    });

    try {
      const res = await bridge.syncGroupMemberCounts({
        urls: targetUrls,
        profileKey: syncProfileKey || profilesList[0]?.profile_key || '',
        profileName: matchedProf?.display_name || syncProfileKey || '',
      });
      if (!res?.ok && res?.error) {
        setIsSyncingMembers(false);
        setMemberSyncProgress(null);
        notify(res.error);
      }
    } catch (err: any) {
      setIsSyncingMembers(false);
      setMemberSyncProgress(null);
      notify(err?.message || 'Failed to sync member counts');
    }
  };

  const handleStopSyncMembers = async () => {
    const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
    try {
      await bridge?.stopGroupMemberSync?.();
    } catch {}
    setIsSyncingMembers(false);
  };

  const columns = useMemo<ColumnDef<GroupLinkItem, any>[]>(
    () => [
      {
        id: 'serial',
        header: 'Serial',
        accessorFn: (row) => serialIndexById.get(row.id) || 0,
        meta: { width: '74px', nowrap: true },
        cell: ({ row }) => {
          const serial = serialIndexById.get(row.original.id) ?? row.index + 1;
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>
              {String(serial).padStart(2, '0')}
            </span>
          );
        },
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
                  fontSize: '0.65625rem',
                  fontWeight: 600,
                  padding: '0.12rem 0.5rem',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(120, 120, 128, 0.16)',
                  color: 'var(--text-secondary)',
                }}
              >
                {item.category || 'General'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'member_count',
        header: 'Members',
        accessorFn: (row) => Number(row.member_count_num || 0),
        meta: { width: '115px', align: 'center', nowrap: true },
        cell: ({ row }) => {
          const item = row.original;
          const display = formatGroupMemberCount(item.member_count, item.member_count_num);
          if (!display) {
            return (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', opacity: 0.65 }}>
                —
              </span>
            );
          }
          const exactNum = Number(item.member_count_num || 0);
          const updatedAt = item.member_count_updated_at
            ? formatDate(item.member_count_updated_at).formatted
            : '';
          const tip = [
            exactNum > 0 ? `${exactNum.toLocaleString()} members` : display,
            updatedAt ? `Updated ${updatedAt}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <span
              title={tip}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.32rem',
                padding: '0.2rem 0.6rem',
                borderRadius: '9999px',
                border: '0.5px solid var(--border-color)',
                backgroundColor: 'rgba(120, 120, 128, 0.12)',
                color: 'var(--text-primary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <FiUsers size={11} style={{ color: 'var(--text-muted)' }} />
              {display}
            </span>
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
              className="ea-url-pill-action"
              style={{
                height: '28px',
                padding: '0 0.78rem',
                borderRadius: '9999px',
                border: '0.5px solid var(--border-color)',
                backgroundColor: 'rgba(120, 120, 128, 0.14)',
                color: 'var(--text-primary)',
                fontSize: '0.71875rem',
                fontWeight: 600,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                transition: 'background-color 0.15s ease, color 0.15s ease',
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
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <button
                type="button"
                className="ea-url-icon-btn"
                onClick={() => openEditModal(item)}
                title="Edit Group Link"
                aria-label="Edit Group Link"
              >
                <FiEdit2 size={13} />
              </button>
              <button
                type="button"
                className={`ea-url-icon-btn${isCopied ? ' is-success' : ''}`}
                onClick={() => handleCopyOne(item)}
                title="Copy URL"
                aria-label="Copy URL"
              >
                {isCopied ? <FiCheck size={13} /> : <FiCopy size={13} />}
              </button>
              <button
                type="button"
                className="ea-url-icon-btn is-danger"
                onClick={() => handleDeleteOne(item.id)}
                title="Delete Group Link"
                aria-label="Delete Group Link"
              >
                <FiTrash2 size={13} />
              </button>
            </div>
          );
        },
      },
    ],
    [copiedId, serialIndexById]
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

      {isSyncingMembers && memberSyncProgress && (
        <div
          style={{
            padding: '0.68rem 0.95rem',
            borderRadius: '0.5rem',
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              <FiRefreshCw size={13} className="spin" />
              <span>
                Syncing Group Members ({memberSyncProgress.current || 0}/{memberSyncProgress.total || 0})
              </span>
              <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-muted)' }}>
                · {memberSyncProgress.updated || 0} updated
              </span>
            </div>
            {memberSyncProgress.currentUrl && (
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {memberSyncProgress.currentUrl}
              </div>
            )}
          </div>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FiSquare size={11} />}
            onClick={handleStopSyncMembers}
            style={{ height: '30px', fontSize: '0.75rem', color: '#EF4444', borderColor: 'rgba(239,68,68,0.35)' }}
          >
            Stop
          </Button>
        </div>
      )}

      {isMobile && headerActionEl && createPortal(
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <button
            type="button"
            className={`ea-prop-mob-header-icon${selectedCategory !== 'ALL' || serialOrderMode !== 'saved' ? ' is-active' : ''}`}
            onClick={() => setIsMobileSheetOpen(true)}
            aria-label="Filters & Options"
            style={{ position: 'relative' }}
          >
            <FiSliders size={16} />
            {(selectedCategory !== 'ALL' || serialOrderMode !== 'saved') && (
              <span
                style={{
                  position: 'absolute',
                  top: '7px',
                  right: '7px',
                  width: '7px',
                  height: '7px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--accent-primary)',
                }}
              />
            )}
          </button>
          <button
            type="button"
            className="ea-prop-mob-header-add"
            onClick={() => setIsAddOpen(true)}
          >
            <FiPlus size={16} />
            <span>Add</span>
          </button>
        </div>,
        headerActionEl
      )}

      {isMobile ? (
        (() => {
          const q = mobileSearch.trim().toLowerCase();
          const filtered = q
            ? categoryFilteredLinks.filter(
                (item) =>
                  String(item.name || '').toLowerCase().includes(q) ||
                  String(item.category || '').toLowerCase().includes(q) ||
                  String(item.url || '').toLowerCase().includes(q)
              )
            : categoryFilteredLinks;
          const pageSize = 10;
          const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
          const safePage = Math.min(mobilePage, totalPages - 1);
          const slice = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', width: '100%', paddingBottom: totalPages > 1 || (mobileSelectMode && selectedIds.length > 0) ? '96px' : undefined }}>
              {/* Search Pill (+ Done button when selecting) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div className="ea-mob-search-pill" style={{ flex: 1 }}>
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
                    placeholder="Filter by group name, tag, or URL..."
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
                {mobileSelectMode && (
                  <button
                    type="button"
                    className="ea-prop-mob-pill-btn is-active"
                    onClick={() => {
                      setMobileSelectMode(false);
                      setSelectedIds([]);
                    }}
                  >
                    Done
                  </button>
                )}
              </div>

              {(selectedCategory !== 'ALL' || serialOrderMode !== 'saved') && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  {selectedCategory !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory('ALL');
                        setMobilePage(0);
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 9px',
                        borderRadius: '9999px',
                        border: '0.5px solid rgba(var(--accent-rgb), 0.35)',
                        backgroundColor: 'rgba(var(--accent-rgb), 0.14)',
                        color: 'var(--accent-primary)',
                        fontSize: '0.71875rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      <span>{selectedCategory}</span>
                      <FiX size={11} />
                    </button>
                  )}
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginLeft: 'auto', fontVariantNumeric: 'tabular-nums' }}>
                    {filtered.length} {filtered.length === 1 ? 'group' : 'groups'}
                  </span>
                </div>
              )}

              {/* Apple Mobile Cards (Zero Horizontal Clipping) */}
              {isLoading && links.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="ea-mob-card">
                      <div className="ea-mob-card-body">
                        <span className="ea-skeleton" style={{ width: '62%', height: '14px', borderRadius: '9999px' }} />
                        <span className="ea-skeleton-muted" style={{ width: '38%', height: '12px', borderRadius: '9999px' }} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : slice.length === 0 ? (
                <div
                  className="ea-mob-card"
                  style={{ padding: '2.25rem 1rem', alignItems: 'center', textAlign: 'center', gap: '0.65rem' }}
                >
                  <FiUsers size={24} style={{ color: 'var(--text-muted)' }} />
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {links.length === 0 ? 'No saved group links yet' : 'No group links match your filter'}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {slice.map((item) => {
                    const serial = serialIndexById.get(item.id) ?? 0;
                    const memberDisplay = formatGroupMemberCount(item.member_count, item.member_count_num);
                    const isCopied = copiedId === item.id;
                    const isChecked = selectedIds.includes(item.id);
                    return (
                      <div
                        key={item.id}
                        className="ea-mob-card"
                        style={isChecked ? { borderColor: 'var(--accent-primary)', backgroundColor: 'rgba(var(--accent-rgb), 0.08)' } : undefined}
                        onClick={() => {
                          if (!mobileSelectMode) return;
                          setSelectedIds((prev) =>
                            prev.includes(item.id) ? prev.filter((x) => x !== item.id) : [...prev, item.id]
                          );
                        }}
                      >
                        <div className="ea-mob-card-body">
                          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', minWidth: 0, flex: 1 }}>
                              {mobileSelectMode && (
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {}}
                                  style={{ width: '16px', height: '16px', marginTop: '2px', accentColor: 'var(--accent-primary)', flexShrink: 0 }}
                                />
                              )}
                              <span
                                style={{
                                  fontSize: '0.8125rem',
                                  fontWeight: 700,
                                  color: 'var(--accent-primary)',
                                  fontVariantNumeric: 'tabular-nums',
                                  lineHeight: 1.4,
                                  flexShrink: 0,
                                }}
                              >
                                {String(serial).padStart(2, '0')}
                              </span>
                              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.38, minWidth: 0, wordBreak: 'break-word' }}>
                                {item.name || 'Facebook Group'}
                              </div>
                            </div>

                            {memberDisplay && (
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '3px 8px',
                                  borderRadius: '9999px',
                                  border: '0.5px solid var(--border-color)',
                                  backgroundColor: 'rgba(120, 120, 128, 0.14)',
                                  color: 'var(--text-primary)',
                                  fontSize: '0.71875rem',
                                  fontWeight: 600,
                                  fontVariantNumeric: 'tabular-nums',
                                  whiteSpace: 'nowrap',
                                  flexShrink: 0,
                                }}
                              >
                                <FiUsers size={11} />
                                {memberDisplay}
                              </span>
                            )}
                          </div>

                          <div style={{ paddingLeft: mobileSelectMode ? '48px' : '27px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span
                              style={{
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                backgroundColor: 'rgba(120, 120, 128, 0.16)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {item.category || 'General'}
                            </span>
                          </div>
                        </div>

                        {!mobileSelectMode && (
                          <div className="ea-mob-card-actions">
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="ea-mob-card-btn"
                              style={{ textDecoration: 'none' }}
                            >
                              <FiExternalLink size={13} />
                              <span>Open</span>
                            </a>
                            <button
                              type="button"
                              className={`ea-mob-card-btn${isCopied ? ' is-success' : ''}`}
                              onClick={() => handleCopyOne(item)}
                            >
                              {isCopied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              className="ea-mob-card-btn"
                              onClick={() => {
                                setEditingItem(item);
                                setEditName(item.name || '');
                                setEditCategory(item.category || 'General');
                                setEditUrl(item.url || '');
                                setEditErrorAlert('');
                              }}
                            >
                              <FiEdit2 size={13} />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              className="ea-mob-card-icon-btn"
                              onClick={() => handleDeleteOne(item.id)}
                              aria-label="Delete group link"
                            >
                              <FiTrash2 size={15} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pinned Bottom Pagination Footer (matches Properties List) */}
              {totalPages > 1 && !(mobileSelectMode && selectedIds.length > 0) && (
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

              {/* Floating Bulk Selection Dock */}
              {mobileSelectMode && selectedIds.length > 0 && (
                <div className="ea-prop-mob-bulk-bar">
                  <span className="ea-prop-mob-bulk-count">{selectedIds.length} selected</span>
                  <div className="ea-prop-mob-bulk-actions">
                    <button
                      type="button"
                      className="ea-set-pill-btn"
                      onClick={handleCopySelected}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="ea-set-pill-btn is-danger"
                      onClick={handleBulkDelete}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}

              {/* Mobile Filters & Actions Bottom Sheet */}
              <Modal
                isOpen={isMobileSheetOpen}
                onClose={() => setIsMobileSheetOpen(false)}
                title="Filters & Options"
                maxWidth="460px"
                bodyPadding="0.9rem 1rem 1rem"
                footer={
                  <div className="ea-prop-sheet-footer">
                    <button
                      type="button"
                      className="ea-prop-sheet-btn is-secondary"
                      onClick={() => {
                        setSelectedCategory('ALL');
                        setSerialOrderMode('saved');
                        setMobilePage(0);
                      }}
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      className="ea-prop-sheet-btn is-primary"
                      onClick={() => setIsMobileSheetOpen(false)}
                    >
                      Done
                    </button>
                  </div>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Category
                    </label>
                    <Select
                      options={categoryOptions}
                      value={selectedCategory}
                      onChange={(val) => {
                        setSelectedCategory(val);
                        setMobilePage(0);
                      }}
                      width="100%"
                      height="40px"
                      isSearchable={categoryOptions.length > 6}
                      placeholder="All Categories"
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Serial Order
                    </label>
                    <Select
                      options={[
                        { value: 'saved', label: 'Serial: Current Order' },
                        { value: 'members_desc', label: 'Serial: Largest → Lowest' },
                        { value: 'members_asc', label: 'Serial: Lowest → Largest' },
                        { value: 'name_asc', label: 'Serial: Name (A → Z)' },
                        { value: 'created_asc', label: 'Serial: Added Order' },
                      ]}
                      value={serialOrderMode}
                      onChange={(val) => {
                        handleSerialOrderChange(val);
                        setMobilePage(0);
                      }}
                      isDisabled={isReorderingSerial}
                      width="100%"
                      height="40px"
                    />
                  </div>

                  {profilesList.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                        Browser Profile (Member Sync)
                      </label>
                      <Select
                        options={profilesList.map((p) => ({
                          value: p.profile_key,
                          label: formatBrowserProfileOptionLabel(p),
                        }))}
                        value={syncProfileKey || profilesList[0]?.profile_key || ''}
                        onChange={setSyncProfileKey}
                        width="100%"
                        height="40px"
                        isSearchable={profilesList.length > 6}
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Quick Actions
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', flexShrink: 0 }}>
                      {isSyncingMembers ? (
                        <button
                          type="button"
                          className="ea-mob-card-btn"
                          style={{ height: '42px', minHeight: '42px', flexShrink: 0, color: 'var(--status-danger)' }}
                          onClick={() => {
                            setIsMobileSheetOpen(false);
                            handleStopSyncMembers();
                          }}
                        >
                          <FiSquare size={13} />
                          <span>Stop Sync</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ea-mob-card-btn"
                          style={{ height: '42px', minHeight: '42px', flexShrink: 0 }}
                          onClick={() => {
                            setIsMobileSheetOpen(false);
                            handleSyncMembers();
                          }}
                        >
                          <FiRefreshCw size={14} />
                          <span>Refresh</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="ea-mob-card-btn"
                        style={{ height: '42px', minHeight: '42px', flexShrink: 0 }}
                        onClick={() => {
                          setIsMobileSheetOpen(false);
                          handleCopySelected();
                        }}
                      >
                        <FiCopy size={14} />
                        <span>Copy All</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="ea-mob-card-btn"
                      style={{ width: '100%', height: '42px', minHeight: '42px', flex: 'none', flexShrink: 0 }}
                      onClick={() => {
                        setIsMobileSheetOpen(false);
                        setMobileSelectMode((v) => !v);
                        setSelectedIds([]);
                      }}
                    >
                      <FiCheck size={14} />
                      <span>{mobileSelectMode ? 'Exit Selection Mode' : 'Select Multiple'}</span>
                    </button>
                  </div>
                </div>
              </Modal>
            </div>
          );
        })()
      ) : (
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
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Select
                className="ea-prop-pill-select"
                options={categoryOptions}
                value={selectedCategory}
                onChange={setSelectedCategory}
                width="195px"
                height="36px"
                isSearchable={categoryOptions.length > 6}
                placeholder="All Categories"
              />
              <Select
                className="ea-prop-pill-select"
                options={[
                  { value: 'saved', label: 'Serial: Current Order' },
                  { value: 'members_desc', label: 'Serial: Largest → Lowest' },
                  { value: 'members_asc', label: 'Serial: Lowest → Largest' },
                  { value: 'name_asc', label: 'Serial: Name (A → Z)' },
                  { value: 'created_asc', label: 'Serial: Added Order' },
                ]}
                value={serialOrderMode}
                onChange={handleSerialOrderChange}
                isDisabled={isReorderingSerial}
                width="205px"
                height="36px"
                placeholder="Adjust Serial..."
              />
            </div>
          ) : null
        }
        toolbarRight={
          <>
            {links.length > 0 && profilesList.length > 0 && (
              <Select
                className="ea-prop-pill-select"
                options={profilesList.map((p) => ({
                  value: p.profile_key,
                  label: formatBrowserProfileOptionLabel(p),
                }))}
                value={syncProfileKey || profilesList[0]?.profile_key || ''}
                onChange={setSyncProfileKey}
                width="195px"
                height="36px"
                isSearchable={profilesList.length > 6}
                placeholder="Browser profile..."
              />
            )}
            {links.length > 0 && (
              isSyncingMembers ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<FiSquare size={12} />}
                  onClick={handleStopSyncMembers}
                  onMouseDown={(e) => e.preventDefault()}
                  style={{
                    height: '34px',
                    fontSize: '0.78125rem',
                    backgroundColor: 'var(--bg-surface)',
                    color: '#EF4444',
                    borderColor: 'rgba(239,68,68,0.35)',
                    outline: 'none',
                    boxShadow: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Stop Sync
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  leftIcon={<FiRefreshCw />}
                  onClick={handleSyncMembers}
                  onMouseDown={(e) => e.preventDefault()}
                  style={{
                    height: '34px',
                    fontSize: '0.78125rem',
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-color)',
                    outline: 'none',
                    boxShadow: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {selectedIds.length > 0
                    ? `Sync Members (${selectedIds.length})`
                    : missingMemberCountUrls.length > 0
                    ? `Sync Members (${missingMemberCountUrls.length})`
                    : 'Refresh Members'}
                </Button>
              )
            )}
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
              <Button
                variant="outline"
                size="sm"
                leftIcon={<FiCopy />}
                onClick={handleCopySelected}
                style={{ height: '34px', fontSize: '0.78125rem' }}
              >
                Copy All
              </Button>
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
      )}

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
          bodyPadding={isMobile ? '0.9rem 1rem 1rem' : undefined}
          footer={
            <div className="ea-prop-sheet-footer">
              <button
                type="button"
                className="ea-prop-sheet-btn is-secondary"
                onClick={() => setEditingItem(null)}
                disabled={isUpdating}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="ea-edit-group-link-form"
                className="ea-prop-sheet-btn is-primary"
                disabled={isUpdating}
              >
                {isUpdating ? 'Updating...' : 'Save Changes'}
              </button>
            </div>
          }
        >
          <form id="ea-edit-group-link-form" onSubmit={handleUpdateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Group Name</label>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                style={{
                  height: '42px',
                  padding: '0 0.875rem',
                  borderRadius: '12px',
                  border: '0.5px solid var(--border-color)',
                  backgroundColor: 'rgba(118, 118, 128, 0.14)',
                  color: 'var(--text-primary)',
                  fontSize: '0.875rem',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Category / Tag</label>
              <input
                type="text"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                style={{
                  height: '42px',
                  padding: '0 0.875rem',
                  borderRadius: '12px',
                  border: '0.5px solid var(--border-color)',
                  backgroundColor: 'rgba(118, 118, 128, 0.14)',
                  color: 'var(--text-primary)',
                  fontSize: '0.875rem',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <label style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Group URL</label>
              <input
                type="text"
                value={editUrl}
                onChange={(e) => {
                  setEditUrl(e.target.value);
                  setEditErrorAlert('');
                }}
                required
                style={{
                  height: '42px',
                  padding: '0 0.875rem',
                  borderRadius: '12px',
                  border: editErrorAlert ? '1px solid rgba(239, 68, 68, 0.55)' : '0.5px solid var(--border-color)',
                  backgroundColor: 'rgba(118, 118, 128, 0.14)',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  outline: 'none',
                }}
              />
            </div>

            {editErrorAlert && (
              <div
                style={{
                  padding: '0.625rem 0.875rem',
                  borderRadius: '12px',
                  backgroundColor: 'var(--status-danger-bg)',
                  border: '0.5px solid rgba(255, 69, 58, 0.35)',
                  color: 'var(--status-danger)',
                  fontSize: '0.78125rem',
                  fontWeight: 600,
                  lineHeight: 1.4,
                }}
              >
                {editErrorAlert}
              </div>
            )}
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
