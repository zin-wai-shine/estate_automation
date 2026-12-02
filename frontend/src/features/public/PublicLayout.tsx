import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FiArrowRight, FiFileText, FiHome, FiLayers, FiLogIn, FiShield } from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';

interface PublicLayoutProps {
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  const isActive = (paths: string[]) => paths.includes(location.pathname);

  const navLinkStyle = (active: boolean): React.CSSProperties => ({
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    padding: '0.45rem 0.75rem',
    borderRadius: '0.375rem',
    fontSize: '0.875rem',
    fontWeight: active ? 600 : 500,
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    backgroundColor: active ? 'var(--bg-surface-hover)' : 'transparent',
    textDecoration: 'none',
    transition: 'background-color 0.15s ease, color 0.15s ease',
  });

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-primary)',
      }}
    >
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          backgroundColor: 'var(--bg-secondary)',
          borderBottom: '1px solid var(--border-color)',
        }}
      >
        <div
          style={{
            maxWidth: '1120px',
            margin: '0 auto',
            padding: '0.875rem 1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <Link
            to={isAuthenticated ? '/home' : '/'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.625rem',
              textDecoration: 'none',
              color: 'var(--text-primary)',
            }}
          >
            <span
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '0.5rem',
                backgroundColor: 'var(--accent-primary)',
                color: '#FFFFFF',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FiLayers size={17} />
            </span>
            <span style={{ fontSize: '0.95rem', fontWeight: 700, letterSpacing: '-0.01em' }}>
              BoltHaven Property
            </span>
          </Link>

          <nav
            aria-label="Public navigation"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              flexWrap: 'wrap',
            }}
          >
            <Link
              to={isAuthenticated ? '/home' : '/'}
              style={navLinkStyle(isActive(['/', '/home']))}
            >
              <FiHome size={14} />
              <span>Home</span>
            </Link>
            <Link
              to="/privacy-policy"
              style={navLinkStyle(isActive(['/privacy-policy', '/privacy']))}
            >
              <FiShield size={14} />
              <span>Privacy Policy</span>
            </Link>
            <Link
              to="/terms-of-use"
              style={navLinkStyle(isActive(['/terms-of-use', '/terms']))}
            >
              <FiFileText size={14} />
              <span>Terms of Use</span>
            </Link>

            <Link
              to={isAuthenticated ? '/add-url' : '/login'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                marginLeft: '0.375rem',
                padding: '0.5rem 0.9rem',
                borderRadius: '0.375rem',
                backgroundColor: 'var(--accent-primary)',
                color: '#FFFFFF',
                fontSize: '0.875rem',
                fontWeight: 600,
                textDecoration: 'none',
              }}
            >
              {isAuthenticated ? (
                <>
                  <span>Open Workspace</span>
                  <FiArrowRight size={14} />
                </>
              ) : (
                <>
                  <FiLogIn size={14} />
                  <span>Sign In</span>
                </>
              )}
            </Link>
          </nav>
        </div>
      </header>

      <main style={{ flex: 1 }}>{children}</main>

      <footer
        style={{
          borderTop: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-secondary)',
        }}
      >
        <div
          style={{
            maxWidth: '1120px',
            margin: '0 auto',
            padding: '1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
            fontSize: '0.8125rem',
            color: 'var(--text-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <FiLayers size={14} style={{ color: 'var(--accent-primary)' }} />
            <span>BoltHaven Property</span>
            <span style={{ color: 'var(--text-muted)' }}>|</span>
            <span style={{ color: 'var(--text-muted)' }}>app.bolthavenproperty.com</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
            <Link
              to={isAuthenticated ? '/home' : '/'}
              style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
            >
              Home
            </Link>
            <Link
              to="/privacy-policy"
              style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
            >
              Privacy Policy
            </Link>
            <Link
              to="/terms-of-use"
              style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
            >
              Terms of Use
            </Link>
            <Link
              to={isAuthenticated ? '/add-url' : '/login'}
              style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}
            >
              {isAuthenticated ? 'Workspace' : 'Sign In'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
