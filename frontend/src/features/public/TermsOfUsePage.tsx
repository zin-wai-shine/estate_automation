import React from 'react';
import { Link } from 'react-router-dom';
import {
  FiAlertCircle,
  FiArrowLeft,
  FiBriefcase,
  FiCheckSquare,
  FiFileText,
  FiLink,
  FiRefreshCw,
  FiUser,
} from 'react-icons/fi';
import { useAuth } from '../../context/AuthContext';
import { PublicLayout } from './PublicLayout';

interface TermsSection {
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

const SECTIONS: TermsSection[] = [
  {
    icon: FiCheckSquare,
    title: '1. Acceptance of Terms',
    paragraphs: [
      'By accessing or using BoltHaven Property at https://app.bolthavenproperty.com, you agree to be bound by these Terms of Use and our Privacy Policy. If you are using the platform on behalf of an organization, you represent that you have authority to bind that organization to these terms.',
    ],
  },
  {
    icon: FiBriefcase,
    title: '2. Platform Services',
    paragraphs: [
      'BoltHaven Property provides tools for real estate listing organization, media formatting, and authorized publishing to connected social and productivity platforms. We may update, improve, or modify platform features from time to time to maintain reliability and compliance.',
    ],
  },
  {
    icon: FiUser,
    title: '3. Accounts & User Responsibilities',
    paragraphs: [
      'You are responsible for maintaining the confidentiality of your login credentials and for all activity conducted under your workspace account.',
    ],
    bullets: [
      'You must ensure that all property descriptions, prices, and photographs you upload or publish are accurate and that you hold the necessary rights or permissions to use them.',
      'You agree not to use the platform for unlawful, misleading, or unauthorized automated activities, or to attempt to bypass platform security controls.',
    ],
  },
  {
    icon: FiLink,
    title: '4. Connected Third-Party Services',
    paragraphs: [
      'When you connect third-party accounts (including TikTok, Meta, or Google services) to BoltHaven Property, your use of those integrations is also governed by the respective third-party provider’s terms of service and developer policies. You may revoke integration permissions at any time.',
    ],
  },
  {
    icon: FiFileText,
    title: '5. Intellectual Property',
    paragraphs: [
      'You retain full ownership of the property listings, images, and content you submit to BoltHaven Property. The BoltHaven Property software, interface, and underlying platform code remain the property of BoltHaven Property and its licensors.',
    ],
  },
  {
    icon: FiAlertCircle,
    title: '6. Disclaimers & Limitation of Liability',
    paragraphs: [
      'BoltHaven Property is provided on an "as is" and "as available" basis. To the maximum extent permitted by applicable law, BoltHaven Property disclaims warranties of any kind and is not liable for indirect, incidental, or consequential damages resulting from service interruptions, third-party API changes, or user-submitted content.',
    ],
  },
  {
    icon: FiRefreshCw,
    title: '7. Updates & Contact',
    paragraphs: [
      'We may revise these Terms of Use periodically by updating the effective date on this page. Continued use of the platform after updates constitutes acceptance of the revised terms. For questions, contact support@bolthavenproperty.com.',
    ],
  },
];

export const TermsOfUsePage: React.FC = () => {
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
              <FiFileText size={18} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.65rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                Terms of Use
              </h1>
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', margin: '0.2rem 0 0' }}>
                Last updated: December 3, 2026 &middot; BoltHaven Property (app.bolthavenproperty.com)
              </p>
            </div>
          </div>

          <p style={{ fontSize: '0.925rem', lineHeight: 1.65, color: 'var(--text-secondary)', margin: '1rem 0 0' }}>
            Please read these Terms of Use carefully before using the BoltHaven Property web
            application and connected publishing integrations.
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
