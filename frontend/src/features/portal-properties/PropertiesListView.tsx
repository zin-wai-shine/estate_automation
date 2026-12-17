import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { type ColumnDef } from '@tanstack/react-table';
import { LuBuilding2 } from 'react-icons/lu';
import {
  FiHome,
  FiPlus,
  FiEdit2,
  FiTrash2,
  FiExternalLink,
  FiEye,
  FiMessageSquare,
  FiCheck,
  FiX,
  FiMapPin,
  FiLayers,
  FiMaximize2,
  FiDollarSign,
  FiDatabase,
} from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Select } from '../../components/ui/Select';
import { DataTable } from '../../components/ui/DataTable';
import { ConfirmActionModal } from '../../components/ui/ConfirmSafetyCheckbox';
import {
  getActiveTextAIModelGroups,
  getActiveDefaultCopywriterModel,
} from '../facebook-import/aiModelUtils';
import {
  listPortalProperties,
  createPortalProperty,
  updatePortalProperty,
  deletePortalProperty,
  listPortalInquiries,
  updatePortalInquiryStatus,
  getPortalAISettings,
  updatePortalAISettings,
  resolvePortalImageUrl,
  listPortalRawProperties,
  createPortalRawProperty,
  updatePortalRawProperty,
  deletePortalRawProperty,
  type PortalProperty,
  type PortalPropertyStats,
  type PortalInquiry,
  type PortalRawProperty,
} from './portalPropertyService';

const PUBLIC_WEB_URL = 'http://localhost:5175';

const EMPTY_FORM: Partial<PortalProperty> = {
  title: '',
  condo_name: '',
  listing_code: '',
  listing_type: 'rent',
  property_type: 'condo',
  price: 0,
  currency: 'THB',
  bedrooms: 1,
  bathrooms: 1,
  size_sqm: 0,
  floor: '',
  district: '',
  bts_mrt: '',
  address: '',
  pet_friendly: false,
  furnished: 'Fully Furnished',
  highlights: [],
  description: '',
  contact_line: '',
  contact_phone: '',
  status: 'published',
  images: [],
};

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'All Status' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Draft' },
  { value: 'rented', label: 'Rented' },
  { value: 'sold', label: 'Sold' },
];

const TYPE_FILTER_OPTIONS = [
  { value: 'all', label: 'Rent & Sale' },
  { value: 'rent', label: 'For Rent' },
  { value: 'sale', label: 'For Sale' },
];

const LISTING_TYPE_OPTIONS = [
  { value: 'rent', label: 'For Rent' },
  { value: 'sale', label: 'For Sale' },
];

const PROPERTY_TYPE_OPTIONS = [
  { value: 'condo', label: 'Condo' },
  { value: 'house', label: 'House' },
  { value: 'townhouse', label: 'Townhouse' },
  { value: 'penthouse', label: 'Penthouse' },
  { value: 'land', label: 'Land' },
  { value: 'commercial', label: 'Commercial' },
];

const FORM_STATUS_OPTIONS = [
  { value: 'published', label: 'Published (Live on Public Site)' },
  { value: 'draft', label: 'Draft (Hidden)' },
  { value: 'rented', label: 'Rented' },
  { value: 'sold', label: 'Sold' },
];

const EMPTY_RAW_FORM: Partial<PortalRawProperty> = {
  code: '',
  project: '',
  room_type: '',
  size: '',
  floor: '',
  price: '',
  bts_mrt: '',
  owner_agent: 'Agent',
  pet_allowed: 'No',
  from_source: 'Facebook',
  contact_info: '',
  original_link: '',
};

const OWNER_FILTER_OPTIONS = [
  { value: 'all', label: 'Owner & Agent' },
  { value: 'Owner', label: 'Owner' },
  { value: 'Agent', label: 'Agent' },
];

const PET_FILTER_OPTIONS = [
  { value: 'all', label: 'Pet: All' },
  { value: 'Yes', label: 'Pet Allowed: Yes' },
  { value: 'No', label: 'Pet Allowed: No' },
];

const INQUIRY_STATUS_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'closed', label: 'Closed' },
];

