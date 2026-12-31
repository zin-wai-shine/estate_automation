import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiSearch,
  FiSquare,
  FiX,
  FiFolder,
  FiFolderPlus,
  FiChevronRight,
  FiEdit2,
  FiTrash2,
  FiPlus,
  FiCheck,
  FiMoreVertical,
} from 'react-icons/fi';
import { GoWorkflow } from 'react-icons/go';
import type { WorkflowFormat, WorkflowGroup } from './workflowFormats';

export const CANVASES_DRAWER_TOGGLE_EVENT = 'ea_canvases_drawer_toggled';
export const CANVASES_DRAWER_RIGHT_EDGE = 308;

export function useCanvasesDrawerOpen(): boolean {
  const [open, setOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? Boolean((window as any).__eaCanvasesDrawerOpen) : false
  );
  useEffect(() => {
    const onToggle = (e: Event) => {
      const val = Boolean((e as CustomEvent<{ open?: boolean }>).detail?.open);
      setOpen(val);
    };
    window.addEventListener(CANVASES_DRAWER_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(CANVASES_DRAWER_TOGGLE_EVENT, onToggle);
  }, []);
  return open;
}

export function clipNativeBoundsAroundCanvasesDrawer(
  raw: { x: number; y: number; width: number; height: number },
  drawerOpen: boolean,
  minExposedWidth = 240
): { bounds: { x: number; y: number; width: number; height: number }; hiddenByDrawer: boolean } {
  if (!drawerOpen || raw.x >= CANVASES_DRAWER_RIGHT_EDGE) {
    return { bounds: raw, hiddenByDrawer: false };
  }
  const rightEdge = raw.x + raw.width;
  const exposedWidth = rightEdge - CANVASES_DRAWER_RIGHT_EDGE;
  if (exposedWidth < minExposedWidth) {
    return { bounds: raw, hiddenByDrawer: true };
  }
  return {
    bounds: {
      ...raw,
      x: CANVASES_DRAWER_RIGHT_EDGE,
      width: Math.round(exposedWidth),
    },
    hiddenByDrawer: false,
  };
}

export interface CanvasSessionStatus {
  formatId: string;
  isRunning: boolean;
  hasError: boolean;
  completedCount: number;
  failedCount: number;
  totalCount: number;
  currentStepMessage?: string;
  updatedAt: number;
}

interface WorkflowCanvasListDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  formats: WorkflowFormat[];
  workflowGroups?: WorkflowGroup[];
  openedFormatIds: string[];
  visibleFormatId: string | null;
  isCanvasOpen: boolean;
  sessionStatuses: Record<string, CanvasSessionStatus>;
  isDark: boolean;
  onSelectCanvas: (format: WorkflowFormat) => void;
  onCloseCanvasSession: (formatId: string) => void;
  onStopCanvas: (formatId: string) => void;
  onCreateGroup?: (name: string) => WorkflowGroup | void;
  onRenameGroup?: (groupId: string, name: string) => void;
  onDeleteGroup?: (groupId: string) => void;
  onMoveFormatToGroup?: (formatId: string, groupId?: string) => void;
  onOpenGroup?: (groupFormats: WorkflowFormat[]) => void;
  onOpenMobileActionSheet?: (format: WorkflowFormat, opts: { inOpenGroup: boolean }) => void;
}

