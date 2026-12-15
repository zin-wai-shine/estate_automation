import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { type ColumnDef } from '@tanstack/react-table';
import {
  FiHome,
  FiRefreshCw,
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
  type PortalProperty,
  type PortalPropertyStats,
  type PortalInquiry,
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

const INQUIRY_STATUS_OPTIONS = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'closed', label: 'Closed' },
];

export const PropertiesListView: React.FC = () => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  const [activeTab, setActiveTab] = useState<'properties' | 'inquiries'>('properties');
  const [properties, setProperties] = useState<PortalProperty[]>([]);
  const [inquiries, setInquiries] = useState<PortalInquiry[]>([]);
  const [selectedRows, setSelectedRows] = useState<PortalProperty[]>([]);
  const [resetSelectionKey, setResetSelectionKey] = useState(0);
  const [stats, setStats] = useState<PortalPropertyStats>({
    total: 0,
    published: 0,
    draft: 0,
    new_inquiries: 0,
  });
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [isLoading, setIsLoading] = useState(false);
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

  // Modal state for creating / editing a property
  const [editingProperty, setEditingProperty] = useState<Partial<PortalProperty> | null>(null);
  const [highlightsInput, setHighlightsInput] = useState<string>('');
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Delete confirmation modal (single or bulk)
  const [deleteTarget, setDeleteTarget] = useState<PortalProperty | null>(null);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<number[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [propRes, inqRes] = await Promise.all([
        listPortalProperties({
          status: statusFilter,
          listing_type: typeFilter,
        }),
        listPortalInquiries().catch(() => []),
      ]);
      setProperties(propRes.properties);
      setStats(propRes.stats);
      setInquiries(inqRes);
    } catch (err: any) {
      setBanner(err?.message || 'Failed to load properties');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, typeFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onSaved = () => loadData();
    window.addEventListener('bave_portal_property_saved', onSaved);
    return () => window.removeEventListener('bave_portal_property_saved', onSaved);
  }, [loadData]);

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
      await loadData();
    } catch (err: any) {
      setBanner(err?.message || 'Failed to save property');
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleQuickStatusChange = useCallback(async (prop: PortalProperty, nextStatus: PortalProperty['status']) => {
    try {
      await updatePortalProperty(prop.id, { status: nextStatus });
      setProperties((prev) => prev.map((p) => (p.id === prop.id ? { ...p, status: nextStatus } : p)));
      await loadData();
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
      await loadData();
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
      }
      await loadData();
    } catch (err: any) {
      setBanner(err?.message || 'Delete failed');
    } finally {
      setIsDeleting(false);
    }
  };

  const cardBg = isDark ? 'var(--bg-surface)' : '#FFFFFF';
  const subBg = isDark ? 'var(--bg-secondary)' : '#F8FAFC';
  const borderCol = 'var(--border-color)';

  const propertyColumns = useMemo<ColumnDef<PortalProperty, any>[]>(
    () => [
      {
        id: 'property',
        accessorFn: (row) => `${row.title} ${row.condo_name} ${row.listing_code}`,
        header: 'Property',
        meta: { minWidth: '250px' },
        cell: ({ row }) => {
          const prop = row.original;
          const thumb = resolvePortalImageUrl(prop.thumbnail_url || prop.images?.[0]);
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: '220px' }}>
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
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '0.8125rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    maxWidth: '260px',
                  }}
                  title={prop.title}
                >
                  {prop.title}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'flex', gap: '6px', marginTop: '2px' }}>
                  {prop.condo_name && <span>{prop.condo_name}</span>}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
              <Badge variant={prop.listing_type === 'sale' ? 'warning' : 'info'} size="sm">
                {prop.listing_type === 'sale' ? 'FOR SALE' : 'FOR RENT'}
              </Badge>
              <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', textTransform: 'capitalize' }}>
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
            <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--accent-primary)', whiteSpace: 'nowrap' }}>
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
            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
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
        cell: ({ row }) => {
          const p = row.original;
          const loc = [p.bts_mrt, p.district].filter(Boolean).join(' · ');
          return (
            <span style={{ fontSize: '0.75rem', color: loc ? 'var(--text-secondary)' : 'var(--text-muted)' }}>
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
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <FiEye size={12} /> {p.view_count || 0}
              </span>
              {p.inquiry_count > 0 && (
                <span style={{ color: '#3B82F6', fontWeight: 600 }}>{p.inquiry_count} inq</span>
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
    [borderCol, subBg, handleQuickStatusChange, openEditModal]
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
              await updatePortalInquiryStatus(row.original.id, val as PortalInquiry['status']);
              loadData();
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FiHome style={{ color: 'var(--accent-primary)' }} />
            <span>Properties List</span>
          </h2>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Structured listings saved from your workflows or added manually. Published items appear live on the Public Site.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FiExternalLink />}
            onClick={() => window.open(PUBLIC_WEB_URL, '_blank')}
          >
            Open Public Site
          </Button>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<FiRefreshCw className={isLoading ? 'animate-spin' : ''} />}
            onClick={loadData}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            leftIcon={<FiPlus />}
            onClick={() => openEditModal()}
          >
            Add Property
          </Button>
        </div>
      </div>

      {/* Stats Strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '0.75rem',
        }}
      >
        {[
          { label: 'Total Saved', value: stats.total, accent: 'var(--text-primary)' },
          { label: 'Published Live', value: stats.published, accent: '#10B981' },
          { label: 'Drafts', value: stats.draft, accent: '#F59E0B' },
          { label: 'New Inquiries', value: stats.new_inquiries, accent: '#3B82F6' },
        ].map((item) => (
          <div
            key={item.label}
            style={{
              padding: '0.875rem 1rem',
              borderRadius: '0.75rem',
              backgroundColor: cardBg,
              border: `1px solid ${borderCol}`,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.25rem',
            }}
          >
            <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {item.label}
            </span>
            <span style={{ fontSize: '1.35rem', fontWeight: 700, color: item.accent }}>
              {item.value}
            </span>
          </div>
        ))}
      </div>

      {/* Public Site AI Chat Search Model Bar */}
      <div
        style={{
          padding: '0.75rem 1rem',
          borderRadius: '0.75rem',
          backgroundColor: cardBg,
          border: `1px solid ${borderCol}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.875rem',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0 }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: 'rgba(168, 85, 247, 0.14)',
              color: '#A855F7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <HiSparkles size={16} />
          </div>
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Public Site AI Search Model
            </div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
              Select the AI model used to analyze customer queries &amp; research your Properties List in Chat Mode.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
          {aiModelSavedMsg ? (
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#10B981' }}>
              {aiModelSavedMsg}
            </span>
          ) : (
            <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-muted)' }}>
              {isSavingAiModel
                ? 'Syncing...'
                : publicSearchProvider
                  ? `Active · ${publicSearchProvider}`
                  : 'Synced to Public Chat'}
            </span>
          )}
          <Select
            width="280px"
            height="36px"
            options={modelGroups.map((g) => ({
              label: g.label,
              options: g.options.map((o) => ({ value: o.value, label: o.label })),
            }))}
            value={publicSearchModel}
            onChange={handleSelectPublicAiModel}
          />
        </div>
      </div>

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

      {/* DataTable View (Inventory or Inquiries) */}
      {activeTab === 'properties' ? (
        <DataTable
          data={properties}
          columns={propertyColumns}
          getRowId={(r) => String(r.id)}
          isLoading={isLoading}
          loadingText="Loading saved properties..."
          searchPlaceholder="Search title, condo, BTS, district, code..."
          enableRowSelection
          resetSelectionKey={resetSelectionKey}
          onSelectedRowsChange={setSelectedRows}
          toolbarLeft={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setActiveTab('properties')}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '0.5rem',
                  border: 'none',
                  backgroundColor: 'var(--accent-primary)',
                  color: '#FFF',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Inventory ({stats.total})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('inquiries')}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '0.5rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <FiMessageSquare size={12} />
                <span>Inquiries ({inquiries.length})</span>
              </button>

              {selectedRows.length > 0 && (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginLeft: '0.25rem' }}>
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
          }
          toolbarRight={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <Select
                width="140px"
                height="34px"
                isSearchable={false}
                options={STATUS_FILTER_OPTIONS}
                value={statusFilter}
                onChange={setStatusFilter}
              />
              <Select
                width="140px"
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
              <FiHome size={24} style={{ color: 'var(--text-muted)' }} />
              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                No saved properties yet
              </div>
              <div style={{ fontSize: '0.78125rem', color: 'var(--text-muted)', maxWidth: '420px' }}>
                Add a <strong>Properties List</strong> receiver box to any workflow canvas to extract text with AI and store images here, or click <strong>Add Property</strong>.
              </div>
            </div>
          }
        />
      ) : (
        <DataTable
          data={inquiries}
          columns={inquiryColumns}
          getRowId={(r) => String(r.id)}
          isLoading={isLoading}
          loadingText="Loading customer inquiries..."
          searchPlaceholder="Search customer, contact, property..."
          toolbarLeft={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setActiveTab('properties')}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '0.5rem',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: subBg,
                  color: 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Inventory ({stats.total})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('inquiries')}
                style={{
                  height: '32px',
                  padding: '0 0.875rem',
                  borderRadius: '0.5rem',
                  border: 'none',
                  backgroundColor: 'var(--accent-primary)',
                  color: '#FFF',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <FiMessageSquare size={12} />
                <span>Inquiries ({inquiries.length})</span>
              </button>
            </div>
          }
          emptyContent={
            <div style={{ padding: '2.5rem 1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8125rem' }}>
              No customer inquiries yet from the public site.
            </div>
          }
        />
      )}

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

      <ConfirmActionModal
        isOpen={Boolean(deleteTarget) || Boolean(bulkDeleteIds && bulkDeleteIds.length > 0)}
        title={bulkDeleteIds ? `Delete ${bulkDeleteIds.length} Properties?` : 'Delete Property?'}
        message={
          bulkDeleteIds
            ? `Permanently remove ${bulkDeleteIds.length} selected properties from Properties List?`
            : `Remove "${deleteTarget?.title || 'this property'}" from Properties List?`
        }
        confirmLabel={isDeleting ? 'Deleting...' : 'Delete'}
        checkboxLabel="Confirm permanent removal"
        accentColor="#EF4444"
        onClose={() => {
          setDeleteTarget(null);
          setBulkDeleteIds(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
