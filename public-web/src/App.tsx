import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Sparkles, LayoutGrid, Bookmark, Sun, Moon } from 'lucide-react';
import type { ChatTurn, PublicProperty, PublicSearchFilters } from './types';
import { fetchPublicPropertyBySlug } from './api';
import { ChatModeView } from './components/ChatModeView';
import { SiteModeView } from './components/SiteModeView';
import { PropertyDetailModal } from './components/PropertyDetailModal';
import { SavedPropertiesModal } from './components/SavedPropertiesModal';

const THEME_STORAGE_KEY = 'bh_portal_theme';
const SAVED_STORAGE_KEY = 'bh_portal_saved_properties';

export function App() {
  const [mode, setMode] = useState<'chat' | 'site'>('chat');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {}
    return 'light';
  });

  const [sharedFilters, setSharedFilters] = useState<PublicSearchFilters>({});
  const [chatTurns, setChatTurns] = useState<ChatTurn[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<PublicProperty | null>(null);
  const [isSavedModalOpen, setIsSavedModalOpen] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const lastScrollYRef = useRef(0);

  const [savedList, setSavedList] = useState<PublicProperty[]>(() => {
    try {
      const raw = localStorage.getItem(SAVED_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(savedList));
    } catch {}
  }, [savedList]);

  useEffect(() => {
    setNavHidden(false);
  }, [mode]);

  useEffect(() => {
    const onScroll = () => {
      if (document.body.style.overflow === 'hidden') return;
      const y = window.scrollY || 0;
      const prev = lastScrollYRef.current;
      setIsScrolled(y > 6);
      if (y <= 18) {
        setNavHidden(false);
      } else if (y > prev + 6 && y > 48) {
        setNavHidden(true);
      } else if (y < prev - 6) {
        setNavHidden(false);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const slug = sp.get('property');
    if (slug) {
      fetchPublicPropertyBySlug(slug).then((prop) => {
        if (prop) setSelectedProperty(prop);
      });
    }
  }, []);

  const handleSelectProperty = useCallback((prop: PublicProperty) => {
    setSelectedProperty(prop);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('property', prop.slug);
      window.history.replaceState({}, '', url.toString());
    } catch {}
    fetchPublicPropertyBySlug(prop.slug).then((fresh) => {
      if (fresh) setSelectedProperty(fresh);
    });
  }, []);

  const handleCloseProperty = useCallback(() => {
    setSelectedProperty(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('property');
      window.history.replaceState({}, '', url.toString());
    } catch {}
  }, []);

  const savedIds = new Set(savedList.map((p) => p.id));

  const handleToggleSave = useCallback((prop: PublicProperty, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSavedList((prev) => {
      const exists = prev.some((item) => item.id === prop.id);
      return exists ? prev.filter((item) => item.id !== prop.id) : [prop, ...prev];
    });
  }, []);

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-canvas)', overflowX: 'clip' }}>
      {/* Fixed Minimal Header that hides cleanly on scroll down & reveals on scroll up */}
      <header
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '52px',
          zIndex: 45,
          backgroundColor: 'var(--bg-canvas)',
          borderBottom: isScrolled && !navHidden ? '1px solid var(--hairline)' : '1px solid transparent',
          transform: navHidden ? 'translateY(-100%)' : 'translateY(0)',
          transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.18s ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 20px',
            height: '100%',
            width: '100%',
            maxWidth: '1200px',
            margin: '0 auto',
            gap: '10px',
          }}
        >
        {/* Subtle Wordmark */}
        <button
          type="button"
          onClick={() => setMode('chat')}
          style={{
            border: 'none',
            background: 'none',
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            cursor: 'pointer',
            color: 'var(--text-primary)',
          }}
        >
          <img
            src="/site_logo.png"
            alt="BoltHaven"
            style={{
              width: '22px',
              height: '22px',
              borderRadius: '6px',
              objectFit: 'cover',
              backgroundColor: '#FFFFFF',
            }}
          />
          <span style={{ fontSize: '15px', fontWeight: 600, letterSpacing: '-0.015em' }}>BoltHaven</span>
        </button>

        {/* Compact Mode Toggle + Utility Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <div
            role="tablist"
            aria-label="Mode"
            style={{
              display: 'inline-flex',
              padding: '2px',
              borderRadius: '8px',
              backgroundColor: 'var(--bg-subtle)',
              border: '1px solid var(--hairline)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'chat'}
              onClick={() => setMode('chat')}
              style={{
                height: '28px',
                padding: '0 11px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: mode === 'chat' ? 'var(--bg-card)' : 'transparent',
                color: mode === 'chat' ? 'var(--text-primary)' : 'var(--text-muted)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: mode === 'chat' ? 'var(--shadow-subtle)' : 'none',
              }}
            >
              <Sparkles size={12} />
              <span>Chat</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={mode === 'site'}
              onClick={() => setMode('site')}
              style={{
                height: '28px',
                padding: '0 11px',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: mode === 'site' ? 'var(--bg-card)' : 'transparent',
                color: mode === 'site' ? 'var(--text-primary)' : 'var(--text-muted)',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                boxShadow: mode === 'site' ? 'var(--shadow-subtle)' : 'none',
              }}
            >
              <LayoutGrid size={12} />
              <span>Site</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsSavedModalOpen(true)}
            aria-label="Saved properties"
            style={{
              height: '32px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid var(--hairline)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Bookmark size={13} fill={savedList.length > 0 ? 'currentColor' : 'none'} />
            <span className="tabular-nums">{savedList.length}</span>
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle color theme"
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--hairline)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
          </button>
        </div>
        </div>
      </header>
      <div aria-hidden="true" style={{ height: '52px', flexShrink: 0 }} />

      {/* Main Content */}
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {mode === 'chat' ? (
          <ChatModeView
            turns={chatTurns}
            setTurns={setChatTurns}
            filters={sharedFilters}
            onUpdateFilters={setSharedFilters}
            onSwitchToSiteMode={() => setMode('site')}
            savedIds={savedIds}
            onToggleSave={handleToggleSave}
            onSelectProperty={handleSelectProperty}
          />
        ) : (
          <SiteModeView
            filters={sharedFilters}
            onUpdateFilters={setSharedFilters}
            onSwitchToChatMode={() => setMode('chat')}
            savedIds={savedIds}
            onToggleSave={handleToggleSave}
            onSelectProperty={handleSelectProperty}
            navHidden={navHidden}
            isScrolled={isScrolled}
          />
        )}
      </main>

      <PropertyDetailModal
        property={selectedProperty}
        isSaved={Boolean(selectedProperty && savedIds.has(selectedProperty.id))}
        onToggleSave={(p) => handleToggleSave(p)}
        onClose={handleCloseProperty}
      />

      <SavedPropertiesModal
        isOpen={isSavedModalOpen}
        savedProperties={savedList}
        onClose={() => setIsSavedModalOpen(false)}
        onSelect={handleSelectProperty}
        onRemove={(id) => setSavedList((prev) => prev.filter((p) => p.id !== id))}
      />
    </div>
  );
}

export default App;