export const WorkflowCanvasListDrawer: React.FC<WorkflowCanvasListDrawerProps> = ({
  isOpen,
  onClose,
  formats,
  workflowGroups = [],
  openedFormatIds,
  visibleFormatId,
  isCanvasOpen,
  sessionStatuses,
  isDark,
  onSelectCanvas,
  onCloseCanvasSession,
  onStopCanvas,
  onCreateGroup,
  onRenameGroup,
  onDeleteGroup,
  onMoveFormatToGroup,
  onOpenGroup,
  onOpenMobileActionSheet,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(() => new Set());
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null);
  const [renamingGroupName, setRenamingGroupName] = useState('');
  const [hoveredRowKey, setHoveredRowKey] = useState<string | null>(null);
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [assignPickerState, setAssignPickerState] = useState<{
    rowKey: string;
    formatId: string;
    top: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as any).__eaCanvasesDrawerOpen = isOpen;
    window.dispatchEvent(new CustomEvent(CANVASES_DRAWER_TOGGLE_EVENT, { detail: { open: isOpen } }));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setAssignPickerState(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (assignPickerState) {
          setAssignPickerState(null);
        } else if (isCreatingGroup) {
          setIsCreatingGroup(false);
          setNewGroupName('');
        } else if (renamingGroupId) {
          setRenamingGroupId(null);
        } else {
          onClose();
        }
      }
    };
    const handleOutsideClick = (e: MouseEvent) => {
      if (!assignPickerState) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-assign-group-popover="1"]') || target?.closest('[data-assign-group-trigger="1"]')) {
        return;
      }
      setAssignPickerState(null);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('mousedown', handleOutsideClick, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousedown', handleOutsideClick, true);
    };
  }, [isOpen, onClose, assignPickerState, isCreatingGroup, renamingGroupId]);

  const openedSet = useMemo(() => {
    const set = new Set(openedFormatIds);
    if (isCanvasOpen && visibleFormatId) {
      set.add(visibleFormatId);
    }
    return set;
  }, [openedFormatIds, isCanvasOpen, visibleFormatId]);

  const filteredFormats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return formats;
    return formats.filter(
      (f) =>
        (f.name || '').toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q)
    );
  }, [formats, searchQuery]);

  // Group 1: Opened / Running Canvases (keep stable order so active selection stays in place)
  const openFormats = useMemo(() => {
    const orderIndex = new Map<string, number>();
    openedFormatIds.forEach((id, idx) => orderIndex.set(id, idx));
    return filteredFormats
      .filter((f) => openedSet.has(f.id) || Boolean(sessionStatuses[f.id]?.isRunning))
      .sort((a, b) => {
        const ai = orderIndex.has(a.id) ? orderIndex.get(a.id)! : Number.MAX_SAFE_INTEGER;
        const bi = orderIndex.has(b.id) ? orderIndex.get(b.id)! : Number.MAX_SAFE_INTEGER;
        return ai - bi;
      });
  }, [filteredFormats, openedFormatIds, openedSet, sessionStatuses]);

  const validGroupIds = useMemo(() => new Set(workflowGroups.map((g) => g.id)), [workflowGroups]);

  // Group 2: Not-open canvases without a workflow group
  const ungroupedClosedFormats = useMemo(
    () =>
      filteredFormats
        .filter(
          (f) =>
            !openedSet.has(f.id) &&
            !sessionStatuses[f.id]?.isRunning &&
            (!f.groupId || !validGroupIds.has(f.groupId))
        )
        .sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0)),
    [filteredFormats, openedSet, sessionStatuses, validGroupIds]
  );

  if (!formats) return null;

  // Palette matched cleanly to the Sidebox charcoal theme (#25282B)
  const panelBg = isDark ? '#25282B' : '#FFFFFF';
  const inputBg = isDark ? '#1B1D20' : '#F8FAFC';
  const surfaceBg = isDark ? 'rgba(255, 255, 255, 0.04)' : '#F8FAFC';
  const hoverBg = isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9';
  const borderCol = isDark ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0';
  const borderStrong = isDark ? 'rgba(255, 255, 255, 0.16)' : '#CBD5E1';

  const handleSubmitNewGroup = () => {
    const clean = newGroupName.trim();
    if (!clean || !onCreateGroup) return;
    onCreateGroup(clean);
    setNewGroupName('');
    setIsCreatingGroup(false);
  };

  const toggleGroupCollapsed = (groupId: string) => {
    setCollapsedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const renderRow = (format: WorkflowFormat, sectionKey: string, inOpenGroup: boolean) => {
    const st = sessionStatuses[format.id];
    const isRunning = Boolean(st?.isRunning);
    const hasError = Boolean(st?.hasError);
    const isViewing = isCanvasOpen && visibleFormatId === format.id;
    const isRowOpen = openedSet.has(format.id);
    const rowKey = `${sectionKey}:${format.id}`;
    const isHovered = hoveredRowKey === rowKey;
    const isAssigning = assignPickerState?.rowKey === rowKey;

    const iconColor = isRunning
      ? '#10B981'
      : hasError
      ? '#EF4444'
      : isViewing
      ? 'var(--text-primary)'
      : isDark
      ? '#9CA3AF'
      : '#64748B';

    const subText = isRunning ? 'Running' : hasError ? 'Error' : '';

    return (
      <div key={rowKey} className="ea-canvases-row" style={{ position: 'relative' }}>
        <div
          className="ea-canvases-row-card"
          data-active={isViewing ? 'true' : 'false'}
          data-running={isRunning ? 'true' : 'false'}
          onClick={() => {
            onSelectCanvas(format);
          }}
          onMouseEnter={() => setHoveredRowKey(rowKey)}
          onMouseLeave={() => setHoveredRowKey((cur) => (cur === rowKey ? null : cur))}
          style={{
            minHeight: '38px',
            boxSizing: 'border-box',
            padding: '6px 9px',
            borderRadius: '8px',
            backgroundColor: isViewing ? surfaceBg : isHovered ? hoverBg : 'transparent',
            border: isViewing
              ? `1px solid ${borderStrong}`
              : isHovered
              ? `1px solid ${borderCol}`
              : '1px solid transparent',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px',
            transition: 'background-color 0.14s ease, border-color 0.14s ease',
          }}
        >
          {/* Left: GoWorkflow Icon + Title */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
            <span className="ea-canvases-row-icon" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <GoWorkflow
                size={14}
                style={{
                  color: iconColor,
                  flexShrink: 0,
                  animation: isRunning ? 'eaPulseDot 1.6s infinite ease-in-out' : 'none',
                }}
              />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span
                  className="ea-canvases-row-title"
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: isViewing || isRunning ? 600 : 500,
                    color: 'var(--text-primary)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {format.name}
                </span>
                {isViewing && (
                  <span
                    className="ea-canvases-active-badge"
                    style={{
                      fontSize: '0.625rem',
                      fontWeight: 500,
                      color: 'var(--text-secondary)',
                      backgroundColor: inputBg,
                      border: `1px solid ${borderCol}`,
                      padding: '0 5px',
                      borderRadius: '4px',
                      lineHeight: '16px',
                      flexShrink: 0,
                    }}
                  >
                    Active
                  </span>
                )}
                {!inOpenGroup && isRowOpen && !isViewing && (
                  <span
                    title="Open"
                    style={{
                      width: '5px',
                      height: '5px',
                      borderRadius: '50%',
                      backgroundColor: '#10B981',
                      flexShrink: 0,
                      opacity: 0.85,
                    }}
                  />
                )}
              </div>
              {subText && (
                <div
                  className="ea-canvases-row-subtext"
                  data-state={isRunning ? 'running' : hasError ? 'error' : 'idle'}
                  style={{
                    fontSize: '0.6875rem',
                    color: isRunning
                      ? '#10B981'
                      : hasError
                      ? '#EF4444'
                      : 'var(--text-muted)',
                    marginTop: '1px',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {subText}
                </div>
              )}
            </div>
          </div>

          {/* Right actions */}
          <div className="ea-canvases-row-actions" style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flexShrink: 0, height: '24px' }}>
            {onMoveFormatToGroup && (
              <button
                type="button"
                className="ea-canvases-folder-btn"
                data-assign-group-trigger="1"
                data-assigning={isAssigning ? 'true' : 'false'}
                onClick={(e) => {
                  e.stopPropagation();
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  const estTop = Math.max(12, Math.min(window.innerHeight - 260, Math.round(rect.top - 12)));
                  setAssignPickerState((cur) =>
                    cur?.rowKey === rowKey ? null : { rowKey, formatId: format.id, top: estTop }
                  );
                }}
                title="Move to workflow group"
                style={{
                  width: '22px',
                  height: '22px',
                  borderRadius: '6px',
                  border: isAssigning ? `1px solid ${borderStrong}` : '1px solid transparent',
                  backgroundColor: isAssigning ? surfaceBg : 'transparent',
                  color: 'var(--text-muted)',
                  cursor: isHovered || isAssigning ? 'pointer' : 'default',
                  opacity: isHovered || isAssigning ? 1 : 0,
                  pointerEvents: isHovered || isAssigning ? 'auto' : 'none',
                  transition: 'opacity 0.12s ease',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FiFolder size={12} />
              </button>
            )}

            {isRunning ? (
              <button
                type="button"
                className="ea-canvases-stop-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onStopCanvas(format.id);
                }}
                title="Stop running workflow"
                style={{
                  height: '24px',
                  padding: '0 9px',
                  borderRadius: '6px',
                  border: '1px solid #B91C1C',
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  flexShrink: 0,
                }}
              >
                <FiSquare size={8} style={{ fill: 'currentColor' }} />
                <span>Stop</span>
              </button>
            ) : inOpenGroup ? (
              <button
                type="button"
                className="ea-canvases-row-close-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseCanvasSession(format.id);
                }}
                title="Close from open canvases"
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '6px',
                  border: '1px solid transparent',
                  backgroundColor: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <FiX size={13} />
              </button>
            ) : null}

            {!isRunning && onOpenMobileActionSheet && (
              <button
                type="button"
                className="ea-canvases-row-more-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMobileActionSheet(format, { inOpenGroup });
                }}
                aria-label={`Options for ${format.name}`}
              >
                <FiMoreVertical size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <style>{`
        @keyframes eaPulseDot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.45; transform: scale(1.2); }
        }
      `}</style>

      {/* Non-modal Floating Left Panel (keeps canvas interactive, slides smoothly in/out) */}
      <aside
        className={`ea-canvases-drawer${isOpen ? ' is-open' : ''}`}
        aria-label="Workflow Canvases"
        aria-hidden={!isOpen}
        style={{
          position: 'fixed',
          top: 'calc(12px + env(safe-area-inset-top, 0px))',
          bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))',
          left: 'max(12px, env(safe-area-inset-left, 0px))',
          width: '296px',
          maxWidth: 'calc(100vw - 24px)',
          zIndex: 99999,
          backgroundColor: panelBg,
          border: `1px solid ${borderCol}`,
          borderRadius: '12px',
          boxShadow: isDark
            ? '0 14px 36px rgba(0, 0, 0, 0.42)'
            : '0 10px 28px rgba(15, 23, 42, 0.12)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          transform: isOpen ? 'translateX(0)' : 'translateX(calc(-100% - 24px))',
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease',
          willChange: 'transform, opacity',
        }}
      >
        {/* Header */}
        <div
          className="ea-canvases-header"
          style={{
            padding: '12px 14px',
            borderBottom: `1px solid ${borderCol}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
          }}
        >
          <div className="ea-canvases-header-top" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <div className="ea-canvases-title" style={{ fontSize: '0.84375rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              Canvases
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {onCreateGroup && (
                <button
                  type="button"
                  className="ea-canvases-new-group-btn"
                  onClick={() => setIsCreatingGroup((v) => !v)}
                  title="Create workflow group"
                  style={{
                    height: '26px',
                    padding: '0 8px',
                    borderRadius: '7px',
                    border: `1px solid ${isCreatingGroup ? borderStrong : borderCol}`,
                    backgroundColor: isCreatingGroup ? surfaceBg : inputBg,
                    color: 'var(--text-primary)',
                    fontSize: '0.6875rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <FiFolderPlus size={12} />
                  <span>New Group</span>
                </button>
              )}

              <button
                type="button"
                className="ea-canvases-close-btn"
                onClick={onClose}
                aria-label="Close canvas list"
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '7px',
                  border: '1px solid transparent',
                  backgroundColor: 'transparent',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FiX size={14} />
              </button>
            </div>
          </div>

          {/* Search */}
          <div
            className="ea-canvases-search-bar"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '0 10px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: inputBg,
              border: `1px solid ${borderCol}`,
            }}
          >
            <FiSearch size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search canvases..."
              style={{
                width: '100%',
                border: 'none',
                outline: 'none',
                backgroundColor: 'transparent',
                color: 'var(--text-primary)',
                fontSize: '0.75rem',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                className="ea-canvases-search-clear"
                onClick={() => setSearchQuery('')}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                }}
              >
                <FiX size={12} />
              </button>
            )}
          </div>

          {/* Inline Create Workflow Group Bar */}
          {isCreatingGroup && onCreateGroup && (
            <div className="ea-canvases-create-group-bar" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="text"
                autoFocus
                className="ea-canvases-create-group-input"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSubmitNewGroup();
                  if (e.key === 'Escape') {
                    setIsCreatingGroup(false);
                    setNewGroupName('');
                  }
                }}
                placeholder="Group name (e.g. Daily Post)..."
                style={{
                  flex: 1,
                  height: '30px',
                  padding: '0 9px',
                  borderRadius: '7px',
                  border: `1px solid ${borderStrong}`,
                  backgroundColor: inputBg,
                  color: 'var(--text-primary)',
                  fontSize: '0.75rem',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                className="ea-canvases-create-group-btn"
                onClick={handleSubmitNewGroup}
                disabled={!newGroupName.trim()}
                style={{
                  height: '30px',
                  padding: '0 10px',
                  borderRadius: '7px',
                  border: 'none',
                  backgroundColor: newGroupName.trim() ? '#10B981' : surfaceBg,
                  color: newGroupName.trim() ? '#FFFFFF' : 'var(--text-muted)',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  cursor: newGroupName.trim() ? 'pointer' : 'not-allowed',
                  flexShrink: 0,
                }}
              >
                Create
              </button>
            </div>
          )}
        </div>

        {/* Scrollable List: Open -> Workflow Groups -> Ungrouped Canvases */}
        <div
          className="ea-canvases-body"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          {/* 1. Open Canvases */}
          {openFormats.length > 0 && (
            <div className="ea-canvases-section" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div
                className="ea-canvases-section-title"
                style={{
                  padding: '2px 8px 4px',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <span>Open</span>
                <span style={{ opacity: 0.7 }}>({openFormats.length})</span>
              </div>
              <div className="ea-canvases-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {openFormats.map((f) => renderRow(f, 'open', true))}
              </div>
            </div>
          )}

          {/* 2. Workflow Groups (Create, Organize, and 1-click Open All in Group) */}
          {workflowGroups.length > 0 && (
            <div className="ea-canvases-section" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {openFormats.length > 0 && (
                <div className="ea-canvases-divider" style={{ height: '1px', backgroundColor: borderCol, margin: '2px 4px 0' }} />
              )}
              <div
                className="ea-canvases-section-title"
                style={{
                  padding: '0 8px',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                }}
              >
                Workflow Groups ({workflowGroups.length})
              </div>

              {workflowGroups.map((group) => {
                const members = filteredFormats.filter((f) => f.groupId === group.id);
                const isCollapsed = collapsedGroupIds.has(group.id);
                const isGroupHovered = hoveredGroupId === group.id;
                const isRenaming = renamingGroupId === group.id;
                const allMembersOpen = members.length > 0 && members.every((m) => openedSet.has(m.id));

                return (
                  <div
                    key={group.id}
                    className="ea-canvases-group-card"
                    style={{
                      backgroundColor: 'transparent',
                      border: 'none',
                    }}
                  >
                    <div
                      className="ea-canvases-group-header"
                      onMouseEnter={() => setHoveredGroupId(group.id)}
                      onMouseLeave={() => setHoveredGroupId((cur) => (cur === group.id ? null : cur))}
                      onClick={() => {
                        if (!isRenaming) toggleGroupCollapsed(group.id);
                      }}
                      style={{
                        minHeight: '34px',
                        boxSizing: 'border-box',
                        padding: '5px 8px',
                        borderRadius: '7px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        cursor: 'pointer',
                        backgroundColor: 'transparent',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1 }}>
                        <FiChevronRight
                          size={12}
                          className="ea-canvases-group-chevron"
                          style={{
                            color: 'var(--text-muted)',
                            flexShrink: 0,
                            transform: isCollapsed ? 'rotate(0deg)' : 'rotate(90deg)',
                            transition: 'transform 0.15s ease',
                          }}
                        />
                        <span className="ea-canvases-group-folder-icon" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          <FiFolder size={13} style={{ color: '#9CA3AF', flexShrink: 0 }} />
                        </span>
                        {isRenaming ? (
                          <input
                            type="text"
                            autoFocus
                            value={renamingGroupName}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenamingGroupName(e.target.value)}
                            onBlur={() => {
                              if (onRenameGroup && renamingGroupName.trim()) {
                                onRenameGroup(group.id, renamingGroupName.trim());
                              }
                              setRenamingGroupId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (onRenameGroup && renamingGroupName.trim()) {
                                  onRenameGroup(group.id, renamingGroupName.trim());
                                }
                                setRenamingGroupId(null);
                              }
                              if (e.key === 'Escape') setRenamingGroupId(null);
                            }}
                            style={{
                              flex: 1,
                              minWidth: 0,
                              height: '22px',
                              padding: '0 6px',
                              borderRadius: '5px',
                              border: `1px solid ${borderStrong}`,
                              backgroundColor: inputBg,
                              color: 'var(--text-primary)',
                              fontSize: '0.75rem',
                              outline: 'none',
                            }}
                          />
                        ) : (
                          <>
                            <span
                              style={{
                                fontSize: '0.76rem',
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {group.name}
                            </span>
                            <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                              ({members.length})
                            </span>
                          </>
                        )}
                      </div>

                      <div
                        className="ea-canvases-group-actions"
                        onClick={(e) => e.stopPropagation()}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', flexShrink: 0, height: '22px' }}
                      >
                        {onRenameGroup && (
                          <button
                            type="button"
                            className="ea-canvases-group-action-btn"
                            title="Rename group"
                            onClick={() => {
                              setRenamingGroupId(group.id);
                              setRenamingGroupName(group.name);
                            }}
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: 'var(--text-muted)',
                              cursor: isGroupHovered ? 'pointer' : 'default',
                              opacity: isGroupHovered ? 1 : 0,
                              pointerEvents: isGroupHovered ? 'auto' : 'none',
                              transition: 'opacity 0.12s ease',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <FiEdit2 size={11} />
                          </button>
                        )}
                        {onDeleteGroup && (
                          <button
                            type="button"
                            className="ea-canvases-group-action-btn"
                            title="Delete group"
                            onClick={() => onDeleteGroup(group.id)}
                            style={{
                              width: '20px',
                              height: '20px',
                              borderRadius: '5px',
                              border: 'none',
                              backgroundColor: 'transparent',
                              color: 'var(--text-muted)',
                              cursor: isGroupHovered ? 'pointer' : 'default',
                              opacity: isGroupHovered ? 1 : 0,
                              pointerEvents: isGroupHovered ? 'auto' : 'none',
                              transition: 'opacity 0.12s ease',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <FiTrash2 size={11} />
                          </button>
                        )}
                        {members.length > 0 && onOpenGroup && (
                          <button
                            type="button"
                            className="ea-canvases-group-open-btn"
                            onClick={() => onOpenGroup(members)}
                            title={`Open all ${members.length} workflow(s) in ${group.name}`}
                            style={{
                              height: '22px',
                              padding: '0 8px',
                              borderRadius: '5px',
                              border: `1px solid ${borderCol}`,
                              backgroundColor: 'transparent',
                              color: allMembersOpen ? 'var(--text-primary)' : 'var(--text-secondary)',
                              fontSize: '0.65rem',
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            {allMembersOpen ? 'Opened' : 'Open'}
                          </button>
                        )}
                      </div>
                    </div>

                    {!isCollapsed && (
                      <div
                        className="ea-canvases-group-members"
                        style={{
                          marginLeft: '14px',
                          paddingLeft: '8px',
                          paddingTop: '3px',
                          paddingBottom: '2px',
                          borderLeft: `1px solid ${borderCol}`,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '3px',
                        }}
                      >
                        {members.length > 0 ? (
                          members.map((f) => renderRow(f, `grp:${group.id}`, false))
                        ) : (
                          <div style={{ padding: '6px 10px', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                            Empty — hover a canvas and click the folder icon to add.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 3. Ungrouped Closed Canvases */}
          {ungroupedClosedFormats.length > 0 && (
            <div className="ea-canvases-section" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              {(openFormats.length > 0 || workflowGroups.length > 0) && (
                <div className="ea-canvases-divider" style={{ height: '1px', backgroundColor: borderCol, margin: '2px 4px 4px' }} />
              )}
              <div
                className="ea-canvases-section-title"
                style={{
                  padding: '2px 8px 4px',
                  fontSize: '0.6875rem',
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                }}
              >
                Canvases ({ungroupedClosedFormats.length})
              </div>
              <div className="ea-canvases-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {ungroupedClosedFormats.map((f) => renderRow(f, 'other', false))}
              </div>
            </div>
          )}

          {openFormats.length === 0 && workflowGroups.length === 0 && ungroupedClosedFormats.length === 0 && (
            <div
              style={{
                padding: '18px 8px',
                fontSize: '0.75rem',
                color: 'var(--text-muted)',
                textAlign: 'center',
              }}
            >
              No matching canvases
            </div>
          )}
        </div>
      </aside>

      {/* Extra Floating Sidebar Box for Assigning to Workflow Group (next to Canvases sidebar, matching exact theme) */}
      {isOpen && assignPickerState && onMoveFormatToGroup && typeof document !== 'undefined' && (() => {
        const targetFormat = formats.find((f) => f.id === assignPickerState.formatId);
        if (!targetFormat) return null;
        return createPortal(
          <>
            <div
              className="ea-assign-group-backdrop"
              onClick={(e) => {
                e.stopPropagation();
                setAssignPickerState(null);
              }}
            />
            <div
              data-assign-group-popover="1"
              className="ea-assign-group-popover"
              onClick={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: `${assignPickerState.top}px`,
                left: `${CANVASES_DRAWER_RIGHT_EDGE + 8}px`,
                width: '232px',
                maxHeight: '320px',
                zIndex: 100000,
                backgroundColor: panelBg,
                border: `1px solid ${borderCol}`,
                borderRadius: '12px',
                boxShadow: isDark
                  ? '0 14px 36px rgba(0, 0, 0, 0.42)'
                  : '0 10px 28px rgba(15, 23, 42, 0.12)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div
                className="ea-assign-group-header"
                style={{
                  padding: '10px 12px',
                  borderBottom: `1px solid ${borderCol}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="ea-assign-group-title" style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.2 }}>
                    Move to Group
                  </div>
                  <div
                    className="ea-assign-group-subtitle"
                    style={{
                      fontSize: '0.66rem',
                      color: 'var(--text-muted)',
                      marginTop: '2px',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {targetFormat.name}
                  </div>
                </div>
                <button
                  type="button"
                  className="ea-assign-group-close-btn"
                  aria-label="Close Move to Group"
                  onClick={() => setAssignPickerState(null)}
                >
                  <FiX size={16} />
                </button>
              </div>

              <div className="ea-assign-group-list" style={{ padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px', overflowY: 'auto' }}>
                {workflowGroups.length === 0 ? (
                  <button
                    type="button"
                    className="ea-assign-group-create-btn"
                    onClick={() => {
                      setAssignPickerState(null);
                      setIsCreatingGroup(true);
                    }}
                    style={{
                      padding: '7px 9px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: '#38BDF8',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '7px',
                    }}
                  >
                    <span className="ea-assign-group-item-icon" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <FiPlus size={13} />
                    </span>
                    <span>Create first group...</span>
                  </button>
                ) : (
                  workflowGroups.map((g) => {
                    const isMember = targetFormat.groupId === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        className="ea-assign-group-item"
                        data-selected={isMember ? 'true' : 'false'}
                        onClick={() => {
                          onMoveFormatToGroup(targetFormat.id, isMember ? undefined : g.id);
                          setAssignPickerState(null);
                        }}
                        style={{
                          padding: '7px 9px',
                          borderRadius: '8px',
                          border: isMember ? `1px solid ${borderStrong}` : '1px solid transparent',
                          backgroundColor: isMember ? surfaceBg : 'transparent',
                          color: isMember ? '#10B981' : 'var(--text-primary)',
                          fontSize: '0.76rem',
                          fontWeight: isMember ? 600 : 500,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          textAlign: 'left',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span className="ea-assign-group-item-icon" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <FiFolder size={13} style={{ flexShrink: 0 }} />
                          </span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.name}</span>
                        </span>
                        {isMember && <FiCheck size={13} className="ea-assign-group-check" style={{ flexShrink: 0 }} />}
                      </button>
                    );
                  })
                )}

                {targetFormat.groupId && validGroupIds.has(targetFormat.groupId) && (
                  <>
                    <div className="ea-assign-group-divider" style={{ height: '1px', backgroundColor: borderCol, margin: '4px 4px 2px' }} />
                    <button
                      type="button"
                      className="ea-assign-group-remove-btn"
                      onClick={() => {
                        onMoveFormatToGroup(targetFormat.id, undefined);
                        setAssignPickerState(null);
                      }}
                      style={{
                        padding: '7px 9px',
                        borderRadius: '8px',
                        border: '1px solid transparent',
                        backgroundColor: 'transparent',
                        color: '#F87171',
                        fontSize: '0.73rem',
                        fontWeight: 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      Remove from group
                    </button>
                  </>
                )}
              </div>
            </div>
          </>,
          document.body
        );
      })()}
    </>
  );
};
