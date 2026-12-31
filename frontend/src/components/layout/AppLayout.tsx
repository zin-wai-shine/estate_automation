import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { GoWorkflow } from 'react-icons/go';
import { LuBuilding2 } from 'react-icons/lu';
import { useTheme } from '../../context/ThemeContext';
import { 
  FiPlusSquare, 
  FiSettings, 
  FiFileText, 
  FiChevronRight, 
  FiMenu, 
  FiX, 
  FiArrowLeft,
  FiZap, 
  FiSidebar, 
  FiLayers,
  FiClock,
  FiKey,
  FiShield,
  FiScissors,
  FiServer,
  FiSearch,
  FiCompass,
  FiSliders,
  FiCpu,
  FiClipboard,
} from 'react-icons/fi';
import { getRemainingPostsCount, subscribeRemainingPosts } from '../../features/remaining-posts/remainingPostsStorage';

interface NavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  badge?: number | string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

interface AppLayoutProps {
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ children }) => {
  const { user } = useAuth();
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  const location = useLocation();
  const navigate = useNavigate();

  const rawTab = location.pathname.split('/')[1] || 'create-workflow';
  let activeTab =
    rawTab === 'facebook-tokens'
      ? 'auth-manager'
      : rawTab === 'general-url'
        ? 'add-url'
        : rawTab === 'workflows'
          ? 'create-workflow'
          : rawTab;
  if (rawTab === 'facebook-property-finder') {
    const sp = new URLSearchParams(location.search);
    const t = sp.get('tab');
    if (t === 'projects' || t === 'monitored-condos') activeTab = 'monitored-condos';
    else if (t === 'sources' || t === 'collection-sources') activeTab = 'collection-sources';
    else if (t === 'settings' || t === 'scan-settings') activeTab = 'scan-settings';
    else activeTab = 'property-leads';
  }

  const isWorkflowCanvasRoute = () => {
    if (typeof window === 'undefined') return false;
    if (/^\/(create-workflow|workflows)\/[^/]+/.test(location.pathname)) {
      return true;
    }
    if (location.pathname === '/create-workflow' || location.pathname === '/workflows') {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('id') || sp.get('format') || sp.get('canvas') === 'true') return true;
      } catch {
        return false;
      }
    }
    return false;
  };

  // Desktop sidebar collapse state
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('ea_sidebar_collapsed') === 'true';
    }
    return false;
  });

  // Canvas mode (sidebar is hidden by default on canvas open, toggled to original 56px icon sidebar)
  const [isCanvasMode, setIsCanvasMode] = useState<boolean>(() => isWorkflowCanvasRoute());
  const [isCanvasSidebarVisible, setIsCanvasSidebarVisible] = useState<boolean>(false);

  useEffect(() => {
    const handleSetCanvasMode = (e: Event) => {
      const customEvent = e as CustomEvent<{ active: boolean }>;
      const active = Boolean(customEvent.detail?.active);
      setIsCanvasMode(active);
      setIsCanvasSidebarVisible(false);
    };
    window.addEventListener('ea_set_canvas_mode', handleSetCanvasMode);
    return () => {
      window.removeEventListener('ea_set_canvas_mode', handleSetCanvasMode);
    };
  }, []);

  useEffect(() => {
    if (isWorkflowCanvasRoute()) {
      setIsCanvasMode(true);
      setIsCanvasSidebarVisible(false);
    } else {
      setIsCanvasMode(false);
      setIsCanvasSidebarVisible(false);
    }
  }, [location.pathname, location.search]);

  // Mobile drawer state & screen size detection
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth <= 768 : false
  );

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (!mobile) setIsMobileOpen(false);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('ea_sidebar_collapsed', String(next));
      return next;
    });
  };

  const [remainingPostsCount, setRemainingPostsCount] = useState<number>(() => getRemainingPostsCount());

  useEffect(() => {
    const unsubscribe = subscribeRemainingPosts(() => {
      setRemainingPostsCount(getRemainingPostsCount());
    });
    return unsubscribe;
  }, []);

  // Structured sidebar navigation matching modern clean UI
  const navSections: NavSection[] = [
    {
      title: 'Facebook Property Scan',
      items: [
        { id: 'property-leads', label: 'Property Leads', icon: <FiSearch /> },
        { id: 'monitored-condos', label: 'Monitored Condos', icon: <FiLayers /> },
        { id: 'collection-sources', label: 'Collection & Sources', icon: <FiCompass /> },
        { id: 'scan-settings', label: 'AI & Alerts Settings', icon: <FiSliders /> },
      ],
    },
    {
      title: 'Automation & AI',
      items: [
        { id: 'create-workflow', label: 'Workflows', icon: <GoWorkflow /> },
        { id: 'portal-properties', label: 'Properties List', icon: <LuBuilding2 /> },
        { id: 'add-url', label: 'General URL', icon: <FiPlusSquare /> },
        { id: 'prompts', label: 'Prompt Templates', icon: <FiFileText /> },
        { id: 'contracts', label: 'Contracts', icon: <FiClipboard /> },
      ],
    },
    {
      title: 'Post & Auth',
      items: [
        { id: 'post-history', label: 'Post History', icon: <FiClock /> },
        { id: 'auth-manager', label: 'Auth Manager', icon: <FiKey /> },
      ],
    },
    {
      title: 'System & Tools',
      items: [
        { id: 'watermark', label: 'Crop & Cut Studio', icon: <FiScissors /> },
        { id: 'settings', label: 'Settings', icon: <FiSettings /> },
      ],
    },
  ];

  const allNavItems = navSections.flatMap((section) => section.items);
  const currentNav =
    allNavItems.find((item) => item.id === activeTab) ||
    (activeTab === 'ai-models' ? { id: 'ai-models', label: 'AI Models & History', icon: <FiCpu /> } : allNavItems[0]);

  const settingsTabLabels: Record<string, string> = {
    facebook: 'Facebook Session',
    browser_sync: 'Browser Sync',
    strategy: 'Import Strategy',
    profile: 'Admin Account',
    system: 'Appearance & Health',
    ai_models: 'AI Models & History',
  };
  const settingsTabParam =
    location.pathname === '/settings' ? new URLSearchParams(location.search).get('tab') : null;
  const mobileSettingsSubTitle = isMobile
    ? location.pathname === '/settings/browser-sync'
      ? 'Browser Sync'
      : location.pathname === '/ai-models'
      ? 'AI Models & History'
      : settingsTabParam && settingsTabLabels[settingsTabParam]
      ? settingsTabLabels[settingsTabParam]
      : null
    : null;

  const isCurrentlyInCanvas = Boolean(isCanvasMode || isWorkflowCanvasRoute());
  const isContractStudio = activeTab === 'contracts';
  const isContractWorkspaceView = !isMobile && isContractStudio && /^\/contracts\/.+/.test(location.pathname);

  useEffect(() => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) return;
    if (isCurrentlyInCanvas) {
      metaTheme.setAttribute('content', isDark ? '#0d1117' : '#f8fafc');
    } else {
      metaTheme.setAttribute('content', isDark ? '#161b22' : '#ffffff');
    }
  }, [isCurrentlyInCanvas, isDark]);

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>, id: string) => {
    if (e.metaKey || e.ctrlKey || e.button === 1) {
      return;
    }

    if (isCurrentlyInCanvas) {
      // If user is already on create-workflow (canvas), do nothing on click
      if (id === 'create-workflow') {
        e.preventDefault();
        return;
      }

      // For any other page, open it in a new browser tab so the canvas tab stays open and intact!
      const targetAttr = (e.currentTarget as HTMLAnchorElement).target;
      if ((e.currentTarget as HTMLElement).tagName !== 'A' || !targetAttr) {
        e.preventDefault();
        window.open(`/${id}`, '_blank');
      }
      return;
    }

    e.preventDefault();

    // If an in-flight workflow is actively processing, request permission before navigating away
    if (typeof (window as any).__workflowConfirmLeave === 'function') {
      (window as any).__workflowConfirmLeave(() => {
        navigate(`/${id}`);
        setIsMobileOpen(false);
      });
      return;
    }

    if (id === 'contracts') {
      window.dispatchEvent(new CustomEvent('contracts:show-files'));
    }
    setNavTip(null);
    navigate(`/${id}`);
    setIsMobileOpen(false);
  };

  const currentSidebarWidth = isCanvasMode
    ? (isCanvasSidebarVisible ? '56px' : '0px')
    : (isMobile ? '250px' : (isCollapsed ? '56px' : '250px'));

  // Custom tooltip shown to the right of collapsed sidebar icons
  const [navTip, setNavTip] = useState<{ label: string; top: number; left: number } | null>(null);

  // Floating auto-hiding top navbar in canvas mode with smooth animation & professional backdrop/shadow
  const [isCanvasNavHovered, setIsCanvasNavHovered] = useState<boolean>(false);
  const [isDesktopScrolled, setIsDesktopScrolled] = useState<boolean>(false);
  const navHoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleNavMouseEnter = () => {
    if (navHoverTimeoutRef.current) {
      clearTimeout(navHoverTimeoutRef.current);
      navHoverTimeoutRef.current = null;
    }
    setIsCanvasNavHovered(true);
  };

  const handleNavMouseLeave = () => {
    if (navHoverTimeoutRef.current) {
      clearTimeout(navHoverTimeoutRef.current);
    }
    navHoverTimeoutRef.current = setTimeout(() => {
      setIsCanvasNavHovered(false);
    }, 240);
  };

  const appShellRef = useRef<HTMLDivElement | null>(null);
  const contentWrapRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return () => {
      if (navHoverTimeoutRef.current) {
        clearTimeout(navHoverTimeoutRef.current);
      }
    };
  }, []);

  // Reset scroll offsets across route transitions so mobile headers never end up scrolled under the status bar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const resetOuterScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      if (appShellRef.current) appShellRef.current.scrollTop = 0;
      if (contentWrapRef.current) contentWrapRef.current.scrollTop = 0;
    };
    resetOuterScroll();
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
    const rafId = requestAnimationFrame(resetOuterScroll);
    setIsDesktopScrolled(false);
    return () => cancelAnimationFrame(rafId);
  }, [location.pathname, location.search, isCurrentlyInCanvas, isMobile]);

  // Track desktop scroll state to reveal subtle frosted glass blur behind the floating top header
  useEffect(() => {
    if (isMobile || isCurrentlyInCanvas || typeof window === 'undefined') {
      setIsDesktopScrolled(false);
      return;
    }
    const updateScrolled = () => {
      const winY = window.scrollY || document.documentElement.scrollTop || 0;
      const mainY = mainRef.current?.scrollTop || 0;
      const wrapY = contentWrapRef.current?.scrollTop || 0;
      setIsDesktopScrolled(winY > 8 || mainY > 8 || wrapY > 8);
    };
    const handleScrollEvent = (e: Event) => {
      const target = e.target as HTMLElement | Document | Window | null;
      if (
        !target ||
        target === window ||
        target === document ||
        target === document.documentElement ||
        target === document.body ||
        target === mainRef.current ||
        target === contentWrapRef.current
      ) {
        updateScrolled();
      } else if (
        target instanceof HTMLElement &&
        mainRef.current?.contains(target) &&
        target.scrollHeight > target.clientHeight + 24 &&
        target.clientHeight > 240
      ) {
        setIsDesktopScrolled(target.scrollTop > 8 || (window.scrollY || 0) > 8);
      }
    };
    updateScrolled();
    window.addEventListener('scroll', handleScrollEvent, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', handleScrollEvent, true);
    };
  }, [isMobile, isCurrentlyInCanvas, location.pathname]);

  // Snap iOS PWA viewport back after keyboard dismiss / accidental window scroll while in full-screen canvas
  useEffect(() => {
    if (!isMobile || !isCurrentlyInCanvas || typeof window === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const snapBack = () => {
      const ae = document.activeElement as HTMLElement | null;
      const isEditing = Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable));
      if (!isEditing && window.scrollY > 0) {
        window.scrollTo(0, 0);
      }
      if (appShellRef.current && appShellRef.current.scrollTop > 0) {
        appShellRef.current.scrollTop = 0;
      }
    };
    const onFocusOut = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(snapBack, 80);
    };
    const onWinScroll = () => {
      const ae = document.activeElement as HTMLElement | null;
      const isEditing = Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable));
      if (!isEditing && window.scrollY > 0) {
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener('focusout', onFocusOut);
    window.addEventListener('scroll', onWinScroll, { passive: true });
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('scroll', onWinScroll);
    };
  }, [isMobile, isCurrentlyInCanvas]);

  return (
    <div
      ref={appShellRef}
      className={isCurrentlyInCanvas ? 'ea-app-shell ea-in-canvas' : 'ea-app-shell'}
      style={{
        position: isMobile && isCurrentlyInCanvas ? 'fixed' : 'relative',
        inset: isMobile && isCurrentlyInCanvas ? 0 : undefined,
        minHeight: isMobile ? '100lvh' : '100vh',
        height: !isMobile && isContractStudio ? '100vh' : 'auto',
        overflow: (isMobile && isCurrentlyInCanvas) || (!isMobile && isContractStudio) ? 'hidden' : 'visible',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-main)',
      }}
    >
      {navTip && isCollapsed && !isMobile && (
        <div
          role="tooltip"
          style={{
            position: 'fixed',
            top: navTip.top,
            left: navTip.left,
            transform: 'translateY(-50%)',
            zIndex: 1000,
            padding: '0.35rem 0.65rem',
            borderRadius: '8px',
            fontSize: '0.75rem',
            fontWeight: 600,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            color: isDark ? '#F0F6FC' : '#0F172A',
            backgroundColor: isDark ? 'var(--bg-surface)' : '#FFFFFF',
            border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
            boxShadow: isDark ? '0 6px 18px rgba(0,0,0,0.5)' : '0 6px 18px rgba(0,0,0,0.12)',
          }}
        >
          {navTip.label}
        </div>
      )}

      {/* Top Navigation Bar (Floating frosted gradient header on mobile; fixed slide on desktop) */}
      <header
        className={isMobile ? 'ea-mobile-app-header' : undefined}
        style={{
          height: isMobile ? 'calc(84px + env(safe-area-inset-top, 0px))' : '68px',
          width: '100%',
          flexShrink: 0,
          backgroundColor: 'transparent',
          borderBottom: 'none',
          display: (isMobile && isCurrentlyInCanvas) || isContractWorkspaceView ? 'none' : 'flex',
          alignItems: 'center',
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 42,
          paddingTop: isMobile ? 'calc(20px + env(safe-area-inset-top, 0px))' : 0,
          paddingBottom: isMobile ? '8px' : 0,
          paddingLeft: isMobile ? 'max(14px, env(safe-area-inset-left, 0px))' : 0,
          paddingRight: isMobile ? 'max(14px, env(safe-area-inset-right, 0px))' : 0,
          boxSizing: 'border-box',
          transform: !isMobile && isCurrentlyInCanvas ? 'translateY(-100%)' : 'none',
          opacity: !isMobile && isCurrentlyInCanvas ? 0 : 1,
          pointerEvents: isCurrentlyInCanvas ? 'none' : 'auto',
          transition: isMobile ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
          {isMobile ? (
            /* Mobile Top Bar with Drawer Menu + Non-crushing Action Portal */
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                {mobileSettingsSubTitle ? (
                  <button
                    type="button"
                    className="ea-mobile-settings-back-btn"
                    onClick={() => navigate('/settings', { replace: true })}
                    style={{
                      width: '40px',
                      height: '40px',
                      minWidth: '40px',
                      minHeight: '40px',
                      flexShrink: 0,
                      borderRadius: '9999px',
                      backgroundColor: isDark ? 'rgba(30, 34, 42, 0.78)' : 'rgba(255, 255, 255, 0.88)',
                      backdropFilter: 'blur(20px) saturate(180%)',
                      WebkitBackdropFilter: 'blur(20px) saturate(180%)',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.14)' : '1px solid rgba(15, 23, 42, 0.1)',
                      boxShadow: isDark
                        ? '0 4px 16px rgba(0, 0, 0, 0.34), inset 0 1px 0 rgba(255, 255, 255, 0.12)'
                        : '0 4px 16px rgba(15, 23, 42, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.8)',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                    }}
                    aria-label="Back to Settings"
                  >
                    <FiArrowLeft size={18} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ea-mobile-menu-btn"
                    onClick={() => setIsMobileOpen(!isMobileOpen)}
                    style={{
                      backgroundColor: 'transparent',
                      border: 'none',
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '44px',
                      height: '44px',
                      minWidth: '44px',
                      minHeight: '44px',
                      marginLeft: '-8px',
                      borderRadius: '9999px',
                      flexShrink: 0,
                      padding: 0,
                    }}
                    aria-label="Toggle Navigation Drawer"
                  >
                    {isMobileOpen ? <FiX size={28} /> : <FiMenu size={28} />}
                  </button>
                )}

                <h1 style={{ fontSize: '1.125rem', fontWeight: 700, letterSpacing: '-0.022em', color: 'var(--text-primary)', margin: 0, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                  {mobileSettingsSubTitle || currentNav.label}
                </h1>
              </div>

              <div
                id="header-action-portal"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  flex: '0 1 auto',
                  maxWidth: '64vw',
                  overflowX: 'auto',
                  scrollbarWidth: 'none',
                }}
              />
            </div>
          ) : (
            /* Desktop Top Bar */
            <>
              {/* Top-Left Brand Logo (Corner cell with border removed when collapsed) */}
              {(() => {
                const headerBrandWidth = isMobile ? '250px' : (isCollapsed ? '56px' : '250px');
                return (
                  <div
                    style={{
                      width: headerBrandWidth,
                      minWidth: headerBrandWidth,
                      height: '100%',
                      padding: isCollapsed ? '0 0.5rem' : '0 1.25rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: isCollapsed ? 'center' : 'flex-start',
                      backgroundColor: 'var(--bg-secondary)',
                      borderRight: 'none',
                      borderBottom: 'none',
                      pointerEvents: 'auto',
                      boxSizing: 'border-box',
                      overflow: 'hidden',
                      transition: 'width 0.26s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.26s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}
                  >
                    {!isCollapsed ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, overflow: 'hidden' }}>
                        <img
                          src="/watermarks/site_logo.png?v=2"
                          alt="Bave"
                          style={{
                            width: '28px',
                            height: '28px',
                            borderRadius: '7px',
                            objectFit: 'cover',
                            flexShrink: 0,
                            backgroundColor: '#FFFFFF',
                            border: 'none',
                          }}
                        />
                        <div style={{ overflow: 'hidden', whiteSpace: 'nowrap', textAlign: 'left' }}>
                          <h1 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2, margin: 0, letterSpacing: '-0.01em', textAlign: 'left' }}>
                            Bave
                          </h1>
                          <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textAlign: 'left', display: 'block' }}>
                            AI Automation Studio
                          </span>
                        </div>
                      </div>
                    ) : (
                      <img
                        src="/watermarks/site_logo.png?v=2"
                        alt="Bave"
                        style={{
                          width: '28px',
                          height: '28px',
                          borderRadius: '7px',
                          objectFit: 'cover',
                          backgroundColor: '#FFFFFF',
                          border: 'none',
                        }}
                      />
                    )}
                  </div>
                );
              })()}

              {/* Top-Right Header Content (Frameless at top, subtle frosted blur when scrolled) */}
              <div
                className={`ea-desktop-header-bar${isDesktopScrolled ? ' is-scrolled' : ''}`}
                style={{
                  flex: 1,
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                  borderBottom: 'none',
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    width: '100%',
                    maxWidth: isCurrentlyInCanvas || isContractStudio ? '100%' : '1400px',
                    height: '100%',
                    margin: '0 auto',
                    padding: '0 1.25rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    position: 'relative',
                    boxSizing: 'border-box',
                  }}
                >
                  <div id="header-title-portal" style={{ display: 'flex', alignItems: 'center', minWidth: 0, zIndex: 5, pointerEvents: 'auto' }}>
                    {activeTab !== 'testing' && activeTab !== 'watermark' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <h2 style={{ fontSize: '1.125rem', fontWeight: 700, letterSpacing: '-0.024em', lineHeight: 1.15, color: 'var(--text-primary)', margin: 0 }}>
                            {currentNav.label}
                          </h2>
                        </div>
                        <span style={{ fontSize: '0.71875rem', letterSpacing: '-0.005em', color: 'var(--text-muted)' }}>
                          Workflow Engine · Real Estate SaaS
                        </span>
                      </div>
                    )}
                  </div>
                  <div
                    id="header-center-portal"
                    style={{
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      transform: 'translate(-50%, -50%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'auto',
                      zIndex: 10,
                    }}
                  />

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexShrink: 0, zIndex: 5, pointerEvents: 'auto' }}>
                    <div id="header-action-portal" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, pointerEvents: 'auto' }} />
                  </div>
                </div>
              </div>
            </>
          )}
        </header>

      {/* Mobile Backdrop Overlay */}
      {isMobile && isMobileOpen && (
        <div
          onClick={() => setIsMobileOpen(false)}
          style={{
            position: 'fixed',
            top: 'calc(84px + env(safe-area-inset-top, 0px))',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.58)',
            backdropFilter: 'blur(4px)',
            WebkitBackdropFilter: 'blur(4px)',
            zIndex: 29,
          }}
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={isMobile ? 'ea-mobile-nav-drawer' : undefined}
        style={{
          width: isMobile ? '100%' : (isCanvasSidebarVisible ? '56px' : (isCollapsed ? '56px' : '250px')),
          backgroundColor: isMobile ? (isDark ? '#1C1C1E' : '#F2F2F7') : 'var(--bg-secondary)',
          borderRight: 'none',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'fixed',
          top: isMobile
            ? 0
            : (isCurrentlyInCanvas
              ? (isCanvasSidebarVisible ? 0 : 'calc(84px + env(safe-area-inset-top, 0px))')
              : (isContractWorkspaceView ? 0 : '68px')),
          bottom: 0,
          left: 0,
          right: isMobile ? 0 : 'auto',
          paddingLeft: isMobile ? 'env(safe-area-inset-left, 0px)' : 0,
          paddingRight: isMobile ? 'env(safe-area-inset-right, 0px)' : 0,
          paddingBottom: 0,
          boxSizing: 'border-box',
          zIndex: isMobile ? 200 : 30,
          transform: isMobile
            ? (isMobileOpen ? 'translateX(0)' : 'translateX(-100%)')
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 'translateX(-100%)' : 'translateX(0)'),
          opacity: isMobile
            ? (isMobileOpen ? 1 : 0)
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 0 : 1),
          pointerEvents: isMobile
            ? (isMobileOpen ? 'auto' : 'none')
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 'none' : 'auto'),
          transition: isMobile
            ? 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease'
            : 'width 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s cubic-bezier(0.22, 1, 0.36, 1), top 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform, opacity',
          overflow: 'hidden',
        }}
      >
        {/* Desktop Workspace Brand Header inside Sidebar when top navbar is hidden */}
        {isContractWorkspaceView && !isMobile && (
          <div
            style={{
              height: '46px',
              minHeight: '46px',
              padding: isCollapsed ? '0 0.5rem' : '0 1.25rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: isCollapsed ? 'center' : 'flex-start',
              borderBottom: 'none',
              boxSizing: 'border-box',
              flexShrink: 0,
            }}
          >
            {!isCollapsed ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, overflow: 'hidden' }}>
                <img
                  src="/watermarks/site_logo.png?v=2"
                  alt="Bave"
                  style={{
                    width: '26px',
                    height: '26px',
                    borderRadius: '7px',
                    objectFit: 'cover',
                    flexShrink: 0,
                    backgroundColor: '#FFFFFF',
                    border: 'none',
                  }}
                />
                <div style={{ overflow: 'hidden', whiteSpace: 'nowrap', textAlign: 'left' }}>
                  <h1 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2, margin: 0, letterSpacing: '-0.01em', textAlign: 'left' }}>
                    Bave
                  </h1>
                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textAlign: 'left', display: 'block' }}>
                    AI Automation Studio
                  </span>
                </div>
              </div>
            ) : (
              <img
                src="/watermarks/site_logo.png?v=2"
                alt="Bave"
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '7px',
                  objectFit: 'cover',
                  backgroundColor: '#FFFFFF',
                  border: 'none',
                }}
              />
            )}
          </div>
        )}

        {/* Mobile Full-Page Apple Header with Close Button */}
        {isMobile && (
          <div className="ea-mobile-nav-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <div className="ea-mobile-nav-brand-icon">
                <img
                  src="/watermarks/site_logo.png?v=2"
                  alt="Bave"
                  style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '7px',
                    objectFit: 'cover',
                    display: 'block',
                    backgroundColor: '#FFFFFF',
                  }}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '1.125rem',
                    fontWeight: 700,
                    letterSpacing: '-0.022em',
                    color: isDark ? '#F5F5F7' : '#1C1C1E',
                    lineHeight: 1.15,
                  }}
                >
                  Bave
                </div>
              </div>
            </div>
            <button
              type="button"
              className="ea-mobile-nav-close-btn"
              aria-label="Close navigation menu"
              onClick={() => setIsMobileOpen(false)}
            >
              <FiX size={18} />
            </button>
          </div>
        )}

        <div
          className={isMobile ? 'ea-mobile-nav-scroll' : undefined}
          style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', WebkitOverflowScrolling: isMobile ? 'touch' : undefined }}
        >
          {/* Menu Sections */}
          <nav
            style={{
              padding: isMobile
                ? '0 16px max(36px, calc(env(safe-area-inset-bottom, 0px) + 20px))'
                : (isCollapsed ? '0.625rem 0.25rem' : '0.875rem 0.625rem'),
              display: 'flex',
              flexDirection: 'column',
              gap: isMobile ? '20px' : (isCollapsed ? '1.75rem' : '0.875rem'),
            }}
          >
            {navSections.map((section, sIdx) => (
              <div key={section.title} style={{ display: 'flex', flexDirection: 'column', gap: isMobile ? '6px' : '0.25rem' }}>
                {/* Section Title */}
                {!isCollapsed ? (
                  <span
                    className={isMobile ? 'ea-mobile-nav-section-title' : undefined}
                    style={{
                      fontSize: isMobile ? '0.75rem' : '0.6875rem',
                      fontWeight: 600,
                      color: isMobile
                        ? (isDark ? 'rgba(235, 235, 245, 0.55)' : 'rgba(60, 60, 67, 0.6)')
                        : 'var(--text-muted)',
                      padding: isMobile ? '0 6px' : '0.5rem 0.625rem 0.25rem',
                      letterSpacing: isMobile ? '0.02em' : 'normal',
                      textTransform: isMobile ? 'uppercase' : 'none',
                    }}
                  >
                    {section.title}
                  </span>
                ) : null}

                {/* Section Items (Grouped iOS card on mobile, flat list on desktop) */}
                <div className={isMobile ? 'ea-mobile-nav-group' : undefined} style={!isMobile ? { display: 'flex', flexDirection: 'column', gap: '0.25rem' } : undefined}>
                  {section.items.map((item, itemIdx) => {
                    const isActive = activeTab === item.id;

                    // Colors adapt dynamically to Theme (Slate/Charcoal/Light) AND Accent (Blue/Orange)
                    const activeBg = isDark
                      ? (isMobile ? 'var(--accent-primary-alpha)' : 'var(--accent-primary)')
                      : 'var(--accent-primary-alpha)';
                    const activeBorder = isMobile
                      ? 'none'
                      : (isDark ? '1px solid var(--accent-primary)' : '1px solid rgba(var(--accent-rgb), 0.25)');
                    const activeTextColor = isMobile
                      ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                      : (isDark ? '#FFFFFF' : 'var(--accent-primary)');

                    const iconColor = isMobile
                      ? (isActive ? '#FFFFFF' : (isDark ? 'rgba(235, 235, 245, 0.9)' : '#1C1C1E'))
                      : (isActive ? (isDark ? '#FFFFFF' : 'var(--accent-primary)') : 'var(--text-secondary)');

                    return (
                      <a
                        key={item.id}
                        href={`/${item.id}`}
                        target={isCurrentlyInCanvas && item.id !== 'create-workflow' ? '_blank' : undefined}
                        rel={isCurrentlyInCanvas && item.id !== 'create-workflow' ? 'noopener noreferrer' : undefined}
                        onClick={(e) => handleNavClick(e, item.id)}
                        aria-label={isCollapsed ? item.label : undefined}
                        className={isMobile ? `ea-mobile-nav-item${isActive ? ' is-active' : ''}` : undefined}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: isCollapsed ? 'center' : 'space-between',
                          width: isCollapsed ? '36px' : '100%',
                          height: isMobile ? '54px' : (isCollapsed ? '36px' : undefined),
                          margin: isCollapsed ? '0 auto' : undefined,
                          padding: isMobile ? '0 14px' : (isCollapsed ? 0 : '0.5rem 0.625rem'),
                          borderRadius: isMobile ? 0 : (isCollapsed ? '8px' : '0.625rem'),
                          fontSize: isMobile ? '0.9375rem' : '0.8125rem',
                          fontWeight: isActive ? 600 : 500,
                          letterSpacing: isMobile ? '-0.015em' : 'normal',
                          color: isActive ? activeTextColor : (isMobile ? (isDark ? '#F5F5F7' : '#1C1C1E') : 'var(--text-secondary)'),
                          backgroundColor: isActive ? activeBg : 'transparent',
                          border: isActive ? activeBorder : (isMobile ? 'none' : '1px solid transparent'),
                          borderTop: isMobile && itemIdx > 0
                            ? (isDark ? '0.5px solid rgba(255, 255, 255, 0.08)' : '0.5px solid rgba(60, 60, 67, 0.12)')
                            : undefined,
                          cursor: 'pointer',
                          transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                          textDecoration: 'none',
                          boxSizing: 'border-box',
                          position: 'relative',
                        }}
                        onMouseEnter={(e) => {
                          if (isMobile) return;
                          if (isCollapsed) {
                            const r = e.currentTarget.getBoundingClientRect();
                            setNavTip({ label: item.label, top: r.top + r.height / 2, left: r.right + 10 });
                          }
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.04)';
                            e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 0, 0, 0.07)';
                            e.currentTarget.style.color = 'var(--text-primary)';
                            const iconSpan = e.currentTarget.querySelector('.nav-item-icon') as HTMLElement | null;
                            if (iconSpan) iconSpan.style.color = 'var(--text-primary)';
                          }
                        }}
                        onMouseLeave={(e) => {
                          if (isMobile) return;
                          setNavTip(null);
                          if (!isActive) {
                            e.currentTarget.style.backgroundColor = 'transparent';
                            e.currentTarget.style.borderColor = 'transparent';
                            e.currentTarget.style.color = 'var(--text-secondary)';
                            const iconSpan = e.currentTarget.querySelector('.nav-item-icon') as HTMLElement | null;
                            if (iconSpan) iconSpan.style.color = 'var(--text-secondary)';
                          }
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? '12px' : '0.625rem', minWidth: 0 }}>
                          <span
                            className={isMobile ? `nav-item-icon ea-mobile-nav-squircle${isActive ? ' is-active' : ''}` : 'nav-item-icon'}
                            style={{
                              width: isMobile ? '34px' : '20px',
                              height: isMobile ? '34px' : '20px',
                              borderRadius: isMobile ? '9px' : undefined,
                              backgroundColor: isMobile
                                ? (isActive
                                  ? 'var(--accent-primary)'
                                  : (isDark ? 'rgba(120, 120, 128, 0.24)' : 'rgba(120, 120, 128, 0.12)'))
                                : undefined,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: isMobile ? '1.125rem' : '1.125rem',
                              flexShrink: 0,
                              color: iconColor,
                              transition: 'color 0.15s ease',
                            }}
                          >
                            {item.icon}
                          </span>

                          {!isCollapsed && (
                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.label}
                            </span>
                          )}
                        </div>

                        {/* Right Elements (Badge & Chevron) */}
                        {!isCollapsed && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            {item.badge !== undefined && (
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  backgroundColor: isActive
                                    ? 'rgba(var(--accent-rgb), 0.24)'
                                    : (isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)'),
                                  color: isActive
                                    ? (isDark ? '#FFFFFF' : 'var(--accent-primary)')
                                    : 'var(--text-secondary)',
                                }}
                              >
                                {item.badge}
                              </span>
                            )}
                            {(isActive || isMobile) && (
                              <FiChevronRight
                                style={{
                                  fontSize: isMobile ? '1rem' : '0.75rem',
                                  color: isMobile
                                    ? (isActive ? 'var(--accent-primary)' : (isDark ? 'rgba(235, 235, 245, 0.35)' : 'rgba(60, 60, 67, 0.35)'))
                                    : (isDark ? '#FFFFFF' : 'var(--accent-primary)'),
                                }}
                              />
                            )}
                          </div>
                        )}
                      </a>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>

        {/* Sidebar Footer Section (Collapse Button) */}
        {!isMobile && (
          <div style={{ borderTop: 'none', backgroundColor: 'var(--bg-secondary)', padding: '0.375rem 0.625rem' }}>
            <button
              type="button"
              onClick={() => {
                if (isCanvasMode) {
                  setIsCanvasSidebarVisible(false);
                } else {
                  toggleCollapse();
                }
              }}
              style={{
                width: (isCollapsed || isCanvasMode) ? '36px' : '100%',
                height: (isCollapsed || isCanvasMode) ? '36px' : undefined,
                margin: (isCollapsed || isCanvasMode) ? '0 auto' : undefined,
                display: 'flex',
                alignItems: 'center',
                justifyContent: (isCollapsed || isCanvasMode) ? 'center' : 'flex-start',
                gap: '0.5rem',
                padding: (isCollapsed || isCanvasMode) ? 0 : '0.5rem 0.625rem',
                color: isDark ? '#E5E7EB' : 'var(--text-muted)',
                fontSize: '0.75rem',
                fontWeight: 500,
                border: 'none',
                background: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(60, 60, 67, 0.06)',
                cursor: 'pointer',
                borderRadius: '8px',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = isDark ? '#FFFFFF' : 'var(--text-primary)';
                e.currentTarget.style.backgroundColor = 'var(--accent-primary-alpha)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = isDark ? '#E5E7EB' : 'var(--text-muted)';
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(60, 60, 67, 0.06)';
              }}
              title={isCanvasMode ? 'Hide sidebar' : (isCollapsed ? 'Expand sidebar' : 'Collapse sidebar')}
            >
              <FiSidebar style={{ fontSize: '0.9375rem', flexShrink: 0 }} />
              {!isCollapsed && !isCanvasMode && <span>Collapse sidebar</span>}
            </button>
          </div>
        )}
      </aside>

      {/* Main Right Content Area */}
      <div
        ref={contentWrapRef}
        style={{
          flex: 1,
          marginLeft: isMobile ? 0 : currentSidebarWidth,
          marginTop: isMobile ? 0 : (isCurrentlyInCanvas || isContractWorkspaceView ? 0 : '68px'),
          height: isCurrentlyInCanvas || isContractWorkspaceView ? (isMobile ? '100%' : '100vh') : (isContractStudio && !isMobile ? 'calc(100vh - 68px)' : 'auto'),
          minHeight: isMobile && isCurrentlyInCanvas ? 0 : undefined,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          overflow: isCurrentlyInCanvas || (isContractStudio && !isMobile) ? 'hidden' : 'visible',
          transition: 'margin-left 0.26s cubic-bezier(0.4, 0, 0.2, 1), margin-top 0.26s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        <main
          ref={mainRef}
          style={{
            flex: 1,
            paddingTop: isCurrentlyInCanvas
              ? 0
              : isContractStudio
                ? (isMobile ? 'calc(76px + env(safe-area-inset-top, 0px))' : 0)
                : (isMobile ? 'calc(92px + env(safe-area-inset-top, 0px))' : '0.75rem'),
            paddingRight: isCurrentlyInCanvas || isContractStudio
              ? 0
              : (isMobile ? 'max(0.75rem, env(safe-area-inset-right, 0px))' : '1.25rem'),
            paddingBottom: isCurrentlyInCanvas
              ? 0
              : isContractStudio
                ? (isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0)
                : (isMobile ? 'calc(1rem + env(safe-area-inset-bottom, 0px))' : '1.25rem'),
            paddingLeft: isCurrentlyInCanvas || isContractStudio
              ? 0
              : (isMobile ? 'max(0.75rem, env(safe-area-inset-left, 0px))' : '1.25rem'),
            maxWidth: isCurrentlyInCanvas || isContractStudio ? '100%' : '1400px',
            width: '100%',
            margin: '0 auto',
            boxSizing: 'border-box',
            minHeight: isCurrentlyInCanvas ? 0 : undefined,
            height: isCurrentlyInCanvas || (isContractStudio && !isMobile) ? '100%' : 'auto',
            display: isCurrentlyInCanvas || isContractStudio ? 'flex' : 'block',
            flexDirection: isCurrentlyInCanvas || isContractStudio ? 'column' : 'initial',
            overflow: isCurrentlyInCanvas || (isContractStudio && !isMobile) ? 'hidden' : 'visible',
          }}
        >
          {children}
        </main>
      </div>
    </div>
  );
};
