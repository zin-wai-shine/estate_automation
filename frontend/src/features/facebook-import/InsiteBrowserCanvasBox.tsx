import React, { useEffect, useRef, useState } from 'react';
import {
  FiArrowLeft,
  FiArrowRight,
  FiRefreshCw,
  FiTrash2,
  FiMinimize2,
  FiMaximize2,
  FiGlobe,
  FiUserCheck,
  FiMove,
  FiLogOut,
} from 'react-icons/fi';
import { FaChrome } from 'react-icons/fa';
import { CloudInteractiveViewport } from '../../components/ui/CloudInteractiveViewport';

export interface InsiteChromeProfileOption {
  id: number;
  profile_key: string;
  display_name: string;
}

interface InsiteBrowserCanvasBoxProps {
  box: any;
  isDark: boolean;
  isSelected: boolean;
  browserProfiles: InsiteChromeProfileOption[];
  onStartDrag: (e: React.MouseEvent) => void;
  onSelect: () => void;
  onUpdateBox: (patch: Record<string, any>) => void;
  onDelete: () => void;
}

const DEFAULT_URL = 'https://www.facebook.com/login';

export const InsiteBrowserCanvasBox: React.FC<InsiteBrowserCanvasBoxProps> = ({
  box,
  isDark,
  isSelected,
  browserProfiles,
  onStartDrag,
  onSelect,
  onUpdateBox,
  onDelete,
}) => {
  const initialUrl = String(box.insiteUrl || DEFAULT_URL);
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [activeUrl, setActiveUrl] = useState(initialUrl);
  const [isCollapsed, setIsCollapsed] = useState(Boolean(box.insiteCollapsed));
  const [sizeMode, setSizeMode] = useState<'sm' | 'md' | 'lg'>(box.insiteSize || 'md');
  const [customDims, setCustomDims] = useState<{ width: number; height: number } | null>(
    box.insiteWidth && box.insiteHeight ? { width: Number(box.insiteWidth), height: Number(box.insiteHeight) } : null
  );
  const [syncStatus, setSyncStatus] = useState<string>('');
  const [isSyncing, setIsSyncing] = useState(false);
  const webviewRef = useRef<any>(null);

  const partition = String(box.insitePartition || `persist:insite-browser-${box.id}`);
  const isElectron =
    typeof window !== 'undefined' &&
    Boolean((window as any).electronInsiteBridge?.isElectron || navigator.userAgent.includes('Electron'));
  const isCloudBridge =
    typeof window !== 'undefined' &&
    Boolean((window as any)?.electronInsiteBridge?.isCloudBridge);

  const presetDims =
    sizeMode === 'lg'
      ? { width: 820, height: 580 }
      : sizeMode === 'sm'
        ? { width: 420, height: 320 }
        : { width: 600, height: 440 };
  const dims = customDims || presetDims;

  // Sync URL if updated externally (e.g. clicking another Group link)
  useEffect(() => {
    const nextUrl = String(box.insiteUrl || '');
    if (nextUrl && nextUrl !== activeUrl) {
      setUrlInput(nextUrl);
      setActiveUrl(nextUrl);
      if (webviewRef.current && typeof webviewRef.current.loadURL === 'function') {
        try {
          webviewRef.current.loadURL(nextUrl);
        } catch (_) {}
      }
    }
  }, [box.insiteUrl]);

  // If opened from a Group Post node, sync its isolated Facebook cookies into this partition
  useEffect(() => {
    const srcId = box.groupPostSourceBoxId;
    const bridge = (window as any).electronInsiteBridge;
    if (!srcId || !bridge?.setPartitionCookies) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`http://127.0.0.1:9224/group-post/cookies?boxId=${encodeURIComponent(srcId)}`);
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.cookies) && data.cookies.length > 0) {
          await bridge.setPartitionCookies(partition, data.cookies);
          if (webviewRef.current?.reload) webviewRef.current.reload();
        }
      } catch (_) {}
    })();
    return () => { cancelled = true; };
  }, [box.groupPostSourceBoxId, partition]);

  const handleStartResize = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = dims.width;
    const startH = dims.height;
    let latestW = startW;
    let latestH = startH;

    const onMove = (ev: MouseEvent) => {
      latestW = Math.max(360, Math.min(1400, startW + (ev.clientX - startX)));
      latestH = Math.max(240, Math.min(1000, startH + (ev.clientY - startY)));
      setCustomDims({ width: latestW, height: latestH });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      onUpdateBox({ insiteWidth: latestW, insiteHeight: latestH });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || !isElectron) return;

    const handleDidNavigate = (e: any) => {
      if (e?.url) {
        setUrlInput(e.url);
        onUpdateBox({ insiteUrl: e.url });
      }
    };

    wv.addEventListener('did-navigate', handleDidNavigate);
    wv.addEventListener('did-navigate-in-page', handleDidNavigate);
    return () => {
      wv.removeEventListener('did-navigate', handleDidNavigate);
      wv.removeEventListener('did-navigate-in-page', handleDidNavigate);
    };
  }, [isElectron, box.id]);

  const navigateTo = (rawUrl: string) => {
    let next = rawUrl.trim();
    if (!next) return;
    if (!/^https?:\/\//i.test(next)) {
      next = `https://${next}`;
    }
    setUrlInput(next);
    setActiveUrl(next);
    onUpdateBox({ insiteUrl: next });
    if (webviewRef.current && typeof webviewRef.current.loadURL === 'function') {
      try {
        webviewRef.current.loadURL(next);
      } catch (_) {}
    } else if (!isElectron) {
      const bridge = (window as any).electronInsiteBridge;
      if (bridge?.isCloudBridge && bridge?.insiteTabsOpen) {
        bridge.insiteTabsOpen({
          profileKey: box.browserProfileKey || 'Default',
          profileName: box.browserProfileName || box.title || 'Default',
          boxId: box.id,
          boxLabel: box.title,
          tabUrls: [next],
          visible: true,
        }).catch?.(() => {});
      }
    }
  };

  const applyChromeProfileAutoLogin = async (profileKey: string, profileName: string, profileId?: number) => {
    onUpdateBox({
      browserProfileId: profileId || 0,
      browserProfileKey: profileKey,
      browserProfileName: profileName,
      subtitle: profileName ? `Profile · ${profileName}` : 'In-Canvas Browser',
    });

    if (!profileKey) {
      setSyncStatus('Manual login mode');
      return;
    }

    setIsSyncing(true);
    setSyncStatus(`Syncing ${profileName || profileKey}...`);
    try {
      const res = await fetch(
        `http://127.0.0.1:9224/profile-cookies?profileKey=${encodeURIComponent(profileKey)}&profileName=${encodeURIComponent(profileName || '')}`
      );
      const data = await res.json();
      const cookies = Array.isArray(data?.cookies) ? data.cookies : [];
      const bridge = (window as any).electronInsiteBridge;

      if (cookies.length > 0 && bridge?.setPartitionCookies) {
        const injected = await bridge.setPartitionCookies(partition, cookies);
        if (injected?.ok) {
          setSyncStatus(`Synced ${injected.count} cookies (${profileName || profileKey})`);
          if (webviewRef.current?.reload) {
            webviewRef.current.reload();
          }
          setIsSyncing(false);
          return;
        }
      }
      setSyncStatus(
        cookies.length === 0
          ? `Profile "${profileName || profileKey}" bound (open Chrome profile once or log in below)`
          : 'Profile bound'
      );
    } catch (_) {
      setSyncStatus(`Profile "${profileName || profileKey}" selected`);
    }
    setIsSyncing(false);
  };

  const handleClearSession = async () => {
    const bridge = (window as any).electronInsiteBridge;
    if (bridge?.clearPartitionCookies) {
      await bridge.clearPartitionCookies(partition);
    }
    if (webviewRef.current?.reload) {
      webviewRef.current.reload();
    }
    setSyncStatus('Session cleared');
  };

  const bgMain = isDark ? '#14171A' : '#FFFFFF';
  const bgHeader = isDark ? '#1D2126' : '#F1F5F9';
  const borderCol = isSelected
    ? '#F97316'
    : isDark
      ? 'rgba(255, 255, 255, 0.14)'
      : '#CBD5E1';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';

  return (
    <div
      onMouseDown={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: `${box.x ?? 400}px`,
        top: `${box.y ?? 300}px`,
        width: `${dims.width}px`,
        borderRadius: '12px',
        backgroundColor: bgMain,
        border: `2px solid ${borderCol}`,
        boxShadow: isSelected
          ? '0 14px 36px rgba(249, 115, 22, 0.25)'
          : '0 10px 28px rgba(0, 0, 0, 0.32)',
        zIndex: isSelected ? 42 : 26,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
      }}
    >
      {/* Top Drag Header */}
      <div
        onMouseDown={onStartDrag}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          padding: '0.45rem 0.65rem',
          backgroundColor: bgHeader,
          borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0'}`,
          cursor: 'grab',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
          <FiMove size={13} style={{ color: '#F97316', flexShrink: 0 }} />
          <FaChrome size={14} style={{ color: '#FB923C', flexShrink: 0 }} />
          <span
            style={{
              fontSize: '0.75rem',
              fontWeight: 700,
              color: textPrimary,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {box.title || 'Insite Browser'}
          </span>
          {box.browserProfileName && (
            <span
              style={{
                fontSize: '0.625rem',
                fontWeight: 600,
                padding: '0.1rem 0.4rem',
                borderRadius: '999px',
                backgroundColor: 'rgba(249, 115, 22, 0.16)',
                color: '#FB923C',
                whiteSpace: 'nowrap',
              }}
            >
              {box.browserProfileName}
            </span>
          )}
        </div>

        <div
          style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {(['sm', 'md', 'lg'] as const).map((sz) => (
            <button
              key={sz}
              type="button"
              onClick={() => {
                setSizeMode(sz);
                setCustomDims(null);
                onUpdateBox({ insiteSize: sz, insiteWidth: null, insiteHeight: null });
              }}
              style={{
                fontSize: '0.5625rem',
                fontWeight: 700,
                padding: '0.12rem 0.35rem',
                borderRadius: '4px',
                border: 'none',
                cursor: 'pointer',
                textTransform: 'uppercase',
                backgroundColor: sizeMode === sz ? '#F97316' : 'transparent',
                color: sizeMode === sz ? '#FFFFFF' : textMuted,
              }}
            >
              {sz}
            </button>
          ))}
          <button
            type="button"
            title={isCollapsed ? 'Expand Browser' : 'Collapse Browser'}
            onClick={() => {
              const next = !isCollapsed;
              setIsCollapsed(next);
              onUpdateBox({ insiteCollapsed: next });
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: textMuted,
              cursor: 'pointer',
              padding: '3px',
              display: 'flex',
            }}
          >
            {isCollapsed ? <FiMaximize2 size={13} /> : <FiMinimize2 size={13} />}
          </button>
          <button
            type="button"
            title="Remove Insite Browser Box"
            onClick={onDelete}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#EF4444',
              cursor: 'pointer',
              padding: '3px',
              display: 'flex',
            }}
          >
            <FiTrash2 size={13} />
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <>
          {/* Chrome Profile Auto-Login Bar */}
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.35rem 0.55rem',
              backgroundColor: isDark ? '#181B20' : '#F8FAFC',
              borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0'}`,
              flexWrap: 'wrap',
            }}
          >
            <FiUserCheck size={13} style={{ color: '#10B981', flexShrink: 0 }} />
            <select
              value={box.browserProfileKey || ''}
              onChange={(e) => {
                const key = e.target.value;
                const prof = browserProfiles.find((p) => p.profile_key === key);
                applyChromeProfileAutoLogin(key, prof?.display_name || key, prof?.id);
              }}
              style={{
                flex: '1 1 160px',
                fontSize: '0.6875rem',
                padding: '0.22rem 0.4rem',
                borderRadius: '6px',
                border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#CBD5E1'}`,
                backgroundColor: isDark ? '#0D1117' : '#FFFFFF',
                color: textPrimary,
                outline: 'none',
              }}
            >
              <option value="">Select Chrome Profile (or log in manually)...</option>
              {browserProfiles.map((p) => (
                <option key={p.id || p.profile_key} value={p.profile_key}>
                  {p.display_name} ({p.profile_key})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                applyChromeProfileAutoLogin(
                  box.browserProfileKey || '',
                  box.browserProfileName || '',
                  box.browserProfileId
                )
              }
              disabled={!box.browserProfileKey || isSyncing}
              style={{
                fontSize: '0.625rem',
                fontWeight: 600,
                padding: '0.22rem 0.5rem',
                borderRadius: '6px',
                border: 'none',
                backgroundColor: box.browserProfileKey ? '#F97316' : isDark ? '#2D333B' : '#E2E8F0',
                color: box.browserProfileKey ? '#FFFFFF' : textMuted,
                cursor: box.browserProfileKey ? 'pointer' : 'not-allowed',
              }}
            >
              {isSyncing ? 'Syncing...' : 'Sync Login'}
            </button>

            <button
              type="button"
              title="Clear this box session / switch account"
              onClick={handleClearSession}
              style={{
                fontSize: '0.625rem',
                padding: '0.22rem 0.45rem',
                borderRadius: '6px',
                border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#CBD5E1'}`,
                backgroundColor: 'transparent',
                color: textMuted,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.25rem',
              }}
            >
              <FiLogOut size={11} />
              Reset
            </button>

            {syncStatus && (
              <span style={{ fontSize: '0.5625rem', color: '#FB923C', width: '100%' }}>
                {syncStatus}
              </span>
            )}
          </div>

          {/* URL Navigation Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              navigateTo(urlInput);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.32rem 0.55rem',
              backgroundColor: bgHeader,
              borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.06)' : '#E2E8F0'}`,
            }}
          >
            <button
              type="button"
              onClick={() => webviewRef.current?.goBack?.()}
              style={{ background: 'transparent', border: 'none', color: textMuted, cursor: 'pointer', padding: '2px', display: 'flex' }}
            >
              <FiArrowLeft size={13} />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.goForward?.()}
              style={{ background: 'transparent', border: 'none', color: textMuted, cursor: 'pointer', padding: '2px', display: 'flex' }}
            >
              <FiArrowRight size={13} />
            </button>
            <button
              type="button"
              onClick={() => webviewRef.current?.reload?.()}
              style={{ background: 'transparent', border: 'none', color: textMuted, cursor: 'pointer', padding: '2px', display: 'flex' }}
            >
              <FiRefreshCw size={12} />
            </button>

            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.facebook.com/login"
              style={{
                flex: 1,
                fontSize: '0.6875rem',
                padding: '0.22rem 0.45rem',
                borderRadius: '5px',
                border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#CBD5E1'}`,
                backgroundColor: isDark ? '#0D1117' : '#FFFFFF',
                color: textPrimary,
                outline: 'none',
              }}
            />

            {[
              { label: 'FB', url: 'https://www.facebook.com/' },
              { label: 'GPT', url: 'https://chatgpt.com/' },
              { label: 'Meta', url: 'https://business.facebook.com/' },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => navigateTo(preset.url)}
                style={{
                  fontSize: '0.5625rem',
                  fontWeight: 600,
                  padding: '0.18rem 0.35rem',
                  borderRadius: '4px',
                  border: `1px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#CBD5E1'}`,
                  backgroundColor: 'transparent',
                  color: textMuted,
                  cursor: 'pointer',
                }}
              >
                {preset.label}
              </button>
            ))}
          </form>

          {/* Embedded Browser Viewport */}
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              height: `${dims.height}px`,
              backgroundColor: '#0B0F17',
              position: 'relative',
            }}
          >
            {isElectron ? (
              React.createElement('webview', {
                ref: webviewRef,
                src: activeUrl,
                partition,
                allowpopups: 'true',
                style: { width: '100%', height: '100%', display: 'flex', border: 'none' },
              })
            ) : isCloudBridge ? (
              <CloudInteractiveViewport
                profileKey={String(box.selectedProfileKey || 'Default')}
                active={true}
              />
            ) : (
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '1.25rem',
                  textAlign: 'center',
                  color: '#94A3B8',
                  fontSize: '0.75rem',
                  gap: '0.5rem',
                }}
              >
                <FaChrome size={24} style={{ color: '#F97316' }} />
                <div style={{ fontWeight: 600, color: '#E2E8F0' }}>
                  In-Canvas Browser Box ({box.title})
                </div>
                <div>
                  Open this workspace inside the <strong>Bave Desktop App</strong> to load and log into{' '}
                  <code>{activeUrl}</code> directly inside this movable canvas box.
                </div>
              </div>
            )}
            {/* Bottom-right drag-to-resize handle */}
            <div
              onMouseDown={handleStartResize}
              title="Drag to resize browser box"
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: '18px',
                height: '18px',
                cursor: 'nwse-resize',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'flex-end',
                padding: '3px',
                zIndex: 50,
                background: 'linear-gradient(135deg, transparent 50%, rgba(14, 165, 233, 0.45) 50%)',
                borderBottomRightRadius: '10px',
              }}
            />
          </div>
        </>
      )}
    </div>
  );
};
