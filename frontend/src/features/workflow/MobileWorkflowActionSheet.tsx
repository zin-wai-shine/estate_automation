import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiCopy,
  FiDownload,
  FiEdit2,
  FiFolder,
  FiFolderPlus,
  FiPlus,
  FiTrash2,
  FiX,
  FiXCircle,
} from 'react-icons/fi';
import { BsPinAngle, BsPinAngleFill } from 'react-icons/bs';
import { GoWorkflow } from 'react-icons/go';
import type { WorkflowFormat, WorkflowGroup } from './workflowFormats';

interface MobileWorkflowActionSheetProps {
  format: WorkflowFormat | null;
  workflowGroups: WorkflowGroup[];
  isDark: boolean;
  isPinned: boolean;
  inOpenGroup?: boolean;
  isActiveCanvas?: boolean;
  onClose: () => void;
  onCloseFromOpen?: (formatId: string) => void;
  onTogglePin: (formatId: string) => void;
  onExport: (format: WorkflowFormat) => void;
  onDuplicate: (format: WorkflowFormat) => void;
  onRename: (formatId: string, newName: string) => void;
  onMoveToGroup: (formatId: string, groupId?: string) => void;
  onCreateGroup: (name: string) => WorkflowGroup | void;
  onDelete: (format: WorkflowFormat) => void;
}

type SheetView = 'menu' | 'group' | 'rename';

