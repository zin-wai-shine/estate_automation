import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiPlay,
  FiLayers,
  FiGlobe,
  FiCheckCircle,
  FiAlertTriangle,
  FiCopy,
  FiExternalLink,
  FiRefreshCw,
  FiSend,
  FiChevronDown,
  FiChevronUp,
  FiMonitor,
  FiX,
  FiCheck,
  FiClock,
  FiImage,
  FiKey,
  FiLink,
  FiArrowLeft,
  FiCpu,
  FiClipboard,
} from 'react-icons/fi';
import { apiUrl, resolveMediaUrl } from '../../services/apiClient';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { Skeleton } from '../../components/ui/Skeleton';

interface MobileTextBox {
  id: string;
  title: string;
  model: string;
  provider: string;
  templateId?: string;
}

interface MobileBrowserBox {
  id: string;
  title: string;
  tabGroupMode?: string;
  processKind?: string;
  profileKey: string;
  profileName?: string;
  tabUrls?: string[];
  hasReferenceImage?: boolean;
}

interface MobilePublishBox {
  id: string;
  title: string;
  mode: 'group' | 'marketplace';
  platform?: string;
  profileKey: string;
  profileName?: string;
  targetUrl?: string;
  descriptionSourceId?: string;
}

interface MobileWorkflowSummary {
  id: string;
  name: string;
  isDefault?: boolean;
  isPinned?: boolean;
  textBoxes: MobileTextBox[];
  browserBoxes: MobileBrowserBox[];
  publishBoxes: MobilePublishBox[];
}

interface MobileStepState {
  key: string;
  label: string;
  status: string;
  message?: string;
  screenshot?: string;
  updatedAt?: string;
}

interface MobileGeneratedImage {
  boxId: string;
  title: string;
  kind: string;
  url: string;
}

interface MobilePublishResult {
  boxId: string;
  title: string;
  profileKey: string;
  mode: string;
  published: boolean;
  success: boolean;
  errorCode?: string;
  error?: string;
  screenshot?: string;
  updatedAt?: string;
}

interface MobileWorkflowRun {
  id: string;
  workflowId: string;
  workflowName: string;
  sourceUrl: string;
  listingCode: string;
  status: 'queued' | 'running' | 'ready' | 'needs_login' | 'failed';
  error?: string;
  errorCode?: string;
  screenshotUrl?: string;
  rawContent: string;
  sourceImages: string[];
  enhancedImages: string[];
  generatedImages: MobileGeneratedImage[];
  outputsByBox: Record<string, string>;
  outputTitles: Record<string, string>;
  steps: MobileStepState[];
  publishResults: MobilePublishResult[];
  createdAt: string;
  updatedAt: string;
}

interface ServerBrowserProfile {
  profileKey: string;
  existsOnDisk: boolean;
  isOpen: boolean;
  fbConnected: boolean;
  chatgptConnected: boolean;
  activeUrl?: string;
}

type MobileTab = 'run' | 'jobs' | 'browser';

const NOVNC_URL = '/vnc/vnc.html?autoconnect=true&resize=scale&path=vnc/websockify';

const surfaceCard: React.CSSProperties = {
  backgroundColor: 'var(--bg-secondary)',
  border: '1px solid var(--border-color)',
  borderRadius: '12px',
  padding: '16px',
  boxShadow: 'var(--shadow-sm)',
};

const innerPanel: React.CSSProperties = {
  backgroundColor: 'var(--bg-main)',
  border: '1px solid var(--border-color)',
  borderRadius: '10px',
  padding: '10px 12px',
};

const fieldInputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  borderRadius: '8px',
  backgroundColor: 'var(--bg-main)',
  border: '1px solid var(--border-color)',
  padding: '10px 12px',
  fontSize: '13.5px',
  color: 'var(--text-primary)',
  outline: 'none',
  transition: 'border-color 0.15s ease',
};

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '12px',
  fontWeight: 500,
  color: 'var(--text-secondary)',
  marginBottom: '6px',
};

const statusToBadgeVariant = (status: string): 'success' | 'info' | 'warning' | 'danger' | 'default' => {
  if (status === 'ready' || status === 'done') return 'success';
  if (status === 'running' || status === 'queued') return 'info';
  if (status === 'needs_login') return 'warning';
  if (status === 'failed') return 'danger';
  return 'default';
};

