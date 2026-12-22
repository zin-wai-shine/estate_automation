import React, { useState } from 'react';
import {
  FiArrowDown,
  FiArrowUp,
  FiCheck,
  FiCopy,
  FiImage,
} from 'react-icons/fi';
import { SiLine } from 'react-icons/si';
import { EditableDescriptionBox, resolveEndDescriptionOverride } from './EditableDescriptionBox';

export interface LineQuickShareSourceOption {
  id: string;
  title: string;
  text?: string;
  images?: string[];
}

interface LineQuickShareProps {
  box: any;
  isDark: boolean;
  joinedSources: LineQuickShareSourceOption[];
  onUpdateBox: (patch: Record<string, any>) => void;
  onToggleEnabled?: () => void;
}

export function resolveLineQuickSharePayload(box: any, joinedSources: LineQuickShareSourceOption[]) {
  const validTextSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );
  const validImageSources = joinedSources.filter(
    (s) => s.id === 'get-images' || (Array.isArray(s.images) && s.images.length > 0)
  );

  let selectedDescSourceIds: string[];
  if (Array.isArray(box.lineShareDescSourceIds)) {
    selectedDescSourceIds = box.lineShareDescSourceIds.filter((id: string) =>
      joinedSources.some((s) => s.id === id)
    );
  } else {
    selectedDescSourceIds = validTextSources.map((s) => s.id);
  }

  let selectedImgSourceIds: string[];
  if (Array.isArray(box.lineShareImageSourceIds)) {
    selectedImgSourceIds = box.lineShareImageSourceIds.filter((id: string) =>
      joinedSources.some((s) => s.id === id)
    );
  } else {
    selectedImgSourceIds = validImageSources.map((s) => s.id);
  }

  const textParts: string[] = [];
  selectedDescSourceIds.forEach((sid) => {
    const t = joinedSources.find((s) => s.id === sid)?.text?.trim();
    if (t) textParts.push(t);
  });
  const baseDescriptionText = textParts.join('\n\n');
  const {
    effectiveDescription: combinedText,
    isEdited: isDescriptionEdited,
  } = resolveEndDescriptionOverride(box, baseDescriptionText);

  const orderedImageEntries: Array<{ url: string; sourceTitle: string }> = [];
  selectedImgSourceIds.forEach((sid) => {
    const src = joinedSources.find((s) => s.id === sid);
    if (src && Array.isArray(src.images)) {
      src.images.forEach((img) => {
        if (img && !orderedImageEntries.some((e) => e.url === img)) {
          orderedImageEntries.push({ url: img, sourceTitle: src.title });
        }
      });
    }
  });

  return {
    textSources: validTextSources,
    imageSources: validImageSources,
    selectedDescSourceIds,
    selectedImgSourceIds,
    combinedText,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    orderedImages: orderedImageEntries.map((e) => e.url),
  };
}