export const PropertiesListView: React.FC = () => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  const [activeTab, setActiveTab] = useState<'properties' | 'raw' | 'inquiries'>('properties');
  const [properties, setProperties] = useState<PortalProperty[]>([]);
  const [rawProperties, setRawProperties] = useState<PortalRawProperty[]>([]);
  const [inquiries, setInquiries] = useState<PortalInquiry[]>([]);
  const [selectedRows, setSelectedRows] = useState<PortalProperty[]>([]);
  const [selectedRawRows, setSelectedRawRows] = useState<PortalRawProperty[]>([]);
  const [resetSelectionKey, setResetSelectionKey] = useState(0);
  const [resetRawSelectionKey, setResetRawSelectionKey] = useState(0);
  const [stats, setStats] = useState<PortalPropertyStats>({
    total: 0,
    published: 0,
    draft: 0,
    new_inquiries: 0,
    raw_total: 0,
  });
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');
  const [petFilter, setPetFilter] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [banner, setBanner] = useState<string>('');

  // Public Site Chat Search AI Model setting (persisted in backend DB for localhost:5175)
  const modelGroups = useMemo(() => getActiveTextAIModelGroups(), []);
  const [publicSearchModel, setPublicSearchModel] = useState<string>(
    () => getActiveDefaultCopywriterModel().model || 'gemini-flash-latest'
  );
  const [publicSearchProvider, setPublicSearchProvider] = useState<string>(
    () => getActiveDefaultCopywriterModel().provider || ''
  );
  const [isSavingAiModel, setIsSavingAiModel] = useState(false);
  const [aiModelSavedMsg, setAiModelSavedMsg] = useState('');

  // Top Nav Bar Portal Targets (AppLayout header-center-portal & header-action-portal)
  const [headerCenterEl, setHeaderCenterEl] = useState<HTMLElement | null>(null);
  const [headerActionEl, setHeaderActionEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const syncPortals = () => {
      setHeaderCenterEl(document.getElementById('header-center-portal'));
      setHeaderActionEl(document.getElementById('header-action-portal'));
    };
    syncPortals();
    window.addEventListener('resize', syncPortals);
    return () => window.removeEventListener('resize', syncPortals);
  }, []);

  // Modal state for creating / editing a property
  const [editingProperty, setEditingProperty] = useState<Partial<PortalProperty> | null>(null);
  const [highlightsInput, setHighlightsInput] = useState<string>('');
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Modal state for creating / editing a Raw Data row (12 sheet-format columns)
  const [editingRaw, setEditingRaw] = useState<Partial<PortalRawProperty> | null>(null);
  const [isSavingRaw, setIsSavingRaw] = useState(false);

  // Delete confirmation modal (single or bulk)
  const [deleteTarget, setDeleteTarget] = useState<PortalProperty | null>(null);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<number[] | null>(null);
  const [deleteRawTarget, setDeleteRawTarget] = useState<PortalRawProperty | null>(null);
  const [bulkDeleteRawIds, setBulkDeleteRawIds] = useState<number[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadData = useCallback(async (opts?: { silent?: boolean }) => {
    const isInitial = !hasLoadedRef.current && !opts?.silent;
    if (isInitial) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }
    try {
      const [propRes, rawRes, inqRes] = await Promise.all([
        listPortalProperties({
          status: 'all',
          listing_type: 'all',
        }),
        listPortalRawProperties({
          owner_agent: 'all',
          pet_allowed: 'all',
        }).catch(() => []),
        listPortalInquiries().catch(() => []),
      ]);
      setProperties(propRes.properties);
      setStats(propRes.stats);
      setRawProperties(rawRes);
      setInquiries(inqRes);
      hasLoadedRef.current = true;
    } catch (err: any) {
      setBanner(err?.message || 'Failed to load properties');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onSaved = () => loadData({ silent: true });
    window.addEventListener('bave_portal_property_saved', onSaved);
    window.addEventListener('focus', onSaved);
    return () => {
      window.removeEventListener('bave_portal_property_saved', onSaved);
      window.removeEventListener('focus', onSaved);
    };
  }, [loadData]);

  const filteredProperties = useMemo(() => {
    return properties.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (typeFilter !== 'all' && p.listing_type !== typeFilter) return false;
      return true;
    });
  }, [properties, statusFilter, typeFilter]);

  const filteredRawProperties = useMemo(() => {
    return rawProperties.filter((r) => {
      if (ownerFilter !== 'all') {
        const val = String(r.owner_agent || 'Agent').trim().toLowerCase();
        if (val !== ownerFilter.toLowerCase()) return false;
      }
      if (petFilter !== 'all') {
        const val = String(r.pet_allowed || 'No').trim().toLowerCase();
        if (val !== petFilter.toLowerCase()) return false;
      }
      return true;
    });
  }, [rawProperties, ownerFilter, petFilter]);

  useEffect(() => {
    let mounted = true;
    getPortalAISettings()
      .then((cfg) => {
        if (!mounted) return;
        if (cfg.model) {
          setPublicSearchModel(cfg.model);
          setPublicSearchProvider(cfg.provider || '');
        } else {
          const def = getActiveDefaultCopywriterModel();
          const defModel = def.model || 'gemini-flash-latest';
          setPublicSearchModel(defModel);
          setPublicSearchProvider(def.provider || '');
          updatePortalAISettings(defModel, def.provider).catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const handleSelectPublicAiModel = async (val: string) => {
    setPublicSearchModel(val);
    setIsSavingAiModel(true);
    setAiModelSavedMsg('');
    try {
      const res = await updatePortalAISettings(val);
      setPublicSearchModel(res.model || val);
      setPublicSearchProvider(res.provider || '');
      setAiModelSavedMsg(`Saved · ${res.model || val} (${res.provider || 'auto'})`);
    } catch (err: any) {
      setBanner(err?.message || 'Failed to save Public Search AI model');
    } finally {
      setIsSavingAiModel(false);
    }
  };

  const openEditModal = useCallback((prop?: PortalProperty) => {
    if (prop) {
      setEditingProperty({ ...prop });
      setHighlightsInput((prop.highlights || []).join(', '));
    } else {
      setEditingProperty({ ...EMPTY_FORM });
      setHighlightsInput('');
    }
  }, []);

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProperty) return;
    setIsSavingForm(true);
    try {
      const hl = highlightsInput
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      const payload = {
        ...editingProperty,
        price: Number(editingProperty.price || 0),
        bedrooms: Number(editingProperty.bedrooms ?? 1),
        bathrooms: Number(editingProperty.bathrooms || 1),
        size_sqm: Number(editingProperty.size_sqm || 0),
        highlights: hl,
      };
      if (editingProperty.id) {
        await updatePortalProperty(editingProperty.id, {
          ...payload,
          has_highlights: true,
          has_images: true,
        });
        setBanner('Property updated successfully.');
      } else {
        await createPortalProperty(payload);
        setBanner('Property created and added to Properties List.');
      }
      setEditingProperty(null);
      await loadData({ silent: true });
    } catch (err: any) {
      setBanner(err?.message || 'Failed to save property');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleQuickStatusChange = useCallback(async (prop: PortalProperty, nextStatus: PortalProperty['status']) => {
    try {
      setProperties((prev) => prev.map((p) => (p.id === prop.id ? { ...p, status: nextStatus } : p)));
      await updatePortalProperty(prop.id, { status: nextStatus });
      await loadData({ silent: true });
    } catch (err: any) {
      setBanner(err?.message || 'Status update failed');
    }
  }, [loadData]);

  const handleBulkStatusUpdate = async (nextStatus: PortalProperty['status']) => {
    if (selectedRows.length === 0) return;
    try {
      await Promise.all(selectedRows.map((p) => updatePortalProperty(p.id, { status: nextStatus })));
      setResetSelectionKey((k) => k + 1);
      setSelectedRows([]);
      setBanner(`Updated ${selectedRows.length} properties to ${nextStatus}.`);
      await loadData({ silent: true });
    } catch (err: any) {
      setBanner(err?.message || 'Bulk update failed');
    }
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      if (bulkDeleteIds && bulkDeleteIds.length > 0) {
        await Promise.all(bulkDeleteIds.map((id) => deletePortalProperty(id)));
        setBulkDeleteIds(null);
        setSelectedRows([]);
        setResetSelectionKey((k) => k + 1);
        setBanner(`Deleted ${bulkDeleteIds.length} properties.`);
      } else if (deleteTarget) {
        await deletePortalProperty(deleteTarget.id);
        setDeleteTarget(null);
        setBanner('Property deleted from Properties List.');
      } else if (bulkDeleteRawIds && bulkDeleteRawIds.length > 0) {
        await Promise.all(bulkDeleteRawIds.map((id) => deletePortalRawProperty(id)));
        setBulkDeleteRawIds(null);
        setSelectedRawRows([]);
        setResetRawSelectionKey((k) => k + 1);
        setBanner(`Deleted ${bulkDeleteRawIds.length} raw data rows.`);
      } else if (deleteRawTarget) {
        await deletePortalRawProperty(deleteRawTarget.id);
        setDeleteRawTarget(null);
        setBanner('Row deleted from Raw Data table.');
      }
      await loadData({ silent: true });
    } catch (err: any) {
      setBanner(err?.message || 'Delete failed');
    } finally {
      setIsDeleting(false);
    }
  };

  const openEditRawModal = useCallback((row?: PortalRawProperty) => {
    if (row) {
      setEditingRaw({ ...row });
    } else {
      setEditingRaw({ ...EMPTY_RAW_FORM });
    }
  }, []);

  const handleSaveRawModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRaw) return;
    setIsSavingRaw(true);
    try {
      if (editingRaw.id) {
        await updatePortalRawProperty(editingRaw.id, editingRaw);
        setBanner('Raw Data row updated successfully.');
      } else {
        await createPortalRawProperty(editingRaw);
        setBanner('Row added to Raw Data table.');
      }
      setEditingRaw(null);
      await loadData({ silent: true });
    } catch (err: any) {
      setBanner(err?.message || 'Failed to save raw row');
    } finally {
      setIsSavingRaw(false);
    }
  };

  const cardBg = isDark ? 'var(--bg-surface)' : '#FFFFFF';
  const subBg = isDark ? 'var(--bg-secondary)' : '#F8FAFC';
  const borderCol = 'var(--border-color)';
  const cellPrimaryColor = isDark ? '#E2E8F0' : '#1E293B';
  const cellTitleColor = isDark ? '#F1F5F9' : '#0F172A';
  const cellMutedColor = 'var(--text-muted)';
  const accentPriceColor = isDark ? '#60A5FA' : '#2563EB';
  const normalizeText = (v?: string) => String(v || '').replace(/\s+/g, ' ').trim();

  const propertyColumns = useMemo<ColumnDef<PortalProperty, any>[]>(
    () => [
      {
        id: 'property',
        accessorFn: (row) => `${row.title} ${row.condo_name} ${row.listing_code}`,
        header: 'Property',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const prop = row.original;
          const thumb = resolvePortalImageUrl(prop.thumbnail_url || prop.images?.[0]);
          const displayTitle = normalizeText(prop.condo_name || prop.title) || 'Untitled Property';
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div
                style={{
                  width: '54px',
                  height: '42px',
                  borderRadius: '0.45rem',
                  backgroundColor: subBg,
                  border: `1px solid ${borderCol}`,
                  overflow: 'hidden',
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {thumb ? (
                  <img
                    src={thumb}
                    alt={prop.title}
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                ) : (
                  <FiHome size={16} style={{ color: 'var(--text-muted)' }} />
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <div
                  style={{
                    fontSize: '0.8125rem',
                    fontWeight: 500,
                    color: cellTitleColor,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {displayTitle}
                </div>
                <div style={{ fontSize: '0.75rem', color: cellMutedColor, display: 'flex', gap: '8px', whiteSpace: 'nowrap' }}>
                  {prop.listing_code && <span>{prop.listing_code}</span>}
                  {prop.images && prop.images.length > 0 && <span>{prop.images.length} photos</span>}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        id: 'listing_type',
        accessorKey: 'listing_type',
        header: 'Type',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const prop = row.original;
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
              <Badge variant={prop.listing_type === 'sale' ? 'warning' : 'info'} size="sm">
                {prop.listing_type === 'sale' ? 'For Sale' : 'For Rent'}
              </Badge>
              <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: cellPrimaryColor, textTransform: 'capitalize' }}>
                {prop.property_type || 'condo'}
              </span>
            </div>
          );
        },
      },
      {
        id: 'price',
        accessorKey: 'price',
        header: 'Price',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const prop = row.original;
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: accentPriceColor, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {prop.price > 0
                ? `THB ${Number(prop.price).toLocaleString()}${prop.listing_type === 'rent' ? ' / mo' : ''}`
                : 'On request'}
            </span>
          );
        },
      },
      {
        id: 'specs',
        accessorFn: (row) => `${row.bedrooms}bd ${row.bathrooms}ba ${row.size_sqm}sqm`,
        header: 'Specs',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div style={{ fontSize: '0.8125rem', fontWeight: 400, color: cellPrimaryColor, whiteSpace: 'nowrap' }}>
              {p.bedrooms === 0 ? 'Studio' : `${p.bedrooms} Bed`} · {p.bathrooms || 1} Bath
              {p.size_sqm > 0 ? ` · ${p.size_sqm} sqm` : ''}
              {p.floor ? ` · Fl.${p.floor}` : ''}
            </div>
          );
        },
      },
      {
        id: 'location',
        accessorFn: (row) => `${row.bts_mrt} ${row.district}`,
        header: 'Location / BTS',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const p = row.original;
          const loc = [normalizeText(p.bts_mrt), normalizeText(p.district)].filter(Boolean).join(' · ');
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: loc ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {loc || '—'}
            </span>
          );
        },
      },
      {
        id: 'engagement',
        accessorKey: 'view_count',
        header: 'Stats',
        meta: { align: 'center', nowrap: true },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.8125rem', fontWeight: 400, color: cellPrimaryColor, whiteSpace: 'nowrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <FiEye size={13} /> {p.view_count || 0}
              </span>
              {p.inquiry_count > 0 && (
                <span style={{ color: accentPriceColor, fontWeight: 500 }}>{p.inquiry_count} inq</span>
              )}
            </div>
          );
        },
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        meta: { minWidth: '135px' },
        cell: ({ row }) => {
          const prop = row.original;
          return (
            <div onClick={(e) => e.stopPropagation()} style={{ width: '126px' }}>
              <Select
                width="126px"
                height="30px"
                isSearchable={false}
                options={STATUS_FILTER_OPTIONS.filter((o) => o.value !== 'all')}
                value={prop.status}
                onChange={(val) => handleQuickStatusChange(prop, val as PortalProperty['status'])}
              />
            </div>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        meta: { align: 'right', nowrap: true },
        cell: ({ row }) => {
          const prop = row.original;
          return (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              {prop.status === 'published' && (
                <button
                  type="button"
                  title="Preview on Public Site"
                  onClick={() => window.open(`${PUBLIC_WEB_URL}?property=${encodeURIComponent(prop.slug)}`, '_blank')}
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '0.45rem',
                    border: `1px solid ${borderCol}`,
                    backgroundColor: subBg,
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <FiExternalLink size={13} />
                </button>
              )}
              <button
                type="button"
                title="Edit"
                onClick={() => openEditModal(prop)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '0.45rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: 'var(--text-secondary)',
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
                title="Delete"
                onClick={() => setDeleteTarget(prop)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '0.45rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: '#EF4444',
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
    [borderCol, subBg, cellTitleColor, cellPrimaryColor, cellMutedColor, accentPriceColor, handleQuickStatusChange, openEditModal]
  );

  const rawColumns = useMemo<ColumnDef<PortalRawProperty, any>[]>(
    () => [
      {
        id: 'code',
        accessorKey: 'code',
        header: 'Code',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.code);
          return (
            <span
              style={{
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: val ? cellTitleColor : cellMutedColor,
                whiteSpace: 'nowrap',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'project',
        accessorKey: 'project',
        header: 'Project',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.project);
          return (
            <span
              style={{
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: val ? cellTitleColor : cellMutedColor,
                whiteSpace: 'nowrap',
              }}
            >
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'room_type',
        accessorKey: 'room_type',
        header: 'Room Type',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.room_type);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'size',
        accessorKey: 'size',
        header: 'Size',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.size);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'floor',
        accessorKey: 'floor',
        header: 'Floor',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.floor);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'price',
        accessorKey: 'price',
        header: 'Price',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.price);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: val ? accentPriceColor : cellMutedColor, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'bts_mrt',
        accessorKey: 'bts_mrt',
        header: 'BTS/MRT',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.bts_mrt);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'owner_agent',
        accessorKey: 'owner_agent',
        header: 'Owner/Agent',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.owner_agent) || 'Agent';
          const isOwner = val.toLowerCase() === 'owner';
          return (
            <Badge variant={isOwner ? 'success' : 'neutral'} size="sm">
              {val}
            </Badge>
          );
        },
      },
      {
        id: 'pet_allowed',
        accessorKey: 'pet_allowed',
        header: 'Pet Allowed',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.pet_allowed) || 'No';
          const isYes = val.toLowerCase() === 'yes';
          return (
            <Badge variant={isYes ? 'primary' : 'neutral'} size="sm">
              {val}
            </Badge>
          );
        },
      },
      {
        id: 'from_source',
        accessorKey: 'from_source',
        header: 'From',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.from_source);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'contact_info',
        accessorKey: 'contact_info',
        header: 'Contact Info',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const val = normalizeText(row.original.contact_info);
          return (
            <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: val ? cellPrimaryColor : cellMutedColor, whiteSpace: 'nowrap' }}>
              {val || '—'}
            </span>
          );
        },
      },
      {
        id: 'original_link',
        accessorKey: 'original_link',
        header: 'Original Link',
        meta: { nowrap: true },
        cell: ({ row }) => {
          const link = normalizeText(row.original.original_link);
          if (!link) return <span style={{ fontSize: '0.8125rem', fontWeight: 400, color: cellMutedColor, whiteSpace: 'nowrap' }}>—</span>;
          const href = /^https?:\/\//i.test(link) ? link : `https://${link}`;
          return (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={link}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                whiteSpace: 'nowrap',
                fontSize: '0.8125rem',
                fontWeight: 400,
                color: accentPriceColor,
                textDecoration: 'none',
              }}
            >
              <span>{link.replace(/^https?:\/\/(www\.)?/i, '')}</span>
              <FiExternalLink size={12} style={{ flexShrink: 0 }} />
            </a>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        meta: { align: 'right', nowrap: true },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                title="Edit Row"
                onClick={() => openEditRawModal(item)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '0.45rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: 'var(--text-secondary)',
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
                title="Delete Row"
                onClick={() => setDeleteRawTarget(item)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '0.45rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: '#EF4444',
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
    [borderCol, subBg, cellTitleColor, cellPrimaryColor, cellMutedColor, accentPriceColor, openEditRawModal]
  );

  const inquiryColumns = useMemo<ColumnDef<PortalInquiry, any>[]>(
    () => [
      {
        id: 'customer',
        accessorFn: (row) => `${row.name} ${row.contact}`,
        header: 'Customer',
        cell: ({ row }) => (
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              {row.original.name}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--accent-primary)', fontWeight: 600 }}>
              {row.original.contact}
            </div>
          </div>
        ),
      },
      {
        id: 'property_title',
        accessorKey: 'property_title',
        header: 'Property',
        cell: ({ row }) => (
          <span style={{ fontSize: '0.78125rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
            {row.original.property_title || 'General Inquiry'}
          </span>
        ),
      },
      {
        id: 'message',
        accessorKey: 'message',
        header: 'Message',
        cell: ({ row }) => (
          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {row.original.message || '—'}
          </span>
        ),
      },
      {
        id: 'status',
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Select
            width="130px"
            height="30px"
            isSearchable={false}
            options={INQUIRY_STATUS_OPTIONS}
            value={row.original.status}
            onChange={async (val) => {
              setInquiries((prev) => prev.map((q) => (q.id === row.original.id ? { ...q, status: val as PortalInquiry['status'] } : q)));
              await updatePortalInquiryStatus(row.original.id, val as PortalInquiry['status']);
              loadData({ silent: true });
            }}
          />
        ),
      },
      {
        id: 'created_at',
        accessorKey: 'created_at',
        header: 'Submitted',
        meta: { nowrap: true },
        cell: ({ row }) => (
          <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
            {new Date(row.original.created_at).toLocaleString()}
          </span>
        ),
      },
    ],
    [loadData]
  );

  const renderSegmentedTabs = (inHeader = false) => (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '2px',
        padding: '3px',
        borderRadius: '0.55rem',
        backgroundColor: inHeader ? (isDark ? 'rgba(255,255,255,0.04)' : '#F1F5F9') : subBg,
        border: `1px solid ${borderCol}`,
      }}
    >
      {[
        { id: 'properties' as const, label: `Inventory (${stats.total})`, icon: <LuBuilding2 size={12} /> },
        { id: 'raw' as const, label: `Raw Data (${stats.raw_total ?? rawProperties.length})`, icon: <FiDatabase size={12} /> },
        { id: 'inquiries' as const, label: `Inquiries (${inquiries.length})`, icon: <FiMessageSquare size={12} /> },
      ].map((t) => {
        const active = activeTab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            style={{
              height: '28px',
              padding: '0 0.75rem',
              borderRadius: '0.4rem',
              border: 'none',
              backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
              color: active ? '#FFFFFF' : 'var(--text-secondary)',
              fontSize: '0.73rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              whiteSpace: 'nowrap',
              transition: 'background-color 0.15s ease, color 0.15s ease',
            }}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderHeaderActions = () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
      <Button
        variant="outline"
        size="sm"
        leftIcon={<FiExternalLink size={13} />}
        onClick={() => window.open(PUBLIC_WEB_URL, '_blank')}
        title="Open Public Site"
        style={{ height: '30px', padding: '0 0.75rem' }}
      >
        Public Site
      </Button>
      <Button
        variant="primary"
        size="sm"
        leftIcon={<FiPlus size={13} />}
        onClick={() => (activeTab === 'raw' ? openEditRawModal() : openEditModal())}
        style={{ height: '30px', padding: '0 0.75rem' }}
      >
        {activeTab === 'raw' ? 'Add Raw Row' : 'Add Property'}
      </Button>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem', width: '100%' }}>
      {headerCenterEl && createPortal(renderSegmentedTabs(true), headerCenterEl)}
      {headerActionEl && createPortal(renderHeaderActions(), headerActionEl)}

      {!headerActionEl && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          {renderHeaderActions()}
        </div>
      )}

      {banner && (
        <div
          style={{
            padding: '0.625rem 0.875rem',
            borderRadius: '0.5rem',
            backgroundColor: subBg,
            border: `1px solid ${borderCol}`,
            fontSize: '0.78125rem',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner('')}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}
          >
            <FiX size={14} />
          </button>
        </div>
      )}

      {/* DataTable View (Inventory, Raw Data, or Inquiries) */}
      {(() => {
        const mobileTabs = !headerCenterEl ? renderSegmentedTabs(false) : null;

        if (activeTab === 'properties') {
          return (
            <DataTable
              data={filteredProperties}
              columns={propertyColumns}
              getRowId={(r) => String(r.id)}
              isLoading={isLoading}
              isRefreshing={isRefreshing}
              loadingText="Loading saved properties..."
              minTableWidth="1040px"
              searchPlaceholder="Search title, condo, BTS, district, code..."
              enableRowSelection
              resetSelectionKey={resetSelectionKey}
              onSelectedRowsChange={setSelectedRows}
              toolbarLeft={
                (mobileTabs || selectedRows.length > 0) ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {mobileTabs}
                    {selectedRows.length > 0 && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <Button
                          variant="outline"
                          size="sm"
                          leftIcon={<FiCheck />}
                          onClick={() => handleBulkStatusUpdate('published')}
                        >
                          Publish ({selectedRows.length})
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleBulkStatusUpdate('draft')}
                        >
                          Draft
                        </Button>
                        <Button
                          variant="danger-outline"
                          size="sm"
                          leftIcon={<FiTrash2 />}
                          onClick={() => setBulkDeleteIds(selectedRows.map((r) => r.id))}
                        >
                          Delete
                        </Button>
                      </div>
                    )}
                  </div>
                ) : undefined
              }
              toolbarRight={
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div
                    title={
                      aiModelSavedMsg ||
                      `Public Site AI Chat Model (${isSavingAiModel ? 'Syncing...' : publicSearchProvider || 'Active'})`
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                    }}
                  >
                    <HiSparkles size={13} color={isSavingAiModel ? '#3B82F6' : '#A855F7'} style={{ flexShrink: 0 }} />
                    <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                      AI Search
                    </span>
                    <Select
                      width="195px"
                      height="34px"
                      options={modelGroups.map((g) => ({
                        label: g.label,
                        options: g.options.map((o) => ({ value: o.value, label: o.label })),
                      }))}
                      value={publicSearchModel}
                      onChange={handleSelectPublicAiModel}
                    />
                  </div>
                  <Select
                    width="126px"
                    height="34px"
                    isSearchable={false}
                    options={STATUS_FILTER_OPTIONS}
                    value={statusFilter}
                    onChange={setStatusFilter}
                  />
                  <Select
                    width="126px"
                    height="34px"
                    isSearchable={false}
                    options={TYPE_FILTER_OPTIONS}
                    value={typeFilter}
                    onChange={setTypeFilter}
                  />
                </div>
              }
              emptyContent={
                <div style={{ padding: '2.5rem 1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
                  <LuBuilding2 size={24} style={{ color: 'var(--text-muted)' }} />
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    No saved properties yet
                  </div>
                  <div style={{ fontSize: '0.78125rem', color: 'var(--text-muted)', maxWidth: '420px' }}>
                    Add a <strong>Properties List</strong> receiver box to any workflow canvas to extract text with AI and store images here, or click <strong>Add Property</strong>.
                  </div>
                </div>
              }
            />
          );
        }

        if (activeTab === 'raw') {
          return (
            <DataTable
              data={filteredRawProperties}
              columns={rawColumns}
              getRowId={(r) => String(r.id)}
              isLoading={isLoading}
              isRefreshing={isRefreshing}
              skeletonRowAvatar={false}
              loadingText="Loading raw data rows..."
              minTableWidth="1260px"
              searchPlaceholder="Search code, project, BTS/MRT, contact, from, link..."
              enableRowSelection
              resetSelectionKey={resetRawSelectionKey}
              onSelectedRowsChange={setSelectedRawRows}
              toolbarLeft={
                (mobileTabs || selectedRawRows.length > 0) ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {mobileTabs}
                    {selectedRawRows.length > 0 && (
                      <Button
                        variant="danger-outline"
                        size="sm"
                        leftIcon={<FiTrash2 />}
                        onClick={() => setBulkDeleteRawIds(selectedRawRows.map((r) => r.id))}
                      >
                        Delete ({selectedRawRows.length})
                      </Button>
                    )}
                  </div>
                ) : undefined
              }
              toolbarRight={
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Select
                    width="145px"
                    height="34px"
                    isSearchable={false}
                    options={OWNER_FILTER_OPTIONS}
                    value={ownerFilter}
                    onChange={setOwnerFilter}
                  />
                  <Select
                    width="150px"
                    height="34px"
                    isSearchable={false}
                    options={PET_FILTER_OPTIONS}
                    value={petFilter}
                    onChange={setPetFilter}
                  />
                </div>
              }
              emptyContent={
                <div style={{ padding: '2.5rem 1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
                  <FiDatabase size={24} style={{ color: 'var(--text-muted)' }} />
                  <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    No raw data rows yet
                  </div>
                  <div style={{ fontSize: '0.78125rem', color: 'var(--text-muted)', maxWidth: '440px' }}>
                    In your workflow's <strong>Properties List</strong> box, set <strong>Save Destination</strong> to <strong>Raw Data Table (12 Columns)</strong> or <strong>Both Lists</strong>, or click <strong>Add Raw Row</strong>.
                  </div>
                </div>
              }
            />
          );
        }

        return (
          <DataTable
            data={inquiries}
            columns={inquiryColumns}
            getRowId={(r) => String(r.id)}
            isLoading={isLoading}
            isRefreshing={isRefreshing}
            skeletonRowAvatar={false}
            loadingText="Loading customer inquiries..."
            searchPlaceholder="Search customer, contact, property..."
            toolbarLeft={
              mobileTabs ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {mobileTabs}
                </div>
              ) : undefined
            }
            emptyContent={
              <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
                No customer inquiries yet from the public site.
              </div>
            }
          />
        );
      })()}

      {/* Create / Edit Property Modal (Package Select dropdowns throughout) */}
      {editingProperty && (
        <div
          onClick={() => !isSavingForm && setEditingProperty(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(6px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <form
            onSubmit={handleSaveModal}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '680px',
              maxHeight: '90vh',
              overflowY: 'auto',
              backgroundColor: cardBg,
              border: `1px solid ${borderCol}`,
              borderRadius: '1rem',
              padding: '1.25rem 1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
              boxShadow: '0 24px 60px rgba(0,0,0,0.4)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {editingProperty.id ? 'Edit Property' : 'Add Property to Inventory'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProperty(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <FiX size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Listing Title
                <input
                  required
                  value={editingProperty.title || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, title: e.target.value })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Condo / Project Name
                <input
                  value={editingProperty.condo_name || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, condo_name: e.target.value })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span>Listing Type</span>
                <Select
                  width="100%"
                  height="36px"
                  isSearchable={false}
                  options={LISTING_TYPE_OPTIONS}
                  value={editingProperty.listing_type || 'rent'}
                  onChange={(val) => setEditingProperty({ ...editingProperty, listing_type: val as 'rent' | 'sale' })}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span>Property Type</span>
                <Select
                  width="100%"
                  height="36px"
                  isSearchable={false}
                  options={PROPERTY_TYPE_OPTIONS}
                  value={editingProperty.property_type || 'condo'}
                  onChange={(val) => setEditingProperty({ ...editingProperty, property_type: val as any })}
                />
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><FiDollarSign size={11} /> Price (THB)</span>
                <input
                  type="number"
                  value={editingProperty.price ?? 0}
                  onChange={(e) => setEditingProperty({ ...editingProperty, price: Number(e.target.value) })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><FiMaximize2 size={11} /> Size (sqm)</span>
                <input
                  type="number"
                  value={editingProperty.size_sqm ?? 0}
                  onChange={(e) => setEditingProperty({ ...editingProperty, size_sqm: Number(e.target.value) })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Bedrooms (0 = Studio)
                <input
                  type="number"
                  min={0}
                  value={editingProperty.bedrooms ?? 1}
                  onChange={(e) => setEditingProperty({ ...editingProperty, bedrooms: Number(e.target.value) })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Bathrooms
                <input
                  type="number"
                  min={1}
                  value={editingProperty.bathrooms ?? 1}
                  onChange={(e) => setEditingProperty({ ...editingProperty, bathrooms: Number(e.target.value) })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><FiLayers size={11} /> Floor</span>
                <input
                  value={editingProperty.floor || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, floor: e.target.value })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><FiMapPin size={11} /> BTS / MRT Station</span>
                <input
                  value={editingProperty.bts_mrt || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, bts_mrt: e.target.value })}
                  placeholder="e.g. BTS Asok"
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                District / Area
                <input
                  value={editingProperty.district || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, district: e.target.value })}
                  placeholder="e.g. Watthana / Sukhumvit"
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                <span>Status</span>
                <Select
                  width="100%"
                  height="36px"
                  isSearchable={false}
                  options={FORM_STATUS_OPTIONS}
                  value={editingProperty.status || 'published'}
                  onChange={(val) => setEditingProperty({ ...editingProperty, status: val as any })}
                />
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Contact LINE ID
                <input
                  value={editingProperty.contact_line || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, contact_line: e.target.value })}
                  placeholder="@bolthaven"
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Contact Phone
                <input
                  value={editingProperty.contact_phone || ''}
                  onChange={(e) => setEditingProperty({ ...editingProperty, contact_phone: e.target.value })}
                  style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                />
              </label>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(editingProperty.pet_friendly)}
                onChange={(e) => setEditingProperty({ ...editingProperty, pet_friendly: e.target.checked })}
              />
              <span>Pet Friendly</span>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Highlights (comma separated)
              <input
                value={highlightsInput}
                onChange={(e) => setHighlightsInput(e.target.value)}
                placeholder="Corner Unit, Washer & Dryer, 5 min to BTS"
                style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Description
              <textarea
                rows={4}
                value={editingProperty.description || ''}
                onChange={(e) => setEditingProperty({ ...editingProperty, description: e.target.value })}
                style={{ padding: '0.5rem 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem', resize: 'vertical' }}
              />
            </label>

            {Array.isArray(editingProperty.images) && editingProperty.images.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Photos ({editingProperty.images.length})
                </span>
                <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '4px' }}>
                  {editingProperty.images.map((im, idx) => (
                    <div key={`${im}-${idx}`} style={{ position: 'relative', flexShrink: 0 }}>
                      <img
                        src={resolvePortalImageUrl(im)}
                        alt={`Property ${idx + 1}`}
                        style={{ width: '76px', height: '58px', objectFit: 'cover', borderRadius: '0.4rem', border: `1px solid ${borderCol}` }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditingProperty({
                            ...editingProperty,
                            images: (editingProperty.images || []).filter((_, i) => i !== idx),
                          })
                        }
                        style={{
                          position: 'absolute',
                          top: '-4px',
                          right: '-4px',
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          border: 'none',
                          backgroundColor: '#EF4444',
                          color: '#FFF',
                          fontSize: '10px',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem' }}>
              <Button variant="outline" size="sm" type="button" onClick={() => setEditingProperty(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" disabled={isSavingForm}>
                {isSavingForm ? 'Saving...' : 'Save Property'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Raw Data Row Modal (12 Columns) */}
      {editingRaw && (
        <div
          onClick={() => !isSavingRaw && setEditingRaw(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(6px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <form
            onSubmit={handleSaveRawModal}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '680px',
              maxHeight: '90vh',
              overflowY: 'auto',
              backgroundColor: cardBg,
              border: `1px solid ${borderCol}`,
              borderRadius: '1rem',
              padding: '1.25rem 1.5rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.875rem',
              boxShadow: '0 24px 60px rgba(0,0,0,0.4)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {editingRaw.id ? 'Edit Raw Data Row' : 'Add Raw Data Row'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingRaw(null)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <FiX size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
              {[
                { key: 'code', label: 'Code', placeholder: 'BOLT-1042' },
                { key: 'project', label: 'Project', placeholder: 'The Trust Erawan' },
                { key: 'room_type', label: 'Room Type', placeholder: '1 Bed' },
                { key: 'size', label: 'Size', placeholder: '30' },
                { key: 'floor', label: 'Floor', placeholder: '16' },
                { key: 'price', label: 'Price', placeholder: '9,000' },
                { key: 'bts_mrt', label: 'BTS/MRT', placeholder: 'BTS Chang Erawan' },
                { key: 'from_source', label: 'From', placeholder: 'Facebook' },
              ].map((fld) => (
                <label key={fld.key} style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  {fld.label}
                  <input
                    value={String((editingRaw as any)[fld.key] || '')}
                    onChange={(e) => setEditingRaw({ ...editingRaw, [fld.key]: e.target.value })}
                    placeholder={fld.placeholder}
                    style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
                  />
                </label>
              ))}

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Owner/Agent
                <Select
                  width="100%"
                  height="36px"
                  isSearchable={false}
                  options={[
                    { value: 'Agent', label: 'Agent' },
                    { value: 'Owner', label: 'Owner' },
                  ]}
                  value={editingRaw.owner_agent || 'Agent'}
                  onChange={(val) => setEditingRaw({ ...editingRaw, owner_agent: val })}
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Pet Allowed
                <Select
                  width="100%"
                  height="36px"
                  isSearchable={false}
                  options={[
                    { value: 'No', label: 'No' },
                    { value: 'Yes', label: 'Yes' },
                  ]}
                  value={editingRaw.pet_allowed || 'No'}
                  onChange={(val) => setEditingRaw({ ...editingRaw, pet_allowed: val })}
                />
              </label>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Contact Info
              <input
                value={editingRaw.contact_info || ''}
                onChange={(e) => setEditingRaw({ ...editingRaw, contact_info: e.target.value })}
                placeholder="Line: @bolthaven, Tel: 089-999-9999"
                style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Original Link
              <input
                value={editingRaw.original_link || ''}
                onChange={(e) => setEditingRaw({ ...editingRaw, original_link: e.target.value })}
                placeholder="https://www.facebook.com/..."
                style={{ height: '36px', padding: '0 0.65rem', borderRadius: '0.45rem', border: `1px solid ${borderCol}`, backgroundColor: subBg, color: 'var(--text-primary)', fontSize: '0.8rem' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.5rem' }}>
              <Button variant="outline" size="sm" type="button" onClick={() => setEditingRaw(null)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" type="submit" disabled={isSavingRaw}>
                {isSavingRaw ? 'Saving...' : 'Save Row'}
              </Button>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionModal
        isOpen={Boolean(deleteTarget) || Boolean(bulkDeleteIds && bulkDeleteIds.length > 0) || Boolean(deleteRawTarget) || Boolean(bulkDeleteRawIds && bulkDeleteRawIds.length > 0)}
        title={
          bulkDeleteRawIds
            ? `Delete ${bulkDeleteRawIds.length} Raw Rows?`
            : deleteRawTarget
              ? 'Delete Raw Row?'
              : bulkDeleteIds
                ? `Delete ${bulkDeleteIds.length} Properties?`
                : 'Delete Property?'
        }
        message={
          bulkDeleteRawIds
            ? `Permanently remove ${bulkDeleteRawIds.length} selected rows from Raw Data table?`
            : deleteRawTarget
              ? `Remove "${deleteRawTarget.project || deleteRawTarget.code || 'this row'}" from Raw Data table?`
              : bulkDeleteIds
                ? `Permanently remove ${bulkDeleteIds.length} selected properties from Properties List?`
                : `Remove "${deleteTarget?.title || 'this property'}" from Properties List?`
        }
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete'}
        checkboxLabel="Confirm permanent removal"
        accentColor="#EF4444"
        onClose={() => {
          setDeleteTarget(null);
          setBulkDeleteIds(null);
          setDeleteRawTarget(null);
          setBulkDeleteRawIds(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
