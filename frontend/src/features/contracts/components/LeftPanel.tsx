import React, { useRef, useState } from 'react';
import {
  FiPlus,
  FiEye,
  FiEyeOff,
  FiTrash2,
  FiArrowUp,
  FiArrowDown,
  FiFileText,
  FiGrid,
  FiImage,
  FiLayers,
  FiDroplet,
  FiMoreHorizontal,
  FiChevronDown,
  FiSliders,
  FiTag,
  FiSearch,
} from 'react-icons/fi';
import { Select } from '../../../components/ui/Select';
import type {
  ContractBlock,
  ContractDocument,
  ContractPageNumberPosition,
  ContractStyle,
  ContractTemplate,
} from '../types';
import { getDisplayPageTitle } from '../utils/templateEngine';

interface LeftPanelProps {
  doc: ContractDocument;
  templates: ContractTemplate[];
  activePageId: string;
  activeBlockId: string | null;
  onSelectPage: (pageId: string) => void;
  onAddPage: () => void;
  onTogglePageVisibility: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onSelectBlock: (blockId: string) => void;
  onAddBlock: (type: 'text' | 'table') => void;
  onMoveBlock: (blockId: string, dir: -1 | 1) => void;
  onToggleBlockVisibility: (blockId: string) => void;
  onDeleteBlock: (blockId: string) => void;
  onUpdateStyle: (patch: Partial<ContractStyle>) => void;
  onAssignFieldToFooter: (
    payload: { existingKey?: string; label?: string; value?: string },
    selStart: number,
    selEnd: number
  ) => void;
  onSelectTemplate: (template: ContractTemplate) => void;
  onOpenTemplatesTab: () => void;
}