export const LineQuickShareSettingsPanel: React.FC<LineQuickShareProps> = ({
  box,
  isDark,
  joinedSources,
  onUpdateBox,
  onToggleEnabled,
}) => {
  const isEnabled = box.enabled !== false;
  const autoSend = Boolean(box.lineShareAutoSend);
  const {
    textSources,
    imageSources,
    selectedDescSourceIds,
    selectedImgSourceIds,
  } = resolveLineQuickSharePayload(box, joinedSources);

  const toggleDescSource = (id: string) => {
    const exists = selectedDescSourceIds.includes(id);
    const next = exists ? selectedDescSourceIds.filter((x) => x !== id) : [...selectedDescSourceIds, id];
    onUpdateBox({ lineShareDescSourceIds: next });
  };

  const moveDescSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedDescSourceIds.length) return;
    const next = [...selectedDescSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ lineShareDescSourceIds: next });
  };

  const toggleImageSource = (id: string) => {
    const exists = selectedImgSourceIds.includes(id);
    const next = exists ? selectedImgSourceIds.filter((x) => x !== id) : [...selectedImgSourceIds, id];
    onUpdateBox({ lineShareImageSourceIds: next });
  };

  const moveImageSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedImgSourceIds.length) return;
    const next = [...selectedImgSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ lineShareImageSourceIds: next });
  };

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#1E2124' : '#F8FAFC';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        overflow: 'hidden',
      }}
    >
      {/* Header matching Extension Autofill Settings */}
      <div
        style={{
          padding: '0.9rem 1.15rem',
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          backgroundColor: isDark ? '#25282B' : '#F8FAFC',
          display: 'flex',
          alignItems: 'center',
          gap: '0.65rem',
        }}
      >
        <div
          style={{
            width: '32px',
            height: '32px',
            borderRadius: '8px',
            backgroundColor: 'rgba(6, 199, 85, 0.14)',
            border: '1px solid rgba(6, 199, 85, 0.3)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <SiLine size={16} color="#06C755" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: textPrimary }}>LINE Share Settings</div>
          <div style={{ fontSize: '0.6875rem', color: textMuted }}>
            Receive text &amp; photos for clipboard / open LINE chat
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '1rem 1.15rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1rem',
        }}
      >
        {/* Node Status */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingBottom: '0.75rem',
            borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          }}
        >
          <div>
            <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>Node Status</div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>Active data receiver on canvas</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={isEnabled}
            onClick={onToggleEnabled}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isEnabled ? '#10B981' : textMuted }}>
              {isEnabled ? '• Active' : 'Paused'}
            </span>
            <div
              className="ea-apple-switch-track"
              data-checked={isEnabled ? 'true' : 'false'}
              style={{
                width: '36px',
                height: '20px',
                borderRadius: '999px',
                backgroundColor: isEnabled ? '#10B981' : '#4B5563',
                padding: '2px',
                display: 'flex',
                justifyContent: isEnabled ? 'flex-end' : 'flex-start',
              }}
            >
              <div className="ea-apple-switch-knob" style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
            </div>
          </button>
        </div>

        {/* Description Source (Multi-Select & Reorderable) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>
              Description Source
            </span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedDescSourceIds.length === 0 ? 'None' : `${selectedDescSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ lineShareDescSourceIds: [] })}
              style={{
                padding: '6px 12px',
                borderRadius: '7px',
                fontSize: '0.78125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedDescSourceIds.length === 0
                  ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                backgroundColor: selectedDescSourceIds.length === 0
                  ? (isDark ? '#2A2D32' : '#EFF6FF')
                  : (isDark ? '#1D1F22' : '#F8FAFC'),
                color: selectedDescSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : textMuted),
              }}
            >
              None
            </button>
            {textSources.map((src) => {
              const orderIdx = selectedDescSourceIds.indexOf(src.id);
              const active = orderIdx !== -1;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => toggleDescSource(src.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    fontSize: '0.78125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active
                      ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                    backgroundColor: active
                      ? (isDark ? '#2A2D32' : '#EFF6FF')
                      : (isDark ? '#1D1F22' : '#F8FAFC'),
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : textMuted),
                  }}
                >
                  {active ? `#${orderIdx + 1} ` : ''}{src.title}
                </button>
              );
            })}
          </div>
          {selectedDescSourceIds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '0.6875rem', color: textMuted }}>Drag handle or arrows to adjust order:</span>
              {selectedDescSourceIds.map((sid, idx) => {
                const src = textSources.find((s) => s.id === sid) || joinedSources.find((s) => s.id === sid);
                return (
                  <div
                    key={sid}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', String(idx))}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromIdx = Number(e.dataTransfer.getData('text/plain'));
                      if (Number.isNaN(fromIdx) || fromIdx === idx) return;
                      const next = [...selectedDescSourceIds];
                      const [moved] = next.splice(fromIdx, 1);
                      next.splice(idx, 0, moved);
                      onUpdateBox({ lineShareDescSourceIds: next });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.45rem 0.6rem',
                      borderRadius: '8px',
                      border: `1px solid ${borderCol}`,
                      backgroundColor: cardBg,
                      fontSize: '0.75rem',
                      color: textPrimary,
                      cursor: 'grab',
                    }}
                  >
                    <span style={{ color: textMuted, fontSize: '0.75rem', letterSpacing: '1px' }}>⋮⋮</span>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        padding: '0.12rem 0.4rem',
                        borderRadius: '5px',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                        color: textPrimary,
                      }}
                    >
                      #{idx + 1}
                    </span>
                    <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {src?.title || sid}
                    </span>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveDescSource(idx, -1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === 0 ? textMuted : textPrimary,
                        opacity: idx === 0 ? 0.4 : 1,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedDescSourceIds.length - 1}
                      onClick={() => moveDescSource(idx, 1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === selectedDescSourceIds.length - 1 ? textMuted : textPrimary,
                        opacity: idx === selectedDescSourceIds.length - 1 ? 0.4 : 1,
                        cursor: idx === selectedDescSourceIds.length - 1 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowDown size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Images Attached Source (Multi-Select & Reorderable) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>
              Images Attached Source
            </span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedImgSourceIds.length === 0 ? 'None' : `${selectedImgSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ lineShareImageSourceIds: [] })}
              style={{
                padding: '6px 12px',
                borderRadius: '7px',
                fontSize: '0.78125rem',
                fontWeight: 600,
                cursor: 'pointer',
                border: selectedImgSourceIds.length === 0
                  ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                backgroundColor: selectedImgSourceIds.length === 0
                  ? (isDark ? '#2A2D32' : '#EFF6FF')
                  : (isDark ? '#1D1F22' : '#F8FAFC'),
                color: selectedImgSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : textMuted),
              }}
            >
              None
            </button>
            {imageSources.map((src) => {
              const orderIdx = selectedImgSourceIds.indexOf(src.id);
              const active = orderIdx !== -1;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => toggleImageSource(src.id)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '7px',
                    fontSize: '0.78125rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active
                      ? (isDark ? '1px solid rgba(255, 255, 255, 0.18)' : '1px solid #3B82F6')
                      : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                    backgroundColor: active
                      ? (isDark ? '#2A2D32' : '#EFF6FF')
                      : (isDark ? '#1D1F22' : '#F8FAFC'),
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : textMuted),
                  }}
                >
                  {active ? `#${orderIdx + 1} ` : ''}{src.title}
                </button>
              );
            })}
          </div>
          {selectedImgSourceIds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '0.6875rem', color: textMuted }}>Drag handle or arrows to adjust order:</span>
              {selectedImgSourceIds.map((sid, idx) => {
                const src = imageSources.find((s) => s.id === sid) || joinedSources.find((s) => s.id === sid);
                return (
                  <div
                    key={sid}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', String(idx))}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromIdx = Number(e.dataTransfer.getData('text/plain'));
                      if (Number.isNaN(fromIdx) || fromIdx === idx) return;
                      const next = [...selectedImgSourceIds];
                      const [moved] = next.splice(fromIdx, 1);
                      next.splice(idx, 0, moved);
                      onUpdateBox({ lineShareImageSourceIds: next });
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.45rem 0.6rem',
                      borderRadius: '8px',
                      border: `1px solid ${borderCol}`,
                      backgroundColor: cardBg,
                      fontSize: '0.75rem',
                      color: textPrimary,
                      cursor: 'grab',
                    }}
                  >
                    <span style={{ color: textMuted, fontSize: '0.75rem', letterSpacing: '1px' }}>⋮⋮</span>
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        fontWeight: 700,
                        padding: '0.12rem 0.4rem',
                        borderRadius: '5px',
                        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                        color: textPrimary,
                      }}
                    >
                      #{idx + 1}
                    </span>
                    <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {src?.title || sid}
                    </span>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveImageSource(idx, -1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === 0 ? textMuted : textPrimary,
                        opacity: idx === 0 ? 0.4 : 1,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === selectedImgSourceIds.length - 1}
                      onClick={() => moveImageSource(idx, 1)}
                      style={{
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        border: `1px solid ${borderCol}`,
                        background: 'transparent',
                        color: idx === selectedImgSourceIds.length - 1 ? textMuted : textPrimary,
                        opacity: idx === selectedImgSourceIds.length - 1 ? 0.4 : 1,
                        cursor: idx === selectedImgSourceIds.length - 1 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <FiArrowDown size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Review vs Auto-Send Switch */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            padding: '0.65rem 0.75rem',
            borderRadius: '8px',
            border: `1px solid ${borderCol}`,
            backgroundColor: cardBg,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>
              <span className="ea-desktop-only">Auto-Send in Open LINE Chat</span>
              <span className="ea-mobile-only">Auto-Send</span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: textMuted }}>
              Press Enter automatically after pasting photos &amp; caption
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSend}
            onClick={() => onUpdateBox({ lineShareAutoSend: !autoSend })}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: '0.72rem', fontWeight: 600, color: autoSend ? '#06C755' : textMuted }}>
              {autoSend ? 'Auto' : 'Review'}
            </span>
            <div
              className="ea-apple-switch-track"
              data-checked={autoSend ? 'true' : 'false'}
              style={{
                width: '36px',
                height: '20px',
                borderRadius: '999px',
                backgroundColor: autoSend ? '#06C755' : (isDark ? '#374151' : '#CBD5E1'),
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: autoSend ? 'flex-end' : 'flex-start',
                transition: 'background-color 0.18s ease',
              }}
            >
              <div className="ea-apple-switch-knob" style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};

