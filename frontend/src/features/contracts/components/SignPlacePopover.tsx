import React, { useEffect, useRef, useState } from 'react';
import {
  FiAlignCenter,
  FiAlignLeft,
  FiAlignRight,
  FiCopy,
  FiPenTool,
  FiPlus,
  FiTag,
  FiTrash2,
  FiX,
} from 'react-icons/fi';
import { Select } from '../../../components/ui/Select';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';
import type {
  ContractDocument,
  ContractPage,
  ContractSignBox,
  ContractSignBoxAlign,
  ContractSignPlaceConfig,
  ContractSignPlaceScope,
} from '../types';
import {
  createDefaultSignPlaceConfig,
  getDisplayPageTitle,
  getEffectiveSignPlaceForPage,
  reconcileSignPlaceColumns,
  type SignPlacePresetId,
} from '../utils/templateEngine';

interface SignPlacePopoverProps {
  open: boolean;
  doc: ContractDocument;
  activePageId: string;
  initialTarget?: 'global' | string;
  focusedBoxId?: string | null;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onUpdateGlobalSignPlace: (next: ContractSignPlaceConfig) => void;
  onUpdatePageSignPlace: (pageId: string, next: ContractSignPlaceConfig | undefined) => void;
}

const SIGN_SIZE_OPTIONS = [
  { value: '10', label: '10px' },
  { value: '11', label: '11px' },
  { value: '11.5', label: '11.5px' },
  { value: '12', label: '12px' },
  { value: '13', label: '13px' },
  { value: '14', label: '14px' },
];