const FONT_OPTIONS = [
  { label: 'Inter (Clean Sans)', value: 'Inter, "Helvetica Neue", Arial, sans-serif' },
  { label: 'Poppins (Studio)', value: 'Poppins, Inter, sans-serif' },
  { label: 'Sarabun (Thai + EN)', value: 'Sarabun, Inter, sans-serif' },
  { label: 'Georgia (Classic Serif)', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Times New Roman', value: '"Times New Roman", Georgia, serif' },
];

export const LeftPanel: React.FC<LeftPanelProps> = ({
  doc,
  templates,
  activePageId,
  activeBlockId,
  onSelectPage,
  onAddPage,
  onTogglePageVisibility,
  onDeletePage,
  onSelectBlock,
  onAddBlock,
  onMoveBlock,
  onToggleBlockVisibility,
  onDeleteBlock,
  onUpdateStyle,
  onAssignFieldToFooter,
  onSelectTemplate,
  onOpenTemplatesTab,
}) => {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const footerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const footerSelectionRef = useRef<{ start: number; end: number; text: string }>({
    start: 0,
    end: 0,
    text: '',
  });
  const [openMenuBlockId, setOpenMenuBlockId] = useState<string | null>(null);
  const [footerPickerOpen, setFooterPickerOpen] = useState(false);
  const [footerPickerQuery, setFooterPickerQuery] = useState('');
  const [footerNewLabel, setFooterNewLabel] = useState('');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [styleCollapsed, setStyleCollapsed] = useState(false);

  const activePage = doc.pages.find((p) => p.id === activePageId) || doc.pages[0];
  const activePageIndex = Math.max(0, doc.pages.findIndex((p) => p.id === activePage?.id));
  const blocks: ContractBlock[] = activePage ? activePage.blocks : [];

  const templateOptions = templates.map((t) => ({
    value: t.id,
    label: t.name,
  }));

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateStyle({ logoUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <aside className="contract-left-panel" onClick={() => setOpenMenuBlockId(null)}>
      {/* Card 1: Active Page Sections & Template Picker */}
      <div className="contract-panel-card">
        <div className="contract-panel-card-header">
          <div className="contract-panel-card-title">
            <FiFileText />
            <span>{getDisplayPageTitle(activePage?.title, activePageIndex)}</span>
          </div>
          <div className="contract-panel-header-btns">
            <button
              type="button"
              className="contract-icon-mini-btn"
              onClick={() => onAddBlock('text')}
              title="Add text section"
            >
              <FiPlus /> Text
            </button>
            <button
              type="button"
              className="contract-icon-mini-btn"
              onClick={() => onAddBlock('table')}
              title="Add table"
            >
              <FiGrid /> Table
            </button>
          </div>
        </div>

        <div className="contract-template-dropdown-wrap">
          <div className="contract-sub-label-row">
            <span>Template Default</span>
            <button
              type="button"
              className="contract-text-link-btn"
              onClick={onOpenTemplatesTab}
            >
              <FiSliders /> Manage
            </button>
          </div>
          <Select
            options={templateOptions}
            value={doc.templateId || templates[0]?.id || ''}
            height="34px"
            placeholder="Select contract default..."
            onChange={(val) => {
              const found = templates.find((t) => t.id === val);
              if (found) onSelectTemplate(found);
            }}
          />
        </div>

        <div className="contract-section-list">
          {blocks.map((block, idx) => {
            const isSelected = block.id === activeBlockId;
            const isMenuOpen = openMenuBlockId === block.id;
            return (
              <div
                key={block.id}
                className={`contract-section-row ${isSelected ? 'is-active' : ''} ${!block.visible ? 'is-hidden' : ''}`}
                onClick={() => onSelectBlock(block.id)}
              >
                <div className="contract-section-row-main">
                  <span className="contract-section-kind-icon">
                    {block.type === 'table' ? <FiGrid /> : <FiFileText />}
                  </span>
                  <span className="contract-section-row-title">
                    {block.title || (block.type === 'table' ? 'Table' : 'Section')}
                  </span>
                </div>

                <div className="contract-section-menu-wrap" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="contract-tiny-action"
                    onClick={() => setOpenMenuBlockId(isMenuOpen ? null : block.id)}
                    title="Section options"
                  >
                    <FiMoreHorizontal />
                  </button>

                  {isMenuOpen && (
                    <div className="contract-popover-menu">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                          onMoveBlock(block.id, -1);
                          setOpenMenuBlockId(null);
                        }}
                      >
                        <FiArrowUp /> Move Up
                      </button>
                      <button
                        type="button"
                        disabled={idx === blocks.length - 1}
                        onClick={() => {
                          onMoveBlock(block.id, 1);
                          setOpenMenuBlockId(null);
                        }}
                      >
                        <FiArrowDown /> Move Down
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onToggleBlockVisibility(block.id);
                          setOpenMenuBlockId(null);
                        }}
                      >
                        {block.visible ? <FiEyeOff /> : <FiEye />} {block.visible ? 'Hide' : 'Show'}
                      </button>
                      <button
                        type="button"
                        className="is-danger"
                        disabled={blocks.length <= 1}
                        onClick={() => {
                          onDeleteBlock(block.id);
                          setOpenMenuBlockId(null);
                        }}
                      >
                        <FiTrash2 /> Delete
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Card 2: Page Navigator */}
      <div className="contract-panel-card">
        <div className="contract-panel-card-header">
          <button
            type="button"
            className="contract-collapse-header-btn"
            onClick={() => setNavCollapsed((v) => !v)}
          >
            <FiLayers />
            <span>Navigator</span>
            <FiChevronDown className={navCollapsed ? 'is-rotated' : ''} />
          </button>
          <button
            type="button"
            className="contract-icon-mini-btn"
            onClick={onAddPage}
          >
            <FiPlus /> Page
          </button>
        </div>

        {!navCollapsed && (
          <div className="contract-page-list">
            {doc.pages.map((page, idx) => {
              const isActive = page.id === activePageId;
              return (
                <div
                  key={page.id}
                  className={`contract-page-row ${isActive ? 'is-active' : ''} ${!page.visible ? 'is-hidden' : ''}`}
                  onClick={() => onSelectPage(page.id)}
                >
                  <div className="contract-page-row-left">
                    <div className="contract-page-thumb">
                      <span />
                      <span />
                      <span />
                    </div>
                    <div className="contract-page-meta">
                      <span className="contract-page-name">{getDisplayPageTitle(page.title, idx)}</span>
                      <small>{page.blocks.length} sections</small>
                    </div>
                  </div>
                  <div className="contract-page-row-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="contract-tiny-action"
                      onClick={() => onTogglePageVisibility(page.id)}
                      title={page.visible ? 'Hide page' : 'Show page'}
                    >
                      {page.visible ? <FiEye /> : <FiEyeOff />}
                    </button>
                    <button
                      type="button"
                      className="contract-tiny-action is-danger"
                      disabled={doc.pages.length <= 1}
                      onClick={() => onDeletePage(page.id)}
                      title="Delete page"
                    >
                      <FiTrash2 />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Card 3: Document Styling */}
      <div className="contract-panel-card">
        <div className="contract-panel-card-header">
          <button
            type="button"
            className="contract-collapse-header-btn"
            onClick={() => setStyleCollapsed((v) => !v)}
          >
            <FiDroplet />
            <span>Styling</span>
            <FiChevronDown className={styleCollapsed ? 'is-rotated' : ''} />
          </button>
        </div>

        {!styleCollapsed && (
          <div className="contract-styling-grid">
            <div className="contract-brand-logo-box">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleLogoUpload}
              />
              <div className="contract-brand-logo-top">
                {doc.style.logoUrl ? (
                  <img src={doc.style.logoUrl} alt="Brand Logo" className="contract-brand-logo-preview" />
                ) : (
                  <span className="contract-brand-logo-text-preview">{doc.style.logoText || 'Brand Header'}</span>
                )}
                <button
                  type="button"
                  className="contract-pill-change-btn"
                  onClick={() => logoInputRef.current?.click()}
                >
                  <FiImage /> {doc.style.logoUrl ? 'Replace' : 'Logo'}
                </button>
              </div>
              <input
                type="text"
                className="contract-input-sm"
                placeholder="Header company text..."
                value={doc.style.logoText || ''}
                onChange={(e) => onUpdateStyle({ logoText: e.target.value })}
              />
              <div className="contract-seg-mini full">
                {(['left', 'center', 'right'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    className={doc.style.logoPosition === pos ? 'is-active' : ''}
                    onClick={() => onUpdateStyle({ logoPosition: pos })}
                  >
                    {pos[0].toUpperCase() + pos.slice(1)}
                  </button>
                ))}
              </div>
              {doc.style.logoUrl && (
                <button
                  type="button"
                  className="contract-link-danger"
                  onClick={() => onUpdateStyle({ logoUrl: undefined })}
                >
                  Remove uploaded logo
                </button>
              )}
            </div>

            <div className="contract-inset-list">
              <label className="contract-color-row">
                <span>Paper Bg</span>
                <div className="contract-color-input-wrap">
                  <input
                    type="color"
                    value={doc.style.pageBg}
                    onChange={(e) => onUpdateStyle({ pageBg: e.target.value })}
                  />
                  <input
                    type="text"
                    value={doc.style.pageBg}
                    onChange={(e) => onUpdateStyle({ pageBg: e.target.value })}
                  />
                </div>
              </label>

              <label className="contract-color-row">
                <span>Text</span>
                <div className="contract-color-input-wrap">
                  <input
                    type="color"
                    value={doc.style.textColor}
                    onChange={(e) => onUpdateStyle({ textColor: e.target.value })}
                  />
                  <input
                    type="text"
                    value={doc.style.textColor}
                    onChange={(e) => onUpdateStyle({ textColor: e.target.value })}
                  />
                </div>
              </label>

              <label className="contract-color-row">
                <span>Heading</span>
                <div className="contract-color-input-wrap">
                  <input
                    type="color"
                    value={doc.style.headingColor}
                    onChange={(e) => onUpdateStyle({ headingColor: e.target.value })}
                  />
                  <input
                    type="text"
                    value={doc.style.headingColor}
                    onChange={(e) => onUpdateStyle({ headingColor: e.target.value })}
                  />
                </div>
              </label>
            </div>

            <div className="contract-select-stack">
              <span>Font Family</span>
              <Select
                options={FONT_OPTIONS}
                value={doc.style.fontFamily}
                height="34px"
                onChange={(val) => onUpdateStyle({ fontFamily: val })}
              />
            </div>

            <label className="contract-range-row">
              <div>
                <span>Font Size</span>
                <small>{doc.style.fontSize}px</small>
              </div>
              <input
                type="range"
                min={11}
                max={17}
                step={0.5}
                value={doc.style.fontSize}
                onChange={(e) => onUpdateStyle({ fontSize: parseFloat(e.target.value) })}
              />
            </label>

            {/* Page Numbers / Corner Count */}
            <div className="contract-page-num-box">
              <div className="contract-page-num-head">
                <span>Page Numbers</span>
                <button
                  type="button"
                  className={`contract-pill-toggle ${doc.style.showPageNumbers ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateStyle({
                      showPageNumbers: !doc.style.showPageNumbers,
                      pageNumberPosition: doc.style.pageNumberPosition || 'bottom-right',
                      pageNumberFormat: doc.style.pageNumberFormat || 'current_total',
                    })
                  }
                >
                  {doc.style.showPageNumbers ? 'On' : 'Off'}
                </button>
              </div>

              {doc.style.showPageNumbers && (
                <>
                  <div className="contract-select-stack">
                    <span>Format</span>
                    <div className="contract-seg-mini full" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                      <button
                        type="button"
                        className={
                          (doc.style.pageNumberFormat || 'current_total') === 'current_total'
                            ? 'is-active'
                            : ''
                        }
                        onClick={() => onUpdateStyle({ pageNumberFormat: 'current_total' })}
                      >
                        1/20
                      </button>
                      <button
                        type="button"
                        className={doc.style.pageNumberFormat === 'number_only' ? 'is-active' : ''}
                        onClick={() => onUpdateStyle({ pageNumberFormat: 'number_only' })}
                      >
                        1
                      </button>
                    </div>
                  </div>

                  <div className="contract-select-stack">
                    <span>Corner</span>
                    <Select
                      options={[
                        { value: 'bottom-right', label: 'Bottom Right' },
                        { value: 'bottom-left', label: 'Bottom Left' },
                        { value: 'top-right', label: 'Top Right' },
                        { value: 'top-left', label: 'Top Left' },
                      ]}
                      value={doc.style.pageNumberPosition || 'bottom-right'}
                      height="34px"
                      onChange={(val) =>
                        onUpdateStyle({ pageNumberPosition: val as ContractPageNumberPosition })
                      }
                    />
                  </div>
                </>
              )}
            </div>

            {/* Pinned Page Footer (stays fixed at bottom of every page) */}
            <div className="contract-page-num-box">
              <div className="contract-page-num-head">
                <span>Page Footer</span>
                <button
                  type="button"
                  className={`contract-pill-toggle ${doc.style.showFooter ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateStyle({
                      showFooter: !doc.style.showFooter,
                      footerAlign: doc.style.footerAlign || 'left',
                    })
                  }
                >
                  {doc.style.showFooter ? 'On' : 'Off'}
                </button>
              </div>

              {doc.style.showFooter && (
                <>
                  <textarea
                    ref={footerTextareaRef}
                    rows={2}
                    className="contract-input-sm contract-footer-textarea"
                    placeholder="Footer text (e.g. Lease Agreement Room No.105/399...)"
                    value={doc.style.footerText || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      footerSelectionRef.current = {
                        start: e.target.selectionStart ?? val.length,
                        end: e.target.selectionEnd ?? val.length,
                        text: val.slice(
                          e.target.selectionStart ?? val.length,
                          e.target.selectionEnd ?? val.length
                        ),
                      };
                      onUpdateStyle({ footerText: val });
                    }}
                    onSelect={(e) => {
                      const el = e.currentTarget;
                      const start = el.selectionStart ?? el.value.length;
                      const end = el.selectionEnd ?? el.value.length;
                      footerSelectionRef.current = {
                        start,
                        end,
                        text: el.value.slice(start, end),
                      };
                    }}
                  />

                  <div className="contract-footer-assign-wrap">
                    <button
                      type="button"
                      className={`contract-footer-assign-btn ${footerPickerOpen ? 'is-open' : ''}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        const el = footerTextareaRef.current;
                        if (el) {
                          const len = (doc.style.footerText || '').length;
                          const start = el.selectionStart ?? len;
                          const end = el.selectionEnd ?? len;
                          footerSelectionRef.current = {
                            start,
                            end,
                            text: (doc.style.footerText || '').slice(start, end),
                          };
                        } else {
                          const len = (doc.style.footerText || '').length;
                          footerSelectionRef.current = { start: len, end: len, text: '' };
                        }
                        setFooterPickerQuery('');
                        setFooterNewLabel('');
                        setFooterPickerOpen((v) => !v);
                      }}
                    >
                      <FiTag /> Assign Field in Footer
                    </button>

                    {footerPickerOpen && (
                      <div
                        className="contract-inline-picker-popover contract-footer-picker-popover"
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <div className="contract-picker-search-wrap">
                          <FiSearch />
                          <input
                            type="text"
                            autoFocus
                            placeholder="Search setup fields..."
                            value={footerPickerQuery}
                            onChange={(e) => setFooterPickerQuery(e.target.value)}
                          />
                        </div>

                        <div className="contract-picker-list">
                          {(() => {
                            const q = footerPickerQuery.trim().toLowerCase();
                            const filtered = doc.fields.filter((f) => {
                              if (!q) return true;
                              return (
                                f.label.toLowerCase().includes(q) ||
                                f.key.toLowerCase().includes(q) ||
                                (f.value || '').toLowerCase().includes(q)
                              );
                            });

                            if (filtered.length === 0) {
                              return (
                                <div className="contract-picker-empty">No matching fields</div>
                              );
                            }

                            return filtered.map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                className="contract-picker-item"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  const { start, end } = footerSelectionRef.current;
                                  onAssignFieldToFooter({ existingKey: f.key }, start, end);
                                  setFooterPickerOpen(false);
                                }}
                              >
                                <strong>{f.label}</strong>
                                <small>{f.value || f.placeholder || `{{${f.key}}}`}</small>
                              </button>
                            ));
                          })()}
                        </div>

                        <div className="contract-footer-new-field-row">
                          <input
                            type="text"
                            className="contract-input-sm"
                            placeholder={
                              footerSelectionRef.current.text.trim()
                                ? `Label for "${footerSelectionRef.current.text.trim().slice(0, 14)}"...`
                                : 'New field label (e.g. Room No.)'
                            }
                            value={footerNewLabel}
                            onChange={(e) => setFooterNewLabel(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const lbl = (
                                  footerNewLabel.trim() ||
                                  footerPickerQuery.trim() ||
                                  'Footer Field'
                                ).trim();
                                const { start, end, text } = footerSelectionRef.current;
                                onAssignFieldToFooter(
                                  { label: lbl, value: text.trim() || lbl },
                                  start,
                                  end
                                );
                                setFooterPickerOpen(false);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="contract-picker-create-btn"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              const lbl = (
                                footerNewLabel.trim() ||
                                footerPickerQuery.trim() ||
                                'Footer Field'
                              ).trim();
                              const { start, end, text } = footerSelectionRef.current;
                              onAssignFieldToFooter(
                                { label: lbl, value: text.trim() || lbl },
                                start,
                                end
                              );
                              setFooterPickerOpen(false);
                            }}
                          >
                            <FiPlus /> Create
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="contract-seg-mini full">
                    {(['left', 'center', 'right'] as const).map((pos) => (
                      <button
                        key={pos}
                        type="button"
                        className={(doc.style.footerAlign || 'left') === pos ? 'is-active' : ''}
                        onClick={() => onUpdateStyle({ footerAlign: pos })}
                      >
                        {pos[0].toUpperCase() + pos.slice(1)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
