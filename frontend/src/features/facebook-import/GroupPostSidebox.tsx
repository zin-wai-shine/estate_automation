import React, { useEffect, useState } from 'react';
import {
  FiPlus,
  FiTrash2,
  FiArrowUp,
  FiArrowDown,
  FiPlay,
  FiRefreshCw,
  FiLogOut,
  FiExternalLink,
  FiCheckCircle,
  FiAlertCircle,
  FiSend,
  FiMonitor,
  FiCopy,
  FiCheck,
  FiSquare,
} from 'react-icons/fi';
import { FaFacebook } from 'react-icons/fa';
import { CustomDropdown } from '../../components/ui/CustomDropdown';

export interface GroupPostSourceOption {
  id: string;
  title: string;
  text?: string;
  images?: string[];
}

interface GroupPostSharedProps {
  box: any;
  isDark: boolean;
  joinedSources: GroupPostSourceOption[];
  onUpdateBox: (patch: Record<string, any>) => void;
  onToggleEnabled?: () => void;
  onOpenGroupInCanvas?: (url: string, title: string) => void;
  onRunGroupPost?: () => void;
}

export function computeGroupPostRunKey(description: string, imageUrls: string[]): string {
  const base = `${String(description || '').trim().slice(0, 240)}|${Array.isArray(imageUrls) ? imageUrls.length : 0}|${String(imageUrls?.[0] || '').slice(0, 120)}`;
  let h = 2166136261;
  for (let i = 0; i < base.length; i++) {
    h ^= base.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `run_${(h >>> 0).toString(36)}`;
}

export function getMemorizedPostedGroups(box: any, runKey: string): string[] {
  const boxId = String(box?.id || 'default');
  const set = new Set<string>();
  if (box?.groupPostedRunKey === runKey && Array.isArray(box?.groupPostedUrls)) {
    for (const u of box.groupPostedUrls) if (u) set.add(String(u));
  }
  try {
    const raw = localStorage.getItem(`bave_gp_posted_${boxId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.runKey === runKey && Array.isArray(parsed?.urls)) {
        for (const u of parsed.urls) if (u) set.add(String(u));
      }
    }
  } catch (_) {}
  return Array.from(set);
}

export function saveMemorizedPostedGroups(
  boxId: string,
  runKey: string,
  urls: string[],
  onUpdateBox?: (patch: Record<string, any>) => void
) {
  const unique = Array.from(new Set(urls.filter(Boolean)));
  try {
    localStorage.setItem(`bave_gp_posted_${boxId}`, JSON.stringify({ runKey, urls: unique, updatedAt: Date.now() }));
  } catch (_) {}
  onUpdateBox?.({ groupPostedRunKey: runKey, groupPostedUrls: unique });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bave_group_posted_updated', { detail: { boxId, runKey, urls: unique } }));
  }
}

export function resolveGroupPostPayload(box: any, joinedSources: GroupPostSourceOption[]) {
  const validTextSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );

  // Default order: non-hashtag content sources first, hashtag sources (like "Get Hash #") after
  const defaultDescIds = [...validTextSources]
    .sort((a, b) => {
      const aHash = /(hash|#)/i.test(String(a.title || '')) ? 1 : 0;
      const bHash = /(hash|#)/i.test(String(b.title || '')) ? 1 : 0;
      return aHash - bHash;
    })
    .map((s) => s.id);

  let selectedDescSourceIds: string[];
  if (Array.isArray(box.groupDescSourceIds)) {
    selectedDescSourceIds = box.groupDescSourceIds.filter((id: string) =>
      joinedSources.some((s) => s.id === id)
    );
  } else if (box.groupDescSourceId === '__none__') {
    selectedDescSourceIds = [];
  } else if (box.groupDescSourceId) {
    selectedDescSourceIds = [box.groupDescSourceId];
  } else {
    selectedDescSourceIds = defaultDescIds;
  }

  const selectedImgSourceIds: string[] = Array.isArray(box.groupImageSourceIds)
    ? box.groupImageSourceIds
    : joinedSources.filter((s) => Array.isArray(s.images) && s.images.length > 0).map((s) => s.id);

  const selectedDescParts: string[] = [];
  selectedDescSourceIds.forEach((sid) => {
    const t = joinedSources.find((s) => s.id === sid)?.text?.trim();
    if (t) selectedDescParts.push(t);
  });
  const selectedDescText = selectedDescParts.join('\n\n');
  const combinedDescription = selectedDescText;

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
    selectedDescSourceIds,
    selectedImgSourceIds,
    selectedDescText,
    combinedDescription,
    orderedImageEntries,
    orderedImages: orderedImageEntries.map((e) => e.url),
  };
}

export const GroupPostSettingsPanel: React.FC<GroupPostSharedProps> = ({
  box,
  isDark,
  joinedSources,
  onUpdateBox,
  onToggleEnabled,
  onOpenGroupInCanvas,
}) => {
  const [groupUrlInput, setGroupUrlInput] = useState('');
  const [fbStatus, setFbStatus] = useState<{ connected: boolean; cUser: string }>({
    connected: Boolean(box.groupFbConnected),
    cUser: String(box.groupFbUserId || ''),
  });
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [loginMsg, setLoginMsg] = useState('');
  const [copiedUrls, setCopiedUrls] = useState(false);
  const [postedSyncTick, setPostedSyncTick] = useState(0);

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const processMode: 'direct_isolated' | 'extension' = box.groupProcessMode || 'direct_isolated';
  const groupUrls: string[] = Array.isArray(box.groupUrls) ? box.groupUrls : [];
  const autoPublish: boolean = Boolean(box.groupAutoPublish);
  const isEnabled = box.enabled !== false;

  const textSources = joinedSources.filter(
    (s) => s.id !== 'get-images' && (!Array.isArray(s.images) || s.images.length === 0 || Boolean((s.text || '').trim()))
  );
  const imageSources = joinedSources.filter(
    (s) => s.id === 'get-images' || (Array.isArray(s.images) && s.images.length > 0)
  );
  const { selectedDescSourceIds, selectedImgSourceIds, combinedDescription, orderedImages } = resolveGroupPostPayload(box, joinedSources);
  const currentRunKey = computeGroupPostRunKey(combinedDescription, orderedImages);
  const postedUrls = React.useMemo(
    () => getMemorizedPostedGroups(box, currentRunKey),
    [box, currentRunKey, postedSyncTick]
  );

  useEffect(() => {
    const onUpdated = (e: any) => {
      if (!e?.detail?.boxId || e.detail.boxId === box.id) {
        setPostedSyncTick((t) => t + 1);
      }
    };
    window.addEventListener('bave_group_posted_updated', onUpdated);
    return () => window.removeEventListener('bave_group_posted_updated', onUpdated);
  }, [box.id]);

  const toggleGroupPosted = (groupUrl: string) => {
    const next = postedUrls.includes(groupUrl)
      ? postedUrls.filter((u) => u !== groupUrl)
      : [...postedUrls, groupUrl];
    saveMemorizedPostedGroups(box.id, currentRunKey, next, onUpdateBox);
  };

  const refreshLoginStatus = async () => {
    try {
      const res = bridge?.groupPostGetStatus
        ? await bridge.groupPostGetStatus(box.id)
        : await fetch(`http://127.0.0.1:9224/group-post/status?boxId=${encodeURIComponent(box.id)}`).then((r) => r.json());
      const next = { connected: Boolean(res?.connected), cUser: String(res?.cUser || '') };
      setFbStatus(next);
      onUpdateBox({ groupFbConnected: next.connected, groupFbUserId: next.cUser });
    } catch (_) {}
  };

  useEffect(() => {
    refreshLoginStatus();
  }, [box.id]);

  const handleOpenIsolatedLogin = async () => {
    setIsLoggingIn(true);
    setLoginMsg('Opening isolated Facebook login window...');
    try {
      const res = bridge?.groupPostOpenLogin
        ? await bridge.groupPostOpenLogin(box.id)
        : await fetch('http://127.0.0.1:9224/group-post/open-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ boxId: box.id }),
          }).then((r) => r.json());
      if (res?.connected) {
        setFbStatus({ connected: true, cUser: String(res.cUser || '') });
        onUpdateBox({ groupFbConnected: true, groupFbUserId: String(res.cUser || '') });
        setLoginMsg(`Connected (${res.cUser})`);
      } else {
        setLoginMsg(res?.error || 'Login window closed.');
      }
    } catch (e: any) {
      setLoginMsg(e?.message || 'Login failed');
    }
    setIsLoggingIn(false);
  };

  const handleLogoutIsolated = async () => {
    try {
      if (bridge?.groupPostLogout) {
        await bridge.groupPostLogout(box.id);
      } else {
        await fetch('http://127.0.0.1:9224/group-post/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ boxId: box.id }),
        });
      }
    } catch (_) {}
    setFbStatus({ connected: false, cUser: '' });
    onUpdateBox({ groupFbConnected: false, groupFbUserId: '' });
    setLoginMsg('Disconnected.');
  };

  const handleCopyAllGroupUrls = async () => {
    if (groupUrls.length === 0) return;
    const text = groupUrls.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    setCopiedUrls(true);
    setTimeout(() => setCopiedUrls(false), 1600);
  };

  const handleAddGroupUrl = () => {
    const raw = groupUrlInput.trim();
    if (!raw) return;
    const parts = raw
      .split(/[\r\n,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...groupUrls];
    let changed = false;
    for (const part of parts) {
      const normalized = /^https?:\/\//i.test(part) ? part : `https://${part}`;
      if (!next.includes(normalized)) {
        next.push(normalized);
        changed = true;
      }
    }
    if (changed) {
      onUpdateBox({ groupUrls: next });
    }
    setGroupUrlInput('');
  };

  const moveDescSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedDescSourceIds.length) return;
    const next = [...selectedDescSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ groupDescSourceIds: next });
  };

  const toggleDescSource = (id: string) => {
    const exists = selectedDescSourceIds.includes(id);
    const next = exists ? selectedDescSourceIds.filter((x) => x !== id) : [...selectedDescSourceIds, id];
    onUpdateBox({ groupDescSourceIds: next });
  };

  const moveImageSource = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= selectedImgSourceIds.length) return;
    const next = [...selectedImgSourceIds];
    [next[idx], next[target]] = [next[target], next[idx]];
    onUpdateBox({ groupImageSourceIds: next });
  };

  const toggleImageSource = (id: string) => {
    const exists = selectedImgSourceIds.includes(id);
    const next = exists ? selectedImgSourceIds.filter((x) => x !== id) : [...selectedImgSourceIds, id];
    onUpdateBox({ groupImageSourceIds: next });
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
        boxSizing: 'border-box',
      }}
    >
      {/* Header matching Extension Autofill Settings */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.5rem',
          padding: '0 1.125rem',
          height: '62px',
          minHeight: '62px',
          maxHeight: '62px',
          boxSizing: 'border-box',
          borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '7px',
            backgroundColor: isDark ? 'rgba(24,119,242,0.15)' : 'rgba(24,119,242,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#1877F2',
          }}
        >
          <FaFacebook size={15} />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>
            Group Post Settings
          </div>
          <div style={{ fontSize: '0.6875rem', color: textMuted }}>
            Configure Facebook group dispatch
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '1rem 1.125rem',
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
            <div style={{ fontSize: '0.6875rem', color: textMuted }}>Executing during workflow run</div>
          </div>
          <button
            type="button"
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
              <div style={{ width: '16px', height: '16px', borderRadius: '50%', backgroundColor: '#FFFFFF' }} />
            </div>
          </button>
        </div>

        {/* Target Process Mode */}
        <CustomDropdown
          label="Target Platform / Process"
          value={processMode}
          onChange={(val) => onUpdateBox({ groupProcessMode: val })}
          options={[
            {
              value: 'direct_isolated',
              label: 'Direct Site (Isolated FB Browser + Multi-Group)',
            },
            {
              value: 'extension',
              label: 'Chrome Extension (Active FB Group Tab)',
            },
          ]}
        />

        {/* Facebook Account Login (Isolated per Node) */}
        {processMode === 'direct_isolated' && (
          <div
            style={{
              padding: '0.65rem',
              borderRadius: '8px',
              border: `1px solid ${fbStatus.connected ? 'rgba(16,185,129,0.35)' : borderCol}`,
              backgroundColor: cardBg,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: textPrimary }}>
                Facebook Account Login
              </span>
              <span
                style={{
                  fontSize: '0.625rem',
                  fontWeight: 700,
                  padding: '0.12rem 0.45rem',
                  borderRadius: '999px',
                  backgroundColor: fbStatus.connected ? 'rgba(16,185,129,0.16)' : 'rgba(245,158,11,0.16)',
                  color: fbStatus.connected ? '#10B981' : '#F59E0B',
                }}
              >
                {fbStatus.connected ? `Connected (${fbStatus.cUser || 'Active'})` : 'Not Logged In'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleOpenIsolatedLogin}
                disabled={isLoggingIn}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  padding: '0.38rem 0.65rem',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: '#1877F2',
                  color: '#FFFFFF',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <FiExternalLink size={12} />
                {isLoggingIn ? 'Opening...' : fbStatus.connected ? 'Switch FB Account' : 'Login Facebook'}
              </button>
              <button
                type="button"
                onClick={refreshLoginStatus}
                style={{
                  padding: '0.38rem 0.5rem',
                  borderRadius: '6px',
                  border: `1px solid ${borderCol}`,
                  backgroundColor: 'transparent',
                  color: textPrimary,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <FiRefreshCw size={11} />
              </button>
              {fbStatus.connected && (
                <button
                  type="button"
                  onClick={handleLogoutIsolated}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    padding: '0.38rem 0.55rem',
                    borderRadius: '6px',
                    border: '1px solid rgba(239,68,68,0.35)',
                    backgroundColor: 'transparent',
                    color: '#EF4444',
                    fontSize: '0.6875rem',
                    cursor: 'pointer',
                  }}
                >
                  <FiLogOut size={11} />
                  Disconnect
                </button>
              )}
            </div>
            {loginMsg && <div style={{ fontSize: '0.625rem', color: '#38BDF8' }}>{loginMsg}</div>}
          </div>
        )}

        {/* Group URLs */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
            padding: '0.75rem',
            borderRadius: '10px',
            border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #E2E8F0',
            backgroundColor: isDark ? '#1B1E22' : '#F8FAFC',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: textPrimary }}>
                Group Destinations
              </span>
              <span
                style={{
                  fontSize: '0.625rem',
                  fontWeight: 700,
                  padding: '0.12rem 0.45rem',
                  borderRadius: '999px',
                  backgroundColor: groupUrls.length > 0 ? 'rgba(56, 189, 248, 0.14)' : (isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0'),
                  color: groupUrls.length > 0 ? '#38BDF8' : textMuted,
                }}
              >
                {groupUrls.length}
              </span>
              {postedUrls.filter((u) => groupUrls.includes(u)).length > 0 && (
                <span
                  style={{
                    fontSize: '0.625rem',
                    fontWeight: 600,
                    padding: '0.12rem 0.45rem',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(16, 185, 129, 0.14)',
                    color: '#10B981',
                  }}
                >
                  {postedUrls.filter((u) => groupUrls.includes(u)).length}/{groupUrls.length} Done
                </span>
              )}
            </div>
            {groupUrls.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {postedUrls.filter((u) => groupUrls.includes(u)).length > 0 && (
                  <button
                    type="button"
                    onClick={() => saveMemorizedPostedGroups(box.id, currentRunKey, [], onUpdateBox)}
                    title="Reset posted progress for this listing"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#F59E0B',
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: '2px 4px',
                    }}
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyAllGroupUrls}
                  title="Copy all group URLs"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    background: 'transparent',
                    border: 'none',
                    color: copiedUrls ? '#10B981' : textMuted,
                    fontSize: '0.6875rem',
                    fontWeight: copiedUrls ? 600 : 500,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  {copiedUrls ? <FiCheck size={11} /> : <FiCopy size={11} />}
                  {copiedUrls ? 'Copied' : 'Copy'}
                </button>
                {groupUrls.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onUpdateBox({ groupUrls: [] })}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: textMuted,
                      fontSize: '0.6875rem',
                      cursor: 'pointer',
                      padding: '2px 4px',
                    }}
                  >
                    Clear all
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              padding: '0.25rem 0.25rem 0.25rem 0.55rem',
              borderRadius: '8px',
              border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #CBD5E1',
              backgroundColor: isDark ? '#141619' : '#FFFFFF',
            }}
          >
            <FaFacebook size={13} style={{ color: '#1877F2', flexShrink: 0, opacity: 0.9 }} />
            <input
              type="text"
              value={groupUrlInput}
              onChange={(e) => setGroupUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddGroupUrl();
                }
              }}
              placeholder="Paste Facebook group URL..."
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: '0.75rem',
                padding: '0.32rem 0.25rem',
                border: 'none',
                backgroundColor: 'transparent',
                color: textPrimary,
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={handleAddGroupUrl}
              disabled={!groupUrlInput.trim()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.25rem',
                padding: '0.34rem 0.65rem',
                borderRadius: '6px',
                border: isDark ? '1px solid rgba(56, 189, 248, 0.28)' : '1px solid #BFDBFE',
                backgroundColor: groupUrlInput.trim()
                  ? 'rgba(24, 119, 242, 0.18)'
                  : (isDark ? 'rgba(255,255,255,0.04)' : '#F1F5F9'),
                color: groupUrlInput.trim() ? '#60A5FA' : textMuted,
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: groupUrlInput.trim() ? 'pointer' : 'not-allowed',
                transition: 'all 0.15s ease',
              }}
            >
              <FiPlus size={12} />
              Add
            </button>
          </div>

          {groupUrls.length === 0 ? (
            <div
              style={{
                fontSize: '0.6875rem',
                color: textMuted,
                textAlign: 'center',
                padding: '0.55rem 0.5rem',
                borderRadius: '7px',
                border: isDark ? '1px dashed rgba(255,255,255,0.08)' : '1px dashed #CBD5E1',
              }}
            >
              No groups added yet. Paste a Facebook group link above.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '160px', overflowY: 'auto' }}>
              {groupUrls.map((u, idx) => {
                const slugMatch = u.match(/facebook\.com\/groups\/([^/?#]+)/i);
                const shortTitle = slugMatch ? `Group · ${slugMatch[1]}` : `Facebook Group #${idx + 1}`;
                const isDone = postedUrls.includes(u);
                return (
                  <div
                    key={u}
                    title={u}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      padding: '0.42rem 0.5rem',
                      borderRadius: '8px',
                      backgroundColor: isDark ? '#23272C' : '#FFFFFF',
                      border: isDone
                        ? '1px solid rgba(16, 185, 129, 0.3)'
                        : (isDark ? '1px solid rgba(255,255,255,0.07)' : '1px solid #E2E8F0'),
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGroupPosted(u)}
                      title={isDone ? 'Posted for this listing (click to mark undone)' : 'Click to mark as posted'}
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: isDone ? 'rgba(16, 185, 129, 0.18)' : 'rgba(24, 119, 242, 0.14)',
                        color: isDone ? '#10B981' : '#60A5FA',
                        fontSize: '0.625rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      {isDone ? <FiCheck size={11} /> : idx + 1}
                    </button>
                    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 600,
                          color: textPrimary,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {shortTitle}
                      </span>
                      <span
                        style={{
                          fontSize: '0.625rem',
                          color: textMuted,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {u}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="Open in site (floating canvas browser)"
                      onClick={() => {
                        if (onOpenGroupInCanvas) {
                          onOpenGroupInCanvas(u, shortTitle);
                        }
                      }}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: 'rgba(56, 189, 248, 0.12)',
                        color: '#38BDF8',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <FiMonitor size={11} />
                    </button>
                    <button
                      type="button"
                      title="Open in external Chrome window (using this connected account)"
                      onClick={() => {
                        fetch('http://127.0.0.1:9224/group-post/open-external', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ boxId: box.id, url: u }),
                        }).catch(() => {});
                      }}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: 'rgba(24, 119, 242, 0.14)',
                        color: '#60A5FA',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <FiExternalLink size={11} />
                    </button>
                    <button
                      type="button"
                      title="Remove group"
                      onClick={() => onUpdateBox({ groupUrls: groupUrls.filter((x) => x !== u) })}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '6px',
                        border: 'none',
                        backgroundColor: 'rgba(239, 68, 68, 0.1)',
                        color: '#F87171',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <FiTrash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Description Source (Multi-Select & Reorderable) */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>Description Source</span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedDescSourceIds.length === 0 ? 'None' : `${selectedDescSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ groupDescSourceIds: [] })}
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
                color: selectedDescSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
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
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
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
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromIdx = Number(e.dataTransfer.getData('text/plain'));
                      if (Number.isNaN(fromIdx) || fromIdx === idx) return;
                      const next = [...selectedDescSourceIds];
                      const [moved] = next.splice(fromIdx, 1);
                      next.splice(idx, 0, moved);
                      onUpdateBox({ groupDescSourceIds: next });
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

        {/* Images Attached Source */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: isDark ? '#9BA1A8' : 'var(--text-muted)' }}>Images Attached Source</span>
            <span style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
              {selectedImgSourceIds.length === 0 ? 'None' : `${selectedImgSourceIds.length} selected`}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => onUpdateBox({ groupImageSourceIds: [] })}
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
                color: selectedImgSourceIds.length === 0 ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
              }}
            >
              None
            </button>
            {imageSources.map((src, i) => {
              const active = selectedImgSourceIds.includes(src.id);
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
                    color: active ? (isDark ? '#ECEEF0' : '#2563EB') : (isDark ? '#7D828A' : 'var(--text-secondary)'),
                  }}
                >
                  #{i + 1} {src.title}
                </button>
              );
            })}
          </div>
          {selectedImgSourceIds.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.2rem' }}>
              <div style={{ fontSize: '0.72rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>Drag handle or arrows to adjust order:</div>
              {selectedImgSourceIds.map((sid, idx) => {
                const src = joinedSources.find((s) => s.id === sid);
                if (!src) return null;
                return (
                  <div
                    key={sid}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.45rem 0.65rem',
                      borderRadius: '8px',
                      backgroundColor: isDark ? '#1D1F22' : '#F8FAFC',
                      border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1',
                      fontSize: '0.78125rem',
                      color: isDark ? '#ECEEF0' : '#0F172A',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      <span style={{ color: isDark ? '#586069' : '#94A3B8', letterSpacing: '1px', fontSize: '0.75rem' }}>⋮⋮</span>
                      <span>#{idx + 1} {src.title}</span>
                    </span>
                    <div style={{ display: 'flex', gap: '0.25rem' }}>
                      <button
                        type="button"
                        onClick={() => moveImageSource(idx, -1)}
                        style={{
                          padding: '3px 5px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                          color: isDark ? '#9BA1A8' : '#64748B',
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        <FiArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveImageSource(idx, 1)}
                        style={{
                          padding: '3px 5px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                          color: isDark ? '#9BA1A8' : '#64748B',
                          cursor: 'pointer',
                          display: 'flex',
                        }}
                      >
                        <FiArrowDown size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Auto-click Post Switch Row */}
        {processMode === 'direct_isolated' && (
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
                Auto-Publish to Groups
              </div>
              <div style={{ fontSize: '0.6875rem', color: textMuted }}>
                Automatically click Post after filling photos &amp; caption
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoPublish}
              onClick={() => onUpdateBox({ groupAutoPublish: !autoPublish })}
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
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  color: autoPublish ? '#10B981' : textMuted,
                }}
              >
                {autoPublish ? 'Auto' : 'Manual'}
              </span>
              <div
                style={{
                  width: '36px',
                  height: '20px',
                  borderRadius: '999px',
                  backgroundColor: autoPublish ? '#10B981' : (isDark ? '#374151' : '#CBD5E1'),
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: autoPublish ? 'flex-end' : 'flex-start',
                  transition: 'background-color 0.18s ease',
                }}
              >
                <div
                  style={{
                    width: '16px',
                    height: '16px',
                    borderRadius: '50%',
                    backgroundColor: '#FFFFFF',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                  }}
                />
              </div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const GroupPostPayloadPanel: React.FC<GroupPostSharedProps> = ({
  box,
  isDark,
  joinedSources,
  onUpdateBox,
  onRunGroupPost,
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [postedSyncTick, setPostedSyncTick] = useState(0);
  const [runResults, setRunResults] = useState<Array<{ url: string; status: string; error?: string }>>(
    Array.isArray(box.groupLastResults) ? box.groupLastResults : []
  );

  const bridge = typeof window !== 'undefined' ? (window as any).electronInsiteBridge : null;
  const processMode: 'direct_isolated' | 'extension' = box.groupProcessMode || 'direct_isolated';
  const groupUrls: string[] = Array.isArray(box.groupUrls) ? box.groupUrls : [];
  const autoPublish: boolean = Boolean(box.groupAutoPublish);

  const { selectedDescText, combinedDescription, orderedImageEntries, orderedImages } = resolveGroupPostPayload(box, joinedSources);
  const currentRunKey = computeGroupPostRunKey(combinedDescription, orderedImages);
  const postedUrls = React.useMemo(
    () => getMemorizedPostedGroups(box, currentRunKey),
    [box, currentRunKey, postedSyncTick]
  );
  const postedInListCount = postedUrls.filter((u) => groupUrls.includes(u)).length;
  const remainingUrls = groupUrls.filter((u) => !postedUrls.includes(u));

  useEffect(() => {
    const onUpdated = (e: any) => {
      if (!e?.detail?.boxId || e.detail.boxId === box.id) {
        setPostedSyncTick((t) => t + 1);
      }
    };
    window.addEventListener('bave_group_posted_updated', onUpdated);
    return () => window.removeEventListener('bave_group_posted_updated', onUpdated);
  }, [box.id]);

  const dedupeResults = (arr: Array<{ url: string; status: string; error?: string }>) => {
    const map = new Map<string, { url: string; status: string; error?: string }>();
    for (const r of arr) {
      if (r && r.url) map.set(r.url, r);
    }
    return Array.from(map.values());
  };

  // Poll companion live serial run status on mount and while running
  useEffect(() => {
    if (bridge?.groupViewOpen) return;
    let active = true;
    let timer: any = null;
    let wasRunning = isRunning;

    const pollStatus = async () => {
      try {
        const res = await fetch(`http://127.0.0.1:9224/group-post/run-status?boxId=${encodeURIComponent(box.id)}`);
        const st = await res.json();
        if (!active || !st?.ok) return;
        const list = Array.isArray(st.results) ? dedupeResults(st.results) : [];
        if (list.length > 0) {
          setRunResults(list);
          // Immediately memorize every posted group so page refresh never restarts from Group 1!
          const newlyPosted = list.filter((r) => r.status === 'posted').map((r) => r.url);
          if (newlyPosted.length > 0) {
            const currentMem = getMemorizedPostedGroups(box, currentRunKey);
            const hasNew = newlyPosted.some((u) => !currentMem.includes(u));
            if (hasNew) {
              saveMemorizedPostedGroups(box.id, currentRunKey, [...currentMem, ...newlyPosted], onUpdateBox);
            }
          }
        }
        if (st.running) {
          wasRunning = true;
          setIsRunning(true);
          if (st.message) setStatusMsg(st.message);
          timer = setTimeout(pollStatus, 900);
        } else {
          if (wasRunning) {
            wasRunning = false;
            setIsRunning(false);
            if (st.message) setStatusMsg(st.message);
            if (list.length > 0) onUpdateBox({ groupLastResults: list });
          }
        }
      } catch (_) {
        if (active && wasRunning) {
          timer = setTimeout(pollStatus, 1500);
        }
      }
    };

    pollStatus();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [box.id, isRunning, currentRunKey]);

  const handleStopGroupPost = async () => {
    try {
      setStatusMsg('Stopping Group Post...');
      await fetch('http://127.0.0.1:9224/group-post/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boxId: box.id }),
      });
    } catch (_) {}
    setIsRunning(false);
    setStatusMsg('Stopped by user.');
  };

  const handleRunGroupPost = async () => {
    if (processMode === 'extension') {
      setIsRunning(true);
      setStatusMsg('Pushing Group Post payload to Chrome Extension...');
      try {
        await fetch('http://127.0.0.1:9224/social-dispatch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            boxId: box.id,
            title: box.title || 'Group Post',
            platform: 'facebook_group',
            description: combinedDescription,
            images: orderedImages,
            groupUrls,
          }),
        });
        setStatusMsg('Pushed to Extension! Open a Facebook Group tab and click Fill Active Page.');
      } catch (e: any) {
        setStatusMsg(e?.message || 'Failed to push to companion (:9224)');
      }
      setIsRunning(false);
      return;
    }

    if (groupUrls.length === 0) {
      setStatusMsg('Add at least one Group URL in Group Post Settings.');
      return;
    }

    if (onRunGroupPost && bridge?.groupViewOpen) {
      onRunGroupPost();
      return;
    }

    const targetUrls = remainingUrls.length > 0 ? remainingUrls : groupUrls;
    if (remainingUrls.length === 0 && postedInListCount > 0) {
      saveMemorizedPostedGroups(box.id, currentRunKey, [], onUpdateBox);
    }

    setIsRunning(true);
    setRunResults([]);
    setStatusMsg(
      postedInListCount > 0 && remainingUrls.length > 0
        ? `Resuming ${remainingUrls.length} remaining group(s) (skipping ${postedInListCount} already posted)...`
        : `Starting serial run for ${targetUrls.length} group(s)...`
    );
    try {
      const res = await fetch('http://127.0.0.1:9224/group-post/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boxId: box.id,
          groupUrls: targetUrls,
          description: combinedDescription,
          imageUrls: orderedImages,
          autoPublish,
        }),
      }).then((r) => r.json());
      if (!res?.ok) {
        setStatusMsg(res?.error || 'Group Post failed to start.');
        setIsRunning(false);
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Group Post failed.');
      setIsRunning(false);
    }
  };

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const cardBg = isDark ? '#25282B' : '#F1F5F9';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Joined Inputs Chips */}
      <div style={{ paddingBottom: '0.75rem', borderBottom: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #F1F5F9' }}>
        <div style={{ fontSize: '0.78125rem', fontWeight: 600, color: textMuted, marginBottom: '0.5rem' }}>
          Joined Inputs ({joinedSources.length})
        </div>
        {joinedSources.length === 0 ? (
          <div style={{ fontSize: '0.78125rem', color: textMuted, fontStyle: 'italic' }}>
            No boxes joined yet. Connect Content, Format, or Image nodes to this box.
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

      {/* Group Post Payload Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: '0.84375rem', fontWeight: 700, color: textPrimary }}>Group Post Payload</span>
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
          {processMode === 'extension' ? 'Extension' : `${groupUrls.length} Groups`}
        </span>
      </div>

      {/* Description Box */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: textMuted }}>
          <span style={{ fontWeight: 600 }}>Description</span>
          <span>{selectedDescText.length} chars</span>
        </div>
        <div
          style={{
            padding: '0.65rem',
            borderRadius: '8px',
            border: `1px solid ${borderCol}`,
            backgroundColor: isDark ? '#181B20' : '#F8FAFC',
            color: selectedDescText ? textPrimary : textMuted,
            fontSize: '0.75rem',
            minHeight: '140px',
            maxHeight: '200px',
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.5,
          }}
        >
          {selectedDescText || 'No text collected yet — run workflow or connect a Content/Format node.'}
        </div>
      </div>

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

      {/* Group Run Status */}
      {runResults.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', maxHeight: '140px', overflowY: 'auto' }}>
          {dedupeResults(runResults).map((r) => (
            <div
              key={r.url}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.6875rem',
                padding: '0.3rem 0.5rem',
                borderRadius: '6px',
                backgroundColor: cardBg,
                border: `1px solid ${borderCol}`,
              }}
            >
              <span style={{ color: textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                {r.url}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', color: r.status === 'error' ? '#EF4444' : r.status === 'skipped' ? '#F59E0B' : '#10B981', fontWeight: 600 }}>
                {r.status === 'error' ? <FiAlertCircle size={11} /> : <FiCheckCircle size={11} />}
                {r.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {statusMsg && (
        <div style={{ fontSize: '0.6875rem', color: isRunning ? '#F59E0B' : '#38BDF8', padding: '0.4rem 0.55rem', borderRadius: '6px', backgroundColor: isRunning ? 'rgba(245,158,11,0.12)' : 'rgba(56,189,248,0.1)', fontWeight: 600 }}>
          {statusMsg}
        </div>
      )}

      {isRunning ? (
        <button
          type="button"
          onClick={handleStopGroupPost}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.85rem',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: '#EF4444',
            color: '#FFFFFF',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <FiSquare size={13} />
          Stop Group Post
        </button>
      ) : (
        <button
          type="button"
          onClick={handleRunGroupPost}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.4rem',
            padding: '0.55rem 0.85rem',
            borderRadius: '8px',
            border: 'none',
            backgroundColor: '#1877F2',
            color: '#FFFFFF',
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {processMode === 'extension' ? <FiSend size={14} /> : <FiPlay size={14} />}
          {processMode === 'extension'
            ? 'Push to Extension (FB Group)'
            : postedInListCount > 0 && remainingUrls.length > 0
              ? `Resume Group Post (${remainingUrls.length} Left · ${postedInListCount} Done)`
              : postedInListCount > 0 && remainingUrls.length === 0 && groupUrls.length > 0
                ? `All ${groupUrls.length} Posted ✓ — Run Again`
                : `Run Group Post (${groupUrls.length} Groups)`}
        </button>
      )}
    </div>
  );
};
