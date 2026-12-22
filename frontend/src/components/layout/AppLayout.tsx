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
  let activeTab = rawTab === 'facebook-tokens' ? 'auth-manager' : rawTab === 'general-url' ? 'add-url' : rawTab;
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
    if (location.pathname === '/create-workflow') {
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('id') || sp.get('format') || sp.get('canvas') === 'true') return true;
        return localStorage.getItem('ea_workflow_canvas_open') === 'true';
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

  const isCurrentlyInCanvas = Boolean(isCanvasMode || isWorkflowCanvasRoute());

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

  useEffect(() => {
    return () => {
      if (navHoverTimeoutRef.current) {
        clearTimeout(navHoverTimeoutRef.current);
      }
    };
  }, []);

  return (
    <div
      style={{
        minHeight: isMobile ? '100dvh' : '100vh',
        height: isMobile ? '100dvh' : 'auto',
        overflow: isMobile ? 'hidden' : 'visible',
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

      {/* Top Navigation Bar (In-flow on mobile list to prevent iOS top scroll-edge blur; fixed slide on desktop) */}
      <header
        style={{
          height: isMobile ? 'calc(58px + env(safe-area-inset-top, 0px))' : '56px',
          width: '100%',
          flexShrink: 0,
          backgroundColor: 'var(--bg-secondary)',
          borderBottom: '1px solid var(--border-color)',
          display: isMobile && isCurrentlyInCanvas ? 'none' : 'flex',
          alignItems: 'center',
          position: isMobile ? 'relative' : 'fixed',
          top: isMobile ? 'auto' : 0,
          left: isMobile ? 'auto' : 0,
          right: isMobile ? 'auto' : 0,
          zIndex: 42,
          paddingTop: isMobile ? 'calc(10px + env(safe-area-inset-top, 0px))' : 0,
          paddingLeft: isMobile ? 'max(0.875rem, env(safe-area-inset-left, 0px))' : 0,
          paddingRight: isMobile ? 'max(0.875rem, env(safe-area-inset-right, 0px))' : 0,
          boxSizing: 'border-box',
          transform: !isMobile && isCurrentlyInCanvas ? 'translateY(-100%)' : 'none',
          opacity: !isMobile && isCurrentlyInCanvas ? 0 : 1,
          pointerEvents: isCurrentlyInCanvas ? 'none' : 'auto',
          transition: isMobile ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
          {isMobile ? (
            /* Mobile Top Bar with Drawer Menu + Non-crushing Action Portal */
            <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => setIsMobileOpen(!isMobileOpen)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontSize: '1.55rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '38px',
                    height: '38px',
                    marginLeft: '-4px',
                    borderRadius: '999px',
                    flexShrink: 0,
                  }}
                  aria-label="Toggle Navigation Drawer"
                >
                  {isMobileOpen ? <FiX /> : <FiMenu />}
                </button>

                <h1 style={{ fontSize: '1.0625rem', fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--text-primary)', margin: 0, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                  {currentNav.label}
                </h1>
              </div>

              <div
                id="header-action-portal"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  flex: '0 1 auto',
                  maxWidth: '58vw',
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
                      borderRight: '1px solid var(--border-color)',
                      borderBottom: 'none',
                      pointerEvents: 'auto',
                      boxSizing: 'border-box',
                      overflow: 'hidden',
                      transition: 'width 0.26s cubic-bezier(0.4, 0, 0.2, 1), min-width 0.26s cubic-bezier(0.4, 0, 0.2, 1)',
                    }}
                  >
                    {!isCollapsed ? (
                      <div style={{ overflow: 'hidden', whiteSpace: 'nowrap', textAlign: 'left' }}>
                        <h1 style={{ fontSize: '0.9375rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2, margin: 0, letterSpacing: '-0.01em', textAlign: 'left' }}>
                          Bave
                        </h1>
                        <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', textAlign: 'left', display: 'block' }}>
                          AI Automation Studio
                        </span>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                        Bave
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Top-Right Header Content */}
              <div
                style={{
                  flex: 1,
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0 1.25rem',
                  gap: '1rem',
                  position: 'relative',
                  borderBottom: 'none',
                  boxSizing: 'border-box',
                  pointerEvents: 'none',
                }}
              >
                <div id="header-title-portal" style={{ display: 'flex', alignItems: 'center', minWidth: 0, zIndex: 5, pointerEvents: 'auto' }}>
                  {activeTab !== 'testing' && activeTab !== 'watermark' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <h2 style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                          {currentNav.label}
                        </h2>
                      </div>
                      <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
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

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexShrink: 0, zIndex: 5, pointerEvents: 'auto' }}>
                  <div id="header-action-portal" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, pointerEvents: 'auto' }} />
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
            top: 'calc(56px + env(safe-area-inset-top, 0px))',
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
        style={{
          width: isMobile ? '250px' : (isCanvasSidebarVisible ? '56px' : (isCollapsed ? '56px' : '250px')),
          backgroundColor: 'var(--bg-secondary)',
          borderRight: (isCurrentlyInCanvas && !isCanvasSidebarVisible) ? 'none' : '1px solid var(--border-color)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          position: 'fixed',
          top: isCurrentlyInCanvas
            ? (isCanvasSidebarVisible ? 0 : 'calc(56px + env(safe-area-inset-top, 0px))')
            : (isMobile ? 'calc(56px + env(safe-area-inset-top, 0px))' : '56px'),
          bottom: 0,
          left: 0,
          paddingLeft: isMobile ? 'env(safe-area-inset-left, 0px)' : 0,
          paddingBottom: isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0,
          boxSizing: 'border-box',
          zIndex: 30,
          transform: isMobile
            ? (isMobileOpen ? 'translateX(0)' : 'translateX(-100%)')
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 'translateX(-100%)' : 'translateX(0)'),
          opacity: isMobile
            ? (isMobileOpen ? 1 : 0)
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 0 : 1),
          pointerEvents: isMobile
            ? (isMobileOpen ? 'auto' : 'none')
            : (isCurrentlyInCanvas && !isCanvasSidebarVisible ? 'none' : 'auto'),
          transition: 'width 0.28s cubic-bezier(0.22, 1, 0.36, 1), transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s cubic-bezier(0.22, 1, 0.36, 1), top 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform, opacity',
          overflow: 'hidden',
        }}
      >
        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
          {/* Menu Sections */}
          <nav style={{ padding: isCollapsed ? '0.625rem 0.25rem' : '0.875rem 0.625rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {navSections.map((section, sIdx) => (
              <div key={section.title} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {/* Section Title */}
                {!isCollapsed ? (
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      color: 'var(--text-muted)',
                      padding: '0.5rem 0.625rem 0.25rem',
                    }}
                  >
                    {section.title}
                  </span>
                ) : (
                  sIdx > 0 && (
                    <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '0.375rem 0.5rem' }} />
                  )
                )}

                {/* Section Items */}
                {section.items.map((item) => {
                  const isActive = activeTab === item.id;

                  // Colors cleanly adapted for both light and dark mode with ZERO glow
                  const activeBg = isDark
                    ? '#326EE6'
                    : 'rgba(37, 99, 235, 0.1)';
                  const activeBorder = isDark
                    ? '1px solid #326EE6'
                    : '1px solid rgba(37, 99, 235, 0.25)';
                  const activeTextColor = isDark
                    ? '#FFFFFF'
                    : '#1D4ED8';

                  const iconColor = isActive
                    ? (isDark ? '#FFFFFF' : '#1D4ED8')
                    : 'var(--text-secondary)';

                  return (
                    <a
                      key={item.id}
                      href={`/${item.id}`}
                      target={isCurrentlyInCanvas && item.id !== 'create-workflow' ? '_blank' : undefined}
                      rel={isCurrentlyInCanvas && item.id !== 'create-workflow' ? 'noopener noreferrer' : undefined}
                      onClick={(e) => handleNavClick(e, item.id)}
                      aria-label={isCollapsed ? item.label : undefined}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: isCollapsed ? 'center' : 'space-between',
                        width: isCollapsed ? '36px' : '100%',
                        height: isCollapsed ? '36px' : undefined,
                        margin: isCollapsed ? '0 auto' : undefined,
                        padding: isCollapsed ? 0 : '0.5rem 0.625rem',
                        borderRadius: isCollapsed ? '8px' : '0.625rem',
                        fontSize: '0.8125rem',
                        fontWeight: isActive ? 600 : 500,
                        color: isActive ? activeTextColor : 'var(--text-secondary)',
                        backgroundColor: isActive ? activeBg : 'transparent',
                        border: isActive ? activeBorder : '1px solid transparent',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                        textDecoration: 'none',
                        boxSizing: 'border-box',
                        position: 'relative',
                      }}
                      onMouseEnter={(e) => {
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
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0 }}>
                        <span
                          className="nav-item-icon"
                          style={{
                            width: '20px',
                            height: '20px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '1.125rem',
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
                                padding: '1px 6px',
                                borderRadius: '999px',
                                fontSize: '0.6875rem',
                                fontWeight: 700,
                                backgroundColor: isActive
                                  ? (isDark ? 'rgba(59, 130, 246, 0.3)' : 'rgba(37, 99, 235, 0.15)')
                                  : (isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)'),
                                color: isActive
                                  ? (isDark ? '#93C5FD' : '#1D4ED8')
                                  : 'var(--text-secondary)',
                              }}
                            >
                              {item.badge}
                            </span>
                          )}
                          {isActive && (
                            <FiChevronRight
                              style={{
                                fontSize: '0.75rem',
                                color: isDark ? '#60A5FA' : '#2563EB',
                              }}
                            />
                          )}
                        </div>
                      )}
                    </a>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Sidebar Footer Section (Collapse Button) */}
        {!isMobile && (
          <div style={{ borderTop: '1px solid var(--border-color)', backgroundColor: 'var(--bg-secondary)', padding: '0.375rem 0.625rem' }}>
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
                border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
                background: isDark ? '#1D1F22' : '#F8FAFC',
                cursor: 'pointer',
                borderRadius: '8px',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = isDark ? '#FFFFFF' : 'var(--text-primary)';
                e.currentTarget.style.borderColor = '#326EE6';
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(50, 110, 230, 0.18)' : '#EFF6FF';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = isDark ? '#E5E7EB' : 'var(--text-muted)';
                e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0';
                e.currentTarget.style.backgroundColor = isDark ? '#1D1F22' : '#F8FAFC';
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
        style={{
          flex: 1,
          marginLeft: isMobile ? 0 : currentSidebarWidth,
          marginTop: isMobile ? 0 : (isCurrentlyInCanvas ? 0 : '56px'),
          height: isMobile ? 'auto' : (isCurrentlyInCanvas ? '100vh' : 'auto'),
          minHeight: isMobile ? 0 : undefined,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          overflow: isMobile ? 'hidden' : (isCurrentlyInCanvas ? 'hidden' : 'visible'),
          transition: 'margin-left 0.26s cubic-bezier(0.4, 0, 0.2, 1), margin-top 0.26s cubic-bezier(0.4, 0, 0.2, 1)',
        }}
      >
        <main
          style={{
            flex: 1,
            paddingTop: isCurrentlyInCanvas ? 0 : (isMobile ? '0.875rem' : '1.25rem'),
            paddingRight: isCurrentlyInCanvas ? 0 : (isMobile ? 'max(0.75rem, env(safe-area-inset-right, 0px))' : '1.25rem'),
            paddingBottom: isCurrentlyInCanvas ? 0 : (isMobile ? 'calc(1.25rem + env(safe-area-inset-bottom, 0px))' : '1.25rem'),
            paddingLeft: isCurrentlyInCanvas ? 0 : (isMobile ? 'max(0.75rem, env(safe-area-inset-left, 0px))' : '1.25rem'),
            maxWidth: isCurrentlyInCanvas ? '100%' : '1400px',
            width: '100%',
            margin: '0 auto',
            boxSizing: 'border-box',
            minHeight: 0,
            height: isCurrentlyInCanvas ? '100%' : 'auto',
            display: isCurrentlyInCanvas ? 'flex' : 'block',
            flexDirection: isCurrentlyInCanvas ? 'column' : 'initial',
            overflow: isCurrentlyInCanvas ? 'hidden' : (isMobile ? 'auto' : 'visible'),
            WebkitOverflowScrolling: isMobile && !isCurrentlyInCanvas ? 'touch' : undefined,
          }}
        >
          {children}
        </main>
      </div>
    </div>
  );
};
