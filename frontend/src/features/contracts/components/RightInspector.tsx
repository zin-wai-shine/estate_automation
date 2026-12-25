import React, { useEffect, useRef, useState } from 'react';
import {
  FiPlus,
  FiTrash2,
  FiArrowUp,
  FiArrowDown,
  FiTag,
  FiGrid,
  FiBookmark,
  FiCheck,
  FiLock,
  FiUnlock,
  FiCode,
  FiAlignLeft,
  FiAlignCenter,
  FiAlignRight,
  FiColumns,
  FiLayers,
  FiCrosshair,
  FiMoreHorizontal,
  FiChevronDown,
  FiX,
} from 'react-icons/fi';
import { Select } from '../../../components/ui/Select';
import type {
  ContractDocument,
  ContractField,
  ContractFieldType,
  ContractTableBlock,
  ContractTableHeaderPosition,
  ContractTableStyle,
  ContractTemplate,
} from '../types';
import {
  getEffectiveHeaderPosition,
  getNormalizedColumnWidths,
  normalizeFieldKey,
} from '../utils/templateEngine';
import type { TableSelectionRange } from './DocumentCanvas';

export type InspectorTab = 'fields' | 'table' | 'defaults';

interface RightInspectorProps {
  doc: ContractDocument;
  activeTab: InspectorTab;
  onChangeTab: (tab: InspectorTab) => void;
  focusedFieldKey: string | null;
  showTagKeys: boolean;
  onToggleShowTagKeys: () => void;
  onToggleLockBodyMode: () => void;
  hasActiveTextCursor: boolean;
  hasActiveTableCell: boolean;
  pendingSelectedText: string;
  assignDrawerOpenSignal?: number;
  referencedKeys: string[];
  showAllFields: boolean;
  onToggleShowAllFields: () => void;
  onClearUnusedFields: () => void;
  onUpdateField: (fieldId: string, patch: Partial<ContractField>) => void;
  onUnlinkFieldFromDoc: (fieldId: string) => void;
  onDeleteField: (fieldId: string) => void;
  onCreateAndInsertField: (
    label: string,
    type: ContractFieldType,
    initialValue: string
  ) => void;
  onInsertExistingFieldAtCursor: (fieldKey: string) => void;
  activeTableBlock: ContractTableBlock | null;
  activeCell: { row: number; col: number } | null;
  selectionRange: TableSelectionRange | null;
  rangeSelectMode: boolean;
  onToggleRangeSelectMode: () => void;
  onMoveActiveTable: (dir: -1 | 1) => void;
  onInsertTableHere: () => void;
  onTableAction: (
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
  ) => void;
  onUpdateTableStyle: (patch: Partial<ContractTableStyle>) => void;
  onUpdateTableColumnWidths: (widths: number[]) => void;
  onUpdateActiveCellStyle: (patch: { align?: 'left' | 'center' | 'right'; bold?: boolean; bg?: string }) => void;
  templates: ContractTemplate[];
  defaultTemplateId: string;
  onApplyTemplate: (template: ContractTemplate) => void;
  onSaveAsNewTemplate: (name: string, category: string, setAsDefault: boolean) => void;
  onSetDefaultTemplate: (templateId: string) => void;
  onDeleteTemplate: (templateId: string) => void;
}

const FIELD_TYPE_OPTIONS = [
  { value: 'text', label: 'Text' },
  { value: 'date', label: 'Date' },
  { value: 'number', label: 'Number' },
  { value: 'textarea', label: 'Paragraph' },
  { value: 'list', label: 'Bullet List' },
];

const GRID_MODE_OPTIONS = [
  { value: 'all', label: 'All Grid Borders' },
  { value: 'horizontal', label: 'Horizontal Lines Only' },
  { value: 'outer', label: 'Outer Rounded Frame' },
];

const HEADER_POSITION_OPTIONS = [
  { value: 'top', label: 'Top Row' },
  { value: 'left', label: 'Left Column' },
  { value: 'right', label: 'Right Column' },
  { value: 'top-left', label: 'Top Row & Left Column' },
  { value: 'none', label: 'None (Plain Cells)' },
];

