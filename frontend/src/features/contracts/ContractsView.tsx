import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  FiRotateCcw,
  FiRotateCw,
  FiPlus,
  FiFileText,
  FiTag,
  FiGrid,
  FiBold,
  FiItalic,
  FiUnderline,
  FiAlignLeft,
  FiAlignCenter,
  FiAlignRight,
  FiAlignJustify,
  FiBookmark,
  FiChevronDown,
  FiX,
  FiMinus,
  FiArrowLeft,
  FiEye,
  FiEdit2,
  FiPenTool,
  FiList,
  FiCheck,
  FiSlash,
  FiHash,
  FiMaximize2,
  FiMinimize2,
  FiSliders,
  FiLayers,
  FiTrash2,
} from 'react-icons/fi';
import { Select } from '../../components/ui/Select';
import { showMacToast } from '../../components/ui/MacNotification';
import type {
  ContractBlock,
  ContractDocument,
  ContractField,
  ContractFieldType,
  ContractSignPlaceConfig,
  ContractTableBlock,
  ContractTableCell,
  ContractTableStyle,
  ContractTemplate,
} from './types';
import { BUILTIN_CONTRACT_TEMPLATES, cloneTemplateToDocument, rekeyContractPagesAndBlocks } from './defaultTemplates';
import {
  applyTextBlockAlignment,
  collectAllDocSignPlaceText,
  collectReferencedKeys,
  createCell,
  DEFAULT_TABLE_STYLE,
  escapeHtml,
  getEffectiveSignPlaceForPage,
  hydrateEditorHtml,
  normalizeFieldKey,
  replaceFieldTokens,
  serializeCellHtml,
  serializeEditorHtml,
} from './utils/templateEngine';
import {
  deleteContractDraftRemote,
  deleteContractTemplateRemote,
  fetchContractWorkspace,
  loadLocalWorkspace,
  saveContractDraftRemote,
  saveContractTemplateRemote,
  saveLocalWorkspace,
  setDefaultTemplateRemote,
} from './services/contractApi';
import { exportContractToDocx } from './utils/docxExporter';
import {
  buildContractPageInnerHtml,
  exportContractToPdf,
  getContractSheetBottomPadding,
} from './utils/pdfExporter';
import { LeftPanel } from './components/LeftPanel';
import { SignPlacePopover } from './components/SignPlacePopover';
import { PageNumbersPopover } from './components/PageNumbersPopover';
import { PageFooterPopover } from './components/PageFooterPopover';
import { InsertTablePopover, type NewTableConfig } from './components/InsertTablePopover';
import { FileMenuPopover, type ContractPageViewMode } from './components/FileMenuPopover';
import {
  ContractContextMenu,
  type ContractContextMenuState,
} from './components/ContractContextMenu';
import {
  DocumentCanvas,
  isRangeInsideAssignedField,
  type SelectionCursorTarget,
  type TableSelectionRange,
} from './components/DocumentCanvas';
import { RightInspector, type InspectorTab } from './components/RightInspector';
import { ContractFilesView } from './components/ContractFilesView';