export const LineQuickSharePayloadPanel: React.FC<LineQuickShareProps> = ({
  box,
  isDark,
  joinedSources,
  onUpdateBox,
}) => {
  const [copiedText, setCopiedText] = useState(false);
  const [copyingImgs, setCopyingImgs] = useState(false);
  const [copiedImgsCount, setCopiedImgsCount] = useState<number | null>(null);
  const [sendingLine, setSendingLine] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const autoSend = Boolean(box.lineShareAutoSend);
  const {
    combinedText,
    baseDescriptionText,
    isDescriptionEdited,
    orderedImageEntries,
    orderedImages,
  } = resolveLineQuickSharePayload(box, joinedSources);

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#25282B' : '#F1F5F9';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

  const handleCopyText = async () => {
    if (!combinedText) return;
    setStatusMsg(null);
    try {
      await navigator.clipboard.writeText(combinedText);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
    } catch {
      setStatusMsg({ type: 'err', text: 'Clipboard write blocked' });
    }
  };

  const handleCopyPhotos = async () => {
    if (orderedImages.length === 0 || copyingImgs) return;
    setCopyingImgs(true);
    setStatusMsg(null);
    try {
      const resp = await fetch('http://127.0.0.1:9224/clipboard/copy-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageUrls: orderedImages }),
      });
      const data = await resp.json();
      if (data?.ok) {
        const cnt = data.count || orderedImages.length;
        setCopiedImgsCount(cnt);
        setTimeout(() => setCopiedImgsCount(null), 2200);
        setStatusMsg({ type: 'ok', text: `${cnt} photos copied to Mac clipboard — press Cmd+V in LINE!` });
      } else {
        setStatusMsg({ type: 'err', text: data?.error || 'Could not copy photos' });
      }
    } catch (e: any) {
      setStatusMsg({ type: 'err', text: e?.message || 'Companion (:9224) offline' });
    } finally {
      setCopyingImgs(false);
    }
  };

  const handleSendOpenLineChat = async () => {
    if (sendingLine || (!combinedText && orderedImages.length === 0)) return;
    setSendingLine(true);
    setStatusMsg(null);
    try {
      const resp = await fetch('http://127.0.0.1:9224/line/send-active-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: combinedText,
          imageUrls: orderedImages,
          autoSend,
        }),
      });
      const data = await resp.json();
      if (data?.ok) {
        setStatusMsg({
          type: 'ok',
          text: autoSend
            ? `Sent ${data.photos || 0} photos & content to open LINE chat ✓`
            : 'Pasted into open LINE chat — press Enter to send!',
        });
      } else {
        setStatusMsg({ type: 'err', text: data?.error || 'Could not paste to LINE' });
      }
    } catch (e: any) {
      setStatusMsg({ type: 'err', text: e?.message || 'Companion (:9224) offline' });
    } finally {
      setSendingLine(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Joined Inputs Chips */}
      <div style={{ paddingBottom: '0.75rem', borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #F1F5F9' }}>
        <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textMuted, marginBottom: '0.5rem' }}>
          Joined Inputs ({joinedSources.length})
        </div>
        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.78125rem', color: textMuted, fontStyle: 'italic' }}>
            Drag from a node&apos;s data output dot into this box to attach text &amp; photos.
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {joinedSources.map((s) => (
              <span
                key={s.id}
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  padding: '0.3rem 0.65rem',
                  borderRadius: '7px',
                  backgroundColor: cardBg,
                  color: textPrimary,
                  border: `1px solid ${borderCol}`,
                }}
              >
                {s.title}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Payload Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>LINE Payload</span>
        <span
          style={{
            fontSize: '0.6875rem',
            fontWeight: 600,
            padding: '0.18rem 0.5rem',
            borderRadius: '6px',
            backgroundColor: cardBg,
            color: textMuted,
            border: `1px solid ${borderCol}`,
          }}
        >
          {orderedImages.length} photos · {combinedText.length} chars
        </span>
      </div>

      {/* Description Box + Edit Mode */}
      <EditableDescriptionBox
        boxId={box.id}
        baseDescription={baseDescriptionText}
        effectiveDescription={combinedText}
        isEdited={isDescriptionEdited}
        isDark={isDark}
        label="Description"
        minHeight={130}
        maxHeight={190}
        onUpdateBox={onUpdateBox}
      />

      {/* Images Grid */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: textMuted }}>
          Images ({orderedImageEntries.length})
        </div>
        {orderedImageEntries.length > 0 ? (
          <div
            style={{
              padding: '0.5rem',
              borderRadius: '8px',
              border: `1px solid ${borderCol}`,
              backgroundColor: isDark ? '#181B20' : '#F8FAFC',
              maxHeight: '320px',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '0.45rem' }}>
              {orderedImageEntries.map((entry, idx) => (
                <div
                  key={`${entry.url}-${idx}`}
                  style={{
                    position: 'relative',
                    aspectRatio: '1 / 1',
                    borderRadius: '7px',
                    overflow: 'hidden',
                    border: `1px solid ${borderCol}`,
                    backgroundColor: '#0B0F17',
                  }}
                >
                  <img src={entry.url} alt={`#${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  <span
                    style={{
                      position: 'absolute',
                      left: '4px',
                      bottom: '4px',
                      fontSize: '0.625rem',
                      fontWeight: 700,
                      padding: '1px 5px',
                      borderRadius: '4px',
                      backgroundColor: 'rgba(0,0,0,0.72)',
                      color: '#FFFFFF',
                    }}
                  >
                    #{idx + 1}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: '0.75rem', color: textMuted, fontStyle: 'italic' }}>No images attached yet.</div>
        )}
      </div>

      {/* 1-Click Clipboard Buttons (Option 2) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
        <button
          type="button"
          disabled={!combinedText}
          onClick={handleCopyText}
          style={{
            height: '34px',
            borderRadius: '7px',
            border: `1px solid ${borderCol}`,
            backgroundColor: isDark ? '#25282B' : '#FFFFFF',
            color: copiedText ? '#10B981' : textPrimary,
            fontSize: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            cursor: combinedText ? 'pointer' : 'not-allowed',
            opacity: combinedText ? 1 : 0.45,
          }}
        >
          {copiedText ? <FiCheck size={13} style={{ color: '#10B981' }} /> : <FiCopy size={13} />}
          <span>{copiedText ? 'Text Copied ✓' : 'Copy Content'}</span>
        </button>

        <button
          type="button"
          disabled={orderedImages.length === 0 || copyingImgs}
          onClick={handleCopyPhotos}
          style={{
            height: '34px',
            borderRadius: '7px',
            border: `1px solid ${borderCol}`,
            backgroundColor: isDark ? '#25282B' : '#FFFFFF',
            color: copiedImgsCount !== null ? '#10B981' : textPrimary,
            fontSize: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
            cursor: orderedImages.length > 0 && !copyingImgs ? 'pointer' : 'not-allowed',
            opacity: orderedImages.length > 0 ? 1 : 0.45,
          }}
        >
          {copiedImgsCount !== null ? <FiCheck size={13} style={{ color: '#10B981' }} /> : <FiImage size={13} />}
          <span>
            {copyingImgs
              ? 'Copying...'
              : copiedImgsCount !== null
                ? `${copiedImgsCount} Copied ✓`
                : `Copy Photos (${orderedImages.length})`}
          </span>
        </button>
      </div>

      {/* 1-Click Send/Paste to Currently Open LINE Desktop Chat */}
      <button
        type="button"
        onClick={handleSendOpenLineChat}
        disabled={sendingLine || (!combinedText && orderedImages.length === 0)}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '0.45rem',
          padding: '0.6rem 0.85rem',
          borderRadius: '8px',
          border: 'none',
          backgroundColor: '#06C755',
          color: '#FFFFFF',
          fontSize: '0.78rem',
          fontWeight: 700,
          cursor: sendingLine || (!combinedText && orderedImages.length === 0) ? 'not-allowed' : 'pointer',
          opacity: !combinedText && orderedImages.length === 0 ? 0.5 : sendingLine ? 0.75 : 1,
        }}
      >
        <SiLine size={15} />
        <span>
          {sendingLine
            ? 'Pasting to Open LINE Chat...'
            : autoSend
              ? 'Send Photos + Content to Open LINE Chat'
              : 'Paste Photos + Content to Open LINE Chat'}
        </span>
      </button>

      {statusMsg && (
        <div
          style={{
            fontSize: '0.6875rem',
            fontWeight: 500,
            padding: '0.4rem 0.55rem',
            borderRadius: '6px',
            backgroundColor: statusMsg.type === 'ok' ? 'rgba(6, 199, 85, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            color: statusMsg.type === 'ok' ? '#10B981' : '#F87171',
          }}
        >
          {statusMsg.text}
        </div>
      )}
    </div>
  );
};