export const MobileOperatorView: React.FC = () => {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<MobileTab>('run');
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(
    typeof window !== 'undefined' ? window.innerWidth < 860 : true
  );

  const [workflows, setWorkflows] = useState<MobileWorkflowSummary[]>([]);
  const [loadingWorkflows, setLoadingWorkflows] = useState<boolean>(true);
  const [selectedWfId, setSelectedWfId] = useState<string>('');
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [rawContent, setRawContent] = useState<string>('');
  const [listingCode, setListingCode] = useState<string>('');
  const [runAiCopy, setRunAiCopy] = useState<boolean>(true);
  const [runBrowserImages, setRunBrowserImages] = useState<boolean>(true);
  const [selectedBrowserIds, setSelectedBrowserIds] = useState<string[]>([]);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [toastMsg, setToastMsg] = useState<string>('');

  const [runs, setRuns] = useState<MobileWorkflowRun[]>([]);
  const [activeRunId, setActiveRunId] = useState<string>('');
  const [selectedImagesForPublish, setSelectedImagesForPublish] = useState<string[]>([]);
  const [editableOutputs, setEditableOutputs] = useState<Record<string, string>>({});
  const [autoPublishFlag, setAutoPublishFlag] = useState<boolean>(false);
  const [publishingBoxId, setPublishingBoxId] = useState<string>('');
  const [lightboxUrl, setLightboxUrl] = useState<string>('');

  const [profiles, setProfiles] = useState<ServerBrowserProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState<boolean>(false);
  const [showVncModal, setShowVncModal] = useState<boolean>(false);
  const [cookieImportKey, setCookieImportKey] = useState<string>('');
  const [cookieJsonText, setCookieJsonText] = useState<string>('');
  const [previewShotKey, setPreviewShotKey] = useState<string>('');
  const [previewShotTs, setPreviewShotTs] = useState<number>(Date.now());

  useEffect(() => {
    const onResize = () => setIsCompactViewport(window.innerWidth < 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((cur) => (cur === msg ? '' : cur)), 3200);
  };

  const selectedWorkflow = useMemo(
    () => workflows.find((w) => w.id === selectedWfId) || workflows[0] || null,
    [workflows, selectedWfId]
  );

  const activeRun = useMemo(
    () => runs.find((r) => r.id === activeRunId) || runs[0] || null,
    [runs, activeRunId]
  );

  const fetchWorkflows = useCallback(async () => {
    try {
      const resp = await fetch(apiUrl('/api/mobile/workflows'));
      const data = await resp.json();
      if (data.success && Array.isArray(data.workflows)) {
        setWorkflows(data.workflows);
        if (!selectedWfId && data.workflows.length > 0) {
          const def =
            data.workflows.find(
              (w: MobileWorkflowSummary) =>
                w.name.toLowerCase().includes('insite general post') &&
                !w.name.toLowerCase().includes('copy')
            ) ||
            data.workflows.find((w: MobileWorkflowSummary) => w.isDefault) ||
            data.workflows[0];
          setSelectedWfId(def.id);
          setSelectedBrowserIds((def.browserBoxes || []).map((b: MobileBrowserBox) => b.id));
        }
      }
    } catch (e) {
      console.warn('Failed to fetch mobile workflows', e);
    } finally {
      setLoadingWorkflows(false);
    }
  }, [selectedWfId]);

  const fetchRuns = useCallback(async () => {
    try {
      const resp = await fetch(apiUrl('/api/mobile/runs'));
      const data = await resp.json();
      if (data.success && Array.isArray(data.runs)) {
        setRuns(data.runs);
        if (!activeRunId && data.runs.length > 0) {
          setActiveRunId(data.runs[0].id);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch runs', e);
    }
  }, [activeRunId]);

  const fetchProfiles = useCallback(async () => {
    setLoadingProfiles(true);
    try {
      const resp = await fetch(apiUrl('/api/mobile/profiles'));
      const data = await resp.json();
      if (Array.isArray(data.profiles)) {
        setProfiles(data.profiles);
      }
    } catch (e) {
      console.warn('Failed to fetch server profiles', e);
    } finally {
      setLoadingProfiles(false);
    }
  }, []);

  useEffect(() => {
    fetchWorkflows();
    fetchRuns();
    fetchProfiles();
  }, [fetchWorkflows, fetchRuns, fetchProfiles]);

  useEffect(() => {
    const hasRunning = runs.some((r) => r.status === 'running' || r.status === 'queued');
    if (!hasRunning) return;
    const timer = setInterval(() => {
      fetchRuns();
    }, 3000);
    return () => clearInterval(timer);
  }, [runs, fetchRuns]);

  useEffect(() => {
    if (!activeRun) return;
    setEditableOutputs(activeRun.outputsByBox || {});
    const genUrls = (activeRun.generatedImages || []).map((g) => g.url);
    const defaultImgs = genUrls.length > 0 ? genUrls : (activeRun.sourceImages || []).slice(0, 10);
    setSelectedImagesForPublish(defaultImgs);
  }, [activeRun?.id, activeRun?.generatedImages?.length, activeRun?.status]);

  const handleWorkflowChange = (id: string) => {
    setSelectedWfId(id);
    const wf = workflows.find((w) => w.id === id);
    if (wf) {
      setSelectedBrowserIds((wf.browserBoxes || []).map((b) => b.id));
    }
  };

  const handleStartRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceUrl.trim() && !rawContent.trim()) {
      showToast('Paste a Facebook/TikTok post URL or listing text first');
      return;
    }
    setIsStarting(true);
    try {
      const resp = await fetch(apiUrl('/api/mobile/runs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowId: selectedWorkflow?.id || selectedWfId,
          sourceUrl: sourceUrl.trim(),
          rawContent: rawContent.trim(),
          listingCode: listingCode.trim(),
          runAiCopy,
          runBrowserImages,
          selectedBrowserIds,
        }),
      });
      const data = await resp.json();
      if (!data.success || !data.run) {
        showToast(data.error || 'Failed to start workflow');
        return;
      }
      setRuns((prev) => [data.run, ...prev]);
      setActiveRunId(data.run.id);
      setActiveTab('jobs');
      showToast('Workflow queued on cloud server');
    } catch (err: any) {
      showToast(err?.message || 'Network error starting run');
    } finally {
      setIsStarting(false);
    }
  };

  const handlePublishBox = async (box: MobilePublishBox) => {
    if (!activeRun) return;
    setPublishingBoxId(box.id);
    try {
      const caption =
        (box.descriptionSourceId && editableOutputs[box.descriptionSourceId]) ||
        Object.values(editableOutputs).find((v) => v && !v.startsWith('[Error]') && v.length > 40) ||
        activeRun.rawContent ||
        '';
      const resp = await fetch(apiUrl(`/api/mobile/runs/${activeRun.id}/publish`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          boxId: box.id,
          title: box.title,
          profileKey: box.profileKey || 'Default',
          targetUrl: box.targetUrl || 'https://www.facebook.com',
          mode: box.mode,
          caption,
          images: selectedImagesForPublish,
          autoPublish: autoPublishFlag,
          listing: { description: caption },
        }),
      });
      const data = await resp.json();
      await fetchRuns();
      if (data.success) {
        showToast(`${box.title}: ${autoPublishFlag ? 'Published' : 'Filled & ready'}`);
      } else {
        showToast(data?.result?.error || 'Publish action needs login or review');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to send to server browser');
    } finally {
      setPublishingBoxId('');
    }
  };

  const handleOpenProfileUrl = async (profileKey: string, url: string) => {
    try {
      const resp = await fetch(apiUrl('/api/mobile/profiles/open'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileKey, url }),
      });
      const data = await resp.json();
      if (data.success) {
        showToast(`Opened ${url} in ${profileKey}`);
        fetchProfiles();
        setShowVncModal(true);
      } else {
        showToast(data.error || 'Could not open profile');
      }
    } catch (err: any) {
      showToast(err?.message || 'Error opening profile');
    }
  };

  const handleImportCookies = async () => {
    if (!cookieImportKey || !cookieJsonText.trim()) return;
    try {
      const parsed = JSON.parse(cookieJsonText);
      const cookies = Array.isArray(parsed) ? parsed : parsed.cookies;
      if (!Array.isArray(cookies)) {
        showToast('Paste a valid JSON array of cookies');
        return;
      }
      const resp = await fetch(apiUrl('/api/mobile/profiles/import-cookies'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileKey: cookieImportKey, cookies }),
      });
      const data = await resp.json();
      if (data.success) {
        showToast(`Imported ${data.importedCount} cookies into ${cookieImportKey}`);
        setCookieImportKey('');
        setCookieJsonText('');
        fetchProfiles();
      } else {
        showToast(data.error || 'Cookie import failed');
      }
    } catch {
      showToast('Invalid JSON format');
    }
  };

  const copyText = (txt: string) => {
    navigator.clipboard?.writeText(txt).then(() => showToast('Copied to clipboard'));
  };

  const toggleImageSelection = (url: string) => {
    setSelectedImagesForPublish((prev) =>
      prev.includes(url) ? prev.filter((u) => u !== url) : [...prev, url]
    );
  };

  const allRunImages = useMemo(() => {
    if (!activeRun) return [];
    const seen = new Set<string>();
    const list: Array<{ url: string; label: string; kind: string }> = [];
    for (const g of activeRun.generatedImages || []) {
      if (g.url && !seen.has(g.url)) {
        seen.add(g.url);
        list.push({ url: g.url, label: g.title || g.kind, kind: g.kind });
      }
    }
    for (const u of activeRun.sourceImages || []) {
      if (u && !seen.has(u)) {
        seen.add(u);
        list.push({ url: u, label: 'Source Photo', kind: 'source' });
      }
    }
    return list;
  }, [activeRun]);

  const activeRunWorkflow = useMemo(() => {
    if (!activeRun) return selectedWorkflow;
    return workflows.find((w) => w.id === activeRun.workflowId) || selectedWorkflow;
  }, [activeRun, workflows, selectedWorkflow]);

  const workflowOptions = useMemo(
    () => workflows.map((w) => ({ value: w.id, label: w.name })),
    [workflows]
  );

  const runSelectOptions = useMemo(
    () =>
      runs.map((r) => ({
        value: r.id,
        label: `${r.listingCode} · ${r.workflowName} (${r.status})`,
      })),
    [runs]
  );

  const navItems: Array<{ key: MobileTab; label: string; icon: React.ReactNode; count?: number }> = [
    { key: 'run', label: 'Run', icon: <FiPlay size={16} /> },
    { key: 'jobs', label: 'Jobs', icon: <FiLayers size={16} />, count: runs.length || undefined },
    { key: 'browser', label: 'Browser', icon: <FiGlobe size={16} /> },
  ];

  return (
    <div
      style={{
        minHeight: '100vh',
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-primary)',
        display: 'flex',
        flexDirection: 'column',
        paddingBottom: isCompactViewport ? 'calc(76px + env(safe-area-inset-bottom))' : '32px',
      }}
    >
      {/* Top App Bar matching Bave Header */}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 30,
          height: '56px',
          backgroundColor: 'var(--bg-secondary)',
          borderBottom: '1px solid var(--border-color)',
          padding: '0 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, flex: 1 }}>
          <img
            src="/watermarks/site_logo.png"
            alt="Bave"
            style={{ width: '26px', height: '26px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
          />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 600,
                letterSpacing: '-0.01em',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Bave Mobile
            </div>
            <div
              style={{
                fontSize: '11px',
                color: 'var(--text-secondary)',
                lineHeight: 1.2,
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                whiteSpace: 'nowrap',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '999px',
                  backgroundColor: 'var(--status-success)',
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span>Cloud Ops</span>
            </div>
          </div>
        </div>

        {/* Desktop / Tablet Segmented Switcher */}
        {!isCompactViewport && (
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              backgroundColor: 'var(--bg-main)',
              border: '1px solid var(--border-color)',
              borderRadius: '8px',
              padding: '3px',
              gap: '2px',
            }}
          >
            {navItems.map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  style={{
                    position: 'relative',
                    padding: '5px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: isActive ? 'var(--bg-surface-hover)' : 'transparent',
                    color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
                    fontSize: '12.5px',
                    fontWeight: isActive ? 600 : 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  }}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.count ? (
                    <span
                      style={{
                        fontSize: '10.5px',
                        padding: '0 5px',
                        borderRadius: '999px',
                        backgroundColor: 'var(--accent-primary-alpha)',
                        color: 'var(--accent-primary)',
                      }}
                    >
                      {tab.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<FiMonitor size={13} />}
            onClick={() => setShowVncModal(true)}
          >
            Remote
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<FiArrowLeft size={13} />}
            onClick={() => navigate('/create-workflow')}
          >
            Workflows
          </Button>
        </div>
      </header>

      {/* Toast Banner */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            style={{
              position: 'fixed',
              top: '64px',
              left: '16px',
              right: '16px',
              maxWidth: '460px',
              margin: '0 auto',
              zIndex: 60,
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--accent-primary)',
              color: 'var(--text-primary)',
              fontSize: '12.5px',
              fontWeight: 500,
              padding: '10px 14px',
              borderRadius: '10px',
              textAlign: 'center',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Workspace Container */}
      <main
        style={{
          flex: 1,
          width: '100%',
          maxWidth: isCompactViewport ? '600px' : '1020px',
          margin: '0 auto',
          padding: isCompactViewport ? '14px' : '24px 20px',
          display: 'grid',
          gridTemplateColumns: isCompactViewport ? '1fr' : 'minmax(0, 1.35fr) minmax(300px, 0.9fr)',
          gap: '16px',
          alignItems: 'start',
        }}
      >
        {/* PRIMARY COLUMN */}
        <AnimatePresence mode="wait">
          {activeTab === 'run' && (
            <motion.form
              key="tab-run"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleStartRun}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div style={surfaceCard}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 600 }}>New Workflow Run</div>
                    <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                      Runs asynchronously on your cloud VPS
                    </div>
                  </div>
                  <Badge variant="info" size="sm">Cloud Ready</Badge>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div>
                    <label style={fieldLabelStyle}>Workflow Preset</label>
                    {loadingWorkflows ? (
                      <Skeleton height="38px" borderRadius="8px" />
                    ) : (
                      <Select
                        options={workflowOptions}
                        value={selectedWorkflow?.id || ''}
                        onChange={handleWorkflowChange}
                        placeholder="Select workflow..."
                        height="40px"
                        isSearchable={false}
                      />
                    )}
                    {selectedWorkflow && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexWrap: 'wrap',
                          marginTop: '8px',
                        }}
                      >
                        <Badge variant="outline" size="sm">{selectedWorkflow.textBoxes.length} AI Formats</Badge>
                        <Badge variant="outline" size="sm">{selectedWorkflow.browserBoxes.length} Image Nodes</Badge>
                        <Badge variant="outline" size="sm">{selectedWorkflow.publishBoxes.length} Targets</Badge>
                      </div>
                    )}
                  </div>

                  <div>
                    <label style={fieldLabelStyle}>Facebook or TikTok Post Link</label>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <FiLink
                        size={14}
                        style={{
                          position: 'absolute',
                          left: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-muted)',
                          pointerEvents: 'none',
                        }}
                      />
                      <input
                        type="url"
                        placeholder="https://www.facebook.com/groups/.../posts/..."
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                        style={{ ...fieldInputStyle, paddingLeft: '34px', paddingRight: '68px' }}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const txt = await navigator.clipboard.readText();
                            if (txt) {
                              setSourceUrl(txt.trim());
                              showToast('Pasted link from clipboard');
                            }
                          } catch {
                            showToast('Tap input and paste link');
                          }
                        }}
                        style={{
                          position: 'absolute',
                          right: '6px',
                          padding: '5px 8px',
                          borderRadius: '6px',
                          border: '1px solid var(--border-color)',
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                          fontSize: '11px',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer',
                        }}
                      >
                        <FiClipboard size={11} /> Paste
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={fieldLabelStyle}>Manual Listing Copy (optional)</label>
                    <textarea
                      rows={3}
                      placeholder="Paste listing description or override extracted post text..."
                      value={rawContent}
                      onChange={(e) => setRawContent(e.target.value)}
                      style={{ ...fieldInputStyle, resize: 'vertical', lineHeight: 1.45 }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAdvanced((v) => !v)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: 'transparent',
                      border: 'none',
                      borderTop: '1px solid var(--border-color)',
                      paddingTop: '12px',
                      color: 'var(--text-secondary)',
                      fontSize: '12.5px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Pipeline Nodes & Options</span>
                    {showAdvanced ? <FiChevronUp size={15} /> : <FiChevronDown size={15} />}
                  </button>

                  {showAdvanced && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div>
                        <label style={fieldLabelStyle}>Property / Listing Code (optional)</label>
                        <input
                          type="text"
                          placeholder="Auto-generated if left blank"
                          value={listingCode}
                          onChange={(e) => setListingCode(e.target.value)}
                          style={fieldInputStyle}
                        />
                      </div>

                      <div style={{ ...innerPanel, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>Generate AI Copy & Prompts</span>
                        <ToggleSwitch checked={runAiCopy} onChange={setRunAiCopy} size="md" />
                      </div>

                      <div style={{ ...innerPanel, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>Run Server ChatGPT Image Nodes</span>
                        <ToggleSwitch checked={runBrowserImages} onChange={setRunBrowserImages} size="md" />
                      </div>

                      {runBrowserImages && selectedWorkflow && selectedWorkflow.browserBoxes.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', fontWeight: 500 }}>
                            Active Image Nodes
                          </div>
                          {selectedWorkflow.browserBoxes.map((b) => {
                            const checked = selectedBrowserIds.includes(b.id);
                            return (
                              <div
                                key={b.id}
                                style={{
                                  ...innerPanel,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '10px',
                                }}
                              >
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: '13px', fontWeight: 500 }}>{b.title}</div>
                                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                    Profile: {b.profileName || b.profileKey || 'Default'}
                                    {b.hasReferenceImage ? ' · Reference Image' : ''}
                                  </div>
                                </div>
                                <ToggleSwitch
                                  checked={checked}
                                  onChange={() =>
                                    setSelectedBrowserIds((prev) =>
                                      prev.includes(b.id) ? prev.filter((x) => x !== b.id) : [...prev, b.id]
                                    )
                                  }
                                />
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={isStarting}
                    leftIcon={<FiPlay size={15} />}
                    style={{ width: '100%', padding: '12px 16px', borderRadius: '10px', fontWeight: 600 }}
                  >
                    Start Workflow
                  </Button>
                </div>
              </div>
            </motion.form>
          )}

          {activeTab === 'jobs' && (
            <motion.div
              key="tab-jobs"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Select
                    options={runSelectOptions}
                    value={activeRun?.id || ''}
                    onChange={(v) => setActiveRunId(v)}
                    placeholder="No workflow runs yet"
                    height="38px"
                    isSearchable={false}
                  />
                </div>
                <Button variant="secondary" size="md" onClick={fetchRuns} title="Refresh runs" style={{ height: '38px' }}>
                  <FiRefreshCw size={15} />
                </Button>
              </div>

              {!activeRun ? (
                <div style={{ ...surfaceCard, textAlign: 'center', padding: '32px 16px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, marginBottom: '4px' }}>No runs yet</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                    Start a workflow from the Run tab to monitor progress here.
                  </div>
                  <Button variant="primary" size="md" onClick={() => setActiveTab('run')}>
                    Go to Run
                  </Button>
                </div>
              ) : (
                <>
                  {(activeRun.status === 'needs_login' || activeRun.status === 'failed') && (
                    <div
                      style={{
                        backgroundColor: 'var(--status-warning-bg)',
                        border: '1px solid rgba(210, 153, 34, 0.35)',
                        borderRadius: '12px',
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
                        <FiAlertTriangle size={18} color="var(--status-warning)" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <div>
                          <div style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)' }}>
                            {activeRun.status === 'needs_login' ? 'Server Browser Sign-In Needed' : 'Workflow Error'}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {activeRun.error}
                          </div>
                        </div>
                      </div>
                      {activeRun.screenshotUrl && (
                        <img
                          src={resolveMediaUrl(activeRun.screenshotUrl)}
                          alt="Server browser state"
                          style={{ width: '100%', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                        />
                      )}
                      <Button variant="primary" size="md" leftIcon={<FiMonitor size={14} />} onClick={() => setShowVncModal(true)}>
                        Open Remote Browser
                      </Button>
                    </div>
                  )}

                  {/* Pipeline Progress */}
                  <div style={surfaceCard}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Pipeline Execution</span>
                      <Badge variant={statusToBadgeVariant(activeRun.status)}>{activeRun.status}</Badge>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {activeRun.steps.map((st) => (
                        <div
                          key={st.key}
                          style={{
                            ...innerPanel,
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: '10px',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '13px', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '7px' }}>
                              {st.status === 'done' && <FiCheckCircle color="var(--status-success)" size={14} />}
                              {st.status === 'running' && (
                                <FiRefreshCw color="var(--accent-primary)" size={14} style={{ animation: 'spin 1s linear infinite' }} />
                              )}
                              {st.status === 'pending' && <FiClock color="var(--text-muted)" size={14} />}
                              {(st.status === 'failed' || st.status === 'needs_login') && (
                                <FiAlertTriangle color="var(--status-warning)" size={14} />
                              )}
                              <span>{st.label}</span>
                            </div>
                            {st.message && (
                              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', marginTop: '3px' }}>
                                {st.message}
                              </div>
                            )}
                          </div>
                          <Badge variant={statusToBadgeVariant(st.status)}>{st.status}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Images Grid */}
                  <div style={surfaceCard}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <FiImage color="var(--accent-primary)" size={15} />
                        Media ({allRunImages.length})
                      </div>
                      <Badge variant="outline">{selectedImagesForPublish.length} Selected</Badge>
                    </div>
                    {allRunImages.length === 0 ? (
                      <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', textAlign: 'center', padding: '18px 0' }}>
                        {activeRun.status === 'running' ? 'Generating and collecting images...' : 'No images in this run yet'}
                      </div>
                    ) : (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))', gap: '10px' }}>
                        {allRunImages.map((item) => {
                          const selected = selectedImagesForPublish.includes(item.url);
                          return (
                            <div
                              key={item.url}
                              style={{
                                position: 'relative',
                                borderRadius: '10px',
                                overflow: 'hidden',
                                border: selected ? '2px solid var(--accent-primary)' : '1px solid var(--border-color)',
                                backgroundColor: 'var(--bg-main)',
                              }}
                            >
                              <img
                                src={resolveMediaUrl(item.url)}
                                alt={item.label}
                                onClick={() => setLightboxUrl(resolveMediaUrl(item.url))}
                                style={{ width: '100%', height: '140px', objectFit: 'cover', display: 'block', cursor: 'pointer' }}
                              />
                              <button
                                type="button"
                                onClick={() => toggleImageSelection(item.url)}
                                style={{
                                  position: 'absolute',
                                  top: '8px',
                                  right: '8px',
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '999px',
                                  border: selected ? 'none' : '1px solid rgba(255,255,255,0.45)',
                                  backgroundColor: selected ? 'var(--accent-primary)' : 'rgba(13,17,23,0.72)',
                                  color: '#FFFFFF',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                }}
                              >
                                {selected ? <FiCheck size={13} /> : null}
                              </button>
                              <div
                                style={{
                                  padding: '6px 8px',
                                  fontSize: '11px',
                                  color: 'var(--text-secondary)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.label}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Generated AI Outputs */}
                  {Object.keys(editableOutputs).length > 0 && (
                    <div style={surfaceCard}>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, marginBottom: '12px' }}>Generated AI Content</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {Object.entries(editableOutputs).map(([boxId, text]) => (
                          <div key={boxId} style={{ ...innerPanel, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-primary)' }}>
                                {activeRun.outputTitles?.[boxId] || boxId}
                              </span>
                              <Button variant="ghost" size="sm" leftIcon={<FiCopy size={11} />} onClick={() => copyText(text)}>
                                Copy
                              </Button>
                            </div>
                            <textarea
                              rows={4}
                              value={text}
                              onChange={(e) => setEditableOutputs((prev) => ({ ...prev, [boxId]: e.target.value }))}
                              style={{
                                width: '100%',
                                boxSizing: 'border-box',
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-primary)',
                                fontSize: '12.5px',
                                lineHeight: 1.5,
                                outline: 'none',
                                resize: 'vertical',
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Publish Destinations */}
                  {activeRunWorkflow && activeRunWorkflow.publishBoxes.length > 0 && (
                    <div style={surfaceCard}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                        <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Publish Targets</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Auto-Click Post</span>
                          <ToggleSwitch checked={autoPublishFlag} onChange={setAutoPublishFlag} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        {activeRunWorkflow.publishBoxes.map((box) => {
                          const busy = publishingBoxId === box.id;
                          return (
                            <div
                              key={box.id}
                              style={{
                                ...innerPanel,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: '13px', fontWeight: 500 }}>{box.title}</div>
                                <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                                  {box.mode === 'marketplace' ? 'Marketplace' : 'FB Group / Page'} ·{' '}
                                  {box.profileName || box.profileKey || 'Default'}
                                </div>
                              </div>
                              <Button
                                variant="primary"
                                size="sm"
                                isLoading={busy}
                                leftIcon={<FiSend size={12} />}
                                onClick={() => handlePublishBox(box)}
                              >
                                {autoPublishFlag ? 'Publish' : 'Fill'}
                              </Button>
                            </div>
                          );
                        })}
                      </div>

                      {activeRun.publishResults && activeRun.publishResults.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '12px' }}>
                          <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)' }}>Latest Publish Logs</div>
                          {activeRun.publishResults.map((pr, idx) => (
                            <div key={`${pr.boxId}-${idx}`} style={innerPanel}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: pr.screenshot ? '8px' : 0 }}>
                                <span style={{ fontWeight: 500 }}>{pr.title}</span>
                                <Badge variant={pr.success ? 'success' : 'warning'}>
                                  {pr.success ? (pr.published ? 'Published' : 'Filled') : pr.error || 'Attention'}
                                </Badge>
                              </div>
                              {pr.screenshot && (
                                <img
                                  src={resolveMediaUrl(pr.screenshot)}
                                  alt={pr.title}
                                  onClick={() => setLightboxUrl(resolveMediaUrl(pr.screenshot!))}
                                  style={{ width: '100%', height: '140px', objectFit: 'cover', borderRadius: '8px', cursor: 'pointer' }}
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}

          {activeTab === 'browser' && (
            <motion.div
              key="tab-browser"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
            >
              <div style={surfaceCard}>
                <div style={{ fontSize: '15px', fontWeight: 600 }}>Remote Cloud Browser</div>
                <div style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '4px', marginBottom: '14px' }}>
                  Sign into ChatGPT or Facebook once inside your VPS browser session. Profiles persist on the server even when your phone or laptop is off.
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <Button variant="primary" size="md" leftIcon={<FiMonitor size={14} />} onClick={() => setShowVncModal(true)} style={{ flex: 1 }}>
                    Open Interactive Browser
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    leftIcon={<FiExternalLink size={14} />}
                    onClick={() => window.open(NOVNC_URL, '_blank', 'noopener,noreferrer')}
                  >
                    New Tab
                  </Button>
                </div>
              </div>

              <div style={surfaceCard}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Browser Profiles</span>
                  <Button variant="ghost" size="sm" isLoading={loadingProfiles} leftIcon={<FiRefreshCw size={12} />} onClick={fetchProfiles}>
                    Refresh
                  </Button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {profiles.map((p) => (
                    <div key={p.profileKey} style={{ ...innerPanel, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 600 }}>{p.profileKey}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                            {p.isOpen ? 'Active Session' : p.existsOnDisk ? 'Saved on VPS' : 'Not initialized'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <Badge variant={p.fbConnected ? 'success' : 'outline'}>
                            FB {p.fbConnected ? '✓' : 'Login'}
                          </Badge>
                          <Badge variant={p.chatgptConnected ? 'success' : 'outline'}>
                            ChatGPT {p.chatgptConnected ? '✓' : 'Login'}
                          </Badge>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                        <Button variant="secondary" size="sm" onClick={() => handleOpenProfileUrl(p.profileKey, 'https://chatgpt.com')}>
                          Open ChatGPT
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => handleOpenProfileUrl(p.profileKey, 'https://www.facebook.com')}>
                          Open FB
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setPreviewShotKey(p.profileKey);
                            setPreviewShotTs(Date.now());
                          }}
                        >
                          Snapshot
                        </Button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setCookieImportKey((cur) => (cur === p.profileKey ? '' : p.profileKey))}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          color: 'var(--accent-primary)',
                          fontSize: '12px',
                          fontWeight: 500,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          cursor: 'pointer',
                          width: 'fit-content',
                        }}
                      >
                        <FiKey size={12} /> Import Cookies JSON
                      </button>

                      {cookieImportKey === p.profileKey && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          <textarea
                            rows={3}
                            placeholder="Paste JSON cookies array here..."
                            value={cookieJsonText}
                            onChange={(e) => setCookieJsonText(e.target.value)}
                            style={fieldInputStyle}
                          />
                          <Button variant="primary" size="sm" onClick={handleImportCookies}>
                            Save Cookies to {p.profileKey}
                          </Button>
                        </div>
                      )}

                      {previewShotKey === p.profileKey && (
                        <img
                          src={apiUrl(
                            `/api/mobile/profiles/screenshot?profileKey=${encodeURIComponent(p.profileKey)}&t=${previewShotTs}`
                          )}
                          alt={`${p.profileKey} snapshot`}
                          style={{ width: '100%', borderRadius: '8px', border: '1px solid var(--border-color)' }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* SECONDARY SIDE COLUMN (Desktop / Tablet Overview + Mobile Recent Runs) */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!isCompactViewport && selectedWorkflow && (
            <div style={surfaceCard}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                <FiCpu size={15} color="var(--accent-primary)" />
                <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Preset Summary</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', marginBottom: '12px' }}>
                <div style={innerPanel}>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>{selectedWorkflow.textBoxes.length}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>AI Copy</div>
                </div>
                <div style={innerPanel}>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>{selectedWorkflow.browserBoxes.length}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Image Nodes</div>
                </div>
                <div style={innerPanel}>
                  <div style={{ fontSize: '16px', fontWeight: 700 }}>{selectedWorkflow.publishBoxes.length}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Targets</div>
                </div>
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Active preset: <strong style={{ color: 'var(--text-primary)' }}>{selectedWorkflow.name}</strong>
              </div>
            </div>
          )}

          {(!isCompactViewport || runs.length > 0) && (
            <div style={surfaceCard}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Recent Server Runs</span>
                {runs.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setActiveTab('jobs')}>
                    View All ({runs.length})
                  </Button>
                )}
              </div>

              {runs.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', padding: '12px 0' }}>
                  No workflow runs recorded yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {runs.slice(0, 5).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setActiveRunId(r.id);
                        setActiveTab('jobs');
                      }}
                      style={{
                        ...innerPanel,
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        textAlign: 'left',
                        color: 'inherit',
                        cursor: 'pointer',
                        borderColor: r.id === activeRun?.id && activeTab === 'jobs' ? 'var(--accent-primary)' : 'var(--border-color)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '12.5px', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.workflowName} · {r.listingCode}
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.sourceUrl || r.rawContent.slice(0, 46)}
                        </div>
                      </div>
                      <Badge variant={statusToBadgeVariant(r.status)}>{r.status}</Badge>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </main>

      {/* Mobile Bottom Tab Navigation */}
      {isCompactViewport && (
        <nav
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 35,
            backgroundColor: 'var(--bg-secondary)',
            borderTop: '1px solid var(--border-color)',
            padding: '8px 16px calc(8px + env(safe-area-inset-bottom))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
          }}
        >
          {navItems.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  fontWeight: isActive ? 600 : 500,
                  fontSize: '11px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '3px',
                  cursor: 'pointer',
                  padding: '2px 12px',
                }}
              >
                {tab.icon}
                <span>
                  {tab.label}
                  {tab.count ? ` (${tab.count})` : ''}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Fullscreen Remote Browser Modal */}
      {showVncModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 70,
            backgroundColor: '#000000',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div
            style={{
              padding: '10px 14px',
              backgroundColor: 'var(--bg-secondary)',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ fontSize: '13px', fontWeight: 600 }}>Server Chrome · Remote Control</span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setShowVncModal(false);
                fetchProfiles();
              }}
            >
              <FiX size={15} />
            </Button>
          </div>
          <iframe
            src={NOVNC_URL}
            title="Server Remote Browser"
            style={{ flex: 1, width: '100%', border: 'none', backgroundColor: '#000000' }}
          />
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl('')}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 80,
            backgroundColor: 'rgba(0,0,0,0.88)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <img
            src={lightboxUrl}
            alt="Preview"
            style={{ maxWidth: '100%', maxHeight: '85vh', borderRadius: '10px', objectFit: 'contain' }}
          />
        </div>
      )}
    </div>
  );
};
