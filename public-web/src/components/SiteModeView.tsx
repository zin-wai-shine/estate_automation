import React, { useEffect, useState } from 'react';
import {
  Search,
  X,
  SlidersHorizontal,
  Building2,
} from 'lucide-react';
import type { PublicFacets, PublicProperty, PublicSearchFilters } from '../types';
import { fetchPublicProperties, getFilterChips, hasActiveFilters } from '../api';
import { PropertyCard } from './PropertyCard';
import { PropertyCardSkeleton } from './PropertyCardSkeleton';
import { useBodyScrollLock } from '../useBodyScrollLock';

interface SiteModeViewProps {
  filters: PublicSearchFilters;
  onUpdateFilters: (next: PublicSearchFilters) => void;
  onSwitchToChatMode: () => void;
  savedIds: Set<number>;
  onToggleSave: (property: PublicProperty, e: React.MouseEvent) => void;
  onSelectProperty: (property: PublicProperty) => void;
  navHidden?: boolean;
  isScrolled?: boolean;
}

export const SiteModeView: React.FC<SiteModeViewProps> = ({
  filters,
  onUpdateFilters,
  onSwitchToChatMode,
  savedIds,
  onToggleSave,
  onSelectProperty,
  navHidden = false,
  isScrolled = false,
}) => {
  const [properties, setProperties] = useState<PublicProperty[]>([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState<PublicFacets>({
    districts: [],
    bts_stations: [],
    total_published: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [searchText, setSearchText] = useState(filters.q || '');
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 900 : true
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 900);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useBodyScrollLock(!isDesktop && isMobileFilterOpen);

  useEffect(() => {
    setSearchText(filters.q || '');
  }, [filters.q]);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetchPublicProperties(filters, page, 24)
      .then((res) => {
        if (!active) return;
        setProperties(res.properties);
        setTotal(res.total);
        setFacets(res.facets);
      })
      .catch(() => {
        if (!active) return;
        setProperties([]);
        setTotal(0);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, page]);

  const applyFilterPatch = (patch: Partial<PublicSearchFilters>) => {
    setPage(1);
    onUpdateFilters({ ...filters, ...patch });
  };

  const removeChip = (key: keyof PublicSearchFilters) => {
    const next: PublicSearchFilters = { ...filters };
    if (key === 'bedrooms' || key === 'bathrooms' || key === 'pet_friendly') {
      next[key] = null;
    } else if (key === 'min_price' || key === 'max_price' || key === 'min_sqm' || key === 'max_sqm') {
      next[key] = 0;
    } else {
      delete next[key];
    }
    setPage(1);
    onUpdateFilters(next);
  };

  const chips = getFilterChips(filters);
  const locationOptions = Array.from(
    new Set([...(facets.bts_stations || []), ...(facets.districts || [])].map((s) => s.trim()).filter(Boolean))
  );

  const rentPresets = [
    { label: '< 20k', min: 0, max: 20000 },
    { label: '20k - 35k', min: 20000, max: 35000 },
    { label: '35k - 60k', min: 35000, max: 60000 },
    { label: '60k+', min: 60000, max: 0 },
  ];

  const salePresets = [
    { label: '< 5M', min: 0, max: 5000000 },
    { label: '5M - 10M', min: 5000000, max: 10000000 },
    { label: '10M - 20M', min: 10000000, max: 20000000 },
    { label: '20M+', min: 20000000, max: 0 },
  ];

  const choiceBtn = (active: boolean): React.CSSProperties => ({
    height: '28px',
    padding: '0 9px',
    borderRadius: '6px',
    border: active ? '1px solid var(--accent)' : '1px solid var(--hairline)',
    backgroundColor: active ? 'var(--accent)' : 'var(--bg-subtle)',
    color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
    fontSize: '11.5px',
    fontWeight: 500,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  });

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: '32px',
    padding: '0 9px',
    borderRadius: '7px',
    border: '1px solid var(--hairline)',
    backgroundColor: 'var(--bg-subtle)',
    color: 'var(--text-primary)',
    fontSize: '12px',
    outline: 'none',
  };

  const renderFilterPanel = (asRightDrawer = false) => (
    <aside
      className={asRightDrawer ? 'animate-drawer-right' : undefined}
      style={
        asRightDrawer
          ? {
              width: 'min(320px, 86vw)',
              height: '100%',
              backgroundColor: 'var(--bg-card)',
              borderLeft: '1px solid var(--hairline-strong)',
              boxShadow: 'var(--shadow-modal)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }
          : {
              width: '268px',
              flexShrink: 0,
              position: 'sticky',
              top: navHidden ? '14px' : '64px',
              transition: 'top 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
              alignSelf: 'flex-start',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--hairline)',
              borderRadius: '12px',
              padding: '14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }
      }
    >
      <div
        style={
          asRightDrawer
            ? {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderBottom: '1px solid var(--hairline)',
                flexShrink: 0,
              }
            : { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }
        }
      >
        <span style={{ fontSize: asRightDrawer ? '14px' : '12.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
          Filters
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {hasActiveFilters(filters) && (
            <button
              type="button"
              onClick={() => {
                setPage(1);
                onUpdateFilters({});
              }}
              style={{
                border: 'none',
                background: 'none',
                color: 'var(--text-muted)',
                fontSize: '11.5px',
                fontWeight: 500,
                cursor: 'pointer',
                padding: 0,
              }}
            >
              Reset all
            </button>
          )}
          {asRightDrawer && (
            <button
              type="button"
              aria-label="Close filters"
              onClick={() => setIsMobileFilterOpen(false)}
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '999px',
                border: '1px solid var(--hairline)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      <div
        style={
          asRightDrawer
            ? {
                flex: 1,
                overflowY: 'auto',
                overscrollBehavior: 'contain',
                padding: '14px 16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }
            : { display: 'flex', flexDirection: 'column', gap: '14px' }
        }
      >

      {/* Listing Purpose */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Purpose
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '4px' }}>
          {[
            { value: '', label: 'All' },
            { value: 'rent', label: 'Rent' },
            { value: 'sale', label: 'Sale' },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              style={choiceBtn((filters.listing_type || '') === opt.value)}
              onClick={() => applyFilterPatch({ listing_type: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Property Type */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Property Type
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {[
            { value: '', label: 'All' },
            { value: 'condo', label: 'Condo' },
            { value: 'house', label: 'House' },
            { value: 'townhouse', label: 'Townhouse' },
            { value: 'penthouse', label: 'Penthouse' },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              style={choiceBtn((filters.property_type || '') === opt.value)}
              onClick={() => applyFilterPatch({ property_type: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bedrooms */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Bedrooms
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '4px' }}>
          {[
            { label: 'Any', val: null },
            { label: 'Studio', val: 0 },
            { label: '1', val: 1 },
            { label: '2', val: 2 },
            { label: '3', val: 3 },
            { label: '4+', val: 4 },
          ].map((opt) => {
            const active =
              filters.bedrooms === opt.val ||
              (opt.val === null && (filters.bedrooms === undefined || filters.bedrooms === null));
            return (
              <button
                key={opt.label}
                type="button"
                style={choiceBtn(active)}
                onClick={() => applyFilterPatch({ bedrooms: opt.val })}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Price Range */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Price (THB)
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <input
            type="number"
            value={filters.min_price ? String(filters.min_price) : ''}
            onChange={(e) => applyFilterPatch({ min_price: Number(e.target.value || 0) })}
            placeholder="Min"
            style={inputStyle}
          />
          <input
            type="number"
            value={filters.max_price ? String(filters.max_price) : ''}
            onChange={(e) => applyFilterPatch({ max_price: Number(e.target.value || 0) })}
            placeholder="Max"
            style={inputStyle}
          />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {(filters.listing_type === 'sale' ? salePresets : rentPresets).map((preset) => {
            const active =
              Number(filters.min_price || 0) === preset.min &&
              Number(filters.max_price || 0) === preset.max;
            return (
              <button
                key={preset.label}
                type="button"
                style={choiceBtn(active)}
                onClick={() => applyFilterPatch({ min_price: preset.min, max_price: preset.max })}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Location / BTS */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Location / BTS
        </span>
        <input
          value={filters.bts_mrt || filters.district || ''}
          onChange={(e) => applyFilterPatch({ bts_mrt: e.target.value, district: '' })}
          placeholder="Asok, Thong Lo, Ari..."
          style={inputStyle}
        />
        {locationOptions.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            {locationOptions.slice(0, 8).map((loc) => (
              <button
                key={loc}
                type="button"
                style={choiceBtn((filters.bts_mrt || '').toLowerCase() === loc.toLowerCase())}
                onClick={() =>
                  applyFilterPatch({
                    bts_mrt: (filters.bts_mrt || '').toLowerCase() === loc.toLowerCase() ? '' : loc,
                    district: '',
                  })
                }
              >
                {loc}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Size & Pet Friendly */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
            Min Size (sqm)
          </span>
          <input
            type="number"
            value={filters.min_sqm ? String(filters.min_sqm) : ''}
            onChange={(e) => applyFilterPatch({ min_sqm: Number(e.target.value || 0) })}
            placeholder="Any"
            style={inputStyle}
          />
        </div>

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 9px',
            borderRadius: '7px',
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--hairline)',
            fontSize: '12px',
            fontWeight: 500,
            color: 'var(--text-primary)',
            cursor: 'pointer',
          }}
        >
          <span>Pet Friendly</span>
          <input
            type="checkbox"
            checked={Boolean(filters.pet_friendly)}
            onChange={(e) => applyFilterPatch({ pet_friendly: e.target.checked ? true : null })}
          />
        </label>
      </div>

      {/* Sort */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
        <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
          Sort By
        </span>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
          {[
            { value: 'newest', label: 'Newest' },
            { value: 'price_asc', label: 'Price: Low-High' },
            { value: 'price_desc', label: 'Price: High-Low' },
            { value: 'size_desc', label: 'Largest Sqm' },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              style={choiceBtn((filters.sort || 'newest') === opt.value)}
              onClick={() => applyFilterPatch({ sort: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      </div>

      {asRightDrawer && (
        <div
          style={{
            padding: '12px 16px',
            borderTop: '1px solid var(--hairline)',
            backgroundColor: 'var(--bg-card)',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => setIsMobileFilterOpen(false)}
            style={{
              width: '100%',
              height: '36px',
              borderRadius: '9px',
              border: 'none',
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Show {total} {total === 1 ? 'property' : 'properties'}
          </button>
        </div>
      )}
    </aside>
  );

  return (
    <div
      style={{
        width: '100%',
        maxWidth: '1200px',
        margin: '0 auto',
        padding: '10px 20px 56px',
        display: 'flex',
        flexDirection: isDesktop ? 'row' : 'column',
        gap: '18px',
        alignItems: 'flex-start',
      }}
    >
      {/* Left: Sticky Search Bar + Filter Toggle, Active Chips & Property Grid */}
      <div style={{ flex: 1, minWidth: 0, width: '100%', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div
          style={{
            position: 'sticky',
            top: navHidden ? '0px' : '52px',
            zIndex: 35,
            backgroundColor: 'var(--bg-canvas)',
            paddingTop: navHidden ? '10px' : '4px',
            paddingBottom: '10px',
            marginBottom: '-10px',
            marginLeft: isDesktop ? '-8px' : '-20px',
            marginRight: isDesktop ? '-8px' : '-20px',
            paddingLeft: isDesktop ? '8px' : '20px',
            paddingRight: isDesktop ? '8px' : '20px',
            borderBottom: navHidden || isScrolled ? '1px solid var(--hairline)' : '1px solid transparent',
            transition: 'top 0.22s cubic-bezier(0.22, 1, 0.36, 1), padding-top 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s ease',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyFilterPatch({ q: searchText.trim() });
            }}
            style={{ flex: 1, position: 'relative', display: 'flex', alignItems: 'center' }}
          >
            <Search size={14} style={{ position: 'absolute', left: '11px', color: 'var(--text-muted)' }} />
            <input
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (e.target.value === '') applyFilterPatch({ q: '' });
              }}
              placeholder="Search condo, BTS, or district..."
              style={{
                width: '100%',
                height: '38px',
                padding: '0 32px 0 34px',
                borderRadius: '9px',
                border: '1px solid var(--hairline)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '14px',
                outline: 'none',
              }}
            />
            {searchText && (
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  applyFilterPatch({ q: '' });
                }}
                aria-label="Clear search"
                style={{
                  position: 'absolute',
                  right: '9px',
                  border: 'none',
                  background: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'flex',
                  padding: 0,
                }}
              >
                <X size={13} />
              </button>
            )}
          </form>

          {!isDesktop && (
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen((v) => !v)}
              style={{
                height: '38px',
                padding: '0 12px',
                borderRadius: '9px',
                border: '1px solid var(--hairline)',
                backgroundColor: isMobileFilterOpen ? 'var(--accent)' : 'var(--bg-card)',
                color: isMobileFilterOpen ? 'var(--accent-fg)' : 'var(--text-primary)',
                fontSize: '13.5px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                flexShrink: 0,
              }}
            >
              <SlidersHorizontal size={13} />
              <span>Filters{chips.length > 0 ? ` (${chips.length})` : ''}</span>
            </button>
          )}
        </div>

        {/* Results Count + Active Filter Chips */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <div className="tabular-nums" style={{ fontSize: '13.5px', fontWeight: 500, color: 'var(--text-secondary)' }}>
            {isLoading ? 'Loading listings...' : `${total} propert${total === 1 ? 'y' : 'ies'}`}
          </div>

          {chips.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
              {chips.map((chip) => (
                <span
                  key={`${chip.key}-${chip.label}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '3px 8px',
                    borderRadius: '6px',
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--hairline)',
                    fontSize: '11.5px',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                  }}
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    onClick={() => removeChip(chip.key)}
                    style={{ border: 'none', background: 'none', color: 'var(--text-muted)', padding: 0, cursor: 'pointer', display: 'inline-flex' }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Property Grid */}
        {isLoading ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
              rowGap: '22px',
              columnGap: '16px',
            }}
          >
            {Array.from({ length: 6 }).map((_, idx) => (
              <PropertyCardSkeleton key={idx} />
            ))}
          </div>
        ) : properties.length === 0 ? (
          <div
            style={{
              padding: '56px 20px',
              borderRadius: '12px',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--hairline)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Building2 size={24} strokeWidth={1.5} style={{ color: 'var(--text-muted)' }} />
            <div style={{ fontSize: '14.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
              No matching properties
            </div>
            <div style={{ fontSize: '12.5px', color: 'var(--text-muted)', maxWidth: '340px' }}>
              Adjust the filters in the panel on the right or try Chat Mode.
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '6px' }}>
              {hasActiveFilters(filters) && (
                <button
                  type="button"
                  onClick={() => onUpdateFilters({})}
                  style={{
                    height: '32px',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--hairline)',
                    backgroundColor: 'var(--bg-subtle)',
                    color: 'var(--text-primary)',
                    fontSize: '12.5px',
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={onSwitchToChatMode}
                style={{
                  height: '32px',
                  padding: '0 12px',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                  fontSize: '12.5px',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Chat Search
              </button>
            </div>
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
                rowGap: '22px',
                columnGap: '16px',
              }}
            >
              {properties.map((prop) => (
                <PropertyCard
                  key={prop.id}
                  property={prop}
                  isSaved={savedIds.has(prop.id)}
                  onToggleSave={onToggleSave}
                  onSelect={onSelectProperty}
                />
              ))}
            </div>

            {total > 24 && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', paddingTop: '8px' }}>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  style={choiceBtn(false)}
                >
                  Previous
                </button>
                <span style={{ alignSelf: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
                  Page {page} of {Math.ceil(total / 24)}
                </span>
                <button
                  type="button"
                  disabled={page >= Math.ceil(total / 24)}
                  onClick={() => setPage((p) => p + 1)}
                  style={choiceBtn(false)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Right Fixed All-in-One Filter Box (Desktop) */}
      {isDesktop && renderFilterPanel(false)}

      {/* Right Slide-Over Filter Bar (Mobile / Narrow Viewports — zero inline space taken) */}
      {!isDesktop && isMobileFilterOpen && (
        <div
          onClick={() => setIsMobileFilterOpen(false)}
          className="animate-fade"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 120,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(3px)',
            overscrollBehavior: 'contain',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ height: '100%', overscrollBehavior: 'contain' }}>
            {renderFilterPanel(true)}
          </div>
        </div>
      )}
    </div>
  );
};
