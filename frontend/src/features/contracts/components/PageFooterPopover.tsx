import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FiAlignCenter,
  FiAlignLeft,
  FiAlignRight,
  FiCheck,
  FiPlus,
  FiSearch,
  FiTag,
  FiX,
} from 'react-icons/fi';
import type { ContractDocument, ContractStyle } from '../types';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';
import {
  formatFieldDisplayValue,
  getDisplayPageTitle,
  parseTextWithTokens,
  replaceFieldTokens,
} from '../utils/templateEngine';

interface PageFooterPopoverProps {
  open: boolean;
  doc: ContractDocument;
  activePageId: string;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onUpdateStyle: (patch: Partial<ContractStyle>) => void;
  onAssignFieldToFooter: (
    payload: { existingKey?: string; label?: string; value?: string },
    selStart: number,
    selEnd: number
  ) => void;
  onClickToken: (fieldKey: string) => void;
}

export const PageFooterPopover: React.FC<PageFooterPopoverProps> = ({
  open,
  doc,
  activePageId,
  triggerRef,
  onClose,
  onUpdateStyle,
  onAssignFieldToFooter,
  onClickToken,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const selectionRef = useRef<{ start: number; end: number; text: string }>({
    start: 0,
    end: 0,
    text: '',
  });

  const [selectedSnippet, setSelectedSnippet] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');

  useEffect(() => {
    if (!open) {
      setPickerOpen(false);
      setSelectedSnippet('');
      return;
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pickerOpen) {
          setPickerOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, pickerOpen, onClose, triggerRef]);

  const footerText = doc.style.footerText || '';
  const fieldMap = useMemo(
    () => new Map(doc.fields.map((f) => [f.key, f])),
    [doc.fields]
  );
  const parsedSegments = useMemo(() => parseTextWithTokens(footerText), [footerText]);

  if (!open) return null;

  const isEnabled = Boolean(doc.style.showFooter);
  const footerAlign = doc.style.footerAlign || 'left';
  const footerScope = doc.style.footerScope || 'all_pages';
  const selectedPageIds = doc.style.footerPageIds || [];

  const captureTextareaSelection = () => {
    const el = textareaRef.current;
    if (!el) {
      const len = footerText.length;
      selectionRef.current = { start: len, end: len, text: '' };
      setSelectedSnippet('');
      return;
    }
    const start = el.selectionStart ?? footerText.length;
    const end = el.selectionEnd ?? footerText.length;
    const text = footerText.slice(start, end);
    selectionRef.current = { start, end, text };
    setSelectedSnippet(text.trim());
  };

  const handleUnassignToken = (fieldKey: string) => {
    const fld = fieldMap.get(fieldKey);
    const plainValue = fld
      ? fld.type === 'list'
        ? (fld.listItems || []).filter((x) => x.trim()).join(', ')
        : fld.value || fld.placeholder || ''
      : '';
    onUpdateStyle({
      footerText: replaceFieldTokens(footerText, fieldKey, plainValue),
    });
  };

  const toggleFooterPage = (pageId: string) => {
    const exists = selectedPageIds.includes(pageId);
    const nextIds = exists
      ? selectedPageIds.filter((id) => id !== pageId)
      : [...selectedPageIds, pageId];
    onUpdateStyle({
      showFooter: true,
      footerScope: 'selected_pages',
      footerPageIds: nextIds,
    });
  };

  const quickAssignCreate = () => {
    const rawText = selectionRef.current.text.trim();
    const label = (newFieldLabel.trim() || pickerQuery.trim() || 'Footer Field').trim();
    const val = rawText || label;
    const { start, end } = selectionRef.current;
    onAssignFieldToFooter({ label, value: val }, start, end);
    setPickerOpen(false);
    setSelectedSnippet('');
  };

  const q = pickerQuery.trim().toLowerCase();
  const filteredFields = doc.fields.filter((f) => {
    if (!q) return true;
    return (
      f.label.toLowerCase().includes(q) ||
      f.key.toLowerCase().includes(q) ||
      (f.value || '').toLowerCase().includes(q)
    );
  });

  return (
    <div
      ref={panelRef}
      className="contract-sign-center-popover contract-footer-center-popover"
      role="dialog"
      aria-label="Page Footer"
    >
      <div className="contract-sign-center-header">
        <div className="contract-sign-center-title-wrap">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <line x1="7" y1="16" x2="17" y2="16" strokeWidth="2.4" />
          </svg>
          <strong>Page Footer</strong>
        </div>

        <div className="contract-sign-center-header-actions">
          <ToggleSwitch
            checked={isEnabled}
            onChange={(checked) =>
              onUpdateStyle({
                showFooter: checked,
                footerAlign,
                footerScope,
              })
            }
            size="sm"
            activeColor="var(--accent-primary)"
          />
          <button
            type="button"
            className="contract-tiny-action"
            onClick={onClose}
            title="Close"
          >
            <FiX />
          </button>
        </div>
      </div>

      <div className="contract-sign-popover-content contract-footer-popover-body">
        {!isEnabled ? (
          <div className="contract-sign-empty-state">
            <p>
              Add a pinned footer with dynamic contract fields (e.g. room number, project address) across all or selected pages.
            </p>
            <button
              type="button"
              className="contract-primary-action-btn"
              onClick={() =>
                onUpdateStyle({
                  showFooter: true,
                  footerAlign,
                  footerScope,
                })
              }
            >
              <FiPlus /> Enable Page Footer
            </button>
          </div>
        ) : (
          <>
            {/* Smart Footer Text Input */}
            <div className="contract-footer-editor-block">
              <div className="contract-footer-section-head">
                <span>Footer Text</span>
                <small>Highlight any word or number below to assign it as a dynamic field</small>
              </div>

              <textarea
                ref={textareaRef}
                rows={3}
                className="contract-input-sm contract-footer-textarea"
                placeholder='e.g. Lease Agreement Room No.105/399, 11flr, 105 Sanphawut Rd, Bang Na Tai, Bang Na, Bangkok 10260'
                value={footerText}
                onChange={(e) => {
                  const val = e.target.value;
                  const start = e.target.selectionStart ?? val.length;
                  const end = e.target.selectionEnd ?? val.length;
                  selectionRef.current = { start, end, text: val.slice(start, end) };
                  setSelectedSnippet(val.slice(start, end).trim());
                  onUpdateStyle({ footerText: val });
                }}
                onSelect={captureTextareaSelection}
                onKeyUp={captureTextareaSelection}
                onMouseUp={captureTextareaSelection}
              />

              {/* Smart Live Preview Strip with Clickable Tokens */}
              {footerText.trim().length > 0 && (
                <div
                  className="contract-footer-live-preview"
                  style={{ textAlign: footerAlign }}
                >
                  {parsedSegments.map((seg, idx) => {
                    if (seg.type === 'text') {
                      return <span key={idx}>{seg.value}</span>;
                    }
                    const fld = fieldMap.get(seg.value);
                    const display = fld ? formatFieldDisplayValue(fld) : `[${seg.value}]`;
                    return (
                      <span
                        key={idx}
                        className="contract-footer-preview-pill"
                        title={`${fld?.label || seg.value} — Click to edit field`}
                        onClick={() => onClickToken(seg.value)}
                      >
                        <span>{display}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleUnassignToken(seg.value);
                          }}
                          title="Unassign field from footer"
                          aria-label={`Unassign ${fld?.label || seg.value}`}
                        >
                          <FiX />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {/* Selection-aware Assign Field Bar + Picker */}
              <div className="contract-footer-assign-wrap">
                <div className="contract-footer-action-row">
                  <button
                    type="button"
                    className={`contract-footer-assign-btn ${pickerOpen ? 'is-open' : ''} ${selectedSnippet ? 'has-selection' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      captureTextareaSelection();
                      setPickerQuery('');
                      setNewFieldLabel('');
                      setPickerOpen((v) => !v);
                    }}
                  >
                    <FiTag />
                    {selectedSnippet
                      ? `Assign "${selectedSnippet.slice(0, 22)}${selectedSnippet.length > 22 ? '…' : ''}"`
                      : 'Assign Field in Footer'}
                  </button>

                  <div className="contract-footer-align-seg">
                    {(
                      [
                        { id: 'left', icon: <FiAlignLeft />, label: 'Align Left' },
                        { id: 'center', icon: <FiAlignCenter />, label: 'Align Center' },
                        { id: 'right', icon: <FiAlignRight />, label: 'Align Right' },
                      ] as const
                    ).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        className={footerAlign === al.id ? 'is-active' : ''}
                        onClick={() => onUpdateStyle({ footerAlign: al.id })}
                        title={al.label}
                        aria-label={al.label}
                      >
                        {al.icon}
                      </button>
                    ))}
                  </div>
                </div>

                {pickerOpen && (
                  <div
                    className="contract-footer-picker-panel"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <div className="contract-footer-picker-search-row">
                      <div className="contract-picker-search-wrap" style={{ flex: 1 }}>
                        <FiSearch />
                        <input
                          type="text"
                          autoFocus
                          placeholder="Search existing fields..."
                          value={pickerQuery}
                          onChange={(e) => setPickerQuery(e.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        className="contract-tiny-action"
                        onClick={() => setPickerOpen(false)}
                        title="Close picker"
                      >
                        <FiX />
                      </button>
                    </div>

                    <div className="contract-picker-list contract-footer-picker-list">
                      {filteredFields.length === 0 ? (
                        <div className="contract-picker-empty">No matching fields</div>
                      ) : (
                        filteredFields.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className="contract-footer-picker-row"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              const { start, end } = selectionRef.current;
                              onAssignFieldToFooter({ existingKey: f.key }, start, end);
                              setPickerOpen(false);
                              setSelectedSnippet('');
                            }}
                          >
                            <strong>{f.label}</strong>
                            <small>{f.value || f.placeholder || `{{${f.key}}}`}</small>
                          </button>
                        ))
                      )}
                    </div>

                    <div className="contract-footer-new-field-row">
                      <input
                        type="text"
                        className="contract-footer-new-input"
                        placeholder={
                          selectionRef.current.text.trim()
                            ? `Label for "${selectionRef.current.text.trim().slice(0, 14)}"...`
                            : 'New field label (e.g. Room No.)'
                        }
                        value={newFieldLabel}
                        onChange={(e) => setNewFieldLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            quickAssignCreate();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="contract-footer-create-pill"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          quickAssignCreate();
                        }}
                      >
                        <FiPlus /> Create
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Page Visibility Scope (All Pages vs Selected Pages) */}
            <div className="contract-footer-pages-section">
              <div className="contract-footer-pages-head">
                <span>Apply Footer To</span>
                <div className="contract-seg-mini" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, auto)' }}>
                  <button
                    type="button"
                    className={footerScope === 'all_pages' ? 'is-active' : ''}
                    onClick={() => onUpdateStyle({ footerScope: 'all_pages' })}
                  >
                    All Pages
                  </button>
                  <button
                    type="button"
                    className={footerScope === 'selected_pages' ? 'is-active' : ''}
                    onClick={() =>
                      onUpdateStyle({
                        footerScope: 'selected_pages',
                        footerPageIds:
                          selectedPageIds.length > 0
                            ? selectedPageIds
                            : doc.pages.map((p) => p.id),
                      })
                    }
                  >
                    Select Pages
                  </button>
                </div>
              </div>

              {footerScope === 'selected_pages' && (
                <div className="contract-footer-pages-picker">
                  <div className="contract-footer-pages-list">
                    {doc.pages.map((p, idx) => {
                      const checked = selectedPageIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          className={`contract-footer-page-check ${checked ? 'is-checked' : ''}`}
                          onClick={() => toggleFooterPage(p.id)}
                        >
                          <span className="contract-footer-checkbox-box">
                            {checked && <FiCheck />}
                          </span>
                          <span>{getDisplayPageTitle(p.title, idx)}</span>
                          {p.id === activePageId && <em>Current</em>}
                        </button>
                      );
                    })}
                  </div>
                  <div className="contract-footer-pages-quick">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateStyle({ footerPageIds: doc.pages.map((p) => p.id) })
                      }
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateStyle({ footerPageIds: [] })}
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