export const MobileWorkflowActionSheet: React.FC<MobileWorkflowActionSheetProps> = ({
  format,
  workflowGroups,
  isDark,
  isPinned,
  inOpenGroup = false,
  isActiveCanvas = false,
  onClose,
  onCloseFromOpen,
  onTogglePin,
  onExport,
  onDuplicate,
  onRename,
  onMoveToGroup,
  onCreateGroup,
  onDelete,
}) => {
  const [view, setView] = useState<SheetView>('menu');
  const [renameValue, setRenameValue] = useState('');
  const [isCreatingNewGroup, setIsCreatingNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');

  useEffect(() => {
    setView('menu');
    setRenameValue(format?.name || '');
    setIsCreatingNewGroup(false);
    setNewGroupName('');
  }, [format?.id, format?.name]);

  if (!format || typeof document === 'undefined') return null;

  const currentGroup = workflowGroups.find((g) => g.id === format.groupId);

  const sheetBg = isDark ? '#1C1C1E' : '#F2F2F7';
  const cardBg = isDark ? '#2C2C2E' : '#FFFFFF';
  const hairline = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(60, 60, 67, 0.12)';
  const mutedText = isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.62)';
  const controlBg = isDark ? 'rgba(120, 120, 128, 0.22)' : 'rgba(120, 120, 128, 0.14)';
  const inputBg = isDark ? 'rgba(118, 118, 128, 0.24)' : 'rgba(118, 118, 128, 0.12)';
  const textPrimary = isDark ? '#FFFFFF' : '#111827';
  const appleBlue = isDark ? '#0A84FF' : '#007AFF';
  const appleRed = isDark ? '#FF453A' : '#FF3B30';

  const rowButtonStyle: React.CSSProperties = {
    width: '100%',
    minHeight: '52px',
    padding: '10px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    color: textPrimary,
    fontSize: '0.9375rem',
    fontWeight: 500,
    letterSpacing: '-0.015em',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
    cursor: 'pointer',
    textAlign: 'left',
  };

  const badgeStyle = (color?: string): React.CSSProperties => ({
    width: '26px',
    height: '26px',
    backgroundColor: 'transparent',
    color: color || textPrimary,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  });

  const handleSaveRename = () => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    onRename(format.id, trimmed);
    onClose();
  };

  const handleCreateAndMoveGroup = () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const created = onCreateGroup(trimmed);
    if (created && created.id) {
      onMoveToGroup(format.id, created.id);
      onClose();
      return;
    }
    setIsCreatingNewGroup(false);
    setNewGroupName('');
  };

  return createPortal(
    <>
      <div
        className="ea-mobile-action-sheet-backdrop"
        data-workflow-card-menu="true"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={format.name}
        className="ea-mobile-action-sheet"
        data-workflow-card-menu="true"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: sheetBg,
          color: textPrimary,
          borderTop: `0.5px solid ${hairline}`,
        }}
      >
        {/* Drag Grabber */}
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: '9px', paddingBottom: '4px' }}>
          <span
            style={{
              width: '38px',
              height: '5px',
              borderRadius: '9999px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(60, 60, 67, 0.22)',
            }}
          />
        </div>

        {/* Sheet Header */}
        <div
          style={{
            padding: '10px 16px 14px',
            borderBottom: `0.5px solid ${hairline}`,
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          {view !== 'menu' ? (
            <button
              type="button"
              onClick={() => {
                setView('menu');
                setIsCreatingNewGroup(false);
              }}
              aria-label="Back"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '9999px',
                border: 'none',
                backgroundColor: controlBg,
                color: textPrimary,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <FiChevronLeft size={20} />
            </button>
          ) : (
            <div
              style={{
                width: '28px',
                height: '28px',
                backgroundColor: 'transparent',
                color: isActiveCanvas ? appleBlue : textPrimary,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <GoWorkflow size={24} />
            </div>
          )}

          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: '1.0625rem',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: textPrimary,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {view === 'group'
                ? 'Move to Group'
                : view === 'rename'
                ? 'Rename Canvas'
                : format.name}
            </div>
            <div
              style={{
                fontSize: '0.8125rem',
                color: mutedText,
                marginTop: '1px',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {view === 'menu'
                ? [
                    isActiveCanvas ? 'Active Canvas' : inOpenGroup ? 'Open Canvas' : 'Workflow Canvas',
                    currentGroup ? currentGroup.name : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : format.name}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: controlBg,
              color: textPrimary,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <FiX size={18} />
          </button>
        </div>

        {/* Scrollable Sheet Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            WebkitOverflowScrolling: 'touch',
            padding: '14px 16px max(24px, calc(env(safe-area-inset-bottom, 0px) + 16px))',
            display: 'flex',
            flexDirection: 'column',
            gap: '14px',
          }}
        >
          {view === 'menu' && (
            <>
              {inOpenGroup && onCloseFromOpen && (
                <div
                  style={{
                    borderRadius: '16px',
                    backgroundColor: cardBg,
                    border: `0.5px solid ${hairline}`,
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onCloseFromOpen(format.id);
                      onClose();
                    }}
                    style={rowButtonStyle}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                      <span style={badgeStyle(textPrimary)}>
                        <FiXCircle size={20} />
                      </span>
                      <span>Close from Open</span>
                    </span>
                  </button>
                </div>
              )}

              <div
                style={{
                  borderRadius: '16px',
                  backgroundColor: cardBg,
                  border: `0.5px solid ${hairline}`,
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onTogglePin(format.id);
                    onClose();
                  }}
                  style={rowButtonStyle}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <span style={badgeStyle(textPrimary)}>
                      {isPinned ? <BsPinAngleFill size={19} /> : <BsPinAngle size={19} />}
                    </span>
                    <span>{isPinned ? 'Unpin from Top' : 'Pin to Top'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setView('group')}
                  style={{ ...rowButtonStyle, borderTop: `0.5px solid ${hairline}` }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <span style={badgeStyle(textPrimary)}>
                      <FiFolder size={20} />
                    </span>
                    <span>Group</span>
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: mutedText, fontSize: '0.875rem', maxWidth: '45%' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {currentGroup ? currentGroup.name : 'None'}
                    </span>
                    <FiChevronRight size={16} style={{ flexShrink: 0 }} />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRenameValue(format.name);
                    setView('rename');
                  }}
                  style={{ ...rowButtonStyle, borderTop: `0.5px solid ${hairline}` }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <span style={badgeStyle(textPrimary)}>
                      <FiEdit2 size={19} />
                    </span>
                    <span>Rename</span>
                  </span>
                  <FiChevronRight size={16} style={{ color: mutedText }} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onDuplicate(format);
                    onClose();
                  }}
                  style={{ ...rowButtonStyle, borderTop: `0.5px solid ${hairline}` }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <span style={badgeStyle(textPrimary)}>
                      <FiCopy size={19} />
                    </span>
                    <span>Duplicate</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onExport(format);
                  }}
                  style={{ ...rowButtonStyle, borderTop: `0.5px solid ${hairline}` }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <span style={badgeStyle(textPrimary)}>
                      <FiDownload size={19} />
                    </span>
                    <span>Export</span>
                  </span>
                </button>
              </div>

              <div
                style={{
                  borderRadius: '16px',
                  backgroundColor: cardBg,
                  border: `0.5px solid ${hairline}`,
                  overflow: 'hidden',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDelete(format);
                  }}
                  style={{ ...rowButtonStyle, color: appleRed }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                    <span style={badgeStyle(appleRed)}>
                      <FiTrash2 size={19} />
                    </span>
                    <span>Delete Workflow</span>
                  </span>
                </button>
              </div>
            </>
          )}

          {view === 'group' && (
            <>
              <div
                style={{
                  borderRadius: '16px',
                  backgroundColor: cardBg,
                  border: `0.5px solid ${hairline}`,
                  overflow: 'hidden',
                }}
              >
                {workflowGroups.map((g, idx) => {
                  const isSelected = format.groupId === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => {
                        onMoveToGroup(format.id, isSelected ? undefined : g.id);
                        onClose();
                      }}
                      style={{
                        ...rowButtonStyle,
                        borderTop: idx > 0 ? `0.5px solid ${hairline}` : 'none',
                        backgroundColor: isSelected ? 'rgba(10, 132, 255, 0.12)' : 'transparent',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <span style={badgeStyle(isSelected ? appleBlue : textPrimary)}>
                          <FiFolder size={20} />
                        </span>
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            fontWeight: isSelected ? 600 : 500,
                            color: isSelected ? (isDark ? '#64D2FF' : appleBlue) : textPrimary,
                          }}
                        >
                          {g.name}
                        </span>
                      </span>
                      {isSelected && <FiCheck size={18} style={{ color: appleBlue, flexShrink: 0 }} />}
                    </button>
                  );
                })}

                {!isCreatingNewGroup ? (
                  <button
                    type="button"
                    onClick={() => setIsCreatingNewGroup(true)}
                    style={{
                      ...rowButtonStyle,
                      borderTop: workflowGroups.length > 0 ? `0.5px solid ${hairline}` : 'none',
                      color: appleBlue,
                      fontWeight: 600,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
                      <span style={badgeStyle(appleBlue)}>
                        {workflowGroups.length === 0 ? <FiPlus size={20} /> : <FiFolderPlus size={20} />}
                      </span>
                      <span>{workflowGroups.length === 0 ? 'Create First Group' : 'New Group'}</span>
                    </span>
                  </button>
                ) : (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderTop: workflowGroups.length > 0 ? `0.5px solid ${hairline}` : 'none',
                      display: 'flex',
                      gap: '8px',
                      alignItems: 'center',
                    }}
                  >
                    <input
                      type="text"
                      autoFocus
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleCreateAndMoveGroup();
                        if (e.key === 'Escape') {
                          setIsCreatingNewGroup(false);
                          setNewGroupName('');
                        }
                      }}
                      placeholder="New group name..."
                      style={{
                        flex: 1,
                        height: '44px',
                        padding: '0 12px',
                        borderRadius: '11px',
                        border: 'none',
                        outline: 'none',
                        backgroundColor: inputBg,
                        color: textPrimary,
                        fontSize: '0.9375rem',
                      }}
                    />
                    <button
                      type="button"
                      disabled={!newGroupName.trim()}
                      onClick={handleCreateAndMoveGroup}
                      style={{
                        height: '44px',
                        padding: '0 16px',
                        borderRadius: '9999px',
                        border: 'none',
                        backgroundColor: newGroupName.trim() ? appleBlue : controlBg,
                        color: newGroupName.trim() ? '#FFFFFF' : mutedText,
                        fontSize: '0.9375rem',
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

              {format.groupId && (
                <div
                  style={{
                    borderRadius: '16px',
                    backgroundColor: cardBg,
                    border: `0.5px solid ${hairline}`,
                    overflow: 'hidden',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onMoveToGroup(format.id, undefined);
                      onClose();
                    }}
                    style={{ ...rowButtonStyle, color: appleRed, justifyContent: 'center', fontWeight: 600 }}
                  >
                    Remove from Group
                  </button>
                </div>
              )}
            </>
          )}

          {view === 'rename' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div
                style={{
                  borderRadius: '16px',
                  backgroundColor: cardBg,
                  border: `0.5px solid ${hairline}`,
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <input
                  type="text"
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveRename();
                  }}
                  placeholder="Canvas name..."
                  style={{
                    flex: 1,
                    height: '40px',
                    border: 'none',
                    outline: 'none',
                    backgroundColor: 'transparent',
                    color: textPrimary,
                    fontSize: '1rem',
                    fontWeight: 500,
                  }}
                />
                {renameValue && (
                  <button
                    type="button"
                    onClick={() => setRenameValue('')}
                    aria-label="Clear"
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '9999px',
                      border: 'none',
                      backgroundColor: controlBg,
                      color: mutedText,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <FiX size={14} />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={!renameValue.trim()}
                onClick={handleSaveRename}
                style={{
                  width: '100%',
                  height: '50px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: renameValue.trim() ? appleBlue : controlBg,
                  color: renameValue.trim() ? '#FFFFFF' : mutedText,
                  fontSize: '1rem',
                  fontWeight: 600,
                  cursor: renameValue.trim() ? 'pointer' : 'not-allowed',
                }}
              >
                Save Name
              </button>
            </div>
          )}
        </div>
      </div>
    </>,
    document.body
  );
};
