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
  FiSliders,
  FiSearch,
  FiChevronLeft,
  FiChevronRight,
} from 'react-icons/fi';
import { HiSparkles } from 'react-icons/hi2';
import { useTheme } from '../../context/ThemeContext';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Select } from '../../components/ui/Select';
import { DataTable } from '../../components/ui/DataTable';
import { Modal } from '../../components/ui/Modal';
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

function getPublicWebUrl(): string {
  if (typeof window !== 'undefined') {
    const { hostname, port, protocol, origin } = window.location;
    const isLocalViteOrElectron =
      protocol === 'file:' ||
      Boolean((window as any).electronInsiteBridge?.isElectron) ||
      ((hostname === 'localhost' || hostname === '127.0.0.1') && (port === '5173' || port === '5174'));
    if (isLocalViteOrElectron) {
      return 'http://localhost:5175';
    }
    return `${origin}/site/`;
  }
  return 'http://localhost:5175';
}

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

const PropertyThumbnail: React.FC<{
  src?: string;
  alt: string;
  width?: number;
  height?: number;
  borderRadius?: string;
  photoCount?: number;
}> = ({ src, alt, width = 54, height = 42, borderRadius = '0.45rem', photoCount }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  return (
    <div
      style={{
        position: 'relative',
        width: `${width}px`,
        height: `${height}px`,
        borderRadius,
        backgroundColor: 'var(--bg-secondary)',
        border: '0.5px solid var(--border-color)',
        overflow: 'hidden',
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {src && !imgFailed ? (
        <img
          src={src}
          alt={alt}
          onError={() => setImgFailed(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <FiHome size={width > 60 ? 20 : 16} style={{ color: 'var(--text-muted)', opacity: 0.75 }} />
      )}
      {typeof photoCount === 'number' && photoCount > 0 && (
        <span
          style={{
            position: 'absolute',
            right: '4px',
            bottom: '4px',
            padding: '1px 6px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            backdropFilter: 'blur(6px)',
            color: '#FFFFFF',
            fontSize: '0.625rem',
            fontWeight: 600,
            lineHeight: 1.35,
          }}
        >
          {photoCount}
        </span>
      )}
    </div>
  );
};

const DetailPhotoStrip: React.FC<{ images?: string[]; title: string }> = ({ images = [], title }) => {
  const [loadedIdx, setLoadedIdx] = useState<Record<number, boolean>>({});
  const urls = useMemo(
    () => images.map((im) => resolvePortalImageUrl(im)).filter(Boolean),
    [images]
  );

  useEffect(() => {
    setLoadedIdx({});
  }, [images]);

  if (urls.length === 0) return null;
  const hasAnyLoaded = urls.some((_, i) => Boolean(loadedIdx[i]));

  return (
    <div
      className="ea-prop-detail-photos"
      style={hasAnyLoaded ? undefined : { height: 0, overflow: 'hidden', padding: 0, margin: 0 }}
    >
      {urls.map((src, idx) => (
        <img
          key={`${src}-${idx}`}
          src={src}
          alt={`${title} photo ${idx + 1}`}
          onLoad={() => setLoadedIdx((prev) => ({ ...prev, [idx]: true }))}
          onError={() => setLoadedIdx((prev) => ({ ...prev, [idx]: false }))}
          className="ea-prop-detail-photo-tile"
          style={{ display: loadedIdx[idx] ? 'block' : 'none' }}
        />
      ))}
    </div>
  );
};

export const PropertiesListView: React.FC = () => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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

  // Mobile Apple UI states (Search, Filter Bottom Sheet, Action Bottom Sheet, Selection, Pagination)
  const [mobileSearch, setMobileSearch] = useState('');
  const [mobilePage, setMobilePage] = useState(0);
  const [mobilePageSize, setMobilePageSize] = useState(10);
  const [mobileSelectMode, setMobileSelectMode] = useState(false);
  const [mobileSelectedIds, setMobileSelectedIds] = useState<number[]>([]);
  const [mobileSelectedRawIds, setMobileSelectedRawIds] = useState<number[]>([]);
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [mobileActionProp, setMobileActionProp] = useState<PortalProperty | null>(null);
  const [mobileActionRaw, setMobileActionRaw] = useState<PortalRawProperty | null>(null);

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

  const handleBulkStatusUpdate = async (nextStatus: PortalProperty['status'], idsOverride?: number[]) => {
    const targetIds = idsOverride && idsOverride.length > 0 ? idsOverride : selectedRows.map((r) => r.id);
    if (targetIds.length === 0) return;
    try {
      await Promise.all(targetIds.map((id) => updatePortalProperty(id, { status: nextStatus })));
      setResetSelectionKey((k) => k + 1);
      setSelectedRows([]);
      setMobileSelectedIds([]);
      setMobileSelectMode(false);
      setBanner(`Updated ${targetIds.length} properties to ${nextStatus}.`);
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
        setMobileSelectedIds([]);
        setMobileSelectMode(false);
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
        setMobileSelectedRawIds([]);
        setMobileSelectMode(false);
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
              <PropertyThumbnail src={thumb} alt={prop.title} width={54} height={42} borderRadius="0.45rem" />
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
                  onClick={() => window.open(`${getPublicWebUrl()}?property=${encodeURIComponent(prop.slug)}`, '_blank')}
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

  const mobileQuery = mobileSearch.trim().toLowerCase();
  const mobileFilteredProperties = useMemo(() => {
    if (!mobileQuery) return filteredProperties;
    return filteredProperties.filter((p) =>
      `${p.title || ''} ${p.condo_name || ''} ${p.bts_mrt || ''} ${p.district || ''} ${p.listing_code || ''}`
        .toLowerCase()
        .includes(mobileQuery)
    );
  }, [filteredProperties, mobileQuery]);

  const mobileFilteredRaw = useMemo(() => {
    if (!mobileQuery) return filteredRawProperties;
    return filteredRawProperties.filter((r) =>
      `${r.code || ''} ${r.project || ''} ${r.bts_mrt || ''} ${r.contact_info || ''} ${r.from_source || ''} ${r.original_link || ''}`
        .toLowerCase()
        .includes(mobileQuery)
    );
  }, [filteredRawProperties, mobileQuery]);

  const mobileFilteredInquiries = useMemo(() => {
    if (!mobileQuery) return inquiries;
    return inquiries.filter((q) =>
      `${q.name || ''} ${q.contact || ''} ${q.property_title || ''} ${q.message || ''}`
        .toLowerCase()
        .includes(mobileQuery)
    );
  }, [inquiries, mobileQuery]);

  useEffect(() => {
    setMobilePage(0);
    setMobileSelectMode(false);
    setMobileSelectedIds([]);
    setMobileSelectedRawIds([]);
  }, [activeTab]);

  useEffect(() => {
    setMobilePage(0);
  }, [mobileQuery, statusFilter, typeFilter, ownerFilter, petFilter, mobilePageSize]);

  const mobileActiveFilterCount =
    activeTab === 'properties'
      ? (statusFilter !== 'all' ? 1 : 0) + (typeFilter !== 'all' ? 1 : 0)
      : activeTab === 'raw'
        ? (ownerFilter !== 'all' ? 1 : 0) + (petFilter !== 'all' ? 1 : 0)
        : 0;

  const toggleMobileSelectId = (id: number) => {
    if (activeTab === 'properties') {
      setMobileSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    } else if (activeTab === 'raw') {
      setMobileSelectedRawIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    }
  };

  const renderSegmentedTabs = (inHeader = false) => (
    <div
      className="ea-prop-seg-track"
      role="tablist"
      aria-label="Property views"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '2px',
        padding: '3px',
        borderRadius: '9999px',
        backgroundColor: inHeader ? (isDark ? 'rgba(118, 118, 128, 0.2)' : 'rgba(118, 118, 128, 0.12)') : subBg,
        border: 'none',
      }}
    >
      {[
        { id: 'properties' as const, label: `Inventory (${stats.total})`, icon: <LuBuilding2 size={13} /> },
        { id: 'raw' as const, label: `Raw Data (${stats.raw_total ?? rawProperties.length})`, icon: <FiDatabase size={12} /> },
        { id: 'inquiries' as const, label: `Inquiries (${inquiries.length})`, icon: <FiMessageSquare size={12} /> },
      ].map((t) => {
        const active = activeTab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={`ea-prop-seg-btn${active ? ' is-active' : ''}`}
            onClick={() => setActiveTab(t.id)}
            style={{
              height: '28px',
              padding: '0 0.875rem',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: active ? (isDark ? '#3A3A3C' : '#FFFFFF') : 'transparent',
              color: active ? (isDark ? '#FFFFFF' : '#1C1C1E') : 'var(--text-secondary)',
              boxShadow: active ? (isDark ? '0 1px 4px rgba(0, 0, 0, 0.36)' : '0 1px 3px rgba(0, 0, 0, 0.12)') : 'none',
              fontSize: '0.75rem',
              fontWeight: active ? 600 : 500,
              letterSpacing: '-0.01em',
              fontVariantNumeric: 'tabular-nums',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              whiteSpace: 'nowrap',
              transition: 'background-color 0.16s ease, color 0.16s ease, box-shadow 0.16s ease',
            }}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );

  const renderHeaderActions = () =>
    isMobile ? (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
        <button
          type="button"
          className="ea-prop-mob-header-icon"
          onClick={() => window.open(getPublicWebUrl(), '_blank')}
          title="Open Public Site"
          aria-label="Open Public Site"
        >
          <FiExternalLink size={16} />
        </button>
        <button
          type="button"
          className="ea-prop-mob-header-add"
          onClick={() => (activeTab === 'raw' ? openEditRawModal() : openEditModal())}
        >
          <FiPlus size={16} />
          <span>Add</span>
        </button>
      </div>
    ) : (
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<FiExternalLink size={13} />}
          onClick={() => window.open(getPublicWebUrl(), '_blank')}
          title="Open Public Site"
          style={{
            height: '32px',
            padding: '0 0.9rem',
            backgroundColor: isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)',
            border: '0.5px solid var(--border-color)',
          }}
        >
          Public Site
        </Button>
        <Button
          variant="primary"
          size="sm"
          leftIcon={<FiPlus size={14} />}
          onClick={() => (activeTab === 'raw' ? openEditRawModal() : openEditModal())}
          style={{
            height: '32px',
            padding: '0 1rem',
            boxShadow: '0 1px 4px rgba(10, 132, 255, 0.28)',
          }}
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

      {/* Mobile Apple Cards Layout vs Desktop DataTable */}
      {isMobile ? (
        (() => {
          const totalItems =
            activeTab === 'properties'
              ? mobileFilteredProperties.length
              : activeTab === 'raw'
                ? mobileFilteredRaw.length
                : mobileFilteredInquiries.length;
          const totalPages = Math.max(1, Math.ceil(totalItems / mobilePageSize));
          const safePage = Math.min(mobilePage, totalPages - 1);
          const start = totalItems === 0 ? 0 : safePage * mobilePageSize;
          const end = Math.min(totalItems, start + mobilePageSize);
          const pageProps = mobileFilteredProperties.slice(start, end);
          const pageRaw = mobileFilteredRaw.slice(start, end);
          const pageInquiries = mobileFilteredInquiries.slice(start, end);
          const activeSelIds = activeTab === 'properties' ? mobileSelectedIds : mobileSelectedRawIds;

          const statusDotColor = (st: PortalProperty['status']) =>
            st === 'published'
              ? isDark ? '#30D158' : '#34C759'
              : st === 'rented'
                ? 'var(--accent-primary)'
                : st === 'sold'
                  ? '#FF9F0A'
                  : isDark ? 'rgba(235,235,245,0.4)' : 'rgba(60,60,67,0.36)';

          const statusLabel = (st: PortalProperty['status']) =>
            st === 'published' ? 'Published' : st === 'rented' ? 'Rented' : st === 'sold' ? 'Sold' : 'Draft';

          return (
            <div className="ea-prop-mob-root">
              {/* Apple Capsule Segmented Control */}
              <div className="ea-prop-mob-seg" role="tablist" aria-label="Property views">
                {[
                  { id: 'properties' as const, label: `Inventory (${stats.total})` },
                  { id: 'raw' as const, label: `Raw (${stats.raw_total ?? rawProperties.length})` },
                  { id: 'inquiries' as const, label: `Inquiries (${inquiries.length})` },
                ].map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`ea-prop-mob-seg-btn${active ? ' is-active' : ''}`}
                      onClick={() => setActiveTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Search Pill + Single Filter Button (No Redundant Select or Duplicate Strip) */}
              <div className="ea-prop-mob-search-row">
                <div className="ea-prop-mob-search-box">
                  <FiSearch size={15} className="ea-prop-mob-search-ico" />
                  <input
                    type="text"
                    value={mobileSearch}
                    onChange={(e) => setMobileSearch(e.target.value)}
                    placeholder={
                      activeTab === 'raw'
                        ? 'Search code, project, BTS...'
                        : activeTab === 'inquiries'
                          ? 'Search customer, property...'
                          : 'Search condo, BTS, code...'
                    }
                    className="ea-prop-mob-search-input"
                  />
                  {mobileSearch && (
                    <button
                      type="button"
                      onClick={() => setMobileSearch('')}
                      aria-label="Clear search"
                      className="ea-prop-mob-clear-btn"
                    >
                      <FiX size={14} />
                    </button>
                  )}
                </div>

                {activeTab !== 'inquiries' && (
                  <button
                    type="button"
                    className={`ea-prop-mob-circle-btn${mobileActiveFilterCount > 0 || mobileSelectMode ? ' is-active' : ''}`}
                    onClick={() => setIsMobileFilterOpen(true)}
                    aria-label="Filters & Options"
                  >
                    <FiSliders size={16} />
                    {mobileActiveFilterCount > 0 && (
                      <span className="ea-prop-mob-filter-badge">{mobileActiveFilterCount}</span>
                    )}
                  </button>
                )}

                {mobileSelectMode && (
                  <button
                    type="button"
                    className="ea-prop-mob-pill-btn is-active"
                    onClick={() => {
                      setMobileSelectMode(false);
                      setMobileSelectedIds([]);
                      setMobileSelectedRawIds([]);
                    }}
                  >
                    Done
                  </button>
                )}
              </div>

              {/* Mobile Cards List / Skeleton */}
              {isLoading && totalItems === 0 ? (
                <div className="ea-prop-mob-list" aria-busy="true" aria-label="Loading properties">
                  {[0, 1, 2, 3].map((idx) => (
                    <div key={idx} className="ea-prop-mob-card">
                      <div className="ea-prop-mob-card-main">
                        <span className="ea-skeleton" style={{ width: '68px', height: '68px', borderRadius: '12px', flexShrink: 0 }} />
                        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '7px' }}>
                          <span className="ea-skeleton" style={{ width: '78%', height: '15px', borderRadius: '9999px' }} />
                          <div style={{ display: 'flex', gap: '6px' }}>
                            <span className="ea-skeleton" style={{ width: '92px', height: '14px', borderRadius: '9999px' }} />
                            <span className="ea-skeleton-muted" style={{ width: '58px', height: '14px', borderRadius: '9999px' }} />
                          </div>
                          <span className="ea-skeleton-muted" style={{ width: '64%', height: '12px', borderRadius: '9999px' }} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : totalItems === 0 ? (
                <div className="ea-prop-mob-empty">
                  {activeTab === 'properties' ? (
                    <>
                      <LuBuilding2 size={24} style={{ color: 'var(--text-muted)' }} />
                      <div className="ea-prop-mob-empty-title">No matching properties</div>
                      <div className="ea-prop-mob-empty-sub">
                        Tap <strong>+ Add</strong> above or adjust your search and filters.
                      </div>
                    </>
                  ) : activeTab === 'raw' ? (
                    <>
                      <FiDatabase size={24} style={{ color: 'var(--text-muted)' }} />
                      <div className="ea-prop-mob-empty-title">No matching raw rows</div>
                      <div className="ea-prop-mob-empty-sub">
                        Tap <strong>+ Add</strong> above or save extracted rows from workflows.
                      </div>
                    </>
                  ) : (
                    <>
                      <FiMessageSquare size={24} style={{ color: 'var(--text-muted)' }} />
                      <div className="ea-prop-mob-empty-title">No customer inquiries yet</div>
                      <div className="ea-prop-mob-empty-sub">
                        Public site inquiries will appear here automatically.
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="ea-prop-mob-list">
                  {activeTab === 'properties' &&
                    pageProps.map((prop) => {
                      const thumb = resolvePortalImageUrl(prop.thumbnail_url || prop.images?.[0]);
                      const displayTitle = normalizeText(prop.condo_name || prop.title) || 'Untitled Property';
                      const isSel = mobileSelectedIds.includes(prop.id);
                      const specsLine = [
                        prop.bedrooms === 0 ? 'Studio' : `${prop.bedrooms} Bed`,
                        `${prop.bathrooms || 1} Bath`,
                        prop.size_sqm > 0 ? `${prop.size_sqm} sqm` : '',
                        prop.floor ? `Fl.${prop.floor}` : '',
                        normalizeText(prop.bts_mrt) || normalizeText(prop.district),
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={prop.id}
                          className={`ea-prop-mob-card${isSel ? ' is-selected' : ''}`}
                          onClick={() => {
                            if (mobileSelectMode) {
                              toggleMobileSelectId(prop.id);
                            } else {
                              setMobileActionProp(prop);
                            }
                          }}
                        >
                          <div className="ea-prop-mob-card-main">
                            {mobileSelectMode && (
                              <span className={`ea-prop-mob-check${isSel ? ' is-checked' : ''}`} aria-hidden="true">
                                {isSel && <FiCheck size={12} />}
                              </span>
                            )}
                            <PropertyThumbnail
                              src={thumb}
                              alt={displayTitle}
                              width={68}
                              height={68}
                              borderRadius="12px"
                            />
                            <div className="ea-prop-mob-card-body">
                              <div className="ea-prop-mob-card-title">{displayTitle}</div>

                              <div className="ea-prop-mob-price-row">
                                <span className="ea-prop-mob-price">
                                  {prop.price > 0
                                    ? `THB ${Number(prop.price).toLocaleString()}${prop.listing_type === 'rent' ? ' / mo' : ''}`
                                    : 'On request'}
                                </span>
                                <span className="ea-prop-mob-type-text">
                                  · {prop.listing_type === 'sale' ? 'For Sale' : 'For Rent'}
                                </span>
                              </div>

                              <div className="ea-prop-mob-meta-line">{specsLine}</div>

                              <div className="ea-prop-mob-submeta">
                                <span className="ea-prop-mob-status-inline">
                                  <span className="ea-prop-mob-status-dot" style={{ backgroundColor: statusDotColor(prop.status) }} />
                                  <span>{statusLabel(prop.status)}</span>
                                </span>
                                {prop.images && prop.images.length > 0 && (
                                  <span>· {prop.images.length} photos</span>
                                )}
                                {prop.listing_code && <span>· {prop.listing_code}</span>}
                              </div>
                            </div>

                            {!mobileSelectMode && (
                              <FiChevronRight className="ea-mob-chevron" style={{ marginLeft: '2px' }} />
                            )}
                          </div>
                        </div>
                      );
                    })}

                  {activeTab === 'raw' &&
                    pageRaw.map((row) => {
                      const isSel = mobileSelectedRawIds.includes(row.id);
                      const ownerLabel = normalizeText(row.owner_agent) || 'Agent';
                      const petLabel = normalizeText(row.pet_allowed) || 'No';
                      const rawSpecs = [
                        normalizeText(row.room_type),
                        normalizeText(row.size) ? `${normalizeText(row.size)} sqm` : '',
                        normalizeText(row.floor) ? `Fl.${normalizeText(row.floor)}` : '',
                        normalizeText(row.bts_mrt),
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={row.id}
                          className={`ea-prop-mob-card${isSel ? ' is-selected' : ''}`}
                          onClick={() => {
                            if (mobileSelectMode) {
                              toggleMobileSelectId(row.id);
                            } else {
                              setMobileActionRaw(row);
                            }
                          }}
                        >
                          <div className="ea-prop-mob-card-main">
                            {mobileSelectMode && (
                              <span className={`ea-prop-mob-check${isSel ? ' is-checked' : ''}`} aria-hidden="true">
                                {isSel && <FiCheck size={12} />}
                              </span>
                            )}
                            <div className="ea-prop-mob-card-body">
                              <div className="ea-prop-mob-card-title">
                                {normalizeText(row.project) || normalizeText(row.code) || `Row #${row.id}`}
                              </div>

                              <div className="ea-prop-mob-price-row">
                                <span className="ea-prop-mob-price">
                                  {normalizeText(row.price) || 'No price'}
                                </span>
                                {row.code && <span className="ea-prop-mob-type-text">· {row.code}</span>}
                              </div>

                              {rawSpecs && <div className="ea-prop-mob-meta-line">{rawSpecs}</div>}

                              <div className="ea-prop-mob-submeta">
                                <span>{ownerLabel}</span>
                                <span>· Pet: {petLabel}</span>
                                {normalizeText(row.contact_info) && (
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    · {normalizeText(row.contact_info)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {!mobileSelectMode && (
                              <FiChevronRight className="ea-mob-chevron" style={{ marginLeft: '2px' }} />
                            )}
                          </div>
                        </div>
                      );
                    })}

                  {activeTab === 'inquiries' &&
                    pageInquiries.map((inq) => (
                      <div key={inq.id} className="ea-prop-mob-card" style={{ cursor: 'default' }}>
                        <div className="ea-prop-mob-card-main">
                          <div className="ea-prop-mob-card-body">
                            <div className="ea-prop-mob-card-head">
                              <span className="ea-prop-mob-card-title">{inq.name}</span>
                              <span className="ea-prop-mob-code">{new Date(inq.created_at).toLocaleDateString()}</span>
                            </div>
                            <div className="ea-prop-mob-price" style={{ fontSize: '0.875rem' }}>
                              {inq.contact}
                            </div>
                            <div className="ea-prop-mob-meta-line">
                              {inq.property_title || 'General Inquiry'}
                            </div>
                            {inq.message && (
                              <p style={{ margin: '4px 0 0', fontSize: '0.84375rem', color: 'var(--text-primary)', lineHeight: 1.45 }}>
                                {inq.message}
                              </p>
                            )}
                            <div className="ea-prop-mob-card-foot" style={{ marginTop: '8px', padding: '0.65rem 0 0' }}>
                              <span className="ea-prop-mob-meta-line">Status</span>
                              <div style={{ width: '132px' }}>
                                <Select
                                  width="132px"
                                  height="36px"
                                  isSearchable={false}
                                  options={INQUIRY_STATUS_OPTIONS}
                                  value={inq.status}
                                  onChange={async (val) => {
                                    setInquiries((prev) =>
                                      prev.map((q) => (q.id === inq.id ? { ...q, status: val as PortalInquiry['status'] } : q))
                                    );
                                    await updatePortalInquiryStatus(inq.id, val as PortalInquiry['status']);
                                    loadData({ silent: true });
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {/* Pinned Sticky Apple Pagination Footer with Bottom Blur & Subtle Scrim */}
              {totalPages > 1 && !(mobileSelectMode && activeSelIds.length > 0) && (
                <div className="ea-prop-mob-pager-dock">
                  <div className="ea-prop-mob-pager">
                    <span className="ea-prop-mob-pager-info">
                      <strong>{start + 1}–{end}</strong> of <strong>{totalItems}</strong>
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
              {mobileSelectMode && activeSelIds.length > 0 && (
                <div className="ea-prop-mob-bulk-bar">
                  <span className="ea-prop-mob-bulk-count">{activeSelIds.length} selected</span>
                  <div className="ea-prop-mob-bulk-actions">
                    {activeTab === 'properties' && (
                      <>
                        <button
                          type="button"
                          className="ea-set-pill-btn is-primary"
                          onClick={() => handleBulkStatusUpdate('published', mobileSelectedIds)}
                        >
                          Publish
                        </button>
                        <button
                          type="button"
                          className="ea-set-pill-btn"
                          onClick={() => handleBulkStatusUpdate('draft', mobileSelectedIds)}
                        >
                          Draft
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ea-set-pill-btn is-danger"
                      onClick={() =>
                        activeTab === 'properties'
                          ? setBulkDeleteIds(mobileSelectedIds)
                          : setBulkDeleteRawIds(mobileSelectedRawIds)
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()
      ) : (
        /* Desktop DataTable View (Unchanged) */
        (() => {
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
                        height: '36px',
                        paddingLeft: '12px',
                        paddingRight: '4px',
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(118, 118, 128, 0.14)',
                        border: '0.5px solid var(--border-color)',
                      }}
                    >
                      <HiSparkles size={13} color={isSavingAiModel ? 'var(--accent-primary)' : 'var(--text-secondary)'} style={{ flexShrink: 0 }} />
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        AI Search
                      </span>
                      <Select
                        className="ea-prop-pill-select is-embedded"
                        width="172px"
                        height="28px"
                        options={modelGroups.map((g) => ({
                          label: g.label,
                          options: g.options.map((o) => ({ value: o.value, label: o.label })),
                        }))}
                        value={publicSearchModel}
                        onChange={handleSelectPublicAiModel}
                      />
                    </div>
                    <Select
                      className="ea-prop-pill-select"
                      width="130px"
                      height="36px"
                      isSearchable={false}
                      options={STATUS_FILTER_OPTIONS}
                      value={statusFilter}
                      onChange={setStatusFilter}
                    />
                    <Select
                      className="ea-prop-pill-select"
                      width="130px"
                      height="36px"
                      isSearchable={false}
                      options={TYPE_FILTER_OPTIONS}
                      value={typeFilter}
                      onChange={setTypeFilter}
                    />
                  </div>
                }
                emptyContent={
                  <div style={{ padding: '1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                    <div
                      style={{
                        width: '52px',
                        height: '52px',
                        borderRadius: '16px',
                        backgroundColor: 'rgba(120, 120, 128, 0.14)',
                        border: '0.5px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <LuBuilding2 size={24} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'center' }}>
                      <div style={{ fontSize: '0.96875rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'var(--text-primary)' }}>
                        No saved properties yet
                      </div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', maxWidth: '400px', lineHeight: 1.5 }}>
                        Add a <strong style={{ color: 'var(--text-secondary)' }}>Properties List</strong> receiver box to any workflow canvas to extract listings with AI, or add one manually.
                      </div>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<FiPlus size={14} />}
                      onClick={() => openEditModal()}
                      style={{ marginTop: '0.2rem', height: '34px', padding: '0 1.125rem' }}
                    >
                      Add Property
                    </Button>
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
                      className="ea-prop-pill-select"
                      width="150px"
                      height="36px"
                      isSearchable={false}
                      options={OWNER_FILTER_OPTIONS}
                      value={ownerFilter}
                      onChange={setOwnerFilter}
                    />
                    <Select
                      className="ea-prop-pill-select"
                      width="154px"
                      height="36px"
                      isSearchable={false}
                      options={PET_FILTER_OPTIONS}
                      value={petFilter}
                      onChange={setPetFilter}
                    />
                  </div>
                }
                emptyContent={
                  <div style={{ padding: '1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                    <div
                      style={{
                        width: '52px',
                        height: '52px',
                        borderRadius: '16px',
                        backgroundColor: 'rgba(120, 120, 128, 0.14)',
                        border: '0.5px solid var(--border-color)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <FiDatabase size={22} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', alignItems: 'center' }}>
                      <div style={{ fontSize: '0.96875rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'var(--text-primary)' }}>
                        No raw data rows yet
                      </div>
                      <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', maxWidth: '420px', lineHeight: 1.5 }}>
                        In your workflow's <strong style={{ color: 'var(--text-secondary)' }}>Properties List</strong> box, set Save Destination to <strong style={{ color: 'var(--text-secondary)' }}>Raw Data Table</strong> or add a row manually.
                      </div>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<FiPlus size={14} />}
                      onClick={() => openEditRawModal()}
                      style={{ marginTop: '0.2rem', height: '34px', padding: '0 1.125rem' }}
                    >
                      Add Raw Row
                    </Button>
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
                <div style={{ padding: '1rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
                  <div
                    style={{
                      width: '52px',
                      height: '52px',
                      borderRadius: '16px',
                      backgroundColor: 'rgba(120, 120, 128, 0.14)',
                      border: '0.5px solid var(--border-color)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <FiMessageSquare size={22} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'center' }}>
                    <div style={{ fontSize: '0.96875rem', fontWeight: 600, letterSpacing: '-0.015em', color: 'var(--text-primary)' }}>
                      No inquiries yet
                    </div>
                    <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
                      Customer inquiries submitted from the public site will appear here.
                    </div>
                  </div>
                </div>
              }
            />
          );
        })()
      )}

      {/* Mobile Bottom Sheet 1: Filters & AI Search Popup */}
      <Modal
        isOpen={isMobileFilterOpen}
        onClose={() => setIsMobileFilterOpen(false)}
        title="Filters & AI Search"
        maxWidth="460px"
        bodyPadding="0.9rem 1rem 1rem"
        footer={
          <div className="ea-prop-sheet-footer">
            <button
              type="button"
              className="ea-prop-sheet-btn is-secondary"
              onClick={() => {
                setStatusFilter('all');
                setTypeFilter('all');
                setOwnerFilter('all');
                setPetFilter('all');
                setMobilePageSize(10);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="ea-prop-sheet-btn is-primary"
              onClick={() => setIsMobileFilterOpen(false)}
            >
              Done
            </button>
          </div>
        }
      >
        <div className="ea-set-stack" style={{ gap: '1rem' }}>
          {activeTab === 'properties' && (
            <>
              <div className="ea-set-section">
                <div className="ea-set-label">Public Site AI Chat Model</div>
                <div className="ea-set-card" style={{ padding: '0.8rem 0.9rem' }}>
                  <Select
                    width="100%"
                    height="42px"
                    options={modelGroups.map((g) => ({
                      label: g.label,
                      options: g.options.map((o) => ({ value: o.value, label: o.label })),
                    }))}
                    value={publicSearchModel}
                    onChange={handleSelectPublicAiModel}
                  />
                </div>
              </div>

              <div className="ea-set-section">
                <div className="ea-set-label">Status</div>
                <div className="ea-prop-mob-chip-grid">
                  {STATUS_FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ea-prop-mob-choice-pill${statusFilter === opt.value ? ' is-active' : ''}`}
                      onClick={() => setStatusFilter(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ea-set-section">
                <div className="ea-set-label">Listing Type</div>
                <div className="ea-prop-mob-chip-grid">
                  {TYPE_FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ea-prop-mob-choice-pill${typeFilter === opt.value ? ' is-active' : ''}`}
                      onClick={() => setTypeFilter(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {activeTab === 'raw' && (
            <>
              <div className="ea-set-section">
                <div className="ea-set-label">Owner / Agent</div>
                <div className="ea-prop-mob-chip-grid">
                  {OWNER_FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ea-prop-mob-choice-pill${ownerFilter === opt.value ? ' is-active' : ''}`}
                      onClick={() => setOwnerFilter(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ea-set-section">
                <div className="ea-set-label">Pet Policy</div>
                <div className="ea-prop-mob-chip-grid">
                  {PET_FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ea-prop-mob-choice-pill${petFilter === opt.value ? ' is-active' : ''}`}
                      onClick={() => setPetFilter(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="ea-set-section">
            <div className="ea-set-label">Items per Page</div>
            <div className="ea-prop-mob-chip-grid">
              {[10, 25, 50, 100].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`ea-prop-mob-choice-pill${mobilePageSize === sz ? ' is-active' : ''}`}
                  onClick={() => setMobilePageSize(sz)}
                >
                  {sz} rows
                </button>
              ))}
            </div>
          </div>

          {activeTab !== 'inquiries' && (
            <div className="ea-set-card">
              <button
                type="button"
                className="ea-set-row is-clickable"
                onClick={() => {
                  setMobileSelectMode((v) => !v);
                  setMobileSelectedIds([]);
                  setMobileSelectedRawIds([]);
                  setIsMobileFilterOpen(false);
                }}
              >
                <span className="ea-set-row-title">
                  <FiCheck size={15} />
                  <span>{mobileSelectMode ? 'Exit Selection Mode' : 'Select Multiple Items'}</span>
                </span>
                <FiChevronRight className="ea-mob-chevron" />
              </button>
            </div>
          )}
        </div>
      </Modal>

      {/* Mobile Bottom Sheet 2: Clear Apple Property Details & Pinned Footer Actions */}
      <Modal
        isOpen={Boolean(mobileActionProp)}
        onClose={() => setMobileActionProp(null)}
        title={
          mobileActionProp
            ? normalizeText(mobileActionProp.condo_name || mobileActionProp.title) || 'Property Details'
            : 'Property Details'
        }
        maxWidth="480px"
        bodyPadding="0.9rem 1rem 1rem"
        footer={
          mobileActionProp ? (
            <div className="ea-prop-detail-actions">
              <button
                type="button"
                className="ea-prop-detail-del-text"
                onClick={() => {
                  const target = mobileActionProp;
                  setMobileActionProp(null);
                  setDeleteTarget(target);
                }}
              >
                Delete
              </button>

              <button
                type="button"
                className="ea-prop-sheet-btn is-primary ea-prop-detail-edit-btn"
                onClick={() => {
                  const target = mobileActionProp;
                  setMobileActionProp(null);
                  openEditModal(target);
                }}
              >
                Edit
              </button>
            </div>
          ) : undefined
        }
      >
        {mobileActionProp && (
          <div className="ea-set-stack" style={{ gap: '0.9rem' }}>
            {/* Top Summary & Photos */}
            <div className="ea-set-card" style={{ padding: '0.95rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.35, letterSpacing: '-0.015em' }}>
                {normalizeText(mobileActionProp.title) || normalizeText(mobileActionProp.condo_name) || 'Untitled Property'}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '1.125rem', fontWeight: 700, color: accentPriceColor, fontVariantNumeric: 'tabular-nums' }}>
                  {mobileActionProp.price > 0
                    ? `THB ${Number(mobileActionProp.price).toLocaleString()}${mobileActionProp.listing_type === 'rent' ? ' / mo' : ''}`
                    : 'Price on request'}
                </span>
                <span className="ea-prop-mob-type-text" style={{ fontSize: '0.8125rem', fontWeight: 600, textTransform: 'capitalize' }}>
                  {mobileActionProp.listing_type === 'sale' ? 'For Sale' : 'For Rent'} · {mobileActionProp.property_type || 'Condo'}
                </span>
              </div>

              <DetailPhotoStrip
                images={mobileActionProp.images}
                title={normalizeText(mobileActionProp.condo_name || mobileActionProp.title) || 'Property'}
              />
            </div>

            {/* Clear Key-Value Property Specifications */}
            <div className="ea-set-section">
              <div className="ea-set-label">Property Details</div>
              <div className="ea-set-card">
                {[
                  {
                    label: 'Layout',
                    value: [
                      mobileActionProp.bedrooms === 0 ? 'Studio' : `${mobileActionProp.bedrooms} Bed`,
                      `${mobileActionProp.bathrooms || 1} Bath`,
                      mobileActionProp.size_sqm > 0 ? `${mobileActionProp.size_sqm} sqm` : '',
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  },
                  mobileActionProp.floor ? { label: 'Floor', value: `Floor ${mobileActionProp.floor}` } : null,
                  mobileActionProp.bts_mrt ? { label: 'BTS / MRT', value: mobileActionProp.bts_mrt } : null,
                  mobileActionProp.district ? { label: 'District', value: mobileActionProp.district } : null,
                  mobileActionProp.furnished ? { label: 'Furnished', value: mobileActionProp.furnished } : null,
                  { label: 'Pets', value: mobileActionProp.pet_friendly ? 'Pet Friendly' : 'Not Allowed' },
                  mobileActionProp.listing_code ? { label: 'Code', value: mobileActionProp.listing_code } : null,
                  mobileActionProp.contact_line || mobileActionProp.contact_phone
                    ? {
                        label: 'Contact',
                        value: [
                          mobileActionProp.contact_line ? `LINE: ${mobileActionProp.contact_line}` : '',
                          mobileActionProp.contact_phone,
                        ]
                          .filter(Boolean)
                          .join(' · '),
                      }
                    : null,
                ]
                  .filter(Boolean)
                  .map((item) => (
                    <div key={item!.label} className="ea-prop-detail-kv">
                      <span className="ea-prop-detail-k">{item!.label}</span>
                      <span className="ea-prop-detail-v">{item!.value}</span>
                    </div>
                  ))}
              </div>
            </div>

            {/* Highlights & Description (Clean high-contrast reading) */}
            {(Boolean(normalizeText(mobileActionProp.description)) ||
              (Array.isArray(mobileActionProp.highlights) && mobileActionProp.highlights.length > 0)) && (
              <div className="ea-set-section">
                <div className="ea-set-label">Overview</div>
                <div className="ea-set-card" style={{ padding: '0.9rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {Array.isArray(mobileActionProp.highlights) && mobileActionProp.highlights.length > 0 && (
                    <div className="ea-prop-detail-tags">
                      {mobileActionProp.highlights.map((hl, i) => (
                        <span key={`${hl}-${i}`} className="ea-prop-detail-tag">
                          {hl}
                        </span>
                      ))}
                    </div>
                  )}
                  {normalizeText(mobileActionProp.description) && (
                    <p className="ea-prop-detail-desc">
                      {mobileActionProp.description}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Clean Apple Segmented Status Switcher */}
            <div className="ea-set-section">
              <div className="ea-set-label">Status</div>
              <div className="ea-prop-mob-seg is-four" role="radiogroup" aria-label="Listing Status">
                {STATUS_FILTER_OPTIONS.filter((o) => o.value !== 'all').map((opt) => {
                  const active = mobileActionProp.status === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`ea-prop-mob-seg-btn${active ? ' is-active' : ''}`}
                      onClick={() => {
                        const next = opt.value as PortalProperty['status'];
                        setMobileActionProp({ ...mobileActionProp, status: next });
                        void handleQuickStatusChange(mobileActionProp, next);
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Mobile Bottom Sheet 3: Raw Data Row Full Details + Pinned Footer Actions */}
      <Modal
        isOpen={Boolean(mobileActionRaw)}
        onClose={() => setMobileActionRaw(null)}
        title={
          mobileActionRaw
            ? normalizeText(mobileActionRaw.project) || normalizeText(mobileActionRaw.code) || `Row #${mobileActionRaw.id}`
            : 'Raw Row Details'
        }
        maxWidth="480px"
        bodyPadding="0.9rem 1rem 1rem"
        footer={
          mobileActionRaw ? (
            <div className="ea-prop-detail-actions">
              <button
                type="button"
                className="ea-prop-detail-del-text"
                onClick={() => {
                  const target = mobileActionRaw;
                  setMobileActionRaw(null);
                  setDeleteRawTarget(target);
                }}
              >
                Delete
              </button>

              <button
                type="button"
                className="ea-prop-sheet-btn is-primary ea-prop-detail-edit-btn"
                onClick={() => {
                  const target = mobileActionRaw;
                  setMobileActionRaw(null);
                  openEditRawModal(target);
                }}
              >
                Edit
              </button>
            </div>
          ) : undefined
        }
      >
        {mobileActionRaw && (
          <div className="ea-set-stack" style={{ gap: '0.9rem' }}>
            <div className="ea-set-card">
              {[
                mobileActionRaw.code ? { label: 'Code', value: mobileActionRaw.code } : null,
                mobileActionRaw.price ? { label: 'Price', value: mobileActionRaw.price } : null,
                mobileActionRaw.room_type ? { label: 'Room Type', value: mobileActionRaw.room_type } : null,
                mobileActionRaw.size ? { label: 'Size', value: `${mobileActionRaw.size} sqm` } : null,
                mobileActionRaw.floor ? { label: 'Floor', value: mobileActionRaw.floor } : null,
                mobileActionRaw.bts_mrt ? { label: 'BTS / MRT', value: mobileActionRaw.bts_mrt } : null,
                { label: 'Owner / Agent', value: normalizeText(mobileActionRaw.owner_agent) || 'Agent' },
                { label: 'Pet Allowed', value: normalizeText(mobileActionRaw.pet_allowed) || 'No' },
                mobileActionRaw.from_source ? { label: 'Source', value: mobileActionRaw.from_source } : null,
                mobileActionRaw.contact_info ? { label: 'Contact', value: mobileActionRaw.contact_info } : null,
              ]
                .filter(Boolean)
                .map((item) => (
                  <div key={item!.label} className="ea-prop-detail-kv">
                    <span className="ea-prop-detail-k">{item!.label}</span>
                    <span className="ea-prop-detail-v">{item!.value}</span>
                  </div>
                ))}

              {normalizeText(mobileActionRaw.original_link) && (
                <div className="ea-prop-detail-kv">
                  <span className="ea-prop-detail-k">Original Link</span>
                  <a
                    href={/^https?:\/\//i.test(normalizeText(mobileActionRaw.original_link)) ? normalizeText(mobileActionRaw.original_link) : `https://${normalizeText(mobileActionRaw.original_link)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ea-prop-detail-v"
                    style={{ color: accentPriceColor, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <span>Open Link</span>
                    <FiExternalLink size={13} />
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Property Modal (Bottom Sheet + Pinned Footer on Mobile) */}
      <Modal
        isOpen={Boolean(editingProperty)}
        onClose={() => !isSavingForm && setEditingProperty(null)}
        title={editingProperty?.id ? 'Edit Property' : 'Add Property to Inventory'}
        maxWidth="680px"
        bodyPadding={isMobile ? '0.9rem 1rem 1rem' : '1.25rem 1.5rem'}
        footer={
          editingProperty ? (
            <div className="ea-prop-sheet-footer">
              <button
                type="button"
                className="ea-prop-sheet-btn is-secondary"
                onClick={() => setEditingProperty(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="ea-edit-property-form"
                className="ea-prop-sheet-btn is-primary"
                disabled={isSavingForm}
              >
                {isSavingForm ? 'Saving...' : 'Save Property'}
              </button>
            </div>
          ) : undefined
        }
      >
        {editingProperty && (
          <form id="ea-edit-property-form" onSubmit={handleSaveModal} className="ea-prop-form-body">
            <div className="ea-prop-form-grid">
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

          </form>
        )}
      </Modal>

      {/* Create / Edit Raw Data Row Modal (Bottom Sheet + Pinned Footer on Mobile) */}
      <Modal
        isOpen={Boolean(editingRaw)}
        onClose={() => !isSavingRaw && setEditingRaw(null)}
        title={editingRaw?.id ? 'Edit Raw Data Row' : 'Add Raw Data Row'}
        maxWidth="680px"
        bodyPadding={isMobile ? '0.9rem 1rem 1rem' : '1.25rem 1.5rem'}
        footer={
          editingRaw ? (
            <div className="ea-prop-sheet-footer">
              <button
                type="button"
                className="ea-prop-sheet-btn is-secondary"
                onClick={() => setEditingRaw(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                form="ea-edit-raw-form"
                className="ea-prop-sheet-btn is-primary"
                disabled={isSavingRaw}
              >
                {isSavingRaw ? 'Saving...' : 'Save Row'}
              </button>
            </div>
          ) : undefined
        }
      >
        {editingRaw && (
          <form id="ea-edit-raw-form" onSubmit={handleSaveRawModal} className="ea-prop-form-body">
            <div className="ea-prop-form-grid">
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

          </form>
        )}
      </Modal>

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
