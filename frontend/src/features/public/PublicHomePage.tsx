import React from 'react';
import { Link } from 'react-router-dom';
import {
  FiArrowRight,
  FiCheckCircle,
  FiFileText,
  FiImage,
  FiLayers,
  FiLock,
  FiShare2,
  FiShield,
} from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import { PublicLayout } from './PublicLayout';

const CAPABILITIES = [
  {
    icon: FiLayers,
    title: 'Structured Listing Intake',
    description:
      'Organize property specifications, pricing, availability, and source references inside a single standardized workspace.',
  },
  {
    icon: FiImage,
    title: 'Branded Media Preparation',
    description:
      'Prepare property photography with consistent watermarks, aspect ratios, and clean visual formatting for each channel.',
  },
  {
    icon: FiShare2,
    title: 'Authorized Channel Publishing',
    description:
      'Connect official social and business accounts via OAuth to publish approved updates with transparent post history.',
  },
];

export const PublicHomePage: React.FC = () => {
  const { isAuthenticated } = useAuth();

  return (
    <PublicLayout>
      {/* Hero Section */}
      <section
        style={{
          borderBottom: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-main)',
        }}
      >
        <div
          style={{
            maxWidth: '1120px',
            margin: '0 auto',
            padding: '4.5rem 1.5rem 4rem',
          }}
        >
          <div style={{ maxWidth: '720px' }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                padding: '0.35rem 0.75rem',
                borderRadius: '9999px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-secondary)',
                color: 'var(--text-secondary)',
                fontSize: '0.75rem',
                fontWeight: 600,
                letterSpacing: '0.02em',
                marginBottom: '1.25rem',
              }}
            >
              <FiShield size={13} style={{ color: 'var(--accent-primary)' }} />
              <span>BoltHaven Property Operations Platform</span>
            </div>

            <h1
              style={{
                fontSize: 'clamp(2rem, 4vw, 2.85rem)',
                lineHeight: 1.15,
                fontWeight: 700,
                letterSpacing: '-0.025em',
                color: 'var(--text-primary)',
                margin: 0,
              }}
            >
              Simple, structured real estate listing &amp; publishing workflows.
            </h1>

            <p
              style={{
                marginTop: '1.125rem',
                fontSize: '1.05rem',
                lineHeight: 1.65,
                color: 'var(--text-secondary)',
                maxWidth: '620px',
              }}
            >
              BoltHaven Property provides real estate teams with a unified workspace to manage
              property inventory, prepare branded listing media, and publish to authorized social
              channels.
            </p>

            <div
              style={{
                marginTop: '2rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                flexWrap: 'wrap',
              }}
            >
              <Link
                to={isAuthenticated ? '/add-url' : '/login'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.7rem 1.25rem',
                  borderRadius: '0.375rem',
                  backgroundColor: 'var(--accent-primary)',
                  color: '#FFFFFF',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                <span>{isAuthenticated ? 'Open Workspace' : 'Sign In to Workspace'}</span>
                <FiArrowRight size={16} />
              </Link>

              <Link
                to="/privacy-policy"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.7rem 1.05rem',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.875rem',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                <FiLock size={14} style={{ color: 'var(--text-secondary)' }} />
                <span>Privacy Policy</span>
              </Link>

              <Link
                to="/terms-of-use"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  padding: '0.7rem 1.05rem',
                  borderRadius: '0.375rem',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.875rem',
                  fontWeight: 500,
                  textDecoration: 'none',
                }}
              >
                <FiFileText size={14} style={{ color: 'var(--text-secondary)' }} />
                <span>Terms of Use</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section style={{ maxWidth: '1120px', margin: '0 auto', padding: '3.5rem 1.5rem' }}>
        <div style={{ marginBottom: '2rem' }}>
          <h2
            style={{
              fontSize: '1.25rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              margin: 0,
            }}
          >
            Core Platform Capabilities
          </h2>
          <p
            style={{
              marginTop: '0.4rem',
              fontSize: '0.9rem',
              color: 'var(--text-secondary)',
            }}
          >
            Designed for clarity, reliability, and compliant multi-channel property marketing.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '1.25rem',
          }}
        >
          {CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '0.5rem',
                  padding: '1.5rem',
                }}
              >
                <div
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '0.45rem',
                    backgroundColor: 'var(--accent-primary-alpha)',
                    color: 'var(--accent-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '1rem',
                  }}
                >
                  <Icon size={18} />
                </div>

                <h3
                  style={{
                    fontSize: '1rem',
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    margin: '0 0 0.5rem',
                  }}
                >
                  {item.title}
                </h3>

                <p
                  style={{
                    fontSize: '0.875rem',
                    lineHeight: 1.6,
                    color: 'var(--text-secondary)',
                    margin: 0,
                  }}
                >
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        {/* Compliance Summary Bar */}
        <div
          style={{
            marginTop: '2.5rem',
            padding: '1.25rem 1.5rem',
            borderRadius: '0.5rem',
            border: '1px solid var(--border-color)',
            backgroundColor: 'var(--bg-secondary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              <FiCheckCircle size={15} style={{ color: 'var(--accent-primary)' }} />
              <span>Permission-based OAuth integrations</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              <FiShield size={15} style={{ color: 'var(--accent-primary)' }} />
              <span>Transparent data handling &amp; user control</span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', fontSize: '0.85rem' }}>
            <Link to="/privacy-policy" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
              Read Privacy Policy
            </Link>
            <Link to="/terms-of-use" style={{ color: 'var(--accent-primary)', textDecoration: 'none', fontWeight: 500 }}>
              Read Terms of Use
            </Link>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
};
