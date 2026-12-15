import React, { useState } from 'react';
import { FiCheck, FiExternalLink } from 'react-icons/fi';

export interface PublishedPostUrlEntry {
  url: string;
  at: string;
  label?: string;
}

interface PublishedPostUrlCardProps {
  url: string;
  history?: PublishedPostUrlEntry[];
  title?: string;
  isDark: boolean;
}

/**
 * Displays the latest captured published post/listing URL and recent history inside a node's payload panel.
 */
export const PublishedPostUrlCard: React.FC<PublishedPostUrlCardProps> = ({
  url,
  history = [],
  title = 'Published Post URL',
  isDark,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;

  const borderCol = isDark ? 'rgba(255, 255, 255, 0.1)' : '#CBD5E1';
  const textPrimary = isDark ? '#E4E4E7' : '#0F172A';
  const textMuted = isDark ? '#A1A1AA' : '#475569';

  const handleCopy = (value: string, key: string) => {
    try {
      navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1700);
    } catch {}
  };

  return (
    <div
      style={{
        marginTop: '4px',
        padding: '10px 12px',
        borderRadius: '10px',
        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#F8FAFC',
        border: `1px solid ${borderCol}`,
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              backgroundColor: '#10B981',
            }}
          />
          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
            {title}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={() => handleCopy(cleanUrl, 'main')}
            style={{
              border: 'none',
              background: 'transparent',
              color: copiedKey === 'main' ? '#10B981' : textMuted,
              fontSize: '0.72rem',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '0 4px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {copiedKey === 'main' ? <FiCheck size={11} /> : null}
            <span>{copiedKey === 'main' ? 'Copied' : 'Copy'}</span>
          </button>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              color: isDark ? '#F4F4F5' : '#0F172A',
              fontSize: '0.72rem',
              fontWeight: 600,
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <span>Open</span>
            <FiExternalLink size={11} />
          </a>
        </div>
      </div>

      <a
        href={cleanUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={cleanUrl}
        style={{
          display: 'block',
          fontSize: '0.75rem',
          color: isDark ? '#D4D4D8' : '#1E293B',
          textDecoration: 'none',
          padding: '7px 10px',
          borderRadius: '8px',
          backgroundColor: isDark ? '#18191B' : '#FFFFFF',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {cleanUrl}
      </a>

      {history.length > 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '2px' }}>
          {history.slice(1, 5).map((entry, idx) => {
            const key = `hist-${idx}`;
            const isCopied = copiedKey === key;
            return (
              <div
                key={`${entry.url}-${idx}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  fontSize: '0.7rem',
                  color: textMuted,
                }}
              >
                <a
                  href={entry.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={entry.url}
                  style={{
                    color: textMuted,
                    textDecoration: 'none',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    flex: 1,
                  }}
                >
                  #{idx + 2} · {entry.url}
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy(entry.url, key)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: isCopied ? '#10B981' : textMuted,
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {isCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
