import React from 'react';
import { Link } from 'react-router-dom';
import {
  FiArrowLeft,
  FiDatabase,
  FiKey,
  FiLock,
  FiMail,
  FiShare2,
  FiShield,
  FiUserCheck,
} from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import { PublicLayout } from './PublicLayout';

interface PolicySection {
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const SECTIONS: PolicySection[] = [
  {
    icon: FiDatabase,
    title: '1. Information We Collect',
    paragraphs: [
      'BoltHaven Property collects only the information necessary to operate the property listing management and publishing workspace at app.bolthavenproperty.com.',
    ],
    bullets: [
      'Account information such as your name, email address, and assigned workspace role.',
      'Property listing details, descriptions, pricing metadata, and media files uploaded by authorized users.',
      'Authorization tokens and basic profile identifiers provided when you explicitly connect a third-party platform (such as TikTok, Meta, or Google).',
      'Operational logs required to track publishing status, troubleshoot errors, and maintain platform security.',
    ],
  },
  {
    icon: FiKey,
    title: '2. How We Use Information',
    paragraphs: [
      'We use collected information strictly to deliver and maintain the BoltHaven Property service:',
    ],
    bullets: [
      'To authenticate workspace users and enforce role-based access controls.',
      'To organize property listings, format media assets, and prepare listing copy.',
      'To publish or sync user-approved content to connected third-party accounts at your direction.',
      'To monitor service reliability, prevent unauthorized access, and comply with legal obligations.',
    ],
  },
  {
    icon: FiShare2,
    title: '3. Third-Party Platform Integrations',
    paragraphs: [
      'When you connect external services such as TikTok, Meta (Facebook/Instagram), or Google Sheets, BoltHaven Property requests only the OAuth scopes needed for the features you choose to use.',
      'We do not sell, rent, or trade your personal information or third-party platform data to advertisers or data brokers. Data retrieved from connected APIs is used solely to perform the publishing or synchronization tasks you initiate.',
    ],
  },
  {
    icon: FiLock,
    title: '4. Data Storage & Security',
    paragraphs: [
      'We protect account data and integration credentials using encrypted HTTPS transport, access-controlled server storage, and scoped API permissions. Data is retained only for as long as your workspace account remains active or as needed to fulfill legitimate operational and legal requirements.',
    ],
  },
  {
    icon: FiUserCheck,
    title: '5. Your Rights & Data Deletion',
    paragraphs: [
      'You remain in control of your data and connected integrations at all times:',
    ],
    bullets: [
      'You may disconnect any third-party social or cloud integration at any time from your workspace settings or directly through the provider’s account security settings.',
      'You may request access to, correction of, or deletion of your workspace account and associated personal data.',
    ],
  },
  {
    icon: FiMail,
    title: '6. Contact Information',
    paragraphs: [
      'If you have questions about this Privacy Policy, data handling, or deletion requests, please contact our team at support@bolthavenproperty.com or visit https://app.bolthavenproperty.com.',
    ],
  },
];

export const PrivacyPolicyPage: React.FC = () => {
  const { isAuthenticated } = useAuth();

  return (
    <PublicLayout>
      <div style={{ maxWidth: '860px', margin: '0 auto', padding: '3rem 1.5rem 4rem' }}>
        <Link
          to={isAuthenticated ? '/home' : '/'}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            fontSize: '0.85rem',
            color: 'var(--text-secondary)',
            textDecoration: 'none',
            marginBottom: '1.5rem',
          }}
        >
          <FiArrowLeft size={14} />
          <span>Back to Home</span>
        </Link>

        <div
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: '0.5rem',
            padding: '2rem',
            marginBottom: '1.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '0.45rem',
                backgroundColor: 'var(--accent-primary-alpha)',
                color: 'var(--accent-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FiShield size={18} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.65rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                Privacy Policy
              </h1>
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', margin: '0.2rem 0 0' }}>
                Last updated: December 3, 2026 &middot; BoltHaven Property (app.bolthavenproperty.com)
              </p>
            </div>
          </div>

          <p style={{ fontSize: '0.925rem', lineHeight: 1.65, color: 'var(--text-secondary)', margin: '1rem 0 0' }}>
            This Privacy Policy describes how BoltHaven Property collects, uses, stores, and
            protects information when you access our web application and connect authorized
            third-party services.
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <section
                key={section.title}
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '0.5rem',
                  padding: '1.5rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.75rem' }}>
                  <span style={{ color: 'var(--accent-primary)', display: 'inline-flex' }}>
                    <Icon size={16} />
                  </span>
                  <h2 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
                    {section.title}
                  </h2>
                </div>

                {section.paragraphs.map((p, idx) => (
                  <p
                    key={idx}
                    style={{
                      fontSize: '0.9rem',
                      lineHeight: 1.65,
                      color: 'var(--text-secondary)',
                      margin: idx === 0 ? 0 : '0.75rem 0 0',
                    }}
                  >
                    {p}
                  </p>
                ))}

                {section.bullets && (
                  <ul
                    style={{
                      margin: '0.75rem 0 0',
                      paddingLeft: '1.25rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.45rem',
                      fontSize: '0.8875rem',
                      lineHeight: 1.6,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {section.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </PublicLayout>
  );
};
