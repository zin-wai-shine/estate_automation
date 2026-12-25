import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  FiRotateCcw,
  FiRotateCw,
  FiPlus,
  FiDownload,
  FiFileText,
  FiTag,
  FiGrid,
  FiBold,
  FiItalic,
  FiUnderline,
  FiAlignLeft,
  FiAlignCenter,
  FiAlignRight,
  FiBookmark,
  FiTrash2,
  FiChevronDown,
  FiX,
  FiMinus,
  FiArrowLeft,
  FiEye,
} from 'react-icons/fi';
import { Select } from '../../components/ui/Select';
import type {
  ContractBlock,
  ContractDocument,
  ContractField,
  ContractFieldType,
  ContractStyle,
  ContractTableBlock,
  ContractTableCell,
  ContractTableStyle,
  ContractTemplate,
} from './types';
import { BUILTIN_CONTRACT_TEMPLATES, cloneTemplateToDocument } from './defaultTemplates';
import {
  collectReferencedKeys,
  createCell,
  DEFAULT_TABLE_STYLE,
  escapeHtml,
  hydrateEditorHtml,
  normalizeFieldKey,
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
import {
  DocumentCanvas,
  type SelectionCursorTarget,
  type TableSelectionRange,
  type TokenRemovalTarget,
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

const INLINE_SIZE_STEPS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36];
const INLINE_SIZE_OPTIONS = INLINE_SIZE_STEPS.map((sz) => ({
  value: String(sz),
  label: `${sz} px`,
}));

function createDefaultTableBlock(title = 'Schedule & Cost Table'): ContractTableBlock {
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
  const { contractId: routeContractId } = useParams<{ contractId?: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const decodedRouteContractId = routeContractId ? decodeURIComponent(routeContractId) : undefined;
  const isPreviewRoute = Boolean(
    decodedRouteContractId && location.pathname.endsWith('/preview')
  );
  const studioMode: 'files' | 'editor' | 'preview' = isPreviewRoute
    ? 'preview'
    : decodedRouteContractId
      ? 'editor'
      : 'files';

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
      setShowExportBox(false);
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

  useEffect(() => {
    if (decodedRouteContractId) {
      const matched = contracts.find((c) => c.id === decodedRouteContractId);
      if (matched && matched.id !== activeDocId) {
        setActiveDocId(matched.id);
        setActivePageId(matched.pages[0]?.id || '');
        setActiveBlockId(matched.pages[0]?.blocks[0]?.id || null);
        setActiveCell(null);
        setSelectionRange(null);
        setFloatingAssignPrompt(null);
      }
      return;
    }
    if (contracts.length === 0) {
      if (activeDocId !== '') setActiveDocId('');
      return;
    }
    if (activeDoc && activeDoc.id !== activeDocId) {
      setActiveDocId(activeDoc.id);
    }
  }, [decodedRouteContractId, contracts, activeDoc, activeDocId]);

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

  const [activePageId, setActivePageId] = useState<string>(() => activeDoc?.pages[0]?.id || '');
  const [activeBlockId, setActiveBlockId] = useState<string | null>(
    () => activeDoc?.pages[0]?.blocks[0]?.id || null
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('fields');
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [assignDrawerOpenSignal, setAssignDrawerOpenSignal] = useState(0);
  const [blockFormatValue, setBlockFormatValue] = useState('P');
  const [inlineFontFamily, setInlineFontFamily] = useState('inherit');
  const [inlineFontSize, setInlineFontSize] = useState('14');
  const [showTagKeys, setShowTagKeys] = useState(false);
  const [showExportBox, setShowExportBox] = useState(false);
  const [headerPortalEl, setHeaderPortalEl] = useState<HTMLElement | null>(null);
  const exportBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncPortal = () => {
      setHeaderPortalEl(document.getElementById('header-action-portal'));
    };
    syncPortal();
    window.addEventListener('resize', syncPortal);
    return () => window.removeEventListener('resize', syncPortal);
  }, []);

  useEffect(() => {
    if (!showExportBox) return;
    const onDocDown = (e: MouseEvent) => {
      if (exportBoxRef.current && !exportBoxRef.current.contains(e.target as Node)) {
        setShowExportBox(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowExportBox(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [showExportBox]);
  const [zoom, setZoom] = useState<number>(() => {
    if (typeof window === 'undefined') return 66;
    if (window.innerWidth <= 768) return 46;
    const estCenter = window.innerWidth - 250 - 278 - 334 - 52;
    return Math.max(55, Math.min(85, Math.floor((estCenter / 794) * 100)));
  });
  const [mobilePane, setMobilePane] = useState<'canvas' | 'assign' | 'structure'>('canvas');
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
      if (window.innerWidth <= 768) {
        const fit = Math.max(38, Math.min(54, Math.floor(((window.innerWidth - 28) / 794) * 100)));
        setZoom(fit);
      } else {
        const canvasEl = document.querySelector('.contract-canvas-scroll');
        const avail = canvasEl ? canvasEl.clientWidth - 48 : window.innerWidth - 250 - 278 - 334 - 48;
        const fit = Math.max(55, Math.min(90, Math.floor((avail / 794) * 100)));
        setZoom(fit);
      }
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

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
    } else {
      saveLocalWorkspace({ contracts: prevSnapshot.contracts });
    }
  }, [persistDocumentDebounced]);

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
  }, [handleUndo, handleRedo]);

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
          const tmp = document.createElement('div');
          tmp.innerHTML = hydrateEditorHtml(`{{${field.key}}}`, [field], showTagKeys);
          const chipNode = tmp.firstElementChild;
          if (chipNode) {
            range.deleteContents();
            range.insertNode(chipNode);
            chipNode.after(document.createTextNode('\u00A0'));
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
            savedRangeRef.current = null;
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
        const tmp = document.createElement('div');
        tmp.innerHTML = hydrateEditorHtml(`{{${field.key}}}`, [field], showTagKeys);
        const chipNode = tmp.firstElementChild;
        if (chipNode) {
          range.deleteContents();
          range.insertNode(chipNode);
          // Add single space after inserted pill for comfortable typing
          const space = document.createTextNode('\u00A0');
          chipNode.after(space);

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
          savedRangeRef.current = null;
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
      showTagKeys,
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

  type RemoveConfirmState =
    | { scope: 'document'; field: ContractField; target: TokenRemovalTarget }
    | { scope: 'sidebar'; field: ContractField };
  const [confirmRemove, setConfirmRemove] = useState<RemoveConfirmState | null>(null);

  const referencedKeys = useMemo(() => {
    return collectReferencedKeys(
      activeDoc.pages,
      activeDoc.style.showFooter ? activeDoc.style.footerText : undefined
    );
  }, [activeDoc.pages, activeDoc.style.showFooter, activeDoc.style.footerText]);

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

  const replaceFieldTokens = (
    input: string,
    key: string,
    replacement: string,
    targetOccurrence?: number
  ) => {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenRegex = new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, 'g');
    if (targetOccurrence === undefined) {
      return input.replace(tokenRegex, replacement);
    }
    let idx = 0;
    return input.replace(tokenRegex, (match) => (idx++ === targetOccurrence ? replacement : match));
  };

  // Unlinks badge(s) in document back to plain text while keeping the field saved in the sidebar
  const handleRemoveTokenFromDocument = (field: ContractField, target: TokenRemovalTarget) => {
    const plainText =
      field.type === 'list'
        ? (field.listItems || []).filter((x) => x.trim()).join(', ')
        : field.value || '';

    if (target.scope === 'footer') {
      updateActiveDoc((prev) => ({
        ...prev,
        style: {
          ...prev.style,
          footerText: replaceFieldTokens(
            prev.style.footerText || '',
            field.key,
            plainText,
            target.occurrenceIndex
          ),
        },
      }));
      return;
    }

    updateActiveDoc((prev) => ({
      ...prev,
      style: !target.blockId && !target.cellCoord && prev.style.footerText
        ? {
            ...prev.style,
            footerText: replaceFieldTokens(prev.style.footerText, field.key, plainText),
          }
        : prev.style,
      pages: prev.pages.map((p) => ({
        ...p,
        blocks: p.blocks.map((b) => {
          if (target.blockId && b.id !== target.blockId) return b;
          if (b.type === 'text' && !target.cellCoord) {
            const cleaned = replaceFieldTokens(
              serializeEditorHtml(b.contentHtml),
              field.key,
              escapeHtml(plainText),
              target.blockId ? target.occurrenceIndex : undefined
            );
            return { ...b, contentHtml: cleaned };
          }
          if (b.type === 'table' && (target.cellCoord || !target.blockId)) {
            return {
              ...b,
              rows: b.rows.map((r, rIdx) =>
                r.map((cell, cIdx) => {
                  if (
                    target.cellCoord &&
                    (target.cellCoord.row !== rIdx || target.cellCoord.col !== cIdx)
                  ) {
                    return cell;
                  }
                  return {
                    ...cell,
                    text: replaceFieldTokens(
                      cell.text,
                      field.key,
                      plainText,
                      target.cellCoord ? target.occurrenceIndex : undefined
                    ),
                  };
                })
              ),
            };
          }
          return b;
        }),
      })),
    }));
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
          collectReferencedKeys(prev.pages, prev.style.showFooter ? prev.style.footerText : undefined)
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

  const handleDeleteField = (fieldId: string) => {
    updateActiveDoc((prev) => {
      const target = prev.fields.find((f) => f.id === fieldId);
      const nextFields = prev.fields.filter((f) => f.id !== fieldId);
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
    const used = new Set(
      collectReferencedKeys(
        activeDoc.pages,
        activeDoc.style.showFooter ? activeDoc.style.footerText : undefined
      )
    );
    updateActiveDoc((prev) => ({
      ...prev,
      fields: prev.fields.filter((f) => used.has(f.key)),
    }));
  };

  const handleAddBlock = (pageId: string, type: 'text' | 'table', afterBlockId?: string) => {
    const newBlock: ContractBlock =
      type === 'table'
        ? createDefaultTableBlock(`Table ${activePage.blocks.filter((b) => b.type === 'table').length + 1}`)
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
    updateActiveDoc((prev) => ({
      ...prev,
      pages: prev.pages.map((p) => {
        if (p.id !== pageId || p.blocks.length <= 1) return p;
        return { ...p, blocks: p.blocks.filter((b) => b.id !== blockId) };
      }),
    }));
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

  const handleSelectTableCell = (
    pageId: string,
    blockId: string,
    row: number,
    col: number,
    shiftKey: boolean
  ) => {
    setActivePageId(pageId);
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
                          ? { ...cell, text: nextText }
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
        if (destinationPageId) setActivePageId(destinationPageId);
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
    setActiveDocId(target.id);
    setActivePageId(target.pages[0]?.id || '');
    setActiveBlockId(target.pages[0]?.blocks[0]?.id || null);
    setActiveCell(null);
    setSelectionRange(null);
    setFloatingAssignPrompt(null);
    navigate(`/contracts/${encodeURIComponent(target.id)}`);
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
    setContracts(nextList);
    setActiveDocId(fresh.id);
    setActivePageId(fresh.pages[0]?.id || '');
    setActiveBlockId(fresh.pages[0]?.blocks[0]?.id || null);
    setActiveCell(null);
    setSelectionRange(null);
    setFloatingAssignPrompt(null);
    setFocusedFieldKey(null);
    setInspectorTab('fields');
    setMobilePane('canvas');
    saveLocalWorkspace({ contracts: nextList });
    saveContractDraftRemote(fresh);
    navigate(`/contracts/${encodeURIComponent(fresh.id)}`);
  };

  const handleDuplicateContractById = (docId: string) => {
    const source = contractsRef.current.find((c) => c.id === docId);
    if (!source) return;
    pushHistorySnapshot(true);
    const copy: ContractDocument = {
      ...JSON.parse(JSON.stringify(source)),
      id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${source.name || 'Untitled Contract'} (Copy)`,
      updatedAt: Date.now(),
    };
    const nextList = [copy, ...contractsRef.current];
    contractsRef.current = nextList;
    setContracts(nextList);
    saveLocalWorkspace({ contracts: nextList });
    saveContractDraftRemote(copy);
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

  const handleCreateNewDraft = () => {
    handleCreateNewContractFromLibrary();
  };

  const handleDeleteCurrentDraft = () => {
    if (!activeDocIdRef.current) return;
    const deletedId = activeDocIdRef.current;
    handleDeleteContractById(deletedId);
    const remaining = contractsRef.current;
    if (remaining.length === 0) {
      navigate('/contracts');
    } else if (studioMode !== 'files') {
      navigate(`/contracts/${encodeURIComponent(remaining[0].id)}`, { replace: true });
    }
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

  const headerDocumentControls = (
    <div className="contract-navbar-controls">
      <Select
        width="155px"
        height="32px"
        options={contracts.map((c) => ({ value: c.id, label: c.name || 'Untitled Contract' }))}
        value={activeDoc.id}
        onChange={(val) => {
          setActiveDocId(val);
          if (studioMode !== 'files') {
            navigate(`/contracts/${encodeURIComponent(val)}`);
          }
        }}
        placeholder="Select contract..."
      />

      <input
        type="text"
        className="contract-title-input contract-nav-title-input"
        value={activeDoc.name}
        onChange={(e) =>
          updateActiveDoc((prev) => ({ ...prev, name: e.target.value }), 'contract-title')
        }
        placeholder="Contract title..."
      />

      <div className="contract-nav-zoom-wrap">
        <Select
          width="74px"
          height="32px"
          value={String(zoom)}
          options={[
            { value: 'fit', label: 'Fit' },
            ...(!['50', '66', '80', '100', '120'].includes(String(zoom))
              ? [{ value: String(zoom), label: `${zoom}%` }]
              : []),
            { value: '50', label: '50%' },
            { value: '66', label: '66%' },
            { value: '80', label: '80%' },
            { value: '100', label: '100%' },
            { value: '120', label: '120%' },
          ]}
          onChange={(val) => {
            if (val === 'fit') {
              const canvasEl = document.querySelector('.contract-canvas-scroll');
              const avail = canvasEl ? canvasEl.clientWidth - 48 : window.innerWidth - 250 - 278 - 334 - 48;
              setZoom(Math.max(40, Math.min(100, Math.floor((avail / 794) * 100))));
            } else {
              setZoom(parseInt(val, 10));
            }
          }}
        />
      </div>

      <button
        type="button"
        className="contract-toolbar-btn"
        onClick={() => {
          setInspectorTab('defaults');
          if (window.innerWidth <= 768) setMobilePane('assign');
        }}
      >
        <FiBookmark /> Defaults
      </button>

      <button
        type="button"
        className="contract-toolbar-btn"
        onClick={() => {
          setShowExportBox(false);
          navigate(`/contracts/${encodeURIComponent(activeDoc.id)}/preview`);
        }}
        title="Preview final contract"
      >
        <FiEye /> Preview
      </button>

      <div className="contract-export-box-wrap" ref={exportBoxRef}>
        <button
          type="button"
          className="contract-export-btn is-pdf"
          disabled={exportingType !== null}
          onClick={() => setShowExportBox((v) => !v)}
        >
          <FiDownload />
          <span>
            {exportingType === 'pdf'
              ? 'Exporting PDF…'
              : exportingType === 'docx'
                ? 'Exporting DOCX…'
                : 'Export'}
          </span>
          <FiChevronDown className={showExportBox ? 'is-rotated' : ''} />
        </button>

        {showExportBox && (
          <>
            <div
              className="contract-export-backdrop"
              onClick={() => setShowExportBox(false)}
            />
            <div className="contract-export-popover" role="dialog" aria-label="Export Contract">
              <div className="contract-export-popover-head">
                <div>
                  <strong>Export Contract</strong>
                  <small>
                    {activeDoc.name} · {activeDoc.pages.filter((p) => p.visible).length || activeDoc.pages.length} page(s)
                  </small>
                </div>
                <button
                  type="button"
                  className="contract-tiny-action ea-mobile-only-inline"
                  onClick={() => setShowExportBox(false)}
                >
                  <FiX />
                </button>
              </div>

              <div className="contract-export-options">
                <button
                  type="button"
                  className="contract-export-option-row"
                  disabled={exportingType !== null}
                  onClick={async () => {
                    setShowExportBox(false);
                    await handleExportPdf();
                  }}
                >
                  <span className="contract-export-opt-icon">
                    <FiDownload />
                  </span>
                  <span className="contract-export-opt-body">
                    <strong>Download as PDF (.pdf)</strong>
                    <small>High-resolution A4 file ready to sign &amp; share</small>
                  </span>
                </button>

                <button
                  type="button"
                  className="contract-export-option-row"
                  disabled={exportingType !== null}
                  onClick={async () => {
                    setShowExportBox(false);
                    await handleExportDocx();
                  }}
                >
                  <span className="contract-export-opt-icon">
                    <FiFileText />
                  </span>
                  <span className="contract-export-opt-body">
                    <strong>Download as Word (.docx)</strong>
                    <small>Editable in Microsoft Word &amp; Google Docs</small>
                  </span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const headerPreviewControls = (
    <div className="contract-navbar-controls">
      <button
        type="button"
        className="contract-toolbar-btn"
        onClick={() => {
          setShowExportBox(false);
          navigate(`/contracts/${encodeURIComponent(activeDoc.id)}`);
        }}
        title="Back to contract editor"
      >
        <FiArrowLeft /> Back to Editor
      </button>

      <button
        type="button"
        className="contract-toolbar-btn"
        onClick={() => {
          setShowExportBox(false);
          navigate('/contracts');
        }}
        title="All contract files"
      >
        Files
      </button>

      <button
        type="button"
        className="contract-toolbar-btn"
        disabled={exportingType !== null}
        onClick={handleExportPdf}
      >
        <FiDownload /> {exportingType === 'pdf' ? 'Exporting…' : 'PDF'}
      </button>

      <button
        type="button"
        className="contract-toolbar-btn"
        disabled={exportingType !== null}
        onClick={handleExportDocx}
      >
        <FiFileText /> {exportingType === 'docx' ? 'Exporting…' : 'Word'}
      </button>
    </div>
  );

  const routeDocFound = !decodedRouteContractId || contracts.some((c) => c.id === decodedRouteContractId);

  return (
    <div className="contract-studio-root">
      {headerPortalEl &&
        (studioMode === 'editor'
          ? createPortal(headerDocumentControls, headerPortalEl)
          : studioMode === 'preview'
            ? createPortal(headerPreviewControls, headerPortalEl)
            : null)}

      {studioMode === 'files' ? (
        <ContractFilesView
          contracts={contracts}
          templates={templates}
          defaultTemplateId={defaultTemplateId}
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
          {!headerPortalEl && (
            <header className="contract-preview-topbar">{headerPreviewControls}</header>
          )}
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
                      padding: `${activeDoc.style.paddingY || 44}px ${activeDoc.style.paddingX || 48}px ${getContractSheetBottomPadding(activeDoc)}px ${activeDoc.style.paddingX || 48}px`,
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
              {!headerPortalEl && headerDocumentControls}

              <button
                type="button"
                className="contract-toolbar-btn"
                onClick={() => {
                  setShowExportBox(false);
                  navigate('/contracts');
                }}
                title="Back to all contract files"
              >
                <FiArrowLeft /> Files
              </button>

              <button
                type="button"
                className="contract-toolbar-btn"
                onClick={handleCreateNewDraft}
                title="New contract from default"
              >
                <FiPlus /> New
              </button>

          {contracts.length > 1 && (
            <button
              type="button"
              className="contract-toolbar-icon-btn is-danger"
              onClick={handleDeleteCurrentDraft}
              title="Delete draft"
            >
              <FiTrash2 />
            </button>
          )}
        </div>

        {/* Rich-Text + Element Controls */}
        <div className="contract-sub-center">
          <div className="contract-format-group">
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

          <div className="contract-format-group ea-desktop-only-flex">
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('bold'); }} title="Bold"><FiBold /></button>
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('italic'); }} title="Italic"><FiItalic /></button>
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('underline'); }} title="Underline"><FiUnderline /></button>
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('justifyLeft'); }} title="Align Left"><FiAlignLeft /></button>
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('justifyCenter'); }} title="Align Center"><FiAlignCenter /></button>
            <button type="button" className="contract-toolbar-icon-btn" onMouseDown={(e) => { e.preventDefault(); handleExecFormat('justifyRight'); }} title="Align Right"><FiAlignRight /></button>
          </div>

          <div className="ea-desktop-only-flex">
            <Select
              width="98px"
              height="32px"
              preserveSelection
              value={blockFormatValue}
              options={[
                { value: 'P', label: 'Paragraph' },
                { value: 'H2', label: 'Heading 1' },
                { value: 'H3', label: 'Heading 2' },
                { value: 'UL', label: 'Bullet List' },
                { value: 'OL', label: 'Numbered List' },
              ]}
              onChange={(val) => {
                setBlockFormatValue(val);
                if (val === 'UL') handleExecFormat('insertUnorderedList');
                else if (val === 'OL') handleExecFormat('insertOrderedList');
                else handleExecFormat('formatBlock', val);
              }}
            />
          </div>

          <div className="contract-font-toolbar-group ea-desktop-only-flex">
            <Select
              width="84px"
              height="32px"
              preserveSelection
              value={inlineFontFamily}
              options={INLINE_FONT_OPTIONS}
              onChange={(val) => handleApplyTextStyle('fontFamily', val)}
            />
            <div className="contract-size-stepper">
              <button
                type="button"
                className="contract-size-step-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  stepInlineFontSize(-1);
                }}
                title="Decrease text size"
              >
                <FiMinus />
              </button>
              <Select
                width="60px"
                height="28px"
                preserveSelection
                value={inlineFontSize}
                options={
                  INLINE_SIZE_OPTIONS.some((o) => o.value === inlineFontSize)
                    ? INLINE_SIZE_OPTIONS
                    : [{ value: inlineFontSize, label: `${inlineFontSize} px` }, ...INLINE_SIZE_OPTIONS]
                }
                onChange={(val) => handleApplyTextStyle('fontSize', val)}
              />
              <button
                type="button"
                className="contract-size-step-btn"
                onMouseDown={(e) => {
                  e.preventDefault();
                  stepInlineFontSize(1);
                }}
                title="Increase text size"
              >
                <FiPlus />
              </button>
            </div>
          </div>

          <div className="contract-format-group">
            <button
              type="button"
              className="contract-toolbar-btn is-borderless"
              onClick={() => {
                setInspectorTab('fields');
                setAssignDrawerOpenSignal((s) => s + 1);
                if (window.innerWidth <= 768) setMobilePane('assign');
              }}
              title="Assign editable field at cursor"
            >
              <FiTag /> Assign
            </button>
            <button
              type="button"
              className="contract-toolbar-btn is-borderless"
              onClick={() => handleAddBlock(activePage.id, 'table', activeBlockId || undefined)}
              title="Insert adjustable table"
            >
              <FiGrid /> + Table
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Mode Switcher (Apple Segmented Control) */}
      <div className="contract-mobile-switcher">
        <button
          type="button"
          className={mobilePane === 'canvas' ? 'is-active' : ''}
          onClick={() => setMobilePane('canvas')}
        >
          Document
        </button>
        <button
          type="button"
          className={mobilePane === 'assign' ? 'is-active' : ''}
          onClick={() => setMobilePane('assign')}
        >
          Assign &amp; Table
        </button>
        <button
          type="button"
          className={mobilePane === 'structure' ? 'is-active' : ''}
          onClick={() => setMobilePane('structure')}
        >
          Pages &amp; Style
        </button>
      </div>

      {/* 3-Column Studio Body */}
      <div className={`contract-workspace-grid mobile-pane-${mobilePane}`}>
        <LeftPanel
          doc={activeDoc}
          templates={templates}
          activePageId={activePage.id}
          activeBlockId={activeBlockId}
          onSelectPage={(pid) => {
            setActivePageId(pid);
            const targetP = activeDoc.pages.find((p) => p.id === pid);
            setActiveBlockId(targetP?.blocks[0]?.id || null);
            if (window.innerWidth <= 768) setMobilePane('canvas');
          }}
          onAddPage={() => {
            const npId = `page_${Date.now()}`;
            const nbId = `txt_${Date.now()}`;
            updateActiveDoc((prev) => ({
              ...prev,
              pages: [
                ...prev.pages,
                {
                  id: npId,
                  title: `Page ${prev.pages.length + 1}`,
                  visible: true,
                  blocks: [
                    {
                      id: nbId,
                      type: 'text',
                      title: 'Page Section',
                      visible: true,
                      contentHtml: '<h3>Continued Agreement Terms</h3><p>Add clauses or insert tables on this page.</p>',
                    },
                  ],
                },
              ],
            }));
            setActivePageId(npId);
            setActiveBlockId(nbId);
          }}
          onTogglePageVisibility={(pid) => {
            updateActiveDoc((prev) => ({
              ...prev,
              pages: prev.pages.map((p) => (p.id === pid ? { ...p, visible: !p.visible } : p)),
            }));
          }}
          onDeletePage={(pid) => {
            if (activeDoc.pages.length <= 1) return;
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
          }}
          onSelectBlock={(bid) => {
            setActiveBlockId(bid);
            const blk = activePage.blocks.find((b) => b.id === bid);
            if (blk?.type === 'table') setInspectorTab('table');
            if (window.innerWidth <= 768) setMobilePane('canvas');
            const el = document.getElementById(`contract-block-${bid}`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
          onAddBlock={(type) => handleAddBlock(activePage.id, type, activeBlockId || undefined)}
          onMoveBlock={(bid, dir) => handleMoveBlock(activePage.id, bid, dir)}
          onToggleBlockVisibility={handleToggleBlockVisibility}
          onDeleteBlock={(bid) => handleDeleteBlock(activePage.id, bid)}
          onUpdateStyle={(patch: Partial<ContractStyle>) =>
            updateActiveDoc((prev) => ({ ...prev, style: { ...prev.style, ...patch } }), 'style')
          }
          onAssignFieldToFooter={handleAssignFieldToFooter}
          onSelectTemplate={handleApplyTemplate}
          onOpenTemplatesTab={() => {
            setInspectorTab('defaults');
            if (window.innerWidth <= 768) setMobilePane('assign');
          }}
        />

        <DocumentCanvas
          doc={activeDoc}
          zoom={zoom}
          activePageId={activePage.id}
          activeBlockId={activeBlockId}
          showTagKeys={showTagKeys}
          selectionRange={selectionRange}
          activeCell={activeCell}
          rangeSelectMode={rangeSelectMode}
          floatingAssignPrompt={floatingAssignPrompt}
          onFocusPage={(pid) => setActivePageId(pid)}
          onFocusBlock={(pid, bid) => {
            setActivePageId(pid);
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
          onClearSelection={() => {
            setActiveBlockId(null);
            setActiveCell(null);
            setSelectionRange(null);
            setRangeSelectMode(false);
            setCursorTarget(null);
            setFloatingAssignPrompt(null);
            setFocusedFieldKey(null);
            savedRangeRef.current = null;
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
          onRequestRemoveToken={(target) => {
            const field = activeDoc.fields.find((f) => f.key === target.key);
            if (field) {
              setConfirmRemove({ scope: 'document', field, target });
            }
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
          focusedFieldKey={focusedFieldKey}
          showTagKeys={showTagKeys}
          onToggleShowTagKeys={() => setShowTagKeys((v) => !v)}
          onToggleLockBodyMode={() =>
            updateActiveDoc((prev) => ({ ...prev, lockBodyMode: !prev.lockBodyMode }))
          }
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
            if (target) {
              setConfirmRemove({ scope: 'document', field: target, target: { key: target.key } });
            }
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
          templates={templates}
          defaultTemplateId={defaultTemplateId}
          onApplyTemplate={handleApplyTemplate}
          onSaveAsNewTemplate={handleSaveAsNewTemplate}
          onSetDefaultTemplate={handleSetDefaultTemplate}
          onDeleteTemplate={handleDeleteTemplate}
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
                  Remove <strong>{confirmRemove.field.label}</strong> from this document spot? Its text stays as normal editable text, and the field stays saved in your sidebar.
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
                  if (confirmRemove.scope === 'document') {
                    handleRemoveTokenFromDocument(confirmRemove.field, confirmRemove.target);
                  } else {
                    handleDeleteField(confirmRemove.field.id);
                  }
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