const TEMPLATE_CATEGORY_OPTIONS = [
  { value: 'Real Estate', label: 'Real Estate' },
  { value: 'Lease', label: 'Lease & Rental' },
  { value: 'Sale', label: 'Sale & Booking' },
  { value: 'General & Service', label: 'General & Service' },
];

export const RightInspector: React.FC<RightInspectorProps> = ({
  doc,
  activeTab,
  onChangeTab,
  focusedFieldKey,
  showTagKeys,
  onToggleShowTagKeys,
  onToggleLockBodyMode,
  hasActiveTextCursor,
  hasActiveTableCell,
  pendingSelectedText,
  assignDrawerOpenSignal = 0,
  referencedKeys,
  onClearUnusedFields,
  onUpdateField,
  onUnlinkFieldFromDoc,
  onDeleteField,
  onCreateAndInsertField,
  onInsertExistingFieldAtCursor,
  activeTableBlock,
  activeCell,
  selectionRange,
  rangeSelectMode,
  onToggleRangeSelectMode,
  onMoveActiveTable,
  onInsertTableHere,
  onTableAction,
  onUpdateTableStyle,
  onUpdateTableColumnWidths,
  onUpdateActiveCellStyle,
  templates,
  defaultTemplateId,
  onApplyTemplate,
  onSaveAsNewTemplate,
  onSetDefaultTemplate,
  onDeleteTemplate,
}) => {
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const [showNewFieldForm, setShowNewFieldForm] = useState(false);
  const [openFieldMenuId, setOpenFieldMenuId] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<ContractFieldType>('text');
  const [newValue, setNewValue] = useState('');
  const [listItemDrafts, setListItemDrafts] = useState<Record<string, string>>({});

  const [tplName, setTplName] = useState('');
  const [tplCategory, setTplCategory] = useState('Real Estate');
  const [tplMakeDefault, setTplMakeDefault] = useState(true);

  useEffect(() => {
    if (assignDrawerOpenSignal > 0) {
      setShowNewFieldForm(true);
      if (pendingSelectedText) {
        setNewValue(pendingSelectedText);
      }
      setTimeout(() => labelInputRef.current?.focus(), 60);
    }
  }, [assignDrawerOpenSignal, pendingSelectedText]);

  useEffect(() => {
    if (showNewFieldForm && pendingSelectedText) {
      setNewValue(pendingSelectedText);
    }
  }, [showNewFieldForm, pendingSelectedText]);

  const usedKeySet = new Set(referencedKeys);
  const placedFields = doc.fields.filter((f) => usedKeySet.has(f.key));
  const unusedCount = Math.max(0, doc.fields.length - placedFields.length);
  const visibleFields = doc.fields;

  const handleCreateFieldSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim() || (pendingSelectedText ? pendingSelectedText.slice(0, 24) : '');
    if (!label) return;
    const initVal = newValue.trim() || pendingSelectedText || '';
    onCreateAndInsertField(label, newType, initVal);
    setNewLabel('');
    setNewValue('');
    setShowNewFieldForm(false);
  };

  const handleAddListItem = (field: ContractField) => {
    const draft = (listItemDrafts[field.id] || '').trim();
    if (!draft) return;
    const next = [...(field.listItems || []), draft];
    onUpdateField(field.id, { listItems: next });
    setListItemDrafts((prev) => ({ ...prev, [field.id]: '' }));
  };

  const canMergeRange = Boolean(
    selectionRange &&
      activeTableBlock &&
      selectionRange.blockId === activeTableBlock.id &&
      (selectionRange.startRow !== selectionRange.endRow ||
        selectionRange.startCol !== selectionRange.endCol)
  );

  const currentCellObj =
    activeTableBlock && activeCell
      ? activeTableBlock.rows[activeCell.row]?.[activeCell.col]
      : null;
  const isMergedCell = Boolean(
    currentCellObj && ((currentCellObj.colSpan || 1) > 1 || (currentCellObj.rowSpan || 1) > 1)
  );

  const handleSaveTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = tplName.trim() || `${doc.name} Default`;
    onSaveAsNewTemplate(name, tplCategory, tplMakeDefault);
    setTplName('');
  };

  return (
    <aside className="contract-right-panel" onClick={() => setOpenFieldMenuId(null)}>
      {/* Segmented Apple Tabs */}
      <div className="contract-inspector-tabs">
        <button
          type="button"
          className={activeTab === 'fields' ? 'is-active' : ''}
          onClick={() => onChangeTab('fields')}
        >
          <FiTag /> Fields
        </button>
        <button
          type="button"
          className={activeTab === 'table' ? 'is-active' : ''}
          onClick={() => onChangeTab('table')}
        >
          <FiGrid /> Table
        </button>
        <button
          type="button"
          className={activeTab === 'defaults' ? 'is-active' : ''}
          onClick={() => onChangeTab('defaults')}
        >
          <FiBookmark /> Defaults
        </button>
      </div>

      {/* TAB 1: CLEAN APPLE ASSIGNED FIELDS FORM */}
      {activeTab === 'fields' && (
        <div className="contract-inspector-body">
          {/* Calm utility bar */}
          <div className="contract-mode-strip">
            <button
              type="button"
              className={`contract-mode-chip ${doc.lockBodyMode ? 'is-active' : ''}`}
              onClick={onToggleLockBodyMode}
              title="Lock paragraphs so users only fill assigned values"
            >
              {doc.lockBodyMode ? <FiLock /> : <FiUnlock />}
              <span>{doc.lockBodyMode ? 'Form Mode' : 'Editable Doc'}</span>
            </button>
            <button
              type="button"
              className={`contract-mode-chip ${showTagKeys ? 'is-active' : ''}`}
              onClick={onToggleShowTagKeys}
              title="Switch between filled text and {{tag}} tokens"
            >
              <FiCode />
              <span>{showTagKeys ? '{{Tags}}' : 'Live Values'}</span>
            </button>
          </div>

          {/* Collapsible "+ Assign New Field" Bar */}
          <div className="contract-assign-accordion">
            <button
              type="button"
              className={`contract-assign-trigger-btn ${showNewFieldForm ? 'is-open' : ''}`}
              onClick={() => setShowNewFieldForm((v) => !v)}
            >
              <span>
                <FiCrosshair /> Assign New Place at Cursor
              </span>
              <FiChevronDown className={showNewFieldForm ? 'is-rotated' : ''} />
            </button>

            {showNewFieldForm && (
              <form className="contract-assign-creator-inner" onSubmit={handleCreateFieldSubmit}>
                <div className="contract-cursor-status-line">
                  <span>Target:</span>
                  <strong className={(hasActiveTextCursor || hasActiveTableCell) ? 'is-ready' : ''}>
                    {pendingSelectedText
                      ? `Replace "${pendingSelectedText.slice(0, 18)}${pendingSelectedText.length > 18 ? '…' : ''}"`
                      : hasActiveTableCell
                        ? 'Active table cell'
                        : hasActiveTextCursor
                          ? 'Cursor inside text'
                          : 'End of active section'}
                  </strong>
                </div>

                <div className="contract-assign-form-row">
                  <input
                    ref={labelInputRef}
                    type="text"
                    className="contract-input-sm"
                    placeholder="Field Label (e.g. Tenant Name)"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                  />
                  <Select
                    options={FIELD_TYPE_OPTIONS}
                    value={newType}
                    height="34px"
                    onChange={(val) => setNewType(val as ContractFieldType)}
                  />
                </div>

                {newType !== 'list' && (
                  <input
                    type="text"
                    className="contract-input-sm"
                    placeholder={pendingSelectedText || 'Default / initial value...'}
                    value={newValue}
                    onChange={(e) => setNewValue(e.target.value)}
                  />
                )}

                <button type="submit" className="contract-primary-action-btn">
                  <FiPlus /> Insert Field Here
                </button>
              </form>
            )}
          </div>

          {/* Clean Apple Inset Form for Saved & Assigned Fields */}
          <div className="contract-fields-section-label">
            <span>
              Fields ({doc.fields.length}
              {doc.fields.length > 0 ? ` · ${placedFields.length} in doc` : ''})
            </span>
            {unusedCount > 0 && (
              <button
                type="button"
                className="contract-text-link-btn"
                style={{ color: '#EF4444' }}
                onClick={onClearUnusedFields}
                title="Remove all unused fields from sidebar"
              >
                Clear Unused ({unusedCount})
              </button>
            )}
          </div>

          {visibleFields.length === 0 ? (
            <div className="contract-empty-inspector" style={{ padding: '18px 14px' }}>
              <FiTag className="contract-empty-icon" style={{ fontSize: '1.25rem' }} />
              <p style={{ margin: 0 }}>
                No fields saved in this contract yet. Select text on the page or open <strong>Assign New Place at Cursor</strong> above to add editable fields.
              </p>
            </div>
          ) : (
            <div className="contract-apple-inset-group">
              {visibleFields.map((field) => {
                const isFocused = focusedFieldKey === field.key;
                const isMenuOpen = openFieldMenuId === field.id;
                const isInDoc = usedKeySet.has(field.key);
                return (
                  <div
                    key={field.id}
                    id={`contract-field-card-${field.key}`}
                    className={`contract-apple-field-row ${isFocused ? 'is-focused' : ''}`}
                  >
                    <div className="contract-apple-field-head">
                      <label className="contract-field-label">
                        {field.label}
                        <span className={`contract-field-status-badge ${isInDoc ? 'is-assigned' : 'is-unused'}`}>
                          <span className="dot" />
                          {isInDoc ? field.type : 'Saved · Not in doc'}
                        </span>
                      </label>
                    <div
                      className="contract-section-menu-wrap"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => onInsertExistingFieldAtCursor(field.key)}
                        title="Place at cursor in document"
                      >
                        <FiPlus />
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action is-danger"
                        onClick={() => onDeleteField(field.id)}
                        title="Delete field from sidebar"
                      >
                        <FiTrash2 />
                      </button>
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => setOpenFieldMenuId(isMenuOpen ? null : field.id)}
                        title="More actions"
                      >
                        <FiMoreHorizontal />
                      </button>

                      {isMenuOpen && (
                        <div className="contract-popover-menu">
                          <div className="contract-popover-key-info">{`{{${field.key}}}`}</div>
                          <button
                            type="button"
                            onClick={() => {
                              onInsertExistingFieldAtCursor(field.key);
                              setOpenFieldMenuId(null);
                            }}
                          >
                            <FiPlus /> Place at Cursor
                          </button>
                          {isInDoc && (
                            <button
                              type="button"
                              onClick={() => {
                                onUnlinkFieldFromDoc(field.id);
                                setOpenFieldMenuId(null);
                              }}
                            >
                              <FiX /> Remove from Doc Only
                            </button>
                          )}
                          <button
                            type="button"
                            className="is-danger"
                            onClick={() => {
                              onDeleteField(field.id);
                              setOpenFieldMenuId(null);
                            }}
                          >
                            <FiTrash2 /> Delete from Sidebar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {field.type === 'list' ? (
                    <div className="contract-list-field-box">
                      <div className="contract-list-add-row">
                        <input
                          type="text"
                          className="contract-input-sm"
                          placeholder={`Add ${field.label.toLowerCase()}...`}
                          value={listItemDrafts[field.id] || ''}
                          onChange={(e) =>
                            setListItemDrafts((prev) => ({ ...prev, [field.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddListItem(field);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="contract-round-plus-btn"
                          onClick={() => handleAddListItem(field)}
                          title="Add item"
                        >
                          <FiPlus />
                        </button>
                      </div>
                      <div className="contract-list-items-stack">
                        {(field.listItems || []).map((item, idx) => (
                          <div key={idx} className="contract-list-item-row">
                            <input
                              type="text"
                              className="contract-list-item-input"
                              value={item}
                              onChange={(e) => {
                                const copy = [...(field.listItems || [])];
                                copy[idx] = e.target.value;
                                onUpdateField(field.id, { listItems: copy });
                              }}
                            />
                            <button
                              type="button"
                              className="contract-tiny-action is-danger"
                              onClick={() => {
                                const copy = [...(field.listItems || [])].filter((_, i) => i !== idx);
                                onUpdateField(field.id, { listItems: copy });
                              }}
                            >
                              <FiTrash2 />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : field.type === 'textarea' ? (
                    <textarea
                      rows={3}
                      className="contract-textarea-sm"
                      value={field.value}
                      placeholder={field.placeholder || `Enter ${field.label}...`}
                      onChange={(e) => onUpdateField(field.id, { value: e.target.value })}
                    />
                  ) : (
                    <input
                      type={field.type === 'date' ? 'date' : 'text'}
                      className="contract-input-sm"
                      value={field.value}
                      placeholder={field.placeholder || `Enter ${field.label}...`}
                      onChange={(e) => onUpdateField(field.id, { value: e.target.value })}
                    />
                  )}
                </div>
              );
            })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TABLE INSPECTOR */}
      {activeTab === 'table' && (
        <div className="contract-inspector-body">
          {!activeTableBlock ? (
            <div className="contract-empty-inspector">
              <FiGrid className="contract-empty-icon" />
              <h4>No Table Selected</h4>
              <p>Click any table inside your contract document to adjust rows, columns, grouping, border radius, or position.</p>
              <button
                type="button"
                className="contract-primary-action-btn"
                onClick={onInsertTableHere}
              >
                <FiPlus /> Insert Table Here
              </button>
            </div>
          ) : (
            <div className="contract-table-inspector-stack">
              <div className="contract-inspector-group">
                <div className="contract-inspector-group-title">
                  <FiLayers /> Table Position
                </div>
                <div className="contract-btn-pair">
                  <button
                    type="button"
                    className="contract-secondary-btn"
                    onClick={() => onMoveActiveTable(-1)}
                  >
                    <FiArrowUp /> Move Up
                  </button>
                  <button
                    type="button"
                    className="contract-secondary-btn"
                    onClick={() => onMoveActiveTable(1)}
                  >
                    <FiArrowDown /> Move Down
                  </button>
                </div>
              </div>

              <div className="contract-inspector-group">
                <div className="contract-inspector-group-title">
                  <FiColumns /> Rows &amp; Columns
                </div>
                <div className="contract-grid-actions">
                  <button type="button" onClick={() => onTableAction('addRowAbove')}>+ Row Above</button>
                  <button type="button" onClick={() => onTableAction('addRowBelow')}>+ Row Below</button>
                  <button type="button" className="is-danger" onClick={() => onTableAction('deleteRow')}>Delete Row</button>
                  <button type="button" onClick={() => onTableAction('addColLeft')}>+ Col Left</button>
                  <button type="button" onClick={() => onTableAction('addColRight')}>+ Col Right</button>
                  <button type="button" className="is-danger" onClick={() => onTableAction('deleteCol')}>Delete Col</button>
                </div>

                {/* Per-Column Width Sliders */}
                {(() => {
                  const colCount = Math.max(...activeTableBlock.rows.map((r) => r.length), 1);
                  const widths = getNormalizedColumnWidths(activeTableBlock.columnWidths, colCount);
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                      <div className="contract-sub-label-row">
                        <span>Column Widths (%)</span>
                        <button
                          type="button"
                          className="contract-text-link-btn"
                          onClick={() =>
                            onUpdateTableColumnWidths(getNormalizedColumnWidths(undefined, colCount))
                          }
                        >
                          Equal
                        </button>
                      </div>
                      {widths.map((w, cIdx) => (
                        <label key={cIdx} className="contract-range-row">
                          <div>
                            <span>Column {cIdx + 1}</span>
                            <small>{Math.round(w)}%</small>
                          </div>
                          <input
                            type="range"
                            min={12}
                            max={Math.max(20, 100 - (colCount - 1) * 12)}
                            step={1}
                            value={Math.round(w)}
                            onChange={(e) => {
                              const nextVal = parseInt(e.target.value, 10);
                              const remaining = 100 - nextVal;
                              const otherSum = widths.reduce((acc, v, idx) => (idx === cIdx ? acc : acc + v), 0);
                              const updated = widths.map((v, idx) => {
                                if (idx === cIdx) return nextVal;
                                return otherSum > 0
                                  ? Math.max(10, Math.round(((v / otherSum) * remaining) * 10) / 10)
                                  : Math.round((remaining / (colCount - 1)) * 10) / 10;
                              });
                              onUpdateTableColumnWidths(updated);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  );
                })()}
              </div>

              <div className="contract-inspector-group">
                <div className="contract-inspector-group-title">
                  <FiGrid /> Cell Grouping
                </div>
                <button
                  type="button"
                  className={`contract-mode-chip full ${rangeSelectMode ? 'is-active' : ''}`}
                  onClick={onToggleRangeSelectMode}
                >
                  {rangeSelectMode
                    ? 'Range Selection Active — Tap 2 corner cells'
                    : 'Select Cells to Group (or Shift+Click)'}
                </button>
                <div className="contract-btn-pair">
                  <button
                    type="button"
                    className="contract-primary-action-btn"
                    disabled={!canMergeRange}
                    onClick={() => onTableAction('mergeSelection')}
                  >
                    Group / Merge
                  </button>
                  <button
                    type="button"
                    className="contract-secondary-btn"
                    disabled={!isMergedCell}
                    onClick={() => onTableAction('unmergeCell')}
                  >
                    Ungroup
                  </button>
                </div>
                <button
                  type="button"
                  className="contract-secondary-btn full"
                  onClick={() => onTableAction('addGroupBanner')}
                >
                  + Add Group Header Row
                </button>
              </div>

              {currentCellObj && (
                <div className="contract-inspector-group">
                  <div className="contract-inspector-group-title">Active Cell Format</div>
                  <div className="contract-cell-format-row">
                    <div className="contract-seg-mini">
                      <button
                        type="button"
                        className={(currentCellObj.align || 'left') === 'left' ? 'is-active' : ''}
                        onClick={() => onUpdateActiveCellStyle({ align: 'left' })}
                      >
                        <FiAlignLeft />
                      </button>
                      <button
                        type="button"
                        className={currentCellObj.align === 'center' ? 'is-active' : ''}
                        onClick={() => onUpdateActiveCellStyle({ align: 'center' })}
                      >
                        <FiAlignCenter />
                      </button>
                      <button
                        type="button"
                        className={currentCellObj.align === 'right' ? 'is-active' : ''}
                        onClick={() => onUpdateActiveCellStyle({ align: 'right' })}
                      >
                        <FiAlignRight />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`contract-mode-chip ${currentCellObj.bold ? 'is-active' : ''}`}
                      onClick={() => onUpdateActiveCellStyle({ bold: !currentCellObj.bold })}
                    >
                      Bold
                    </button>
                  </div>
                </div>
              )}

              <div className="contract-inspector-group">
                <div className="contract-inspector-group-title">Border Radius &amp; Style</div>

                <label className="contract-range-row">
                  <div>
                    <span>Border Radius</span>
                    <small>{activeTableBlock.tableStyle.borderRadius}px</small>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={activeTableBlock.tableStyle.borderRadius}
                    onChange={(e) =>
                      onUpdateTableStyle({ borderRadius: parseInt(e.target.value, 10) })
                    }
                  />
                </label>

                <div className="contract-preset-pills">
                  {[0, 6, 12, 18].map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={activeTableBlock.tableStyle.borderRadius === r ? 'is-active' : ''}
                      onClick={() => onUpdateTableStyle({ borderRadius: r })}
                    >
                      {r}px
                    </button>
                  ))}
                </div>

                <label className="contract-range-row">
                  <div>
                    <span>Border Width</span>
                    <small>{activeTableBlock.tableStyle.borderWidth}px</small>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.5}
                    value={activeTableBlock.tableStyle.borderWidth}
                    onChange={(e) =>
                      onUpdateTableStyle({ borderWidth: parseFloat(e.target.value) })
                    }
                  />
                </label>

                <label className="contract-range-row">
                  <div>
                    <span>Cell Padding</span>
                    <small>{activeTableBlock.tableStyle.cellPadding}px</small>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={18}
                    step={1}
                    value={activeTableBlock.tableStyle.cellPadding}
                    onChange={(e) =>
                      onUpdateTableStyle({ cellPadding: parseInt(e.target.value, 10) })
                    }
                  />
                </label>

                <div className="contract-select-stack">
                  <span>Header Placement</span>
                  <Select
                    options={HEADER_POSITION_OPTIONS}
                    value={getEffectiveHeaderPosition(activeTableBlock.tableStyle)}
                    height="34px"
                    onChange={(val) => {
                      const pos = val as ContractTableHeaderPosition;
                      onUpdateTableStyle({
                        headerPosition: pos,
                        hasHeaderRow: pos === 'top' || pos === 'top-left',
                      });
                    }}
                  />
                </div>

                <div className="contract-select-stack">
                  <span>Grid Lines</span>
                  <Select
                    options={GRID_MODE_OPTIONS}
                    value={activeTableBlock.tableStyle.gridMode}
                    height="34px"
                    onChange={(val) =>
                      onUpdateTableStyle({ gridMode: val as ContractTableStyle['gridMode'] })
                    }
                  />
                </div>

                <div className="contract-preset-pills">
                  <button
                    type="button"
                    className={activeTableBlock.tableStyle.headerBg === '#0F172A' ? 'is-active' : ''}
                    onClick={() =>
                      onUpdateTableStyle({ headerBg: '#0F172A', headerTextColor: '#FFFFFF' })
                    }
                  >
                    Dark
                  </button>
                  <button
                    type="button"
                    className={activeTableBlock.tableStyle.headerBg === '#E5E7EB' ? 'is-active' : ''}
                    onClick={() =>
                      onUpdateTableStyle({
                        headerBg: '#E5E7EB',
                        headerTextColor: '#111827',
                        striped: false,
                      })
                    }
                  >
                    Gray Key
                  </button>
                  <button
                    type="button"
                    className={activeTableBlock.tableStyle.headerBg === '#F8FAFC' ? 'is-active' : ''}
                    onClick={() =>
                      onUpdateTableStyle({
                        headerBg: '#F8FAFC',
                        headerTextColor: '#0F172A',
                        striped: false,
                      })
                    }
                  >
                    Soft
                  </button>
                  <button
                    type="button"
                    className={activeTableBlock.tableStyle.headerBg === '#FFFFFF' ? 'is-active' : ''}
                    onClick={() =>
                      onUpdateTableStyle({
                        headerBg: '#FFFFFF',
                        headerTextColor: '#0F172A',
                        striped: false,
                      })
                    }
                  >
                    Plain
                  </button>
                </div>

                <div className="contract-inset-list">
                  <label className="contract-color-row">
                    <span>Border Color</span>
                    <div className="contract-color-input-wrap">
                      <input
                        type="color"
                        value={activeTableBlock.tableStyle.borderColor}
                        onChange={(e) => onUpdateTableStyle({ borderColor: e.target.value })}
                      />
                      <input
                        type="text"
                        value={activeTableBlock.tableStyle.borderColor}
                        onChange={(e) => onUpdateTableStyle({ borderColor: e.target.value })}
                      />
                    </div>
                  </label>

                  <label className="contract-color-row">
                    <span>Header Bg</span>
                    <div className="contract-color-input-wrap">
                      <input
                        type="color"
                        value={activeTableBlock.tableStyle.headerBg}
                        onChange={(e) => onUpdateTableStyle({ headerBg: e.target.value })}
                      />
                      <input
                        type="text"
                        value={activeTableBlock.tableStyle.headerBg}
                        onChange={(e) => onUpdateTableStyle({ headerBg: e.target.value })}
                      />
                    </div>
                  </label>

                  <label className="contract-color-row">
                    <span>Header Text</span>
                    <div className="contract-color-input-wrap">
                      <input
                        type="color"
                        value={activeTableBlock.tableStyle.headerTextColor}
                        onChange={(e) => onUpdateTableStyle({ headerTextColor: e.target.value })}
                      />
                      <input
                        type="text"
                        value={activeTableBlock.tableStyle.headerTextColor}
                        onChange={(e) => onUpdateTableStyle({ headerTextColor: e.target.value })}
                      />
                    </div>
                  </label>
                </div>

                <div className="contract-toggle-checks">
                  <label>
                    <input
                      type="checkbox"
                      checked={activeTableBlock.tableStyle.striped}
                      onChange={(e) => onUpdateTableStyle({ striped: e.target.checked })}
                    />
                    <span>Alternate Striped Rows</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CONTRACT DEFAULTS */}
      {activeTab === 'defaults' && (
        <div className="contract-inspector-body">
          <form className="contract-inspector-group" onSubmit={handleSaveTemplate}>
            <div className="contract-inspector-group-title">
              <FiBookmark /> Save Current as Contract Default
            </div>
            <p className="contract-help-copy">
              Save paragraphs, assigned fields, tables, and styling as a reusable default.
            </p>
            <input
              type="text"
              className="contract-input-sm"
              placeholder="Default template name..."
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
            />
            <div className="contract-assign-form-row">
              <Select
                options={TEMPLATE_CATEGORY_OPTIONS}
                value={tplCategory}
                height="34px"
                onChange={(val) => setTplCategory(val)}
              />
              <label className="contract-inline-check">
                <input
                  type="checkbox"
                  checked={tplMakeDefault}
                  onChange={(e) => setTplMakeDefault(e.target.checked)}
                />
                <span>Starter</span>
              </label>
            </div>
            <button type="submit" className="contract-primary-action-btn">
              <FiBookmark /> Save Default
            </button>
          </form>

          <div className="contract-fields-section-label">
            <span>Contract Defaults ({templates.length})</span>
          </div>

          <div className="contract-fields-list">
            {templates.map((tpl) => {
              const isStarter = tpl.id === defaultTemplateId;
              const isCurrent = doc.templateId === tpl.id;
              return (
                <div key={tpl.id} className={`contract-template-card ${isCurrent ? 'is-current' : ''}`}>
                  <div className="contract-template-card-head">
                    <div>
                      <div className="contract-template-card-title">
                        <strong>{tpl.name}</strong>
                        {isStarter && <span className="contract-badge-starter">Default</span>}
                      </div>
                      <small>{tpl.category} · {tpl.fields.length} fields</small>
                    </div>
                    {!tpl.isBuiltIn && (
                      <button
                        type="button"
                        className="contract-tiny-action is-danger"
                        onClick={() => onDeleteTemplate(tpl.id)}
                        title="Delete custom template"
                      >
                        <FiTrash2 />
                      </button>
                    )}
                  </div>
                  <p className="contract-template-card-desc">{tpl.description}</p>
                  <div className="contract-btn-pair">
                    <button
                      type="button"
                      className="contract-primary-action-btn"
                      onClick={() => onApplyTemplate(tpl)}
                    >
                      Use Template
                    </button>
                    <button
                      type="button"
                      className="contract-secondary-btn"
                      disabled={isStarter}
                      onClick={() => onSetDefaultTemplate(tpl.id)}
                    >
                      {isStarter ? <><FiCheck /> Default</> : 'Set Default'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
};

export { normalizeFieldKey };