const INLINE_FONT_OPTIONS = [
  { value: 'inherit', label: 'Doc Font' },
  { value: 'Inter, "Helvetica Neue", Arial, sans-serif', label: 'Inter' },
  { value: 'Sarabun, Inter, sans-serif', label: 'Sarabun' },
  { value: 'Poppins, Inter, sans-serif', label: 'Poppins' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Georgia' },
  { value: '"Times New Roman", Georgia, serif', label: 'Times' },
  { value: 'ui-monospace, "SF Mono", Menlo, monospace', label: 'Mono' },
];

const INLINE_SIZE_STEPS = [9, 10, 11, 12, 13, 14, 15, 16, 18, 24, 30, 36, 48, 60, 72];

const BLOCK_STYLE_OPTIONS = [
  { value: 'P', label: 'Normal text', tag: 'p', previewSize: 13, previewWeight: 400 },
  { value: 'H1', label: 'Title', tag: 'h1', previewSize: 22, previewWeight: 700 },
  { value: 'H4', label: 'Subtitle', tag: 'h4', previewSize: 14, previewWeight: 500, muted: true },
  { value: 'H2', label: 'Heading 1', tag: 'h2', previewSize: 18, previewWeight: 700 },
  { value: 'H3', label: 'Heading 2', tag: 'h3', previewSize: 15, previewWeight: 600 },
];

function createDefaultTableBlock(
  title = 'Schedule & Cost Table',
  cfg?: NewTableConfig
): ContractTableBlock {
  if (cfg) {
    const rCount = Math.max(1, Math.min(20, cfg.rows));
    const cCount = Math.max(1, Math.min(10, cfg.cols));
    return {
      id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'table',
      title,
      visible: true,
      caption: cfg.caption || undefined,
      tableStyle: {
        ...DEFAULT_TABLE_STYLE,
        headerPosition: cfg.headerPosition,
        hasHeaderRow: cfg.headerPosition !== 'none',
        gridMode: cfg.gridMode,
        borderRadius: cfg.borderRadius,
      },
      rows: Array.from({ length: rCount }, (_, rIdx) =>
        Array.from({ length: cCount }, (__, cIdx) => {
          if (cfg.headerPosition === 'top' && rIdx === 0) {
            return createCell(`Header ${cIdx + 1}`, { bold: true });
          }
          if (cfg.headerPosition === 'left' && cIdx === 0) {
            return createCell(`Label ${rIdx + 1}`, { bold: true });
          }
          if (cfg.headerPosition === 'right' && cIdx === cCount - 1) {
            return createCell(`Label ${rIdx + 1}`, { bold: true });
          }
          return createCell('');
        })
      ),
    };
  }
  return {
    id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'table',
    title,
    visible: true,
    caption: 'Contract Schedule & Terms',
    tableStyle: { ...DEFAULT_TABLE_STYLE },
    rows: [
      [
        createCell('Item', { bold: true }),
        createCell('Details', { bold: true }),
        createCell('Amount', { bold: true, align: 'right' }),
      ],
      [createCell('Service / Rent Fee'), createCell('Standard monthly rate'), createCell('25,000 THB', { align: 'right' })],
      [createCell('Deposit'), createCell('Refundable security'), createCell('50,000 THB', { align: 'right' })],
    ],
  };
}

export const ContractsView: React.FC = () => {
  const { contractId: routeContractId, pageId: routePageId } = useParams<{
    contractId?: string;
    pageId?: string;
  }>();
  const navigate = useNavigate();
  const location = useLocation();
  const decodedRouteContractId = routeContractId ? decodeURIComponent(routeContractId) : undefined;
  const decodedRoutePageId = routePageId ? decodeURIComponent(routePageId) : undefined;
  const isPreviewRoute = Boolean(
    decodedRouteContractId && location.pathname.endsWith('/preview')
  );
  const studioMode: 'files' | 'editor' | 'preview' = isPreviewRoute
    ? 'preview'
    : decodedRouteContractId
      ? 'editor'
      : 'files';

  const buildContractEditorRoute = useCallback((docId: string, pageId?: string) => {
    const base = `/contracts/${encodeURIComponent(docId)}`;
    return pageId ? `${base}/pages/${encodeURIComponent(pageId)}` : base;
  }, []);

  const initialWorkspace = useMemo(() => loadLocalWorkspace(), []);

  const starterTemplate = useMemo(
    () =>
      initialWorkspace.templates.find((t) => t.id === initialWorkspace.defaultTemplateId) ||
      initialWorkspace.templates[0] ||
      BUILTIN_CONTRACT_TEMPLATES[0],
    [initialWorkspace]
  );

  const [contracts, setContracts] = useState<ContractDocument[]>(
    () => initialWorkspace.contracts
  );
  const [templates, setTemplates] = useState<ContractTemplate[]>(initialWorkspace.templates);
  const [defaultTemplateId, setDefaultTemplateId] = useState<string>(
    initialWorkspace.defaultTemplateId || starterTemplate.id
  );
  const [activeDocId, setActiveDocId] = useState<string>(
    () => decodedRouteContractId || initialWorkspace.contracts[0]?.id || ''
  );

  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<ContractDocument | null>(null);
  const [isWorkspaceLoading, setIsWorkspaceLoading] = useState<boolean>(
    () => initialWorkspace.contracts.length === 0
  );

  useEffect(() => {
    const onShowFiles = () => {
      if (location.pathname !== '/contracts') {
        navigate('/contracts');
      }
    };
    window.addEventListener('contracts:show-files', onShowFiles);
    return () => window.removeEventListener('contracts:show-files', onShowFiles);
  }, [location.pathname, navigate]);

  const fallbackDoc = useMemo(
    () => cloneTemplateToDocument(starterTemplate),
    [starterTemplate]
  );

  const activeDoc = useMemo(() => {
    if (decodedRouteContractId) {
      return (
        contracts.find((c) => c.id === decodedRouteContractId) ||
        contracts.find((c) => c.id === activeDocId) ||
        contracts[0] ||
        fallbackDoc
      );
    }
    return contracts.find((c) => c.id === activeDocId) || contracts[0] || fallbackDoc;
  }, [decodedRouteContractId, contracts, activeDocId, fallbackDoc]);

  const lastSyncedRouteRef = useRef<{ contractId?: string; pageId?: string }>({
    contractId: decodedRouteContractId,
    pageId: decodedRoutePageId,
  });

  // Fetch remote contracts/templates on mount
  useEffect(() => {
    let alive = true;
    fetchContractWorkspace()
      .then((ws) => {
        if (!alive) return;
        if (ws.templates.length > 0) setTemplates(ws.templates);
        if (ws.defaultTemplateId) setDefaultTemplateId(ws.defaultTemplateId);
        setContracts(ws.contracts);
        setActiveDocId((prev) => {
          if (decodedRouteContractId && ws.contracts.some((c) => c.id === decodedRouteContractId)) {
            return decodedRouteContractId;
          }
          return ws.contracts.some((c) => c.id === prev) ? prev : ws.contracts[0]?.id || '';
        });
      })
      .finally(() => {
        if (alive) setIsWorkspaceLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const [activePageId, setActivePageId] = useState<string>(() => {
    if (decodedRoutePageId && activeDoc?.pages.some((p) => p.id === decodedRoutePageId)) {
      return decodedRoutePageId;
    }
    return activeDoc?.pages[0]?.id || '';
  });
  const [activeBlockId, setActiveBlockId] = useState<string | null>(() => {
    const startPage =
      (decodedRoutePageId && activeDoc?.pages.find((p) => p.id === decodedRoutePageId)) ||
      activeDoc?.pages[0];
    return startPage?.blocks[0]?.id || null;
  });
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);

  useEffect(() => {
    if (decodedRouteContractId) {
      const matched = contracts.find((c) => c.id === decodedRouteContractId);
      if (!matched) return;
      const docChanged = matched.id !== activeDocId;
      const routeChanged =
        lastSyncedRouteRef.current.contractId !== decodedRouteContractId ||
        lastSyncedRouteRef.current.pageId !== decodedRoutePageId;
      lastSyncedRouteRef.current = {
        contractId: decodedRouteContractId,
        pageId: decodedRoutePageId,
      };
      const validRoutePage =
        decodedRoutePageId && matched.pages.some((p) => p.id === decodedRoutePageId)
          ? decodedRoutePageId
          : undefined;
      const fallbackPageId = matched.pages[0]?.id || '';

      if (docChanged) {
        const targetPageId = validRoutePage || fallbackPageId;
        const targetPage = matched.pages.find((p) => p.id === targetPageId) || matched.pages[0];
        setActiveDocId(matched.id);
        setActivePageId(targetPageId);
        setActiveBlockId(targetPage?.blocks[0]?.id || null);
        setActiveCell(null);
        setSelectionRange(null);
        setFloatingAssignPrompt(null);
      } else if (routeChanged && validRoutePage && validRoutePage !== activePageId) {
        const targetPage = matched.pages.find((p) => p.id === validRoutePage);
        setActivePageId(validRoutePage);
        setActiveBlockId(targetPage?.blocks[0]?.id || null);
        setActiveCell(null);
        setSelectionRange(null);
        setFloatingAssignPrompt(null);
      }

      if (studioMode === 'editor' && fallbackPageId && !validRoutePage) {
        navigate(buildContractEditorRoute(matched.id, fallbackPageId), { replace: true });
      }
      return;
    }
    lastSyncedRouteRef.current = { contractId: undefined, pageId: undefined };
    if (contracts.length === 0) {
      if (activeDocId !== '') setActiveDocId('');
      return;
    }
    if (activeDoc && activeDoc.id !== activeDocId) {
      setActiveDocId(activeDoc.id);
    }
  }, [
    decodedRouteContractId,
    decodedRoutePageId,
    studioMode,
    contracts,
    activeDoc,
    activeDocId,
    activePageId,
    navigate,
    buildContractEditorRoute,
  ]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('fields');
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [signPlaceOpen, setSignPlaceOpen] = useState(false);
  const [signPlaceTargetTab, setSignPlaceTargetTab] = useState<'global' | string | undefined>(undefined);
  const [focusedSignBoxId, setFocusedSignBoxId] = useState<string | null>(null);
  const signPlaceTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [pageNumbersOpen, setPageNumbersOpen] = useState(false);
  const pageNumbersTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [pageFooterOpen, setPageFooterOpen] = useState(false);
  const pageFooterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [insertTableOpen, setInsertTableOpen] = useState(false);
  const insertTableTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const fileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [pageViewMode, setPageViewMode] = useState<ContractPageViewMode>('scroll');
  const [assignDrawerOpenSignal, setAssignDrawerOpenSignal] = useState(0);
  const [blockFormatValue, setBlockFormatValue] = useState('P');
  const [inlineFontFamily, setInlineFontFamily] = useState('inherit');
  const [inlineFontSize, setInlineFontSize] = useState('14');
  const [alignMode, setAlignMode] = useState<'left' | 'center' | 'right' | 'justify'>('left');
  const [openToolbarMenu, setOpenToolbarMenu] = useState<'style' | 'size' | 'align' | null>(null);
  const [contextMenu, setContextMenu] = useState<ContractContextMenuState | null>(null);
  const toolbarCenterRef = useRef<HTMLDivElement | null>(null);
  const [isFullPage, setIsFullPage] = useState(false);

  useEffect(() => {
    if (!openToolbarMenu) return;
    const onDown = (e: MouseEvent) => {
      if (toolbarCenterRef.current && !toolbarCenterRef.current.contains(e.target as Node)) {
        setOpenToolbarMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenToolbarMenu(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openToolbarMenu]);
  const [zoom, setZoom] = useState<number>(() => {
    if (typeof window === 'undefined') return 66;
    if (window.innerWidth <= 768) return 46;
    const estCenter = window.innerWidth - 250 - 278 - 334 - 52;
    return Math.max(55, Math.min(85, Math.floor((estCenter / 794) * 100)));
  });
  const zoomRef = useRef<number>(zoom);
  const zoomExactRef = useRef<number>(zoom);
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const wheelRafRef = useRef<number | null>(null);
  const wheelDeltaRef = useRef<number>(0);
  const wheelClientRef = useRef<{ x: number; y: number } | null>(null);
  const wheelUiSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelLastUiCommitRef = useRef<number>(0);

  useEffect(() => {
    zoomRef.current = zoom;
    const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
    if (!canvasEl?.dataset.wheelZoomActive && Math.round(zoomExactRef.current) !== zoom) {
      zoomExactRef.current = zoom;
    }
  }, [zoom]);

  const computeFitZoom = useCallback(() => {
    if (typeof window === 'undefined') return 66;
    if (window.innerWidth <= 768) {
      return Math.max(38, Math.min(54, Math.floor(((window.innerWidth - 28) / 794) * 100)));
    }
    const canvasEl = document.querySelector('.contract-canvas-scroll');
    const avail = canvasEl ? canvasEl.clientWidth - 48 : window.innerWidth - 250 - 278 - 334 - 48;
    return Math.max(55, Math.min(90, Math.floor((avail / 794) * 100)));
  }, []);

  const syncScrollAndScaleDom = useCallback(
    (prevScale: number, nextScale: number, clientX?: number, clientY?: number) => {
      const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
      if (!canvasEl) return;

      const rect = canvasEl.getBoundingClientRect();
      const prevScrollLeft = canvasEl.scrollLeft;
      const prevScrollTop = canvasEl.scrollTop;
      const anchorX =
        clientX !== undefined && clientX >= rect.left && clientX <= rect.right
          ? clientX - rect.left
          : rect.width / 2;
      const anchorY =
        clientY !== undefined && clientY >= rect.top && clientY <= rect.bottom
          ? clientY - rect.top
          : rect.height / 2;

      const ratio = nextScale / (prevScale || 1);
      const nextTop = (prevScrollTop + anchorY - 20) * ratio + 20 - anchorY;
      const nextWidth = 794 * nextScale;
      const availW = canvasEl.clientWidth - 48;
      const nextLeft =
        nextWidth <= availW ? 0 : (prevScrollLeft + anchorX - 24) * ratio + 24 - anchorX;

      canvasEl.style.setProperty('--contract-scale', String(nextScale));
      canvasEl.scrollTop = Math.max(0, nextTop);
      canvasEl.scrollLeft = Math.max(0, nextLeft);
    },
    []
  );

  const applyZoom = useCallback(
    (nextFloat: number, clientX?: number, clientY?: number) => {
      const clampedFloat = Math.max(35, Math.min(200, nextFloat));
      const prevScale = (zoomExactRef.current || zoomRef.current || 100) / 100;
      zoomExactRef.current = clampedFloat;
      const nextInt = Math.round(clampedFloat);
      const nextScale = nextInt / 100;
      if (nextInt === zoomRef.current) return;
      zoomRef.current = nextInt;

      const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
      if (canvasEl) delete canvasEl.dataset.wheelZoomActive;
      syncScrollAndScaleDom(prevScale, nextScale, clientX, clientY);
      setZoom(nextInt);
    },
    [syncScrollAndScaleDom]
  );
  const [mobilePane, setMobilePane] = useState<'canvas' | 'assign' | 'structure' | 'tools'>('canvas');
  const mobilePaneRef = useRef(mobilePane);
  mobilePaneRef.current = mobilePane;
  const [exportingType, setExportingType] = useState<'pdf' | 'docx' | null>(null);

  // Undo/Redo stacks (ref-backed so global Ctrl+Z / Cmd+Z always sees fresh snapshots)
  type ContractHistorySnapshot = {
    contracts: ContractDocument[];
    activeDocId: string;
    activePageId: string;
    activeBlockId: string | null;
  };
  type HistoryMode = boolean | string;

  const undoStackRef = useRef<ContractHistorySnapshot[]>([]);
  const redoStackRef = useRef<ContractHistorySnapshot[]>([]);
  const lastHistoryGroupRef = useRef<{ key: string; ts: number } | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const contractsRef = useRef(contracts);
  contractsRef.current = contracts;
  const activeDocIdRef = useRef(activeDoc.id);
  activeDocIdRef.current = activeDoc.id;
  const activePageIdRef = useRef(activePageId);
  activePageIdRef.current = activePageId;
  const activeBlockIdRef = useRef(activeBlockId);
  activeBlockIdRef.current = activeBlockId;

  // Selection & Table cell state
  const [cursorTarget, setCursorTarget] = useState<SelectionCursorTarget | null>(null);
  const [activeCell, setActiveCell] = useState<{ row: number; col: number } | null>(null);
  const [selectionRange, setSelectionRange] = useState<TableSelectionRange | null>(null);
  const [rangeSelectMode, setRangeSelectMode] = useState(false);
  const [floatingAssignPrompt, setFloatingAssignPrompt] = useState<{
    text: string;
    top: number;
    left: number;
  } | null>(null);

  const savedRangeRef = useRef<Range | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!activeDoc) return;
    if (!activeDoc.pages.some((p) => p.id === activePageId)) {
      setActivePageId(activeDoc.pages[0]?.id || '');
      setActiveBlockId(activeDoc.pages[0]?.blocks[0]?.id || null);
    }
  }, [activeDoc, activePageId]);

  // Responsive zoom adjust on resize for small & desktop viewports
  useEffect(() => {
    const onResize = () => {
      setZoom(computeFitZoom());
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [computeFitZoom]);

  useEffect(() => {
    if (studioMode === 'files' && isFullPage) {
      setIsFullPage(false);
      return;
    }
    if (studioMode !== 'editor') return;
    const raf = requestAnimationFrame(() => {
      applyZoom(computeFitZoom());
    });
    return () => cancelAnimationFrame(raf);
  }, [isFullPage, studioMode, computeFitZoom, applyZoom]);

  // Canva-style 60fps Command/Ctrl + Scroll & pinch zoom in/out
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (studioModeRef.current !== 'editor') return;
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.contract-studio-root')) return;

      e.preventDefault();
      e.stopPropagation();

      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (rawDelta === 0) return;

      const normalized =
        e.deltaMode === 1 ? rawDelta * 24 : e.deltaMode === 2 ? rawDelta * 120 : rawDelta;
      const sensitivity = e.ctrlKey && !e.metaKey ? 0.45 : 0.14;
      const deltaPercent = Math.max(-10, Math.min(10, -normalized * sensitivity));

      wheelDeltaRef.current += deltaPercent;
      wheelClientRef.current = { x: e.clientX, y: e.clientY };

      if (!wheelRafRef.current) {
        wheelRafRef.current = requestAnimationFrame(() => {
          wheelRafRef.current = null;
          const pending = wheelDeltaRef.current;
          wheelDeltaRef.current = 0;
          if (pending === 0) return;

          const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
          if (canvasEl) canvasEl.dataset.wheelZoomActive = '1';

          const prevFloat = zoomExactRef.current;
          const nextFloat = Math.max(35, Math.min(200, prevFloat + pending));
          zoomExactRef.current = nextFloat;

          const anchor = wheelClientRef.current;
          syncScrollAndScaleDom(prevFloat / 100, nextFloat / 100, anchor?.x, anchor?.y);

          const now = performance.now();
          const rounded = Math.round(nextFloat);
          if (now - wheelLastUiCommitRef.current >= 75 && rounded !== zoomRef.current) {
            wheelLastUiCommitRef.current = now;
            zoomRef.current = rounded;
            setZoom(rounded);
          }

          if (wheelUiSyncTimerRef.current) clearTimeout(wheelUiSyncTimerRef.current);
          wheelUiSyncTimerRef.current = setTimeout(() => {
            const el = document.querySelector<HTMLElement>('.contract-canvas-scroll');
            if (el) delete el.dataset.wheelZoomActive;
            const finalInt = Math.round(zoomExactRef.current);
            zoomRef.current = finalInt;
            setZoom(finalInt);
          }, 120);
        });
      }
    };

    window.addEventListener('wheel', onWheel, { passive: false, capture: true });

    // Mobile two-finger pinch-to-zoom at 60fps on the contract editor canvas
    let pinchStartDist = 0;
    let pinchStartZoom = 100;
    let pinchMid: { x: number; y: number } | null = null;
    let pinchActive = false;

    const getTouchDist = (t: TouchList) =>
      Math.hypot(t[1].clientX - t[0].clientX, t[1].clientY - t[0].clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (studioModeRef.current !== 'editor' || mobilePaneRef.current !== 'canvas') return;
      if (e.touches.length !== 2) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.contract-canvas-scroll')) return;
      const dist = getTouchDist(e.touches);
      if (dist < 10) return;
      pinchActive = true;
      pinchStartDist = dist;
      pinchStartZoom = zoomExactRef.current || zoomRef.current || 100;
      pinchMid = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
      if (canvasEl) canvasEl.dataset.wheelZoomActive = '1';
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pinchActive || e.touches.length !== 2) return;
      e.preventDefault();
      const dist = getTouchDist(e.touches);
      if (pinchStartDist <= 0) return;
      const nextFloat = Math.max(35, Math.min(200, pinchStartZoom * (dist / pinchStartDist)));
      const prevFloat = zoomExactRef.current || pinchStartZoom;
      zoomExactRef.current = nextFloat;
      pinchMid = {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      };
      syncScrollAndScaleDom(prevFloat / 100, nextFloat / 100, pinchMid.x, pinchMid.y);

      const now = performance.now();
      const rounded = Math.round(nextFloat);
      if (now - wheelLastUiCommitRef.current >= 75 && rounded !== zoomRef.current) {
        wheelLastUiCommitRef.current = now;
        zoomRef.current = rounded;
        setZoom(rounded);
      }
    };

    const endPinch = () => {
      if (!pinchActive) return;
      pinchActive = false;
      pinchStartDist = 0;
      const canvasEl = document.querySelector<HTMLElement>('.contract-canvas-scroll');
      if (canvasEl) delete canvasEl.dataset.wheelZoomActive;
      const finalInt = Math.round(zoomExactRef.current);
      zoomRef.current = finalInt;
      setZoom(finalInt);
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    window.addEventListener('touchend', endPinch, { passive: true, capture: true });
    window.addEventListener('touchcancel', endPinch, { passive: true, capture: true });

    return () => {
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('touchstart', onTouchStart, true);
      window.removeEventListener('touchmove', onTouchMove, true);
      window.removeEventListener('touchend', endPinch, true);
      window.removeEventListener('touchcancel', endPinch, true);
      if (wheelRafRef.current) cancelAnimationFrame(wheelRafRef.current);
      if (wheelUiSyncTimerRef.current) clearTimeout(wheelUiSyncTimerRef.current);
    };
  }, [syncScrollAndScaleDom]);

  const persistDocumentDebounced = useCallback(
    (nextDoc: ContractDocument, allContracts: ContractDocument[]) => {
      saveLocalWorkspace({ contracts: allContracts });
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(async () => {
        await saveContractDraftRemote(nextDoc);
      }, 550);
    },
    []
  );

  const pushHistorySnapshot = useCallback((historyMode: HistoryMode = true) => {
    if (historyMode === false) return;
    const now = Date.now();
    if (typeof historyMode === 'string') {
      const prev = lastHistoryGroupRef.current;
      if (prev && prev.key === historyMode && now - prev.ts <= 900) {
        lastHistoryGroupRef.current = { key: historyMode, ts: now };
        return;
      }
      lastHistoryGroupRef.current = { key: historyMode, ts: now };
    } else {
      lastHistoryGroupRef.current = null;
    }

    const snap: ContractHistorySnapshot = {
      contracts: contractsRef.current,
      activeDocId: activeDocIdRef.current,
      activePageId: activePageIdRef.current,
      activeBlockId: activeBlockIdRef.current,
    };
    undoStackRef.current = [...undoStackRef.current.slice(-59), snap];
    redoStackRef.current = [];
    setUndoCount(undoStackRef.current.length);
    setRedoCount(0);
  }, []);

  const updateActiveDoc = useCallback(
    (updater: (prev: ContractDocument) => ContractDocument, historyMode: HistoryMode = true) => {
      const prevList = contractsRef.current;
      const idx = prevList.findIndex((c) => c.id === activeDocIdRef.current);
      if (idx === -1) return;
      const current = prevList[idx];
      pushHistorySnapshot(historyMode);

      const next = { ...updater(current), updatedAt: Date.now() };
      const nextList = [...prevList];
      nextList[idx] = next;
      contractsRef.current = nextList;
      setContracts(nextList);
      persistDocumentDebounced(next, nextList);
    },
    [persistDocumentDebounced, pushHistorySnapshot]
  );

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const prevSnapshot = stack[stack.length - 1];
    const currentSnapshot: ContractHistorySnapshot = {
      contracts: contractsRef.current,
      activeDocId: activeDocIdRef.current,
      activePageId: activePageIdRef.current,
      activeBlockId: activeBlockIdRef.current,
    };

    undoStackRef.current = stack.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current.slice(-59), currentSnapshot];
    lastHistoryGroupRef.current = null;

    contractsRef.current = prevSnapshot.contracts;
    setContracts(prevSnapshot.contracts);
    setActiveDocId(prevSnapshot.activeDocId);
    setActivePageId(prevSnapshot.activePageId);
    setActiveBlockId(prevSnapshot.activeBlockId);
    setConfirmRemove(null);
    setFloatingAssignPrompt(null);
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);

    const restoredDoc =
      prevSnapshot.contracts.find((c) => c.id === prevSnapshot.activeDocId) ||
      prevSnapshot.contracts[0];
    if (restoredDoc) {
      persistDocumentDebounced(restoredDoc, prevSnapshot.contracts);
      if (studioMode === 'editor') {
        navigate(buildContractEditorRoute(restoredDoc.id, prevSnapshot.activePageId), { replace: true });
      }
    } else {
      saveLocalWorkspace({ contracts: prevSnapshot.contracts });
    }
  }, [persistDocumentDebounced, studioMode, navigate, buildContractEditorRoute]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const nextSnapshot = stack[stack.length - 1];
    const currentSnapshot: ContractHistorySnapshot = {
      contracts: contractsRef.current,
      activeDocId: activeDocIdRef.current,
      activePageId: activePageIdRef.current,
      activeBlockId: activeBlockIdRef.current,
    };

    redoStackRef.current = stack.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current.slice(-59), currentSnapshot];
    lastHistoryGroupRef.current = null;

    contractsRef.current = nextSnapshot.contracts;
    setContracts(nextSnapshot.contracts);
    setActiveDocId(nextSnapshot.activeDocId);
    setActivePageId(nextSnapshot.activePageId);
    setActiveBlockId(nextSnapshot.activeBlockId);
    setConfirmRemove(null);
    setFloatingAssignPrompt(null);
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);

    const restoredDoc =
      nextSnapshot.contracts.find((c) => c.id === nextSnapshot.activeDocId) ||
      nextSnapshot.contracts[0];
    if (restoredDoc) {
      persistDocumentDebounced(restoredDoc, nextSnapshot.contracts);
    } else {
      saveLocalWorkspace({ contracts: nextSnapshot.contracts });
    }
  }, [persistDocumentDebounced]);

  // Global keyboard shortcuts: Ctrl+A / Cmd+A (Select inside doc only) & Ctrl+Z / Cmd+Z (Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      const targetEl = e.target as HTMLElement | null;
      const activeEl = (document.activeElement as HTMLElement | null) || targetEl;

      if (key === 'a' && !e.shiftKey) {
        if (
          activeEl &&
          (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
        ) {
          return;
        }

        e.preventDefault();
        e.stopPropagation();

        const focusedEditable = activeEl?.closest(
          '[data-block-editor-id], [data-cell-editor-id]'
        ) as HTMLElement | null;
        const activeBlockEditor =
          !focusedEditable && activeBlockIdRef.current
            ? document.querySelector<HTMLElement>(
                `[data-block-editor-id="${activeBlockIdRef.current}"]`
              )
            : null;
        const docContentTarget =
          focusedEditable ||
          activeBlockEditor ||
          (activeEl?.closest('.contract-canvas-scroll')
            ? document.querySelector<HTMLElement>('.contract-canvas-scroll .contract-paper-blocks')
            : null);

        if (docContentTarget) {
          try {
            if (
              docContentTarget.hasAttribute('contenteditable') &&
              document.activeElement !== docContentTarget
            ) {
              docContentTarget.focus({ preventScroll: true });
            }
            const range = document.createRange();
            range.selectNodeContents(docContentTarget);
            const sel = window.getSelection();
            if (sel) {
              sel.removeAllRanges();
              sel.addRange(range);
              savedRangeRef.current = range.cloneRange();
              const blockIdAttr = docContentTarget.getAttribute('data-block-editor-id');
              if (blockIdAttr) {
                setCursorTarget({
                  blockId: blockIdAttr,
                  blockType: 'text',
                  selectedText: sel.toString().trim(),
                });
              }
            }
          } catch {
            // Ignore selection errors
          }
        }
        return;
      }

      if (studioModeRef.current === 'editor' && (key === '=' || key === '+' || key === '-' || key === '_' || key === '0')) {
        e.preventDefault();
        e.stopPropagation();
        if (key === '0') {
          applyZoom(computeFitZoom());
        } else if (key === '=' || key === '+') {
          applyZoom(zoomRef.current + 10);
        } else {
          applyZoom(zoomRef.current - 10);
        }
        return;
      }

        if (key === '\\') {
          e.preventDefault();
          e.stopPropagation();
          handleExecFormat('removeFormat');
          return;
        }
        if (key === 'f' && e.shiftKey && studioModeRef.current !== 'files') {
          e.preventDefault();
          e.stopPropagation();
          setIsFullPage((v) => !v);
          return;
        }
        if (key !== 'z' && key !== 'y') return;

      if (
        targetEl &&
        targetEl.closest(
          '.contract-picker-search-wrap, .contract-files-search-wrap, .contract-file-rename-input, [data-native-undo="true"]'
        )
      ) {
        return;
      }

      const isRedo = (key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey);
      if (isRedo) {
        if (redoStackRef.current.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
      } else {
        if (undoStackRef.current.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        handleUndo();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [handleUndo, handleRedo, applyZoom, computeFitZoom]);

  const activePage = useMemo(
    () => activeDoc.pages.find((p) => p.id === activePageId) || activeDoc.pages[0],
    [activeDoc, activePageId]
  );

  const activeTableBlock = useMemo<ContractTableBlock | null>(() => {
    if (!activePage || !activeBlockId) return null;
    const blk = activePage.blocks.find((b) => b.id === activeBlockId);
    return blk && blk.type === 'table' ? blk : null;
  }, [activePage, activeBlockId]);

  const handleSelectionCapture = useCallback(
    (target: SelectionCursorTarget, range: Range | null, selectedText: string) => {
      setCursorTarget(target);
      savedRangeRef.current = range;
      setActiveCell(target.blockType === 'table' && target.cellCoord ? target.cellCoord : null);

      if (target.blockType === 'text' && range) {
        const container =
          range.startContainer.nodeType === 1
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement;
        const blockTagEl = container?.closest('h1, h2, h3, ul, ol, p');
        const tag = blockTagEl?.tagName?.toUpperCase();
        if (tag === 'H1' || tag === 'H2') setBlockFormatValue('H2');
        else if (tag === 'H3') setBlockFormatValue('H3');
        else if (tag === 'UL') setBlockFormatValue('UL');
        else if (tag === 'OL') setBlockFormatValue('OL');
        else setBlockFormatValue('P');

        if (container) {
          const cs = window.getComputedStyle(container);
          const computedPx = Math.round(parseFloat(cs.fontSize));
          if (computedPx >= 8 && computedPx <= 72) {
            setInlineFontSize(String(computedPx));
          }
          const inlineStyled = container.closest('[style*="font-family"]') as HTMLElement | null;
          if (inlineStyled?.style?.fontFamily) {
            const ffLower = inlineStyled.style.fontFamily.toLowerCase();
            const matchedFont = INLINE_FONT_OPTIONS.find(
              (o) => o.value !== 'inherit' && ffLower.includes(o.label.toLowerCase())
            );
            setInlineFontFamily(matchedFont ? matchedFont.value : 'inherit');
          } else {
            setInlineFontFamily('inherit');
          }
          const rawAlign = cs.textAlign;
          if (rawAlign === 'center' || rawAlign === 'right' || rawAlign === 'justify') {
            setAlignMode(rawAlign);
          } else {
            setAlignMode('left');
          }
        }
      }

      if (range && selectedText.length >= 2) {
        const rect = range.getBoundingClientRect();
        if (rect.width > 0) {
          setFloatingAssignPrompt({
            text: selectedText,
            top: Math.max(8, rect.top - 42),
            left: Math.min(window.innerWidth - 200, Math.max(12, rect.left)),
          });
          return;
        }
      }
      setFloatingAssignPrompt(null);
    },
    []
  );

  // Inserts {{fieldKey}} into the active text editor caret/selection OR active table cell OR end of active block
  const insertFieldTokenAtTarget = useCallback(
    (field: ContractField, fieldsUpdater?: (prevFields: ContractField[]) => ContractField[]) => {
      // Case 1: Active table cell (insert cleanly at saved cursor position if present, else append)
      if (activeTableBlock && activeCell) {
        const cellId = `${activeTableBlock.id}:${activeCell.row}:${activeCell.col}`;
        const cellEl = document.querySelector<HTMLElement>(`[data-cell-editor-id="${cellId}"]`);
        if (cellEl && savedRangeRef.current && cellEl.contains(savedRangeRef.current.commonAncestorContainer)) {
          const range = savedRangeRef.current.cloneRange();
          const existingTok = (
            range.startContainer.nodeType === Node.ELEMENT_NODE
              ? (range.startContainer as HTMLElement)
              : range.startContainer.parentElement
          )?.closest('[data-token-key]');
          if (existingTok && cellEl.contains(existingTok)) {
            range.setStartAfter(existingTok);
            range.collapse(true);
          }
          const tmp = document.createElement('div');
          tmp.innerHTML = hydrateEditorHtml(`{{${field.key}}}`, [field]);
          const chipNode = tmp.firstElementChild;
          if (chipNode) {
            range.deleteContents();
            range.insertNode(chipNode);
            const space = document.createTextNode(' ');
            chipNode.after(space);
            const nextRange = document.createRange();
            nextRange.setStartAfter(space);
            nextRange.collapse(true);
            savedRangeRef.current = nextRange;
            const nextCellText = serializeCellHtml(cellEl.innerHTML);
            updateActiveDoc((prev) => ({
              ...prev,
              fields: fieldsUpdater ? fieldsUpdater(prev.fields) : prev.fields,
              pages: prev.pages.map((p) =>
                p.id !== activePage.id
                  ? p
                  : {
                      ...p,
                      blocks: p.blocks.map((b) => {
                        if (b.id !== activeTableBlock.id || b.type !== 'table') return b;
                        return {
                          ...b,
                          rows: b.rows.map((r, rIdx) =>
                            r.map((cell, cIdx) =>
                              rIdx === activeCell.row && cIdx === activeCell.col
                                ? { ...cell, text: nextCellText }
                                : cell
                            )
                          ),
                        };
                      }),
                    }
              ),
            }));
            setFloatingAssignPrompt(null);
            return;
          }
        }

        updateActiveDoc((prev) => ({
          ...prev,
          fields: fieldsUpdater ? fieldsUpdater(prev.fields) : prev.fields,
          pages: prev.pages.map((p) =>
            p.id !== activePage.id
              ? p
              : {
                  ...p,
                  blocks: p.blocks.map((b) => {
                    if (b.id !== activeTableBlock.id || b.type !== 'table') return b;
                    const nextRows = b.rows.map((r, rIdx) =>
                      r.map((cell, cIdx) => {
                        if (rIdx !== activeCell.row || cIdx !== activeCell.col) return cell;
                        const existing = cell.text.trim();
                        return {
                          ...cell,
                          text: existing ? `${existing} {{${field.key}}}` : `{{${field.key}}}`,
                        };
                      })
                    );
                    return { ...b, rows: nextRows };
                  }),
                }
          ),
        }));
        return;
      }

      // Case 2: Text block with live saved Range between words or selected text
      const targetBlockId =
        cursorTarget?.blockType === 'text'
          ? cursorTarget.blockId
          : activePage?.blocks.find((b) => b.id === activeBlockId && b.type === 'text')?.id ||
            activePage?.blocks.find((b) => b.type === 'text')?.id;

      if (!targetBlockId) {
        if (fieldsUpdater) {
          updateActiveDoc((prev) => ({ ...prev, fields: fieldsUpdater(prev.fields) }));
        }
        return;
      }

      const editorEl = document.querySelector<HTMLElement>(
        `[data-block-editor-id="${targetBlockId}"]`
      );

      if (editorEl && savedRangeRef.current && editorEl.contains(savedRangeRef.current.commonAncestorContainer)) {
        const range = savedRangeRef.current.cloneRange();
        const existingTok = (
          range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as HTMLElement)
            : range.startContainer.parentElement
        )?.closest('[data-token-key]');
        if (existingTok && editorEl.contains(existingTok)) {
          range.setStartAfter(existingTok);
          range.collapse(true);
        }
        const tmp = document.createElement('div');
        tmp.innerHTML = hydrateEditorHtml(`{{${field.key}}}`, [field]);
        const chipNode = tmp.firstElementChild;
        if (chipNode) {
          range.deleteContents();
          range.insertNode(chipNode);
          // Add single breakable space after inserted pill for clean text flow
          const space = document.createTextNode(' ');
          chipNode.after(space);

          // Bookmark caret position after re-hydration
          const nextTokenIdx = Array.from(
            editorEl.querySelectorAll('[data-token-key]')
          ).indexOf(chipNode);

          const nextSerialized = serializeEditorHtml(editorEl.innerHTML);
          updateActiveDoc((prev) => ({
            ...prev,
            fields: fieldsUpdater ? fieldsUpdater(prev.fields) : prev.fields,
            pages: prev.pages.map((p) =>
              p.id !== activePage.id
                ? p
                : {
                    ...p,
                    blocks: p.blocks.map((b) =>
                      b.id === targetBlockId && b.type === 'text'
                        ? { ...b, contentHtml: nextSerialized }
                        : b
                    ),
                  }
            ),
          }));

          requestAnimationFrame(() => {
            const freshEl = document.querySelector<HTMLElement>(
              `[data-block-editor-id="${targetBlockId}"]`
            );
            const insertedTok =
              freshEl && nextTokenIdx >= 0
                ? freshEl.querySelectorAll('[data-token-key]')[nextTokenIdx]
                : null;
            if (insertedTok) {
              const restored = document.createRange();
              const nextSib = insertedTok.nextSibling;
              if (nextSib && nextSib.nodeType === Node.TEXT_NODE) {
                restored.setStart(nextSib, Math.min(1, nextSib.textContent?.length || 0));
              } else {
                restored.setStartAfter(insertedTok);
              }
              restored.collapse(true);
              savedRangeRef.current = restored;
            }
          });
          setFloatingAssignPrompt(null);
          return;
        }
      }

      // Case 3: Fallback — append token cleanly at the end of the active text block
      updateActiveDoc((prev) => ({
        ...prev,
        fields: fieldsUpdater ? fieldsUpdater(prev.fields) : prev.fields,
        pages: prev.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                blocks: p.blocks.map((b) => {
                  if (b.id !== targetBlockId || b.type !== 'text') return b;
                  return {
                    ...b,
                    contentHtml: `${b.contentHtml}<p>{{${field.key}}}</p>`,
                  };
                }),
              }
        ),
      }));
      setFloatingAssignPrompt(null);
    },
    [
      activeTableBlock,
      activeCell,
      cursorTarget,
      activePage,
      activeBlockId,
      updateActiveDoc,
    ]
  );

  const handleCreateAndInsertField = (
    label: string,
    type: ContractFieldType,
    initialValue: string
  ) => {
    const trimmedLabel = label.trim();
    const baseKey = normalizeFieldKey(trimmedLabel);
    const usedKeySet = new Set(collectReferencedKeys(activeDoc.pages));

    // Reuse an orphaned unused field matching this label/key instead of spawning duplicate entries
    const existingUnused = activeDoc.fields.find(
      (f) =>
        !usedKeySet.has(f.key) &&
        (f.label.trim().toLowerCase() === trimmedLabel.toLowerCase() || f.key === baseKey)
    );

    if (existingUnused) {
      const reusedField: ContractField = {
        ...existingUnused,
        label: trimmedLabel,
        type,
        value: type === 'list' ? '' : initialValue,
        listItems:
          type === 'list'
            ? initialValue
              ? [initialValue]
              : existingUnused.listItems?.length
                ? existingUnused.listItems
                : ['New item 1']
            : undefined,
      };

      insertFieldTokenAtTarget(reusedField, (prevFields) =>
        prevFields
          .filter(
            (f) =>
              f.id === existingUnused.id ||
              usedKeySet.has(f.key) ||
              f.label.trim().toLowerCase() !== trimmedLabel.toLowerCase()
          )
          .map((f) => (f.id === existingUnused.id ? reusedField : f))
      );
      setFocusedFieldKey(reusedField.key);
      return;
    }

    let uniqueKey = baseKey;
    let suffix = 2;
    while (activeDoc.fields.some((f) => f.key === uniqueKey)) {
      uniqueKey = `${baseKey}_${suffix++}`;
    }

    const newField: ContractField = {
      id: `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: uniqueKey,
      label: trimmedLabel,
      type,
      value: type === 'list' ? '' : initialValue,
      listItems: type === 'list' ? (initialValue ? [initialValue] : ['New item 1']) : undefined,
    };

    insertFieldTokenAtTarget(newField, (prevFields) => [newField, ...prevFields]);
    setFocusedFieldKey(newField.key);
  };

  type RemoveConfirmState = { scope: 'document' | 'sidebar'; field: ContractField };
  const [confirmRemove, setConfirmRemove] = useState<RemoveConfirmState | null>(null);

  useEffect(() => {
    if (!isFullPage) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (
        signPlaceOpen ||
        pageNumbersOpen ||
        pageFooterOpen ||
        insertTableOpen ||
        fileMenuOpen ||
        openToolbarMenu ||
        contextMenu ||
        confirmRemove ||
        confirmDeleteDoc
      ) {
        return;
      }
      setIsFullPage(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [
    isFullPage,
    signPlaceOpen,
    pageNumbersOpen,
    pageFooterOpen,
    insertTableOpen,
    fileMenuOpen,
    openToolbarMenu,
    contextMenu,
    confirmRemove,
    confirmDeleteDoc,
  ]);

  const referencedKeys = useMemo(() => {
    const extra = [
      activeDoc.style.showFooter ? activeDoc.style.footerText : '',
      collectAllDocSignPlaceText(activeDoc),
    ]
      .filter(Boolean)
      .join(' ');
    return collectReferencedKeys(activeDoc.pages, extra || undefined);
  }, [activeDoc]);

  const handleQuickAssignFromSelection = () => {
    if (!floatingAssignPrompt) return;
    setInspectorTab('fields');
    setAssignDrawerOpenSignal((s) => s + 1);
    setFloatingAssignPrompt(null);
    if (window.innerWidth <= 768) {
      setMobilePane('assign');
    }
  };

  const handleInsertExistingFieldAtCursor = (fieldKey: string) => {
    const field = activeDoc.fields.find((f) => f.key === fieldKey);
    if (!field) return;
    insertFieldTokenAtTarget(field);
  };

  const handleUpdateField = (fieldId: string, patch: Partial<ContractField>) => {
    updateActiveDoc(
      (prev) => ({
        ...prev,
        fields: prev.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
      }),
      `field:${fieldId}`
    );
  };

  const handleAssignFieldToFooter = (
    payload: { existingKey?: string; label?: string; value?: string },
    selStart: number,
    selEnd: number
  ) => {
    let focusKey = payload.existingKey || '';
    updateActiveDoc((prev) => {
      let nextFields = prev.fields;
      let tokenKey = payload.existingKey || '';

      if (!tokenKey) {
        const cleanLabel = (payload.label || '').trim() || 'Footer Field';
        const val = payload.value !== undefined ? payload.value : cleanLabel;
        const usedKeys = new Set(
          collectReferencedKeys(
            prev.pages,
            [
              prev.style.showFooter ? prev.style.footerText : '',
              collectAllDocSignPlaceText(prev),
            ]
              .filter(Boolean)
              .join(' ') || undefined
          )
        );
        const reusable = prev.fields.find(
          (f) =>
            !usedKeys.has(f.key) &&
            f.label.trim().toLowerCase() === cleanLabel.toLowerCase()
        );
        if (reusable) {
          tokenKey = reusable.key;
          nextFields = prev.fields.map((f) =>
            f.id === reusable.id && val ? { ...f, value: val } : f
          );
        } else {
          let candidate = normalizeFieldKey(cleanLabel);
          let n = 2;
          while (prev.fields.some((f) => f.key === candidate)) {
            candidate = `${normalizeFieldKey(cleanLabel)}_${n++}`;
          }
          tokenKey = candidate;
          const newField: ContractField = {
            id: `fld_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            key: candidate,
            label: cleanLabel,
            type: 'text',
            value: val,
          };
          nextFields = [...prev.fields, newField];
        }
      }

      focusKey = tokenKey;
      const src = prev.style.footerText || '';
      const safeStart = Math.max(0, Math.min(src.length, selStart));
      const safeEnd = Math.max(safeStart, Math.min(src.length, selEnd));
      const nextFooter = `${src.slice(0, safeStart)}{{${tokenKey}}}${src.slice(safeEnd)}`;

      return {
        ...prev,
        fields: nextFields,
        style: {
          ...prev.style,
          showFooter: true,
          footerText: nextFooter,
        },
      };
    });

    if (focusKey) {
      setFocusedFieldKey(focusKey);
      setInspectorTab('fields');
    }
  };

  const handleDeleteField = (fieldId: string, removeFromSidebar = true) => {
    updateActiveDoc((prev) => {
      const target = prev.fields.find((f) => f.id === fieldId);
      const nextFields = removeFromSidebar ? prev.fields.filter((f) => f.id !== fieldId) : prev.fields;
      if (!target) return { ...prev, fields: nextFields };

      const plainReplacement =
        target.type === 'list'
          ? (target.listItems || []).filter((x) => x.trim()).join(', ')
          : target.value || '';

      return {
        ...prev,
        fields: nextFields,
        style: prev.style.footerText
          ? {
              ...prev.style,
              footerText: replaceFieldTokens(
                prev.style.footerText,
                target.key,
                plainReplacement
              ),
            }
          : prev.style,
        pages: prev.pages.map((p) => ({
          ...p,
          blocks: p.blocks.map((b) => {
            if (b.type === 'text') {
              const cleaned = replaceFieldTokens(
                serializeEditorHtml(b.contentHtml),
                target.key,
                escapeHtml(plainReplacement)
              );
              return { ...b, contentHtml: cleaned };
            }
            if (b.type === 'table') {
              return {
                ...b,
                rows: b.rows.map((r) =>
                  r.map((cell) => ({
                    ...cell,
                    text: replaceFieldTokens(cell.text, target.key, plainReplacement),
                  }))
                ),
              };
            }
            return b;
          }),
        })),
      };
    });
  };

  const handleClearUnusedFields = () => {
    const extra = [
      activeDoc.style.showFooter ? activeDoc.style.footerText : '',
      collectAllDocSignPlaceText(activeDoc),
    ]
      .filter(Boolean)
      .join(' ');
    const used = new Set(
      collectReferencedKeys(activeDoc.pages, extra || undefined)
    );
    updateActiveDoc((prev) => ({
      ...prev,
      fields: prev.fields.filter((f) => used.has(f.key)),
    }));
  };

  const handleAddBlock = (
    pageId: string,
    type: 'text' | 'table',
    afterBlockId?: string,
    tableConfig?: NewTableConfig
  ) => {
    const newBlock: ContractBlock =
      type === 'table'
        ? createDefaultTableBlock(
            `Table ${activePage.blocks.filter((b) => b.type === 'table').length + 1}`,
            tableConfig
          )
        : {
            id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'text',
            title: `Section ${activePage.blocks.length + 1}`,
            visible: true,
            contentHtml: `<h3>New Contract Section</h3><p>Enter paragraph details or place assigned fields anywhere between words.</p>`,
          };

    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== pageId) return p;
        if (!afterBlockId) return { ...p, blocks: [...p.blocks, newBlock] };
        const idx = p.blocks.findIndex((b) => b.id === afterBlockId);
        const copy = [...p.blocks];
        copy.splice(idx + 1, 0, newBlock);
        return { ...p, blocks: copy };
      }),
    }));
    setActiveBlockId(newBlock.id);
    if (type === 'table') {
      setInspectorTab('table');
    }
  };

  const handleMoveBlock = (pageId: string, blockId: string, dir: -1 | 1) => {
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== pageId) return p;
        const idx = p.blocks.findIndex((b) => b.id === blockId);
        const target = idx + dir;
        if (idx === -1 || target < 0 || target >= p.blocks.length) return p;
        const copy = [...p.blocks];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        return { ...p, blocks: copy };
      }),
    }));
  };

  const handleDuplicateBlock = (pageId: string, blockId: string) => {
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== pageId) return p;
        const idx = p.blocks.findIndex((b) => b.id === blockId);
        if (idx === -1) return p;
        const clone = JSON.parse(JSON.stringify(p.blocks[idx])) as ContractBlock;
        clone.id = `${clone.type}_${Date.now()}`;
        clone.title = `${clone.title} (Copy)`;
        const copy = [...p.blocks];
        copy.splice(idx + 1, 0, clone);
        return { ...p, blocks: copy };
      }),
    }));
  };

  const handleDeleteBlock = (pageId: string, blockId: string) => {
    const targetPage = activeDoc.pages.find((p) => p.id === pageId);
    if (!targetPage || targetPage.blocks.length <= 1) return;
    if (!targetPage.blocks.some((b) => b.id === blockId)) return;
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== pageId || p.blocks.length <= 1) return p;
        return { ...p, blocks: p.blocks.filter((b) => b.id !== blockId) };
      }),
    }));
    if (activeBlockIdRef.current === blockId) {
      setActiveBlockId(null);
      setActiveCell(null);
      setSelectionRange(null);
      setCursorTarget(null);
    }
  };

  const handleDeletePage = (pid: string) => {
    if (activeDoc.pages.length <= 1) return;
    const delIdx = activeDoc.pages.findIndex((p) => p.id === pid);
    const remainingPages = activeDoc.pages.filter((p) => p.id !== pid);
    const fallbackPage =
      remainingPages[Math.min(Math.max(0, delIdx), remainingPages.length - 1)] ||
      remainingPages[0];
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages
        .filter((p) => p.id !== pid)
        .map((p, idx) =>
          !p.title?.trim() || /^Page\s+\d+$/i.test(p.title.trim())
            ? { ...p, title: `Page ${idx + 1}` }
            : p
        ),
    }));
    if (pid === activePage.id && fallbackPage) {
      setActivePageId(fallbackPage.id);
      setActiveBlockId(fallbackPage.blocks[0]?.id || null);
      navigate(buildContractEditorRoute(activeDoc.id, fallbackPage.id), { replace: true });
    }
  };

  const handleToggleBlockVisibility = (blockId: string) => {
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) =>
        p.id !== activePage.id
          ? p
          : {
              ...p,
              blocks: p.blocks.map((b) =>
                b.id === blockId ? { ...b, visible: !b.visible } : b
              ),
            }
      ),
    }));
  };

  const keyboardActionRef = useRef({
    activeDoc,
    confirmDeleteDoc,
    confirmRemove,
    selectedPageId,
    handleDeleteBlock,
    handleDeletePage,
  });
  keyboardActionRef.current = {
    activeDoc,
    confirmDeleteDoc,
    confirmRemove,
    selectedPageId,
    handleDeleteBlock,
    handleDeletePage,
  };

  // Delete / Backspace removes the currently selected page or block when not editing text
  useEffect(() => {
    const onDeleteKey = (e: KeyboardEvent) => {
      if (studioModeRef.current !== 'editor') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const ae = (document.activeElement as HTMLElement | null) || (e.target as HTMLElement | null);
      const {
        activeDoc: curDoc,
        confirmDeleteDoc: delDocModal,
        confirmRemove: delFieldModal,
        selectedPageId: selPageId,
        handleDeleteBlock: deleteBlk,
        handleDeletePage: deletePg,
      } = keyboardActionRef.current;

      if (delDocModal || delFieldModal) return;

      if (e.key === 'Escape' && ae) {
        const editableFocus = ae.closest<HTMLElement>(
          '[data-block-editor-id], [data-cell-editor-id], .contract-table-caption-input'
        );
        if (editableFocus) {
          editableFocus.blur();
          window.getSelection()?.removeAllRanges();
        }
        return;
      }

      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.shiftKey) return;

      if (
        ae &&
        (ae.tagName === 'INPUT' ||
          ae.tagName === 'TEXTAREA' ||
          ae.tagName === 'SELECT' ||
          ae.isContentEditable ||
          Boolean(ae.closest('[contenteditable="true"], [data-native-undo="true"]')))
      ) {
        return;
      }

      const pageCard = ae?.closest<HTMLElement>('.contract-page-thumb-card[data-page-card-id]');
      const focusedPageId = pageCard?.getAttribute('data-page-card-id') || selPageId;
      if (focusedPageId && curDoc.pages.length > 1) {
        e.preventDefault();
        e.stopPropagation();
        setSelectedPageId(null);
        deletePg(focusedPageId);
        return;
      }

      const bid = activeBlockIdRef.current;
      const pid = activePageIdRef.current;
      if (bid && pid) {
        const targetPage = curDoc.pages.find((p) => p.id === pid);
        if (targetPage && targetPage.blocks.length > 1 && targetPage.blocks.some((b) => b.id === bid)) {
          e.preventDefault();
          e.stopPropagation();
          deleteBlk(pid, bid);
        }
      }
    };

    window.addEventListener('keydown', onDeleteKey);
    return () => window.removeEventListener('keydown', onDeleteKey);
  }, []);

  const handleSelectTableCell = (
    pageId: string,
    blockId: string,
    row: number,
    col: number,
    shiftKey: boolean
  ) => {
    setActivePageId(pageId);
    setSelectedPageId(null);
    setActiveBlockId(blockId);
    setInspectorTab('table');
    setCursorTarget({ blockId, blockType: 'table', selectedText: '', cellCoord: { row, col } });

    if (shiftKey && selectionRange && selectionRange.blockId === blockId) {
      setSelectionRange({
        ...selectionRange,
        endRow: row,
        endCol: col,
      });
    } else {
      setActiveCell({ row, col });
      setSelectionRange({
        blockId,
        startRow: row,
        startCol: col,
        endRow: row,
        endCol: col,
      });
    }
  };

  const handleTableAction = (
    action:
      | 'addRowAbove'
      | 'addRowBelow'
      | 'deleteRow'
      | 'addColLeft'
      | 'addColRight'
      | 'deleteCol'
      | 'mergeSelection'
      | 'unmergeCell'
      | 'addGroupBanner'
  ) => {
    if (!activeTableBlock) return;
    const rows = activeTableBlock.rows;
    const colCount = rows[0]?.length || 1;
    const targetRow = activeCell?.row ?? rows.length - 1;
    const targetCol = activeCell?.col ?? colCount - 1;

    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) =>
        p.id !== activePage.id
          ? p
          : {
              ...p,
              blocks: p.blocks.map((b) => {
                if (b.id !== activeTableBlock.id || b.type !== 'table') return b;
                let nextRows = b.rows.map((r) => r.map((c) => ({ ...c })));

                if (action === 'addRowAbove' || action === 'addRowBelow') {
                  const newRow = Array.from({ length: colCount }).map(() => createCell(''));
                  const insertAt = action === 'addRowAbove' ? targetRow : targetRow + 1;
                  nextRows.splice(insertAt, 0, newRow);
                } else if (action === 'deleteRow') {
                  if (nextRows.length <= 1) return b;
                  nextRows.splice(targetRow, 1);
                } else if (action === 'addColLeft' || action === 'addColRight') {
                  const insertAt = action === 'addColLeft' ? targetCol : targetCol + 1;
                  nextRows = nextRows.map((r) => {
                    const copy = [...r];
                    copy.splice(insertAt, 0, createCell(''));
                    return copy;
                  });
                  return { ...b, rows: nextRows, columnWidths: undefined };
                } else if (action === 'deleteCol') {
                  if (colCount <= 1) return b;
                  nextRows = nextRows.map((r) => r.filter((_, idx) => idx !== targetCol));
                  return { ...b, rows: nextRows, columnWidths: undefined };
                } else if (action === 'addGroupBanner') {
                  const bannerRow: ContractTableCell[] = Array.from({ length: colCount }).map((_, idx) =>
                    idx === 0
                      ? createCell('Group Section Header', {
                          colSpan: colCount,
                          align: 'center',
                          bold: true,
                          bg: b.tableStyle.headerBg,
                          color: b.tableStyle.headerTextColor,
                        })
                      : createCell('', { mergedInto: { row: 0, col: 0 } })
                  );
                  // Recompute mergedInto.row indices after prepend
                  nextRows = nextRows.map((r) =>
                    r.map((c) =>
                      c.mergedInto
                        ? { ...c, mergedInto: { row: c.mergedInto.row + 1, col: c.mergedInto.col } }
                        : c
                    )
                  );
                  nextRows.unshift(bannerRow);
                } else if (action === 'mergeSelection' && selectionRange) {
                  const minR = Math.min(selectionRange.startRow, selectionRange.endRow);
                  const maxR = Math.max(selectionRange.startRow, selectionRange.endRow);
                  const minC = Math.min(selectionRange.startCol, selectionRange.endCol);
                  const maxC = Math.max(selectionRange.startCol, selectionRange.endCol);
                  if (minR === maxR && minC === maxC) return b;

                  const collectedText: string[] = [];
                  for (let r = minR; r <= maxR; r++) {
                    for (let c = minC; c <= maxC; c++) {
                      const cell = nextRows[r]?.[c];
                      if (cell && !cell.mergedInto && cell.text.trim()) {
                        collectedText.push(cell.text.trim());
                      }
                    }
                  }

                  for (let r = minR; r <= maxR; r++) {
                    for (let c = minC; c <= maxC; c++) {
                      if (!nextRows[r]?.[c]) continue;
                      if (r === minR && c === minC) {
                        nextRows[r][c] = {
                          ...nextRows[r][c],
                          text: collectedText.join(' · '),
                          colSpan: maxC - minC + 1,
                          rowSpan: maxR - minR + 1,
                          mergedInto: null,
                        };
                      } else {
                        nextRows[r][c] = {
                          ...nextRows[r][c],
                          text: '',
                          colSpan: 1,
                          rowSpan: 1,
                          mergedInto: { row: minR, col: minC },
                        };
                      }
                    }
                  }
                } else if (action === 'unmergeCell' && activeCell) {
                  const master = nextRows[activeCell.row]?.[activeCell.col];
                  if (!master) return b;
                  const cSpan = master.colSpan || 1;
                  const rSpan = master.rowSpan || 1;
                  for (let r = activeCell.row; r < activeCell.row + rSpan; r++) {
                    for (let c = activeCell.col; c < activeCell.col + cSpan; c++) {
                      if (!nextRows[r]?.[c]) continue;
                      nextRows[r][c] = {
                        ...nextRows[r][c],
                        colSpan: 1,
                        rowSpan: 1,
                        mergedInto: null,
                      };
                    }
                  }
                }

                return { ...b, rows: nextRows };
              }),
            }
      ),
    }));
    setRangeSelectMode(false);
  };

  const handleExecFormat = (cmd: string, val?: string) => {
    const isTableCell = Boolean(cursorTarget?.blockType === 'table' && cursorTarget.cellCoord);
    const cellCoord = cursorTarget?.cellCoord;
    const targetBlockId = activeBlockId || cursorTarget?.blockId;

    const editorEl =
      isTableCell && cellCoord && cursorTarget
        ? document.querySelector<HTMLElement>(
            `[data-cell-editor-id="${cursorTarget.blockId}:${cellCoord.row}:${cellCoord.col}"]`
          )
        : targetBlockId
          ? document.querySelector<HTMLElement>(`[data-block-editor-id="${targetBlockId}"]`)
          : null;

    if (editorEl) {
      if (document.activeElement !== editorEl) {
        editorEl.focus({ preventScroll: true });
      }
      const sel = window.getSelection();
      if (sel && savedRangeRef.current && editorEl.contains(savedRangeRef.current.commonAncestorContainer)) {
        const curRange = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
        if (!curRange || !editorEl.contains(curRange.commonAncestorContainer)) {
          sel.removeAllRanges();
          sel.addRange(savedRangeRef.current);
        }
      }
    }

    const alignCmdMap: Record<string, ContractTableCell['align']> = {
      justifyLeft: 'left',
      justifyCenter: 'center',
      justifyRight: 'right',
      justifyFull: 'justify',
    };
    const nextAlign = alignCmdMap[cmd];

    if (nextAlign && editorEl) {
      if (isTableCell && cellCoord && cursorTarget) {
        // Table cell alignment is stored per-cell; avoid execCommand splitting inline token pills into <div>s.
        Array.from(editorEl.querySelectorAll('div')).forEach((d) => {
          d.before(...Array.from(d.childNodes));
          d.remove();
        });
        const nextText = serializeCellHtml(editorEl.innerHTML).replace(/\n$/, '');
        updateActiveDoc((prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id !== activePage.id
              ? p
              : {
                  ...p,
                  blocks: p.blocks.map((b) => {
                    if (b.id !== cursorTarget.blockId || b.type !== 'table') return b;
                    return {
                      ...b,
                      rows: b.rows.map((row, rIdx) =>
                        row.map((cell, cIdx) =>
                          rIdx === cellCoord.row && cIdx === cellCoord.col
                            ? { ...cell, text: nextText, align: nextAlign }
                            : cell
                        )
                      ),
                    };
                  }),
                }
          ),
        }));
        return;
      }

      if (targetBlockId) {
        const nextRange = applyTextBlockAlignment(editorEl, nextAlign, savedRangeRef.current);
        if (nextRange) {
          savedRangeRef.current = nextRange;
        }
        const nextHtml = serializeEditorHtml(editorEl.innerHTML);
        updateActiveDoc((prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id !== activePage.id
              ? p
              : {
                  ...p,
                  blocks: p.blocks.map((b) =>
                    b.id === targetBlockId && b.type === 'text'
                      ? { ...b, contentHtml: nextHtml }
                      : b
                  ),
                }
          ),
        }));
        return;
      }
    }

    const commandVal =
      cmd === 'formatBlock' && val
        ? val === 'P'
          ? '<p>'
          : `<${val.toLowerCase()}>`
        : val;

    if (editorEl) editorEl.setAttribute('data-formatting', '1');
    try {
      const ran = document.execCommand(cmd, false, commandVal);
      if (!ran && cmd === 'formatBlock' && val) {
        document.execCommand(cmd, false, val);
      }
    } finally {
      if (editorEl) editorEl.removeAttribute('data-formatting');
    }

    // Re-capture updated Range so selection stays preserved across chained toolbar clicks
    const postSel = window.getSelection();
    if (editorEl && postSel && postSel.rangeCount > 0) {
      const r = postSel.getRangeAt(0);
      if (editorEl.contains(r.commonAncestorContainer)) {
        savedRangeRef.current = r.cloneRange();
      }
    }

    if (isTableCell && cellCoord && cursorTarget && editorEl) {
      const nextText = serializeCellHtml(editorEl.innerHTML).replace(/\n$/, '');
      const alignCmdMap: Record<string, ContractTableCell['align']> = {
        justifyLeft: 'left',
        justifyCenter: 'center',
        justifyRight: 'right',
        justifyFull: 'justify',
      };
      const nextAlign = alignCmdMap[cmd];
      updateActiveDoc((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                blocks: p.blocks.map((b) => {
                  if (b.id !== cursorTarget.blockId || b.type !== 'table') return b;
                  return {
                    ...b,
                    rows: b.rows.map((row, rIdx) =>
                      row.map((cell, cIdx) =>
                        rIdx === cellCoord.row && cIdx === cellCoord.col
                          ? { ...cell, text: nextText, ...(nextAlign ? { align: nextAlign } : {}) }
                          : cell
                      )
                    ),
                  };
                }),
              }
        ),
      }));
      return;
    }

    if (targetBlockId && editorEl) {
      const nextHtml = serializeEditorHtml(editorEl.innerHTML);
      updateActiveDoc((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                blocks: p.blocks.map((b) =>
                  b.id === targetBlockId && b.type === 'text'
                    ? { ...b, contentHtml: nextHtml }
                    : b
                ),
              }
        ),
      }));
    }
  };

  const handleApplyTextStyle = (prop: 'fontSize' | 'fontFamily', value: string) => {
    // If cursor is inside a table block and changing fontSize, update active table fontSize
    if (activeTableBlock && prop === 'fontSize') {
      const nextPx = Math.max(9, Math.min(28, parseFloat(value) || 13));
      setInlineFontSize(String(nextPx));
      updateActiveDoc(
        (prev) => ({
          ...prev,
          pages: prev.pages.map((p) =>
            p.id !== activePage.id
              ? p
              : {
                  ...p,
                  blocks: p.blocks.map((b) =>
                    b.id === activeTableBlock.id && b.type === 'table'
                      ? { ...b, tableStyle: { ...b.tableStyle, fontSize: nextPx } }
                      : b
                  ),
                }
          ),
        }),
        `table-style:${activeTableBlock.id}`
      );
      return;
    }

    const targetBlockId =
      activeBlockId ||
      cursorTarget?.blockId ||
      activePage?.blocks.find((b) => b.type === 'text')?.id;
    const editorEl = targetBlockId
      ? document.querySelector<HTMLElement>(`[data-block-editor-id="${targetBlockId}"]`)
      : null;

    if (!editorEl) return;

    if (document.activeElement !== editorEl) {
      editorEl.focus({ preventScroll: true });
    }
    const sel = window.getSelection();
    if (sel && savedRangeRef.current && editorEl.contains(savedRangeRef.current.commonAncestorContainer)) {
      const curRange = sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
      if (!curRange || !editorEl.contains(curRange.commonAncestorContainer)) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
    }

    const activeRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    if (!activeRange || !editorEl.contains(activeRange.commonAncestorContainer)) return;

    if (prop === 'fontSize') setInlineFontSize(value);
    else setInlineFontFamily(value);

    if (activeRange.collapsed) {
      // Collapsed caret: apply style to the current line element (p, h1-h3, li)
      const anchor =
        activeRange.startContainer.nodeType === 1
          ? (activeRange.startContainer as HTMLElement)
          : activeRange.startContainer.parentElement;
      const lineEl = anchor?.closest('p, h1, h2, h3, li') as HTMLElement | null;
      if (lineEl && editorEl.contains(lineEl)) {
        if (prop === 'fontSize') lineEl.style.fontSize = `${value}px`;
        else lineEl.style.fontFamily = value === 'inherit' ? '' : value;
      }
    } else {
      // Text selection: apply cleanly via execCommand marker and replace <font> with semantic <span style="...">
      const markerAttr = prop === 'fontSize' ? 'size' : 'face';
      const markerVal = prop === 'fontSize' ? '7' : '__CONTRACT_FONT__';
      editorEl.setAttribute('data-formatting', '1');
      let fonts: HTMLElement[] = [];
      try {
        document.execCommand(
          prop === 'fontSize' ? 'fontSize' : 'fontName',
          false,
          prop === 'fontSize' ? '7' : '__CONTRACT_FONT__'
        );
        fonts = Array.from(editorEl.querySelectorAll<HTMLElement>(`font[${markerAttr}="${markerVal}"]`));
      } finally {
        editorEl.removeAttribute('data-formatting');
      }
      const createdNodes: Node[] = [];

      fonts.forEach((fontEl) => {
        // Strip nested conflicting inline styles inside selection children
        fontEl.querySelectorAll<HTMLElement>('span').forEach((childSpan) => {
          if (childSpan.closest('[data-token-key]')) return;
          if (prop === 'fontSize') childSpan.style.fontSize = '';
          else childSpan.style.fontFamily = '';
          if (!childSpan.getAttribute('style')?.trim() && childSpan.attributes.length <= 1) {
            const parent = childSpan.parentNode;
            while (childSpan.firstChild && parent) {
              parent.insertBefore(childSpan.firstChild, childSpan);
            }
            parent?.removeChild(childSpan);
          }
        });

        if (prop === 'fontFamily' && value === 'inherit') {
          const frag = document.createDocumentFragment();
          while (fontEl.firstChild) {
            createdNodes.push(fontEl.firstChild);
            frag.appendChild(fontEl.firstChild);
          }
          fontEl.replaceWith(frag);
          return;
        }

        const span = document.createElement('span');
        if (prop === 'fontSize') span.style.fontSize = `${value}px`;
        else span.style.fontFamily = value;

        while (fontEl.firstChild) {
          span.appendChild(fontEl.firstChild);
        }
        fontEl.replaceWith(span);
        createdNodes.push(span);
      });

      if (sel && createdNodes.length > 0) {
        try {
          const nextRange = document.createRange();
          nextRange.setStartBefore(createdNodes[0]);
          nextRange.setEndAfter(createdNodes[createdNodes.length - 1]);
          sel.removeAllRanges();
          sel.addRange(nextRange);
          savedRangeRef.current = nextRange.cloneRange();
        } catch {
          // Ignore range re-selection edge case
        }
      }
    }

    if (targetBlockId) {
      const nextHtml = serializeEditorHtml(editorEl.innerHTML);
      updateActiveDoc((prev) => ({
        ...prev,
        pages: prev.pages.map((p) =>
          p.id !== activePage.id
            ? p
            : {
                ...p,
                blocks: p.blocks.map((b) =>
                  b.id === targetBlockId && b.type === 'text'
                    ? { ...b, contentHtml: nextHtml }
                    : b
                ),
              }
        ),
      }));
    }
  };

  const stepInlineFontSize = (dir: -1 | 1) => {
    const cur = parseInt(inlineFontSize, 10) || 14;
    if (dir === 1) {
      const next = INLINE_SIZE_STEPS.find((s) => s > cur) ?? Math.min(48, cur + 2);
      handleApplyTextStyle('fontSize', String(next));
    } else {
      const prev = [...INLINE_SIZE_STEPS].reverse().find((s) => s < cur) ?? Math.max(9, cur - 2);
      handleApplyTextStyle('fontSize', String(prev));
    }
  };

  const handleAutoOverflowPage = useCallback(
    (sourcePageId: string, overflowingBlockIds: string[], focusBlockId?: string | null) => {
      if (!overflowingBlockIds.length) return;
      let destinationPageId = '';
      const overflowSet = new Set(overflowingBlockIds);

      updateActiveDoc((prev) => {
        const sIdx = prev.pages.findIndex((p) => p.id === sourcePageId);
        if (sIdx < 0) return prev;
        const sourcePage = prev.pages[sIdx];
        const movingBlocks = sourcePage.blocks.filter((b) => overflowSet.has(b.id));
        if (movingBlocks.length === 0) return prev;

        const keptBlocks = sourcePage.blocks.filter((b) => !overflowSet.has(b.id));
        const nextPages = [...prev.pages];
        nextPages[sIdx] = { ...sourcePage, blocks: keptBlocks };

        if (sIdx + 1 < nextPages.length) {
          const targetPage = nextPages[sIdx + 1];
          destinationPageId = targetPage.id;
          nextPages[sIdx + 1] = {
            ...targetPage,
            blocks: [...movingBlocks, ...targetPage.blocks],
          };
        } else {
          destinationPageId = `page_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          nextPages.splice(sIdx + 1, 0, {
            id: destinationPageId,
            title: `Page ${sIdx + 2}`,
            visible: true,
            blocks: movingBlocks,
          });
        }

        return {
          ...prev,
          pages: nextPages.map((p, idx) =>
            !p.title?.trim() || /^Page\s+\d+$/i.test(p.title.trim())
              ? { ...p, title: `Page ${idx + 1}` }
              : p
          ),
        };
      }, false);

      if (focusBlockId) {
        if (destinationPageId) {
          setActivePageId(destinationPageId);
          if (studioMode === 'editor') {
            navigate(buildContractEditorRoute(activeDoc.id, destinationPageId), { replace: true });
          }
        }
        setActiveBlockId(focusBlockId);
        requestAnimationFrame(() => {
          const targetEl = document.querySelector<HTMLElement>(
            `[data-block-editor-id="${focusBlockId}"]`
          );
          if (targetEl) {
            targetEl.focus();
            try {
              const range = document.createRange();
              range.selectNodeContents(targetEl);
              range.collapse(false);
              const sel = window.getSelection();
              if (sel) {
                sel.removeAllRanges();
                sel.addRange(range);
              }
            } catch {
              // Ignore selection restore issues
            }
            targetEl.scrollIntoView({ block: 'nearest' });
          }
        });
      }
    },
    [updateActiveDoc]
  );

  const handleOpenContractFile = (docId: string) => {
    const target = contractsRef.current.find((c) => c.id === docId);
    if (!target) return;
    const firstPageId = target.pages[0]?.id || '';
    setActiveDocId(target.id);
    setActivePageId(firstPageId);
    setActiveBlockId(target.pages[0]?.blocks[0]?.id || null);
    setActiveCell(null);
    setSelectionRange(null);
    setFloatingAssignPrompt(null);
    navigate(buildContractEditorRoute(target.id, firstPageId));
  };

  const handleCreateNewContractFromLibrary = (tpl?: ContractTemplate) => {
    pushHistorySnapshot(true);
    const blankTpl =
      BUILTIN_CONTRACT_TEMPLATES.find((t) => t.id === 'tpl_blank_contract') ||
      BUILTIN_CONTRACT_TEMPLATES[0];
    const starter = tpl || blankTpl;
    const baseName = tpl ? starter.name : 'Untitled Contract';
    const nextIndex = contractsRef.current.length + 1;
    const docTitle = tpl ? starter.name : nextIndex === 1 ? baseName : `${baseName} ${nextIndex}`;
    const fresh = cloneTemplateToDocument(starter, docTitle);
    const nextList = [fresh, ...contractsRef.current];
    contractsRef.current = nextList;
    const firstPageId = fresh.pages[0]?.id || '';
    setContracts(nextList);
    setActiveDocId(fresh.id);
    setActivePageId(firstPageId);
    setActiveBlockId(fresh.pages[0]?.blocks[0]?.id || null);
    setActiveCell(null);
    setSelectionRange(null);
    setFloatingAssignPrompt(null);
    setFocusedFieldKey(null);
    setInspectorTab('fields');
    setMobilePane('canvas');
    saveLocalWorkspace({ contracts: nextList });
    saveContractDraftRemote(fresh);
    navigate(buildContractEditorRoute(fresh.id, firstPageId));
  };

  const handleDuplicateContractById = (docId: string) => {
    const source = contractsRef.current.find((c) => c.id === docId);
    if (!source) return;
    pushHistorySnapshot(true);
    const clonedSource = JSON.parse(JSON.stringify(source)) as ContractDocument;
    const rekeyed = rekeyContractPagesAndBlocks(clonedSource.pages, clonedSource.style);
    const copy: ContractDocument = {
      ...clonedSource,
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name || 'Untitled Contract'} (Copy)`,
      updatedAt: Date.now(),
      style: rekeyed.style,
      pages: rekeyed.pages,
    };
    const nextList = [copy, ...contractsRef.current];
    contractsRef.current = nextList;
    setContracts(nextList);
    saveLocalWorkspace({ contracts: nextList });
    saveContractDraftRemote(copy);
    return copy;
  };

  const handleRenameContractById = (docId: string, nextName: string) => {
    pushHistorySnapshot(true);
    const nextList = contractsRef.current.map((c) =>
      c.id === docId ? { ...c, name: nextName, updatedAt: Date.now() } : c
    );
    contractsRef.current = nextList;
    setContracts(nextList);
    saveLocalWorkspace({ contracts: nextList });
    const updated = nextList.find((c) => c.id === docId);
    if (updated) saveContractDraftRemote(updated);
  };

  const handleDeleteContractById = (docId: string) => {
    pushHistorySnapshot(true);
    const remaining = contractsRef.current.filter((c) => c.id !== docId);
    contractsRef.current = remaining;
    setContracts(remaining);
    if (activeDocIdRef.current === docId) {
      setActiveDocId(remaining[0]?.id || '');
    }
    saveLocalWorkspace({ contracts: remaining });
    deleteContractDraftRemote(docId);
  };

  const handleSaveAsNewTemplate = async (
    name: string,
    category: string,
    setAsStarter: boolean
  ) => {
    const newTpl: ContractTemplate = {
      id: `tpl_${Date.now()}`,
      name,
      description: `Custom default template with ${activeDoc.fields.length} assigned fields.`,
      category,
      isBuiltIn: false,
      updatedAt: Date.now(),
      style: JSON.parse(JSON.stringify(activeDoc.style)),
      fields: JSON.parse(JSON.stringify(activeDoc.fields)),
      pages: JSON.parse(JSON.stringify(activeDoc.pages)),
    };
    const nextTemplates = [newTpl, ...templates];
    setTemplates(nextTemplates);
    if (setAsStarter) setDefaultTemplateId(newTpl.id);
    saveLocalWorkspace({
      templates: nextTemplates,
      defaultTemplateId: setAsStarter ? newTpl.id : defaultTemplateId,
    });
    updateActiveDoc((prev) => ({
      ...prev,
      templateId: newTpl.id,
      templateName: newTpl.name,
    }));
    await saveContractTemplateRemote(newTpl, setAsStarter);
  };

  const handleApplyTemplate = (tpl: ContractTemplate) => {
    pushHistorySnapshot(true);
    const fresh = cloneTemplateToDocument(tpl);
    const nextList = [fresh, ...contractsRef.current];
    contractsRef.current = nextList;
    setContracts(nextList);
    setActiveDocId(fresh.id);
    setActivePageId(fresh.pages[0]?.id || '');
    setActiveBlockId(fresh.pages[0]?.blocks[0]?.id || null);
    setInspectorTab('fields');
    saveLocalWorkspace({ contracts: nextList });
    saveContractDraftRemote(fresh);
  };

  const handleSetDefaultTemplate = async (templateId: string) => {
    setDefaultTemplateId(templateId);
    saveLocalWorkspace({ defaultTemplateId: templateId });
    await setDefaultTemplateRemote(templateId);
  };

  const handleDeleteTemplate = async (templateId: string) => {
    const nextTemplates = templates.filter((t) => t.id !== templateId);
    setTemplates(nextTemplates);
    const nextDef =
      defaultTemplateId === templateId
        ? nextTemplates[0]?.id || BUILTIN_CONTRACT_TEMPLATES[0].id
        : defaultTemplateId;
    setDefaultTemplateId(nextDef);
    saveLocalWorkspace({ templates: nextTemplates, defaultTemplateId: nextDef });
    await deleteContractTemplateRemote(templateId);
  };

  const handleExportPdf = async () => {
    setExportingType('pdf');
    try {
      await exportContractToPdf(activeDoc);
    } finally {
      setExportingType(null);
    }
  };

  const handleExportDocx = async () => {
    setExportingType('docx');
    try {
      await exportContractToDocx(activeDoc);
    } finally {
      setExportingType(null);
    }
  };

  const headerTitleInput = (
    <input
      type="text"
      className="contract-title-input contract-nav-title-input"
      value={activeDoc.name}
      onChange={(e) =>
        updateActiveDoc((prev) => ({ ...prev, name: e.target.value }), 'contract-title')
      }
      placeholder="Contract title..."
      aria-label="Contract title"
    />
  );

  const headerDocumentControls = (
    <div className="contract-navbar-controls">
      <div className="contract-nav-zoom-wrap">
        <Select
          width="82px"
          height="28px"
          value={String(zoom)}
          options={[
            { value: 'fit', label: 'Fit' },
            ...(!['50', '66', '80', '100', '120', '150', '200'].includes(String(zoom))
              ? [{ value: String(zoom), label: `${zoom}%` }]
              : []),
            { value: '50', label: '50%' },
            { value: '66', label: '66%' },
            { value: '80', label: '80%' },
            { value: '100', label: '100%' },
            { value: '120', label: '120%' },
            { value: '150', label: '150%' },
            { value: '200', label: '200%' },
          ]}
          onChange={(val) => {
            if (val === 'fit') {
              applyZoom(computeFitZoom());
            } else {
              applyZoom(parseInt(val, 10));
            }
          }}
        />
      </div>

      <button
        type="button"
        className="contract-toolbar-circle-btn"
        onClick={() => navigate(`/contracts/${encodeURIComponent(activeDoc.id)}/preview`)}
        title="Preview contract"
        aria-label="Preview contract"
      >
        <FiEye />
      </button>

      <button
        type="button"
        className={`contract-toolbar-circle-btn contract-expand-btn ${isFullPage ? 'is-active' : ''}`}
        onClick={() => setIsFullPage((v) => !v)}
        title={isFullPage ? 'Exit full view (Esc)' : 'Expand full view (⇧⌘F)'}
        aria-label={isFullPage ? 'Exit full view' : 'Expand full view'}
      >
        {isFullPage ? <FiMinimize2 /> : <FiMaximize2 />}
      </button>
    </div>
  );

  const headerPreviewControls = (
    <div className="contract-navbar-controls">
      <button
        type="button"
        className="contract-toolbar-btn is-primary"
        onClick={() => navigate(buildContractEditorRoute(activeDoc.id, activePage?.id))}
        title="Edit contract"
      >
        <FiEdit2 /> Edit
      </button>

      <button
        type="button"
        className={`contract-toolbar-circle-btn ${isFullPage ? 'is-active' : ''}`}
        onClick={() => setIsFullPage((v) => !v)}
        title={isFullPage ? 'Exit full view (Esc)' : 'Expand full view (⇧⌘F)'}
        aria-label={isFullPage ? 'Exit full view' : 'Expand full view'}
      >
        {isFullPage ? <FiMinimize2 /> : <FiMaximize2 />}
      </button>
    </div>
  );

  const routeDocFound = !decodedRouteContractId || contracts.some((c) => c.id === decodedRouteContractId);
  const fullPageActive = isFullPage && studioMode !== 'files';

  const handleOpenPageFooterForPage = (targetPid: string) => {
    setSignPlaceOpen(false);
    setPageNumbersOpen(false);
    setInsertTableOpen(false);
    setFileMenuOpen(false);
    if (targetPid !== activePageIdRef.current) {
      setActivePageId(targetPid);
      navigate(buildContractEditorRoute(activeDoc.id, targetPid), { replace: true });
    }
    updateActiveDoc((prev) => {
      const currIds = prev.style.footerPageIds || [];
      const nextIds =
        prev.style.footerScope === 'selected_pages'
          ? Array.from(new Set([...currIds, targetPid]))
          : [targetPid];
      return {
        ...prev,
        style: {
          ...prev.style,
          footerScope: 'selected_pages',
          footerPageIds: nextIds,
        },
      };
    }, 'style');
    setPageFooterOpen(true);
  };

  return (
    <div className={`contract-studio-root ${fullPageActive ? 'is-full-page' : ''}`}>

      {studioMode === 'files' ? (
        <ContractFilesView
          contracts={contracts}
          isLoading={isWorkspaceLoading && contracts.length === 0}
          onOpenContract={handleOpenContractFile}
          onCreateNewContract={handleCreateNewContractFromLibrary}
          onDuplicateContract={handleDuplicateContractById}
          onRenameContract={handleRenameContractById}
          onDeleteContract={(docId) => {
            const target = contracts.find((c) => c.id === docId);
            if (target) setConfirmDeleteDoc(target);
          }}
          onExportPdf={(doc) => exportContractToPdf(doc)}
          onExportDocx={(doc) => exportContractToDocx(doc)}
        />
      ) : !routeDocFound && isWorkspaceLoading ? (
        <div className="contract-preview-page">
          <div className="contract-preview-scroll">
            <div className="contract-preview-sheet ea-skeleton" style={{ width: '794px', minHeight: '720px' }} />
          </div>
        </div>
      ) : !routeDocFound ? (
        <div className="contract-preview-page">
          <div className="contract-files-empty" style={{ margin: '48px auto', maxWidth: '460px' }}>
            <FiFileText className="contract-files-empty-icon" />
            <h3>Contract not found</h3>
            <p>This contract may have been deleted or the ID does not exist.</p>
            <button
              type="button"
              className="contract-toolbar-btn"
              onClick={() => navigate('/contracts')}
            >
              <FiArrowLeft /> Back to Files
            </button>
          </div>
        </div>
      ) : studioMode === 'preview' ? (
        <div className="contract-preview-page">
          <header className="contract-preview-topbar">
            <div className="contract-preview-title-wrap">
              <button
                type="button"
                className="contract-mob-back-btn"
                onClick={() => navigate('/contracts')}
                title="Back to contracts"
                aria-label="Back to contracts"
              >
                <FiArrowLeft size={18} />
              </button>
              {headerTitleInput}
            </div>
            {headerPreviewControls}
          </header>
          <div className="contract-preview-scroll">
            {(() => {
              const visiblePages = activeDoc.pages.filter((p) => p.visible);
              const pagesToShow = visiblePages.length > 0 ? visiblePages : activeDoc.pages;
              const availW = typeof window !== 'undefined' ? window.innerWidth - 48 : 900;
              const previewScale = Math.min(1, Math.max(0.38, availW / 794));
              return pagesToShow.map((pg, idx) => (
                <div
                  key={pg.id}
                  className="contract-preview-page-wrap"
                  style={{
                    width: `${Math.round(794 * previewScale)}px`,
                  }}
                >
                  <div
                    className="contract-preview-sheet"
                    style={{
                      width: '794px',
                      minHeight: '1123px',
                      backgroundColor: activeDoc.style.pageBg || '#FFFFFF',
                      color: activeDoc.style.textColor || '#0A2540',
                      fontFamily: activeDoc.style.fontFamily || 'Inter, sans-serif',
                      fontSize: `${activeDoc.style.fontSize || 13.5}px`,
                      lineHeight: `${activeDoc.style.lineHeight || 1.6}`,
                      padding: `${activeDoc.style.paddingY || 44}px ${activeDoc.style.paddingX || 48}px ${getContractSheetBottomPadding(activeDoc, pg, idx, pagesToShow.length)}px ${activeDoc.style.paddingX || 48}px`,
                      zoom: previewScale < 1 ? previewScale : undefined,
                    }}
                    dangerouslySetInnerHTML={{
                      __html: buildContractPageInnerHtml(pg, idx, pagesToShow.length, activeDoc),
                    }}
                  />
                </div>
              ));
            })()}
          </div>
        </div>
      ) : (
        <>
          {/* Studio Sub-Toolbar (Calm Apple Studio Bar beneath app navbar) */}
          <header className="contract-sub-toolbar">
            <div className="contract-sub-left">
              <button
                type="button"
                className="contract-mob-back-btn"
                onClick={() => navigate('/contracts')}
                title="Back to contracts"
                aria-label="Back to contracts"
              >
                <FiArrowLeft size={18} />
              </button>
              <div className="contract-docs-dropdown-wrap">
                <button
                  ref={fileMenuTriggerRef}
                  type="button"
                  className={`contract-file-menu-trigger ${fileMenuOpen ? 'is-open' : ''}`}
                  onClick={() => {
                    setSignPlaceOpen(false);
                    setPageNumbersOpen(false);
                    setPageFooterOpen(false);
                    setInsertTableOpen(false);
                    setFileMenuOpen((v) => !v);
                  }}
                  title="File options"
                >
                  <FiFileText />
                  <span className="contract-file-menu-label">File</span>
                  <FiChevronDown className={`contract-file-menu-chev ${fileMenuOpen ? 'is-rotated' : ''}`} />
                </button>
                <FileMenuPopover
                  open={fileMenuOpen}
                  pageViewMode={pageViewMode}
                  exportingType={exportingType}
                  triggerRef={fileMenuTriggerRef}
                  onClose={() => setFileMenuOpen(false)}
                  onAllFiles={() => navigate('/contracts')}
                  onNewContract={() => handleCreateNewContractFromLibrary()}
                  onDuplicateContract={() => {
                    const copy = handleDuplicateContractById(activeDoc.id);
                    if (copy) {
                      navigate(buildContractEditorRoute(copy.id, copy.pages[0]?.id));
                    }
                  }}
                  onChangePageView={(mode) => setPageViewMode(mode)}
                  onExportPdf={handleExportPdf}
                  onExportDocx={handleExportDocx}
                />
              </div>

              {headerTitleInput}
              <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />
            </div>

        {/* Rich-Text + Element Controls (Grouped Clean Strip) */}
        <div className="contract-sub-center" ref={toolbarCenterRef}>
          <div className="contract-docs-toolbar-pill">
            <div className="contract-toolbar-group">
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                disabled={undoCount === 0}
                onClick={handleUndo}
                title="Undo (⌘Z / Ctrl+Z)"
              >
                <FiRotateCcw />
              </button>
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                disabled={redoCount === 0}
                onClick={handleRedo}
                title="Redo (⌘⇧Z / Ctrl+Y)"
              >
                <FiRotateCw />
              </button>
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            {/* Text Style Dropdown (Normal text, Title, Subtitle, Heading 1, Heading 2) */}
            <div className="contract-docs-dropdown-wrap ea-desktop-only-flex">
              <button
                type="button"
                className={`contract-docs-menu-trigger ${openToolbarMenu === 'style' ? 'is-open' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setOpenToolbarMenu((cur) => (cur === 'style' ? null : 'style'));
                }}
                title="Text styles"
              >
                <span>
                  {BLOCK_STYLE_OPTIONS.find((o) => o.value === blockFormatValue)?.label || 'Normal text'}
                </span>
                <FiChevronDown />
              </button>
              {openToolbarMenu === 'style' && (
                <div className="contract-docs-menu contract-docs-style-menu" role="menu">
                  {BLOCK_STYLE_OPTIONS.map((opt) => {
                    const active = blockFormatValue === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        className={`contract-docs-style-item ${active ? 'is-active' : ''}`}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setBlockFormatValue(opt.value);
                          handleExecFormat('formatBlock', opt.value);
                          setOpenToolbarMenu(null);
                        }}
                      >
                        <span className="contract-docs-check-slot">
                          {active && <FiCheck />}
                        </span>
                        <span
                          className="contract-docs-style-preview"
                          style={{
                            fontSize: `${opt.previewSize}px`,
                            fontWeight: opt.previewWeight,
                            opacity: opt.muted ? 0.68 : 1,
                          }}
                        >
                          {opt.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            <div className="contract-docs-font-wrap ea-desktop-only-flex">
              <Select
                width="88px"
                height="26px"
                preserveSelection
                value={inlineFontFamily}
                options={INLINE_FONT_OPTIONS}
                onChange={(val) => handleApplyTextStyle('fontFamily', val)}
              />
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            {/* Clean Numeric Size Stepper + Vertical Number List (- [ 14 ] +) */}
            <div className="contract-docs-size-group ea-desktop-only-flex">
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  stepInlineFontSize(-1);
                }}
                title="Decrease font size"
              >
                <FiMinus />
              </button>
              <div className="contract-docs-dropdown-wrap">
                <button
                  type="button"
                  className={`contract-docs-size-box ${openToolbarMenu === 'size' ? 'is-open' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpenToolbarMenu((cur) => (cur === 'size' ? null : 'size'));
                  }}
                  title="Font size"
                >
                  {inlineFontSize}
                </button>
                {openToolbarMenu === 'size' && (
                  <div className="contract-docs-menu contract-docs-size-menu" role="menu">
                    {INLINE_SIZE_STEPS.map((sz) => {
                      const sVal = String(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          className={`contract-docs-size-item ${inlineFontSize === sVal ? 'is-active' : ''}`}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleApplyTextStyle('fontSize', sVal);
                            setOpenToolbarMenu(null);
                          }}
                        >
                          {sz}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  stepInlineFontSize(1);
                }}
                title="Increase font size"
              >
                <FiPlus />
              </button>
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            <div className="contract-format-inline ea-desktop-only-flex">
              <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('bold'); }} title="Bold (⌘B)"><FiBold /></button>
              <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('italic'); }} title="Italic (⌘I)"><FiItalic /></button>
              <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('underline'); }} title="Underline (⌘U)"><FiUnderline /></button>
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            <div className="contract-toolbar-group ea-desktop-only-flex">
              <div className="contract-docs-dropdown-wrap">
                <button
                  type="button"
                  className={`contract-docs-menu-trigger is-align-trigger ${openToolbarMenu === 'align' ? 'is-open' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpenToolbarMenu((cur) => (cur === 'align' ? null : 'align'));
                  }}
                  title="Align"
                >
                  {alignMode === 'center' ? (
                    <FiAlignCenter />
                  ) : alignMode === 'right' ? (
                    <FiAlignRight />
                  ) : alignMode === 'justify' ? (
                    <FiAlignJustify />
                  ) : (
                    <FiAlignLeft />
                  )}
                  <FiChevronDown />
                </button>
                {openToolbarMenu === 'align' && (
                  <div className="contract-docs-menu contract-docs-align-menu" role="menu">
                    {(
                      [
                        { id: 'left', cmd: 'justifyLeft', icon: <FiAlignLeft />, label: 'Align Left' },
                        { id: 'center', cmd: 'justifyCenter', icon: <FiAlignCenter />, label: 'Align Center' },
                        { id: 'right', cmd: 'justifyRight', icon: <FiAlignRight />, label: 'Align Right' },
                        { id: 'justify', cmd: 'justifyFull', icon: <FiAlignJustify />, label: 'Justify' },
                      ] as const
                    ).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        className={alignMode === al.id ? 'is-active' : ''}
                        title={al.label}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setAlignMode(al.id);
                          handleExecFormat(al.cmd);
                          setOpenToolbarMenu(null);
                        }}
                      >
                        {al.icon}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="contract-toolbar-icon-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleExecFormat('insertUnorderedList');
                }}
                title="Bulleted list"
              >
                <FiList />
              </button>
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleExecFormat('insertOrderedList');
                }}
                title="Numbered list"
              >
                <span className="contract-ol-glyph">1.</span>
              </button>
            </div>

            <span className="contract-toolbar-divider ea-desktop-only-flex" aria-hidden="true" />

            <button
              type="button"
              className="contract-toolbar-icon-btn ea-desktop-only-flex"
              onMouseDown={(e) => {
                e.preventDefault();
                handleExecFormat('removeFormat');
              }}
              title="Clear formatting (⌘\)"
            >
              <FiSlash />
            </button>
          </div>
        </div>

        <div className="contract-sub-right">
          <div className="contract-format-group contract-right-tools-strip">
            <div className="contract-toolbar-group">
              <button
                type="button"
                className="contract-toolbar-icon-btn"
                onClick={() => {
                  setInspectorTab('fields');
                  setAssignDrawerOpenSignal((s) => s + 1);
                  if (window.innerWidth <= 768) setMobilePane('assign');
                }}
                title="Assign field at cursor"
                aria-label="Assign field at cursor"
              >
                <FiTag />
              </button>
              <button
                ref={signPlaceTriggerRef}
                type="button"
                className={`contract-toolbar-icon-btn contract-sign-trigger-btn ${signPlaceOpen ? 'is-open' : ''} ${Boolean(getEffectiveSignPlaceForPage(activeDoc, activePage, Math.max(0, activeDoc.pages.findIndex((p) => p.id === activePage.id)), activeDoc.pages.length)) ? 'has-active-sign' : ''}`}
                onClick={() => {
                  setPageNumbersOpen(false);
                  setPageFooterOpen(false);
                  setInsertTableOpen(false);
                  setFileMenuOpen(false);
                  setSignPlaceTargetTab(selectedPageId || (activePage.signPlace ? activePage.id : 'global'));
                  setSignPlaceOpen((v) => !v);
                }}
                title="Sign Place"
                aria-label="Sign Place"
              >
                <FiPenTool />
              </button>
              <div className="contract-docs-dropdown-wrap">
                <button
                  ref={insertTableTriggerRef}
                  type="button"
                  className={`contract-toolbar-icon-btn ${insertTableOpen ? 'is-open' : ''}`}
                  onClick={() => {
                    setSignPlaceOpen(false);
                    setPageNumbersOpen(false);
                    setPageFooterOpen(false);
                    setFileMenuOpen(false);
                    setInsertTableOpen((v) => !v);
                  }}
                  title="Insert table"
                  aria-label="Insert table"
                >
                  <FiGrid />
                </button>
                <InsertTablePopover
                  open={insertTableOpen}
                  triggerRef={insertTableTriggerRef}
                  onClose={() => setInsertTableOpen(false)}
                  onInsert={(cfg) =>
                    handleAddBlock(activePage.id, 'table', activeBlockId || undefined, cfg)
                  }
                />
              </div>
            </div>

            <span className="contract-toolbar-divider" aria-hidden="true" />

            <div className="contract-toolbar-group">
              <div className="contract-docs-dropdown-wrap">
                <button
                  ref={pageNumbersTriggerRef}
                  type="button"
                  className={`contract-toolbar-icon-btn ${pageNumbersOpen ? 'is-open' : ''} ${activeDoc.style.showPageNumbers ? 'has-active-sign' : ''}`}
                  onClick={() => {
                    setSignPlaceOpen(false);
                    setPageFooterOpen(false);
                    setInsertTableOpen(false);
                    setFileMenuOpen(false);
                    setPageNumbersOpen((v) => !v);
                  }}
                  title="Page Numbers"
                  aria-label="Page Numbers"
                >
                  <FiHash />
                </button>
              </div>

              <button
                ref={pageFooterTriggerRef}
                type="button"
                className={`contract-toolbar-icon-btn ${pageFooterOpen ? 'is-open' : ''} ${activeDoc.style.showFooter ? 'has-active-sign' : ''}`}
                onClick={() => {
                  if (!pageFooterOpen && selectedPageId) {
                    handleOpenPageFooterForPage(selectedPageId);
                    return;
                  }
                  setSignPlaceOpen(false);
                  setPageNumbersOpen(false);
                  setInsertTableOpen(false);
                  setFileMenuOpen(false);
                  setPageFooterOpen((v) => !v);
                }}
                title="Page Footer"
                aria-label="Page Footer"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="4" y="3" width="16" height="18" rx="2" />
                  <line x1="7" y1="16" x2="17" y2="16" strokeWidth="2.5" />
                </svg>
              </button>
            </div>
          </div>

          <span className="contract-toolbar-divider contract-right-tools-divider" aria-hidden="true" />

          {headerDocumentControls}
        </div>
      </header>

      <ContractContextMenu
        menu={contextMenu}
        onClose={() => setContextMenu(null)}
        onCut={() => {
          const txt = contextMenu?.selectedText || '';
          if (txt && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(txt).catch(() => undefined);
          }
          handleExecFormat('delete');
        }}
        onCopy={() => {
          const txt = contextMenu?.selectedText || '';
          if (txt && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(txt).catch(() => undefined);
          } else {
            handleExecFormat('copy');
          }
        }}
        onPaste={async () => {
          try {
            const clip = await navigator.clipboard.readText();
            if (clip) {
              handleExecFormat('insertText', clip);
            }
          } catch {
            handleExecFormat('paste');
          }
        }}
        onDeleteSelection={() => handleExecFormat('delete')}
        onAssignField={() => {
          setInspectorTab('fields');
          setAssignDrawerOpenSignal((s) => s + 1);
          if (window.innerWidth <= 768) setMobilePane('assign');
        }}
        onInsertTable={() => {
          if (contextMenu) handleAddBlock(contextMenu.pageId, 'table', contextMenu.blockId);
        }}
        onAddTableRow={() => handleTableAction('addRowBelow')}
        onAddTableCol={() => handleTableAction('addColRight')}
        onOpenSignPlace={() => {
          const pid = contextMenu?.pageId || activePage.id;
          setPageNumbersOpen(false);
          setPageFooterOpen(false);
          setInsertTableOpen(false);
          setFileMenuOpen(false);
          if (pid !== activePageIdRef.current) {
            setActivePageId(pid);
            navigate(buildContractEditorRoute(activeDoc.id, pid), { replace: true });
          }
          setFocusedSignBoxId(null);
          setSignPlaceTargetTab(pid);
          setSignPlaceOpen(true);
        }}
        onOpenPageFooter={() => {
          handleOpenPageFooterForPage(contextMenu?.pageId || activePage.id);
        }}
      />

      <PageNumbersPopover
        open={pageNumbersOpen}
        style={activeDoc.style}
        triggerRef={pageNumbersTriggerRef}
        onClose={() => setPageNumbersOpen(false)}
        onUpdateStyle={(patch) =>
          updateActiveDoc(
            (prev) => ({ ...prev, style: { ...prev.style, ...patch } }),
            'style'
          )
        }
      />

      <SignPlacePopover
        open={signPlaceOpen}
        doc={activeDoc}
        activePageId={activePage.id}
        initialTarget={signPlaceTargetTab}
        focusedBoxId={focusedSignBoxId}
        triggerRef={signPlaceTriggerRef}
        onClose={() => setSignPlaceOpen(false)}
        onUpdateGlobalSignPlace={(next: ContractSignPlaceConfig) =>
          updateActiveDoc((prev) => ({
            ...prev,
            style: { ...prev.style, signPlace: next },
          }), 'style')
        }
        onUpdatePageSignPlace={(pid: string, next: ContractSignPlaceConfig | undefined) =>
          updateActiveDoc((prev) => ({
            ...prev,
            pages: prev.pages.map((p) => (p.id === pid ? { ...p, signPlace: next } : p)),
          }), 'style')
        }
      />

      <PageFooterPopover
        open={pageFooterOpen}
        doc={activeDoc}
        activePageId={activePage.id}
        triggerRef={pageFooterTriggerRef}
        onClose={() => setPageFooterOpen(false)}
        onUpdateStyle={(patch) =>
          updateActiveDoc((prev) => ({ ...prev, style: { ...prev.style, ...patch } }), 'style')
        }
        onAssignFieldToFooter={handleAssignFieldToFooter}
        onClickToken={(fieldKey) => {
          setFocusedFieldKey(fieldKey);
          setInspectorTab('fields');
          if (window.innerWidth <= 768) setMobilePane('assign');
        }}
      />

      {/* Mobile Sheet Backdrop (tap to hide) */}
      {mobilePane !== 'canvas' && (
        <div
          className="contract-mob-sheet-backdrop"
          onClick={() => setMobilePane('canvas')}
          aria-hidden="true"
        />
      )}

      {/* Mobile Bottom Sheet Chrome (shared frosted header for Tools / Assign / Pages) */}
      {mobilePane !== 'canvas' && (
        <div className="contract-mob-sheet-chrome" role="dialog" aria-label="Contract tools">
          <div className="contract-mob-sheet-handle" />
          <div className="contract-mob-sheet-head">
            <div className="contract-mob-sheet-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === 'tools'}
                className={mobilePane === 'tools' ? 'is-active' : ''}
                onClick={() => setMobilePane('tools')}
              >
                Tools
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === 'assign'}
                className={mobilePane === 'assign' ? 'is-active' : ''}
                onClick={() => setMobilePane('assign')}
              >
                Assign
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobilePane === 'structure'}
                className={mobilePane === 'structure' ? 'is-active' : ''}
                onClick={() => setMobilePane('structure')}
              >
                Pages
              </button>
            </div>
            <button
              type="button"
              className="contract-mob-sheet-close"
              onClick={() => setMobilePane('canvas')}
              aria-label="Close panel"
            >
              <FiX size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Quick Tools Bottom Sheet Body */}
      {mobilePane === 'tools' && (
        <div className="contract-mob-tools-sheet">
          <div className="contract-mob-tools-grid">
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                setInspectorTab('fields');
                setAssignDrawerOpenSignal((s) => s + 1);
                setMobilePane('assign');
              }}
            >
              <FiTag size={18} />
              <span>Assign Field</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                handleAddBlock(activePage.id, 'text', activeBlockId || undefined);
                setMobilePane('canvas');
                showMacToast('Added new text block', 'success', 'Block Added');
              }}
            >
              <FiPlus size={18} />
              <span>Add Text</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                handleAddBlock(activePage.id, 'table', activeBlockId || undefined);
                setMobilePane('canvas');
                showMacToast('Inserted table below', 'success', 'Table Inserted');
              }}
            >
              <FiGrid size={18} />
              <span>Insert Table</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                setMobilePane('canvas');
                setPageNumbersOpen(false);
                setPageFooterOpen(false);
                setInsertTableOpen(false);
                setFileMenuOpen(false);
                setSignPlaceTargetTab(selectedPageId || (activePage.signPlace ? activePage.id : 'global'));
                setSignPlaceOpen(true);
              }}
            >
              <FiPenTool size={18} />
              <span>Sign Place</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                setMobilePane('canvas');
                setSignPlaceOpen(false);
                setPageFooterOpen(false);
                setInsertTableOpen(false);
                setFileMenuOpen(false);
                setPageNumbersOpen(true);
              }}
            >
              <FiHash size={18} />
              <span>Page Numbers</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                setMobilePane('canvas');
                if (selectedPageId) {
                  handleOpenPageFooterForPage(selectedPageId);
                  return;
                }
                setSignPlaceOpen(false);
                setPageNumbersOpen(false);
                setInsertTableOpen(false);
                setFileMenuOpen(false);
                setPageFooterOpen(true);
              }}
            >
              <FiFileText size={18} />
              <span>Page Footer</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card is-danger"
              disabled={!activeBlockId}
              onClick={() => {
                if (!activeBlockId) return;
                const blk = activePage.blocks.find((b) => b.id === activeBlockId);
                if (!blk) return;
                if (blk.type === 'text') {
                  updateActiveDoc(
                    (prev) => ({
                      ...prev,
                      pages: prev.pages.map((p) =>
                        p.id !== activePage.id
                          ? p
                          : {
                              ...p,
                              blocks: p.blocks.map((b) =>
                                b.id === activeBlockId && b.type === 'text'
                                  ? { ...b, contentHtml: '' }
                                  : b
                              ),
                            }
                      ),
                    }),
                    `clear:${activeBlockId}`
                  );
                  showMacToast('Cleared block text', 'info', 'Cleared');
                } else {
                  handleDeleteBlock(activePage.id, activeBlockId);
                  showMacToast('Removed selected block', 'danger', 'Removed');
                }
                setMobilePane('canvas');
              }}
            >
              <FiTrash2 size={18} />
              <span>Clear Block</span>
            </button>
            <button
              type="button"
              className="contract-mob-tool-card"
              onClick={() => {
                setMobilePane('canvas');
                navigate(`/contracts/${encodeURIComponent(activeDoc.id)}/preview`);
              }}
            >
              <FiEye size={18} />
              <span>Preview</span>
            </button>
          </div>
        </div>
      )}

      {/* Floating Mobile Zoom Pill (above bottom dock, hidden on desktop) */}
      {mobilePane === 'canvas' && (
        <div className="contract-mob-zoom-pill" role="group" aria-label="Page zoom">
          <button
            type="button"
            className="contract-mob-zoom-btn"
            disabled={zoom <= 35}
            aria-label="Zoom out"
            onClick={() => applyZoom(Math.max(35, zoom - 15))}
          >
            <FiMinus size={14} />
          </button>
          <button
            type="button"
            className="contract-mob-zoom-val"
            aria-label="Reset zoom"
            title="Tap to toggle Fit / 100%"
            onClick={() => {
              const fit = computeFitZoom();
              applyZoom(Math.abs(zoom - fit) <= 4 ? 100 : fit);
            }}
          >
            {zoom}%
          </button>
          <button
            type="button"
            className="contract-mob-zoom-btn"
            disabled={zoom >= 200}
            aria-label="Zoom in"
            onClick={() => applyZoom(Math.min(200, zoom + 15))}
          >
            <FiPlus size={14} />
          </button>
        </div>
      )}

      {/* Floating Apple Mobile Bottom Dock (hidden when sheet open or on desktop) */}
      {mobilePane === 'canvas' && (
        <nav className="contract-mob-dock" aria-label="Contract mobile controls">
          <button
            type="button"
            className="contract-mob-dock-btn"
            onClick={() => setMobilePane('tools')}
          >
            <FiSliders size={16} />
            <span>Tools</span>
          </button>
          <button
            type="button"
            className="contract-mob-dock-btn"
            onClick={() => setMobilePane('assign')}
          >
            <FiTag size={16} />
            <span>Assign</span>
          </button>
          <button
            type="button"
            className="contract-mob-dock-btn"
            onClick={() => setMobilePane('structure')}
          >
            <FiLayers size={16} />
            <span>Pages</span>
          </button>
          <button
            type="button"
            className="contract-mob-dock-btn is-danger"
            disabled={!activeBlockId}
            onClick={() => {
              if (!activeBlockId) return;
              const blk = activePage.blocks.find((b) => b.id === activeBlockId);
              if (!blk) return;
              if (blk.type === 'text') {
                updateActiveDoc(
                  (prev) => ({
                    ...prev,
                    pages: prev.pages.map((p) =>
                      p.id !== activePage.id
                        ? p
                        : {
                            ...p,
                            blocks: p.blocks.map((b) =>
                              b.id === activeBlockId && b.type === 'text'
                                ? { ...b, contentHtml: '' }
                                : b
                            ),
                          }
                    ),
                  }),
                  `clear:${activeBlockId}`
                );
                showMacToast('Cleared block text', 'info', 'Cleared');
              } else {
                handleDeleteBlock(activePage.id, activeBlockId);
                showMacToast('Removed selected block', 'danger', 'Removed');
              }
            }}
            title="Clear active block"
          >
            <FiTrash2 size={16} />
            <span>Clear</span>
          </button>
        </nav>
      )}

      {/* 3-Column Studio Body */}
      <div className={`contract-workspace-grid mobile-pane-${mobilePane}`}>
        <LeftPanel
          doc={activeDoc}
          activePageId={activePage.id}
          onSelectPage={(pid) => {
            setActivePageId(pid);
            setSelectedPageId(null);
            const targetP = activeDoc.pages.find((p) => p.id === pid);
            setActiveBlockId(targetP?.blocks[0]?.id || null);
            if (window.innerWidth <= 768) setMobilePane('canvas');
            navigate(buildContractEditorRoute(activeDoc.id, pid));
            requestAnimationFrame(() => {
              document
                .querySelector(`.contract-paper-sheet[data-page-id="${pid}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }}
          onAddPage={(position) => {
            const stamp = Date.now().toString(36);
            const npId = `page_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
            const nbId = `txt_${stamp}_${Math.random().toString(36).slice(2, 6)}`;
            const targetActiveId = activePage.id;
            updateActiveDoc((prev) => {
              const curIdx = prev.pages.findIndex((p) => p.id === targetActiveId);
              let insertIdx = prev.pages.length;
              if (position === 'first') {
                insertIdx = 0;
              } else if (position === 'above') {
                insertIdx = Math.max(0, curIdx);
              } else if (position === 'below') {
                insertIdx = curIdx >= 0 ? curIdx + 1 : prev.pages.length;
              }

              const newPage = {
                id: npId,
                title: `Page ${insertIdx + 1}`,
                visible: true,
                blocks: [
                  {
                    id: nbId,
                    type: 'text' as const,
                    title: 'Page Section',
                    visible: true,
                    contentHtml: '<h3>Continued Agreement Terms</h3><p>Add clauses or insert tables on this page.</p>',
                  },
                ],
              };

              const nextPages = [...prev.pages];
              nextPages.splice(insertIdx, 0, newPage);
              return {
                ...prev,
                pages: nextPages.map((p, idx) =>
                  !p.title?.trim() || /^Page\s+\d+$/i.test(p.title.trim())
                    ? { ...p, title: `Page ${idx + 1}` }
                    : p
                ),
              };
            });
            setActivePageId(npId);
            setActiveBlockId(nbId);
            navigate(buildContractEditorRoute(activeDoc.id, npId));
            requestAnimationFrame(() => {
              document
                .querySelector(`.contract-paper-sheet[data-page-id="${npId}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }}
          onMovePage={(pid, toIndex) => {
            updateActiveDoc((prev) => {
              const fromIdx = prev.pages.findIndex((p) => p.id === pid);
              if (fromIdx < 0) return prev;
              const clampedIdx = Math.max(0, Math.min(prev.pages.length - 1, toIndex));
              if (fromIdx === clampedIdx) return prev;
              const nextPages = [...prev.pages];
              const [moved] = nextPages.splice(fromIdx, 1);
              nextPages.splice(clampedIdx, 0, moved);
              return {
                ...prev,
                pages: nextPages.map((p, idx) =>
                  !p.title?.trim() || /^Page\s+\d+$/i.test(p.title.trim())
                    ? { ...p, title: `Page ${idx + 1}` }
                    : p
                ),
              };
            });
            setActivePageId(pid);
            navigate(buildContractEditorRoute(activeDoc.id, pid), { replace: true });
            requestAnimationFrame(() => {
              document
                .querySelector(`.contract-paper-sheet[data-page-id="${pid}"]`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
          }}
          onDeletePage={handleDeletePage}
        />

        <DocumentCanvas
          doc={activeDoc}
          zoom={zoom}
          pageViewMode={pageViewMode}
          activePageId={activePage.id}
          selectedPageId={selectedPageId}
          activeBlockId={activeBlockId}
          selectionRange={selectionRange}
          activeCell={activeCell}
          rangeSelectMode={rangeSelectMode}
          floatingAssignPrompt={floatingAssignPrompt}
          onBlockContextMenu={(e, pageId, blockId, cellCoord, isTokenTarget) => {
            e.preventDefault();
            e.stopPropagation();
            const sel = window.getSelection();
            const tokenSel = Boolean(
              isTokenTarget ||
                (sel && sel.rangeCount > 0 && isRangeInsideAssignedField(sel.getRangeAt(0)))
            );
            if (tokenSel) {
              sel?.removeAllRanges();
              setFloatingAssignPrompt(null);
            }
            const selectedText = tokenSel ? '' : sel ? sel.toString() : '';
            if (!tokenSel && sel && sel.rangeCount > 0) {
              savedRangeRef.current = sel.getRangeAt(0).cloneRange();
            }
            if (pageId !== activePageIdRef.current) {
              setActivePageId(pageId);
              navigate(buildContractEditorRoute(activeDoc.id, pageId), { replace: true });
            }
            setSelectedPageId(null);
            setActiveBlockId(blockId);
            if (cellCoord) {
              setActiveCell(cellCoord);
              setCursorTarget({
                blockId,
                blockType: 'table',
                cellCoord,
                selectedText: selectedText.trim(),
              });
            } else {
              setCursorTarget({
                blockId,
                blockType: 'text',
                selectedText: selectedText.trim(),
              });
            }
            setContextMenu({
              x: e.clientX,
              y: e.clientY,
              pageId,
              blockId,
              cellCoord,
              selectedText,
              isTokenTarget: tokenSel,
            });
          }}
          onSelectSignBox={(boxId, pageId) => {
            setFocusedSignBoxId(boxId);
            const targetPg = activeDoc.pages.find((p) => p.id === pageId);
            setSignPlaceTargetTab(targetPg?.signPlace ? pageId : 'global');
            setSignPlaceOpen(true);
          }}
          onUpdateSignBoxAlign={(boxId, align, pageId) => {
            updateActiveDoc((prev) => {
              const targetPg = prev.pages.find((p) => p.id === pageId);
              if (targetPg?.signPlace) {
                return {
                  ...prev,
                  pages: prev.pages.map((p) =>
                    p.id !== pageId || !p.signPlace
                      ? p
                      : {
                          ...p,
                          signPlace: {
                            ...p.signPlace,
                            boxes: p.signPlace.boxes.map((b) =>
                              b.id === boxId ? { ...b, align } : b
                            ),
                          },
                        }
                  ),
                };
              }
              const sp = prev.style.signPlace;
              if (!sp) return prev;
              return {
                ...prev,
                style: {
                  ...prev.style,
                  signPlace: {
                    ...sp,
                    boxes: sp.boxes.map((b) => (b.id === boxId ? { ...b, align } : b)),
                  },
                },
              };
            }, 'style');
          }}
          onFocusPage={(pid) => {
            if (pid !== activePageIdRef.current) {
              setActivePageId(pid);
              navigate(buildContractEditorRoute(activeDoc.id, pid), { replace: true });
            }
          }}
          onFocusBlock={(pid, bid) => {
            if (pid !== activePageIdRef.current) {
              setActivePageId(pid);
              navigate(buildContractEditorRoute(activeDoc.id, pid), { replace: true });
            }
            setSelectedPageId(null);
            setActiveBlockId(bid);
            const pg = activeDoc.pages.find((p) => p.id === pid);
            const blk = pg?.blocks.find((b) => b.id === bid);
            if (blk?.type === 'table') {
              setInspectorTab('table');
            } else {
              setActiveCell(null);
              setSelectionRange(null);
              setRangeSelectMode(false);
            }
          }}
          onSelectWholeBlock={(pid, bid) => {
            if (pid !== activePageIdRef.current) {
              setActivePageId(pid);
              navigate(buildContractEditorRoute(activeDoc.id, pid), { replace: true });
            }
            setSelectedPageId(null);
            setActiveBlockId(bid);
            setActiveCell(null);
            setSelectionRange(null);
            setRangeSelectMode(false);
            setCursorTarget(null);
            savedRangeRef.current = null;
            window.getSelection()?.removeAllRanges();
            const ae = document.activeElement as HTMLElement | null;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
              ae.blur();
            }
          }}
          onClearSelection={(clickedPageId) => {
            setSelectedPageId(clickedPageId || null);
            setActiveBlockId(null);
            setActiveCell(null);
            setSelectionRange(null);
            setRangeSelectMode(false);
            setCursorTarget(null);
            setFloatingAssignPrompt(null);
            setFocusedFieldKey(null);
            savedRangeRef.current = null;
            const ae = document.activeElement as HTMLElement | null;
            if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable)) {
              ae.blur();
            }
          }}
          onMoveBlock={handleMoveBlock}
          onDuplicateBlock={handleDuplicateBlock}
          onDeleteBlock={handleDeleteBlock}
          onAddBlockAfter={(pid, afterId, t) => handleAddBlock(pid, t, afterId)}
          onUpdateTextBlock={(pid, bid, html) => {
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== pid
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === bid && b.type === 'text' ? { ...b, contentHtml: html } : b
                        ),
                      }
                ),
              }),
              `text:${bid}`
            );
          }}
          onUpdateTableCell={(pid, bid, r, c, text) => {
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== pid
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) => {
                          if (b.id !== bid || b.type !== 'table') return b;
                          const nextRows = b.rows.map((row, rIdx) =>
                            row.map((cell, cIdx) =>
                              rIdx === r && cIdx === c ? { ...cell, text } : cell
                            )
                          );
                          return { ...b, rows: nextRows };
                        }),
                      }
                ),
              }),
              `cell:${bid}:${r}:${c}`
            );
          }}
          onUpdateTableColumnWidths={(pid, bid, widths) => {
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== pid
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === bid && b.type === 'table'
                            ? { ...b, columnWidths: widths }
                            : b
                        ),
                      }
                ),
              }),
              `colwidth:${bid}`
            );
          }}
          onUpdateTableCaption={(pid, bid, caption) => {
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== pid
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === bid && b.type === 'table' ? { ...b, caption } : b
                        ),
                      }
                ),
              }),
              `caption:${bid}`
            );
          }}
          onSelectTableCell={handleSelectTableCell}
          onSelectionCapture={handleSelectionCapture}
          onClickToken={(key) => {
            setFocusedFieldKey(key);
            setInspectorTab('fields');
            if (window.innerWidth <= 768) {
              setMobilePane('assign');
            }
            setTimeout(() => {
              const card = document.getElementById(`contract-field-card-${key}`);
              card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              const input = card?.querySelector('input, textarea') as HTMLElement | null;
              input?.focus();
            }, 60);
          }}
          onAssignExistingFieldAtCursor={(key) => handleInsertExistingFieldAtCursor(key)}
          onOpenCreateFieldFromPicker={() => {
            setInspectorTab('fields');
            setAssignDrawerOpenSignal((s) => s + 1);
            if (window.innerWidth <= 768) {
              setMobilePane('assign');
            }
          }}
          onQuickAssignFromSelection={handleQuickAssignFromSelection}
          onAutoOverflowPage={handleAutoOverflowPage}
        />

        <RightInspector
          doc={activeDoc}
          activeTab={inspectorTab}
          onChangeTab={setInspectorTab}
          activePageId={activePage.id}
          selectedPageId={selectedPageId}
          activeBlockId={activeBlockId}
          onSelectBlock={(bid) => {
            setActiveBlockId(bid);
            if (window.innerWidth <= 768) setMobilePane('canvas');
            const el = document.getElementById(`contract-block-${bid}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          onAddBlock={(type) => handleAddBlock(activePage.id, type, activeBlockId || undefined)}
          onMoveBlock={(bid, dir) => handleMoveBlock(activePage.id, bid, dir)}
          onToggleBlockVisibility={handleToggleBlockVisibility}
          onDeleteBlock={(bid) => handleDeleteBlock(activePage.id, bid)}
          focusedFieldKey={focusedFieldKey}
          hasActiveTextCursor={Boolean(cursorTarget?.blockType === 'text')}
          hasActiveTableCell={Boolean(activeTableBlock && activeCell)}
          pendingSelectedText={cursorTarget?.selectedText || ''}
          assignDrawerOpenSignal={assignDrawerOpenSignal}
          referencedKeys={referencedKeys}
          showAllFields={true}
          onToggleShowAllFields={() => {}}
          onClearUnusedFields={handleClearUnusedFields}
          onUpdateField={handleUpdateField}
          onUnlinkFieldFromDoc={(fieldId) => {
            const target = activeDoc.fields.find((f) => f.id === fieldId);
            if (target) setConfirmRemove({ scope: 'document', field: target });
          }}
          onDeleteField={(fieldId) => {
            const target = activeDoc.fields.find((f) => f.id === fieldId);
            if (target) setConfirmRemove({ scope: 'sidebar', field: target });
          }}
          onCreateAndInsertField={handleCreateAndInsertField}
          onInsertExistingFieldAtCursor={handleInsertExistingFieldAtCursor}
          activeTableBlock={activeTableBlock}
          activeCell={activeCell}
          selectionRange={selectionRange}
          rangeSelectMode={rangeSelectMode}
          onToggleRangeSelectMode={() => setRangeSelectMode((v) => !v)}
          onMoveActiveTable={(dir) => {
            if (activeTableBlock) handleMoveBlock(activePage.id, activeTableBlock.id, dir);
          }}
          onInsertTableHere={() => handleAddBlock(activePage.id, 'table', activeBlockId || undefined)}
          onTableAction={handleTableAction}
          onUpdateTableStyle={(patch: Partial<ContractTableStyle>) => {
            if (!activeTableBlock) return;
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== activePage.id
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === activeTableBlock.id && b.type === 'table'
                            ? { ...b, tableStyle: { ...b.tableStyle, ...patch } }
                            : b
                        ),
                      }
                ),
              }),
              `table-style:${activeTableBlock.id}`
            );
          }}
          onUpdateTableColumnWidths={(widths) => {
            if (!activeTableBlock) return;
            updateActiveDoc(
              (prev) => ({
                ...prev,
                pages: prev.pages.map((p) =>
                  p.id !== activePage.id
                    ? p
                    : {
                        ...p,
                        blocks: p.blocks.map((b) =>
                          b.id === activeTableBlock.id && b.type === 'table'
                            ? { ...b, columnWidths: widths }
                            : b
                        ),
                      }
                ),
              }),
              `colwidth:${activeTableBlock.id}`
            );
          }}
          onUpdateActiveCellStyle={(patch) => {
            if (!activeTableBlock || !activeCell) return;
            updateActiveDoc((prev) => ({
              ...prev,
              pages: prev.pages.map((p) =>
                p.id !== activePage.id
                  ? p
                  : {
                      ...p,
                      blocks: p.blocks.map((b) => {
                        if (b.id !== activeTableBlock.id || b.type !== 'table') return b;
                        return {
                          ...b,
                          rows: b.rows.map((r, rIdx) =>
                            r.map((cell, cIdx) =>
                              rIdx === activeCell.row && cIdx === activeCell.col
                                ? { ...cell, ...patch }
                                : cell
                            )
                          ),
                        };
                      }),
                    }
              ),
            }));
          }}
        />
      </div>
        </>
      )}

      {/* Apple Confirmation Dialog for Deleting Contract File */}
      {confirmDeleteDoc && (
        <div
          className="contract-confirm-backdrop"
          onClick={() => setConfirmDeleteDoc(null)}
        >
          <div
            className="contract-confirm-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Delete Contract File?</h3>
            <p>
              Are you sure you want to delete <strong>{confirmDeleteDoc.name || 'Untitled Contract'}</strong>? You can still press Ctrl+Z right after to undo.
            </p>
            <div className="contract-confirm-actions">
              <button
                type="button"
                className="contract-confirm-btn-cancel"
                onClick={() => setConfirmDeleteDoc(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="contract-confirm-btn-delete"
                onClick={() => {
                  handleDeleteContractById(confirmDeleteDoc.id);
                  setConfirmDeleteDoc(null);
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Apple Confirmation Dialog for Removing from Document vs Deleting from Sidebar */}
      {confirmRemove && (
        <div
          className="contract-confirm-backdrop"
          onClick={() => setConfirmRemove(null)}
        >
          <div
            className="contract-confirm-dialog"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>
              {confirmRemove.scope === 'document'
                ? 'Remove from Document?'
                : 'Delete Field from Sidebar?'}
            </h3>
            <p>
              {confirmRemove.scope === 'document' ? (
                <>
                  Remove <strong>{confirmRemove.field.label}</strong> badges from this document? Its text stays as normal editable text, and the field stays saved in your sidebar.
                </>
              ) : (
                <>
                  Permanently delete <strong>{confirmRemove.field.label}</strong> from your Fields sidebar? Any badges for it in the document will become normal editable text.
                </>
              )}
            </p>
            <div className="contract-confirm-actions">
              <button
                type="button"
                className="contract-confirm-btn-cancel"
                onClick={() => setConfirmRemove(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="contract-confirm-btn-delete"
                onClick={() => {
                  handleDeleteField(
                    confirmRemove.field.id,
                    confirmRemove.scope === 'sidebar'
                  );
                  setConfirmRemove(null);
                }}
              >
                {confirmRemove.scope === 'document' ? 'Remove' : 'Delete Field'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