export const SignPlacePopover: React.FC<SignPlacePopoverProps> = ({
  open,
  doc,
  activePageId,
  initialTarget,
  focusedBoxId,
  triggerRef,
  onClose,
  onUpdateGlobalSignPlace,
  onUpdatePageSignPlace,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [targetTab, setTargetTab] = useState<'global' | string>('global');
  const [fieldPickerBoxId, setFieldPickerBoxId] = useState<string | null>(null);
  const prevOpenTriggerRef = useRef<string>('');

  useEffect(() => {
    if (!open) {
      prevOpenTriggerRef.current = '';
      return;
    }
    const triggerSig = `${initialTarget || ''}:${focusedBoxId || ''}`;
    if (prevOpenTriggerRef.current !== triggerSig) {
      prevOpenTriggerRef.current = triggerSig;
      if (initialTarget) {
        setTargetTab(initialTarget);
      } else {
        const activePg = doc.pages.find((p) => p.id === activePageId);
        setTargetTab(activePg?.signPlace ? activePg.id : 'global');
      }
    }
  }, [open, initialTarget, focusedBoxId, activePageId, doc.pages]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t)) return;
      if (triggerRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, triggerRef]);

  if (!open) return null;

  const isGlobal = targetTab === 'global';
  const selectedPage: ContractPage | undefined = isGlobal
    ? undefined
    : doc.pages.find((p) => p.id === targetTab) || doc.pages[0];

  const pageMode: 'inherit' | 'custom' | 'off' = !selectedPage
    ? 'inherit'
    : !selectedPage.signPlace
      ? 'inherit'
      : selectedPage.signPlace.enabled
        ? 'custom'
        : 'off';

  const visiblePages = doc.pages.filter((p) => p.visible !== false);
  const selectedVisibleIdx = selectedPage ? visiblePages.findIndex((p) => p.id === selectedPage.id) : -1;
  const effectivePageConfig = selectedPage
    ? getEffectiveSignPlaceForPage(
        doc,
        selectedPage,
        selectedVisibleIdx >= 0 ? selectedVisibleIdx : 0,
        visiblePages.length || 1
      )
    : undefined;

  const commitConfig = (next: ContractSignPlaceConfig) => {
    if (isGlobal) {
      onUpdateGlobalSignPlace(next);
    } else if (selectedPage) {
      // When editing inside a page tab that currently inherits Shared layout, automatically fork as Custom on that page with fresh box IDs when needed
      if (!selectedPage.signPlace && next.boxes) {
        onUpdatePageSignPlace(selectedPage.id, {
          ...next,
          enabled: true,
          scope: 'all_pages',
        });
      } else {
        onUpdatePageSignPlace(selectedPage.id, { ...next, enabled: true });
      }
    }
  };

  const renderConfigEditor = (cfg: ContractSignPlaceConfig) => {
    const updateBox = (boxId: string, patch: Partial<ContractSignBox>) => {
      commitConfig({
        ...cfg,
        boxes: cfg.boxes.map((b) => (b.id === boxId ? { ...b, ...patch } : b)),
      });
    };

    const addBox = () => {
      const idx = cfg.boxes.length;
      const sample = cfg.boxes[0];
      const nextBox: ContractSignBox = {
        id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        lineStyle: sample?.lineStyle || 'dotted_top',
        prefixText: sample?.lineStyle === 'inline_signed' ? 'Signed' : '',
        labelText: `Signer ${idx + 1}`,
        nameText: '',
        showDateLine: Boolean(sample?.showDateLine),
        dateLineText: '............ /............ /............',
        align: idx % 2 === 0 ? 'left' : 'right',
      };
      commitConfig({ ...cfg, boxes: [...cfg.boxes, nextBox] });
    };

    const presets: Array<{ id: SignPlacePresetId; label: string }> = [
      { id: 'two_col_initials', label: '2-Col' },
      { id: 'two_col_formal', label: '2-Col + Date' },
      { id: 'single_right', label: 'Right' },
      { id: 'three_col_witness', label: '3-Col' },
    ];

    const sizeStr = String(cfg.fontSize || 11.5);
    const sizeOptions = SIGN_SIZE_OPTIONS.some((o) => o.value === sizeStr)
      ? SIGN_SIZE_OPTIONS
      : [{ value: sizeStr, label: `${sizeStr}px` }, ...SIGN_SIZE_OPTIONS];

    return (
      <div className="contract-sign-editor-body">
        <div className="contract-sign-toolbar-clean">
          <div className="contract-sign-presets-row">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className="contract-sign-preset-chip"
                onClick={() => {
                  const base = createDefaultSignPlaceConfig(p.id, doc.fields);
                  commitConfig({
                    ...base,
                    scope: isGlobal ? base.scope : 'all_pages',
                  });
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="contract-sign-cols-bar">
            <div className="contract-sign-inline-group">
              <span className="contract-sign-mini-label">Cols</span>
              <div className="contract-seg-mini" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 28px)' }}>
                {[1, 2, 3, 4].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={(cfg.columns || 2) === c ? 'is-active' : ''}
                    onClick={() => commitConfig(reconcileSignPlaceColumns(cfg, c, doc.fields))}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="contract-sign-add-box-btn"
                onClick={addBox}
                title="Add box"
              >
                <FiPlus /> Box
              </button>
            </div>

            {isGlobal && (
              <div className="contract-sign-inline-group contract-sign-scope-group">
                <span className="contract-sign-mini-label contract-sign-mob-only-label">Show</span>
                <div className="contract-seg-mini" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, auto)' }}>
                  {(
                    [
                      { id: 'all_pages', label: 'All' },
                      { id: 'last_page', label: 'Last' },
                      { id: 'custom_pages', label: 'Pick' },
                    ] as Array<{ id: ContractSignPlaceScope; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={cfg.scope === opt.id ? 'is-active' : ''}
                      onClick={() =>
                        commitConfig({
                          ...cfg,
                          scope: opt.id,
                          pageIds:
                            opt.id === 'custom_pages' && (!cfg.pageIds || cfg.pageIds.length === 0)
                              ? [activePageId || doc.pages[0]?.id].filter(Boolean)
                              : cfg.pageIds,
                        })
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="contract-sign-inline-group contract-sign-size-group" style={{ marginLeft: 'auto' }}>
              <span className="contract-sign-mini-label contract-sign-mob-only-label">Size</span>
              <Select
                options={sizeOptions}
                value={sizeStr}
                onChange={(val) => commitConfig({ ...cfg, fontSize: parseFloat(val) })}
                width="106px"
                height="32px"
                isSearchable={false}
              />
            </div>
          </div>
        </div>

        {isGlobal && cfg.scope === 'custom_pages' && (
          <div className="contract-sign-pages-pick">
            {doc.pages.map((pg, idx) => {
              const checked = Boolean(cfg.pageIds?.includes(pg.id));
              return (
                <button
                  key={pg.id}
                  type="button"
                  className={`contract-sign-page-pill ${checked ? 'is-on' : ''}`}
                  onClick={() => {
                    const currIds = cfg.pageIds || [];
                    const nextIds = checked
                      ? currIds.filter((id) => id !== pg.id)
                      : [...currIds, pg.id];
                    commitConfig({ ...cfg, pageIds: nextIds });
                  }}
                >
                  {getDisplayPageTitle(pg.title, idx)}
                </button>
              );
            })}
          </div>
        )}

        <div
          className="contract-sign-center-boxes-grid"
          style={{
            gridTemplateColumns: cfg.boxes.length === 1 ? '1fr' : undefined,
          }}
        >
          {cfg.boxes.map((box, bIdx) => (
            <div
              key={box.id}
              className={`contract-sign-box-card ${focusedBoxId === box.id ? 'is-focused' : ''}`}
            >
              <div className="contract-sign-box-card-head">
                <span className="contract-sign-box-title">Box {bIdx + 1}</span>
                <div className="contract-sign-box-head-actions">
                  <button
                    type="button"
                    className="contract-tiny-action"
                    title="Duplicate"
                    onClick={() => {
                      const copy: ContractSignBox = {
                        ...box,
                        id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
                      };
                      const nextBoxes = [...cfg.boxes];
                      nextBoxes.splice(bIdx + 1, 0, copy);
                      commitConfig({ ...cfg, boxes: nextBoxes });
                    }}
                  >
                    <FiCopy />
                  </button>
                  {cfg.boxes.length > 1 && (
                    <button
                      type="button"
                      className="contract-tiny-action is-danger"
                      title="Remove"
                      onClick={() =>
                        commitConfig({
                          ...cfg,
                          boxes: cfg.boxes.filter((x) => x.id !== box.id),
                        })
                      }
                    >
                      <FiTrash2 />
                    </button>
                  )}
                </div>
              </div>

              <div className="contract-sign-box-controls-row">
                <div
                  className="contract-seg-mini is-icons"
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 28px)' }}
                >
                  {(
                    [
                      { id: 'left', icon: <FiAlignLeft />, label: 'Left' },
                      { id: 'center', icon: <FiAlignCenter />, label: 'Center' },
                      { id: 'right', icon: <FiAlignRight />, label: 'Right' },
                    ] as Array<{ id: ContractSignBoxAlign; icon: React.ReactNode; label: string }>
                  ).map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      className={box.align === al.id ? 'is-active' : ''}
                      onClick={() => updateBox(box.id, { align: al.id })}
                      title={al.label}
                    >
                      {al.icon}
                    </button>
                  ))}
                </div>
                <div
                  className="contract-seg-mini"
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(2, auto)' }}
                >
                  <button
                    type="button"
                    className={(box.lineStyle || 'dotted_top') === 'dotted_top' ? 'is-active' : ''}
                    onClick={() => updateBox(box.id, { lineStyle: 'dotted_top' })}
                  >
                    Dots
                  </button>
                  <button
                    type="button"
                    className={box.lineStyle === 'inline_signed' ? 'is-active' : ''}
                    onClick={() =>
                      updateBox(box.id, {
                        lineStyle: 'inline_signed',
                        prefixText: box.prefixText ?? 'Signed',
                      })
                    }
                  >
                    Signed
                  </button>
                </div>
              </div>

              {box.lineStyle === 'inline_signed' && (
                <input
                  type="text"
                  className="contract-input-sm"
                  placeholder="Prefix (e.g. Signed)"
                  value={box.prefixText ?? ''}
                  onChange={(e) => updateBox(box.id, { prefixText: e.target.value })}
                />
              )}

              <input
                type="text"
                className="contract-input-sm"
                placeholder="Role label (e.g. Lessor signed)"
                value={box.labelText}
                onChange={(e) => updateBox(box.id, { labelText: e.target.value })}
              />

              <div className="contract-sign-name-row">
                <input
                  type="text"
                  className="contract-input-sm"
                  placeholder="Name or {{field}}"
                  value={box.nameText || ''}
                  onChange={(e) => updateBox(box.id, { nameText: e.target.value })}
                />
                {doc.fields.length > 0 && (
                  <button
                    type="button"
                    className={`contract-sign-tag-btn ${fieldPickerBoxId === box.id ? 'is-open' : ''}`}
                    title="Assign field"
                    onClick={() =>
                      setFieldPickerBoxId((prev) => (prev === box.id ? null : box.id))
                    }
                  >
                    <FiTag />
                  </button>
                )}
              </div>

              {fieldPickerBoxId === box.id && doc.fields.length > 0 && (
                <div className="contract-sign-field-chips">
                  {doc.fields.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className="contract-sign-field-chip"
                      onClick={() => {
                        updateBox(box.id, { nameText: `({{${f.key}}})` });
                        setFieldPickerBoxId(null);
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="contract-sign-date-toggle-row">
                <span>Date Line</span>
                <ToggleSwitch
                  checked={Boolean(box.showDateLine)}
                  onChange={(checked) =>
                    updateBox(box.id, {
                      showDateLine: checked,
                      dateLineText: box.dateLineText || '............ /............ /............',
                    })
                  }
                  size="sm"
                  activeColor="var(--accent-primary)"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      ref={panelRef}
      className="contract-sign-center-popover"
      role="dialog"
      aria-label="Sign Place Configuration"
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="contract-sign-center-header">
        <div className="contract-sign-center-title-wrap">
          <FiPenTool />
          <strong>Sign Place</strong>
        </div>
        <div className="contract-sign-center-header-actions">
          {isGlobal && (
            <ToggleSwitch
              checked={Boolean(doc.style.signPlace?.enabled)}
              onChange={(checked) => {
                const curr = doc.style.signPlace;
                if (!curr) {
                  if (checked) {
                    onUpdateGlobalSignPlace(createDefaultSignPlaceConfig('two_col_initials', doc.fields));
                  }
                } else {
                  onUpdateGlobalSignPlace({ ...curr, enabled: checked });
                }
              }}
              size="sm"
              activeColor="var(--accent-primary)"
            />
          )}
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

      {/* Underline Page Switcher Tabs */}
      <div className="contract-sign-target-tabs">
        <button
          type="button"
          className={`contract-sign-target-tab ${isGlobal ? 'is-active' : ''}`}
          onClick={() => setTargetTab('global')}
        >
          <span>All Pages</span>
        </button>

        {doc.pages.map((pg, idx) => {
          const isCustom = Boolean(pg.signPlace?.enabled);
          const isOff = Boolean(pg.signPlace && !pg.signPlace.enabled);
          return (
            <button
              key={pg.id}
              type="button"
              className={`contract-sign-target-tab ${targetTab === pg.id ? 'is-active' : ''}`}
              onClick={() => setTargetTab(pg.id)}
            >
              <span>{getDisplayPageTitle(pg.title, idx)}</span>
              {isCustom && <em className="contract-sign-custom-badge">{pg.signPlace!.columns}</em>}
              {isOff && <em className="contract-sign-off-badge">Off</em>}
            </button>
          );
        })}
      </div>

      <div className="contract-sign-popover-content">
        {isGlobal ? (
          doc.style.signPlace?.enabled ? (
            renderConfigEditor(doc.style.signPlace)
          ) : (
            <div className="contract-sign-empty-state">
              <p>Enable default Sign Place across pages, or pick a page tab above.</p>
              <button
                type="button"
                className="contract-sign-enable-btn"
                onClick={() =>
                  onUpdateGlobalSignPlace(createDefaultSignPlaceConfig('two_col_initials', doc.fields))
                }
              >
                <FiPenTool /> Enable Sign Place
              </button>
            </div>
          )
        ) : (
          selectedPage && (
            <div className="contract-sign-page-override-wrap">
              <div className="contract-sign-scope-row">
                <span className="contract-sign-mini-label">
                  {getDisplayPageTitle(selectedPage.title, doc.pages.indexOf(selectedPage))}
                </span>
                <div className="contract-seg-mini" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', flex: 1 }}>
                  <button
                    type="button"
                    className={pageMode === 'inherit' ? 'is-active' : ''}
                    onClick={() => onUpdatePageSignPlace(selectedPage.id, undefined)}
                  >
                    Default
                  </button>
                  <button
                    type="button"
                    className={pageMode === 'custom' ? 'is-active' : ''}
                    onClick={() => {
                      const cloned = doc.style.signPlace
                        ? JSON.parse(JSON.stringify({ ...doc.style.signPlace, enabled: true, scope: 'all_pages' }))
                        : createDefaultSignPlaceConfig('two_col_initials', doc.fields);
                      onUpdatePageSignPlace(selectedPage.id, {
                        ...cloned,
                        boxes: (cloned.boxes || []).map((b: ContractSignBox) => ({
                          ...b,
                          id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                        })),
                      });
                    }}
                  >
                    Custom
                  </button>
                  <button
                    type="button"
                    className={pageMode === 'off' ? 'is-active' : ''}
                    onClick={() => {
                      const base =
                        selectedPage.signPlace ||
                        doc.style.signPlace ||
                        createDefaultSignPlaceConfig('two_col_initials', doc.fields);
                      onUpdatePageSignPlace(selectedPage.id, { ...base, enabled: false });
                    }}
                  >
                    Hide
                  </button>
                </div>
              </div>

              {pageMode === 'off' ? (
                <div className="contract-sign-empty-state">
                  <p>Sign Place is hidden on this page.</p>
                  <button
                    type="button"
                    className="contract-sign-enable-btn"
                    onClick={() => onUpdatePageSignPlace(selectedPage.id, undefined)}
                  >
                    <FiPenTool /> Restore Default
                  </button>
                </div>
              ) : effectivePageConfig ? (
                <>
                  {pageMode === 'inherit' && (
                    <div className="contract-sign-inherit-hint">
                      <span>Showing shared All Pages items. Any edit customizes only {getDisplayPageTitle(selectedPage.title, doc.pages.indexOf(selectedPage))}.</span>
                    </div>
                  )}
                  {renderConfigEditor(effectivePageConfig)}
                </>
              ) : (
                <div className="contract-sign-empty-state">
                  <p>No sign boxes on this page yet.</p>
                  <button
                    type="button"
                    className="contract-sign-enable-btn"
                    onClick={() => {
                      const base = doc.style.signPlace
                        ? JSON.parse(JSON.stringify({ ...doc.style.signPlace, enabled: true, scope: 'all_pages' }))
                        : createDefaultSignPlaceConfig('two_col_initials', doc.fields);
                      onUpdatePageSignPlace(selectedPage.id, {
                        ...base,
                        boxes: (base.boxes || []).map((b: ContractSignBox) => ({
                          ...b,
                          id: `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
                        })),
                      });
                    }}
                  >
                    <FiPenTool /> Add Sign Place to Page
                  </button>
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
};
