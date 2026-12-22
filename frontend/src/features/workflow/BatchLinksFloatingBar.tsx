import React, { useEffect, useRef, useState } from 'react';
import {
  FiCheck,
  FiAlertCircle,
  FiLoader,
  FiRefreshCw,
  FiChevronDown,
  FiChevronUp,
  FiCopy,
  FiX,
  FiSlash,
} from 'react-icons/fi';
import { formatBatchItemShortTitle, type BatchLinkItem } from './batchTypes';

interface BatchLinksFloatingBarProps {
  items: BatchLinkItem[];
  activeItemId: string | null;
  isRunningBatch: boolean;
  isDark: boolean;
  onSelectItem: (itemId: string) => void;
  onRerunItem: (itemId: string, mode?: 'full' | 'ai') => void;
  onRetryFailed: () => void;
  onClearBatch: () => void;
}

export const BatchLinksFloatingBar: React.FC<BatchLinksFloatingBarProps> = ({
  items,
  activeItemId,
  isRunningBatch,
  isDark,
  onSelectItem,
  onRerunItem,
  onRetryFailed,
  onClearBatch,
}) => {
  const [isQueueExpanded, setIsQueueExpanded] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleCopyUrl = (itemId: string, url: string) => {
    try {
      navigator.clipboard.writeText(url);
      setCopiedId(itemId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === itemId ? null : prev));
      }, 1500);
    } catch {}
  };

  useEffect(() => {
    if (!isQueueExpanded) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsQueueExpanded(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isQueueExpanded]);

  if (!items || items.length === 0) return null;

  const doneCount = items.filter((it) => it.status === 'completed').length;
  const skippedCount = items.filter((it) => it.status === 'skipped').length;
  const failedCount = items.filter((it) => it.status === 'failed').length;
  const runningCount = items.filter((it) => it.status === 'running').length;
  const extDoneCount = items.filter((it) => it.extensionStatus === 'done').length;
  const activeItem = items.find((it) => it.id === activeItemId) || items[0];

  const shellBg = isDark ? 'rgba(30, 32, 36, 0.94)' : 'rgba(255, 255, 255, 0.96)';
  const shellBorder = isDark ? '1px solid rgba(255, 255, 255, 0.09)' : '1px solid rgba(15, 23, 42, 0.1)';
  const dividerColor = isDark ? 'rgba(255, 255, 255, 0.07)' : 'rgba(15, 23, 42, 0.08)';
  const textPrimary = isDark ? '#ECEEF0' : '#0F172A';
  const textSecondary = isDark ? '#B4B8BE' : '#475569';
  const textMuted = isDark ? '#7D828A' : '#64748B';

  const renderStatusIcon = (item: BatchLinkItem) => {
    if (item.status === 'running') {
      return <FiLoader size={12} style={{ color: '#60A5FA', animation: 'spin 1s linear infinite', flexShrink: 0 }} />;
    }
    if (item.status === 'completed') {
      return <FiCheck size={12} style={{ color: '#3FB950', flexShrink: 0 }} />;
    }
    if (item.status === 'failed') {
      return <FiAlertCircle size={12} style={{ color: '#F85149', flexShrink: 0 }} />;
    }
    if (item.status === 'skipped') {
      return <FiSlash size={12} style={{ color: '#94A3B8', flexShrink: 0 }} />;
    }
    return (
      <span
        style={{
          width: '6px',
          height: '6px',
          borderRadius: '50%',
          backgroundColor: textMuted,
          flexShrink: 0,
        }}
      />
    );
  };

  return (
    <div
      className="batch-links-floating-bar"
      style={{
        position: 'absolute',
        top: '16px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 88,
        display: 'flex',
        justifyContent: 'center',
        maxWidth: 'calc(100vw - 40px)',
        pointerEvents: 'none',
      }}
    >
      <div
        ref={containerRef}
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
          maxWidth: '100%',
          pointerEvents: 'auto',
        }}
      >
        {/* Single Centered Dropdown Trigger Button */}
        <button
          type="button"
          onClick={() => setIsQueueExpanded((prev) => !prev)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            height: '36px',
            padding: '0 12px 0 11px',
            borderRadius: '10px',
            border: isQueueExpanded
              ? isDark
                ? '1px solid rgba(255, 255, 255, 0.16)'
                : '1px solid rgba(15, 23, 42, 0.18)'
              : shellBorder,
            outline: 'none',
            backgroundColor: shellBg,
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
            boxShadow: isDark ? '0 8px 24px rgba(0, 0, 0, 0.36)' : '0 6px 18px rgba(15, 23, 42, 0.08)',
            color: textPrimary,
            fontSize: '0.78rem',
            fontWeight: 600,
            cursor: 'pointer',
            maxWidth: '420px',
            transition: 'border-color 0.15s ease, background-color 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.22)';
          }}
          onMouseLeave={(e) => {
            if (!isQueueExpanded) {
              e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(15, 23, 42, 0.1)';
            }
          }}
        >
          {runningCount > 0 ? (
            <FiLoader size={13} style={{ color: '#60A5FA', animation: 'spin 1s linear infinite', flexShrink: 0 }} />
          ) : (
            renderStatusIcon(activeItem)
          )}

          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {formatBatchItemShortTitle(activeItem)}
          </span>

          <span
            style={{
              fontSize: '0.7rem',
              fontWeight: 600,
              color: textMuted,
              fontVariantNumeric: 'tabular-nums',
              flexShrink: 0,
            }}
          >
            {doneCount}/{items.length}
            {extDoneCount > 0 ? ` · ${extDoneCount}✓` : ''}
          </span>

          {isQueueExpanded ? (
            <FiChevronUp size={14} style={{ color: textSecondary, flexShrink: 0 }} />
          ) : (
            <FiChevronDown size={14} style={{ color: textSecondary, flexShrink: 0 }} />
          )}
        </button>

        {/* Clean Linear Queue Popover */}
        {isQueueExpanded && (
          <div
            style={{
              width: '640px',
              maxWidth: 'calc(100vw - 48px)',
              borderRadius: '10px',
              backgroundColor: isDark ? 'rgba(29, 31, 34, 0.97)' : '#FFFFFF',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border: shellBorder,
              boxShadow: isDark ? '0 14px 36px rgba(0, 0, 0, 0.48)' : '0 12px 30px rgba(15, 23, 42, 0.12)',
              overflow: 'hidden',
            }}
          >
            {/* Header Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                padding: '9px 12px',
                borderBottom: `1px solid ${dividerColor}`,
                fontSize: '0.72rem',
              }}
            >
              <span style={{ color: textMuted, fontWeight: 500 }}>
                {doneCount}/{items.length} Completed
                {skippedCount > 0 ? ` · ${skippedCount} Ignored` : ''}
                {extDoneCount > 0 ? ` · ${extDoneCount} Published` : ''}
              </span>

              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {failedCount > 0 && !isRunningBatch && (
                  <button
                    type="button"
                    onClick={onRetryFailed}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      height: '24px',
                      padding: '0 8px',
                      borderRadius: '6px',
                      border: 'none',
                      outline: 'none',
                      backgroundColor: 'rgba(248, 81, 73, 0.14)',
                      color: '#F85149',
                      fontSize: '0.68rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <FiRefreshCw size={10} />
                    <span>Retry ({failedCount})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsQueueExpanded(false)}
                  title="Close list"
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    color: textMuted,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9';
                    e.currentTarget.style.color = textPrimary;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = textMuted;
                  }}
                >
                  <FiX size={13} />
                </button>
              </div>
            </div>

            {/* Scrollable Links List (unpublished first, Published ✓ moved to bottom) */}
            <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
              {[...items]
                .sort((a, b) => {
                  const aDone = a.extensionStatus === 'done' ? 1 : 0;
                  const bDone = b.extensionStatus === 'done' ? 1 : 0;
                  if (aDone !== bDone) return aDone - bDone;
                  return a.index - b.index;
                })
                .map((item, idx, sortedArr) => {
                const isSelected = activeItem?.id === item.id;
                const isPublished = item.extensionStatus === 'done';
                const isHovered = !isPublished && hoveredId === item.id;
                const imgCount = item.extractedImages?.length || 0;
                const isCopied = copiedId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (isPublished) return;
                      onSelectItem(item.id);
                      setIsQueueExpanded(false);
                    }}
                    title={isPublished ? 'Already published — cannot select again' : undefined}
                    onMouseEnter={() => {
                      if (!isPublished) setHoveredId(item.id);
                    }}
                    onMouseLeave={() => setHoveredId(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      padding: '9px 12px',
                      cursor: isPublished ? 'not-allowed' : 'pointer',
                      opacity: isPublished ? 0.58 : 1,
                      borderBottom: idx < sortedArr.length - 1 ? `1px solid ${dividerColor}` : 'none',
                      borderLeft: isSelected && !isPublished ? '2px solid #326EE6' : '2px solid transparent',
                      backgroundColor: isSelected && !isPublished
                        ? isDark
                          ? 'rgba(50, 110, 230, 0.08)'
                          : 'rgba(50, 110, 230, 0.05)'
                        : isHovered
                        ? isDark
                          ? 'rgba(255, 255, 255, 0.03)'
                          : '#F8FAFC'
                        : 'transparent',
                      transition: 'background-color 0.12s ease',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {renderStatusIcon(item)}
                        <span style={{ fontSize: '0.76rem', fontWeight: 600, color: textPrimary }}>
                          {formatBatchItemShortTitle(item)}
                        </span>
                        {imgCount > 0 && (
                          <span style={{ fontSize: '0.68rem', color: textMuted }}>
                            · {imgCount} photos
                          </span>
                        )}
                        {item.extensionStatus === 'done' ? (
                          <span
                            style={{
                              fontSize: '0.66rem',
                              fontWeight: 700,
                              color: '#3FB950',
                              backgroundColor: 'rgba(63, 185, 80, 0.14)',
                              padding: '1px 6px',
                              borderRadius: '999px',
                            }}
                          >
                            Published ✓
                          </span>
                        ) : item.status === 'skipped' ? (
                          <span
                            style={{
                              fontSize: '0.66rem',
                              fontWeight: 600,
                              color: '#94A3B8',
                              backgroundColor: 'rgba(148, 163, 184, 0.14)',
                              padding: '1px 6px',
                              borderRadius: '999px',
                            }}
                          >
                            Ignored · Expired
                          </span>
                        ) : item.extensionStatus === 'queued' ? (
                          <span style={{ fontSize: '0.67rem', fontWeight: 500, color: textSecondary }}>
                            · Extension Ready
                          </span>
                        ) : null}
                      </div>
                      <div
                        style={{
                          fontSize: '0.68rem',
                          color: item.status === 'skipped' ? textMuted : item.error ? '#F85149' : textMuted,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          marginTop: '2px',
                          paddingLeft: '18px',
                        }}
                      >
                        {item.error || item.phaseLabel || item.url}
                      </div>
                    </div>

                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(item.id, item.url)}
                        title={item.url}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          height: '25px',
                          padding: '0 8px',
                          borderRadius: '6px',
                          border: `1px solid ${dividerColor}`,
                          outline: 'none',
                          backgroundColor: 'transparent',
                          color: isCopied ? '#3FB950' : textSecondary,
                          fontSize: '0.68rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                        onMouseEnter={(e) => {
                          if (!isCopied) {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9';
                            e.currentTarget.style.color = textPrimary;
                          }
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = 'transparent';
                          e.currentTarget.style.color = isCopied ? '#3FB950' : textSecondary;
                        }}
                      >
                        {isCopied ? <FiCheck size={11} /> : <FiCopy size={11} />}
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isPublished || isRunningBatch || item.status === 'running'}
                        onClick={() => {
                          if (isPublished) return;
                          onRerunItem(item.id, 'full');
                        }}
                        title={isPublished ? 'Already published' : 'Full re-extract & run workflow'}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          height: '25px',
                          padding: '0 9px',
                          borderRadius: '6px',
                          border: 'none',
                          outline: 'none',
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.07)' : '#F1F5F9',
                          color: textPrimary,
                          fontSize: '0.68rem',
                          fontWeight: 600,
                          cursor: isPublished || isRunningBatch || item.status === 'running' ? 'not-allowed' : 'pointer',
                          opacity: isPublished || isRunningBatch || item.status === 'running' ? 0.38 : 1,
                        }}
                        onMouseEnter={(e) => {
                          if (!(isRunningBatch || item.status === 'running')) {
                            e.currentTarget.style.backgroundColor = '#326EE6';
                            e.currentTarget.style.color = '#FFFFFF';
                          }
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.07)' : '#F1F5F9';
                          e.currentTarget.style.color = textPrimary;
                        }}
                      >
                        <FiRefreshCw size={11} />
                        <span>Rerun</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
