import type {
  ContractDocument,
  ContractField,
  ContractPage,
  ContractSignBox,
  ContractSignPlaceConfig,
  ContractStyle,
  ContractTableCell,
  ContractTableHeaderPosition,
  ContractTableStyle,
} from '../types';

export const DEFAULT_TABLE_STYLE: ContractTableStyle = {
  borderRadius: 10,
  borderWidth: 1,
  borderColor: '#CBD5E1',
  headerBg: '#0F172A',
  headerTextColor: '#FFFFFF',
  striped: true,
  stripedBg: '#F8FAFC',
  cellPadding: 10,
  cellPaddingY: 10,
  cellPaddingX: 12,
  gridMode: 'all',
  fontSize: 13,
  hasHeaderRow: true,
  headerPosition: 'top',
};

/**
 * Returns the effective vertical (top/bottom) and horizontal (left/right) padding in px,
 * falling back cleanly to the legacy unified `cellPadding` value for older documents.
 */
export function getTableCellPadding(ts: ContractTableStyle): { y: number; x: number } {
  const base = typeof ts.cellPadding === 'number' ? ts.cellPadding : 10;
  return {
    y: typeof ts.cellPaddingY === 'number' ? ts.cellPaddingY : base,
    x: typeof ts.cellPaddingX === 'number' ? ts.cellPaddingX : Math.round(base * 1.25),
  };
}

export function getEffectiveHeaderPosition(ts: ContractTableStyle): ContractTableHeaderPosition {
  if (ts.headerPosition) return ts.headerPosition;
  return ts.hasHeaderRow !== false ? 'top' : 'none';
}

export function getNormalizedColumnWidths(
  columnWidths: number[] | undefined,
  colCount: number
): number[] {
  const count = Math.max(1, colCount);
  if (columnWidths && columnWidths.length === count) {
    const cleaned = columnWidths.map((w) => Math.max(8, Number(w) || 0));
    const sum = cleaned.reduce((a, b) => a + b, 0);
    if (sum > 0) {
      return cleaned.map((w) => Math.round((w / sum) * 1000) / 10);
    }
  }
  const base = Math.floor((1000 / count)) / 10;
  const arr = Array.from({ length: count }).map(() => base);
  const diff = Math.round((100 - arr.reduce((a, b) => a + b, 0)) * 10) / 10;
  arr[count - 1] = Math.round((arr[count - 1] + diff) * 10) / 10;
  return arr;
}

export function isTableCellHeader(
  ts: ContractTableStyle,
  rIdx: number,
  cIdx: number,
  rowLength: number,
  colSpan = 1
): boolean {
  const pos = getEffectiveHeaderPosition(ts);
  if (pos === 'none') return false;
  const isTop = (pos === 'top' || pos === 'top-left') && rIdx === 0;
  const isLeft =
    (pos === 'left' || pos === 'top-left') &&
    cIdx === 0 &&
    (rowLength === 1 || colSpan < rowLength);
  const isRight =
    pos === 'right' &&
    cIdx + colSpan === rowLength &&
    (rowLength === 1 || colSpan < rowLength);
  return isTop || isLeft || isRight;
}

export function createCell(
  text = '',
  opts: Partial<ContractTableCell> = {}
): ContractTableCell {
  return {
    id: `cell_${Math.random().toString(36).slice(2, 9)}`,
    text,
    colSpan: 1,
    rowSpan: 1,
    mergedInto: null,
    align: 'left',
    ...opts,
  };
}

export function normalizeFieldKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0E00-\u0E7F]+/g, '_')
    .replace(/^_+|_+$/g, '') || `field_${Date.now().toString(36)}`;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFieldDisplayValue(field: ContractField | undefined): string {
  if (!field) return '';
  if (field.type === 'list') {
    const items = (field.listItems || []).filter((s) => s.trim().length > 0);
    return items.join('\n');
  }
  if (field.type === 'date' && field.value) {
    // Support ISO YYYY-MM-DD formatted cleanly or raw text
    if (/^\d{4}-\d{2}-\d{2}$/.test(field.value)) {
      const [y, m, d] = field.value.split('-');
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthName = months[Math.max(0, Math.min(11, parseInt(m, 10) - 1))];
      return `${parseInt(d, 10)} ${monthName} ${y}`;
    }
  }
  return field.value || field.placeholder || `[${field.label}]`;
}

export function getFieldMap(fields: ContractField[]): Record<string, ContractField> {
  const map: Record<string, ContractField> = {};
  for (const f of fields) {
    map[f.key] = f;
  }
  return map;
}

export interface ResolvedTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  fontSizePx?: number;
}

export function getFieldInlineCss(field?: ContractField): string {
  if (!field) return '';
  let css = '';
  if (field.bold) css += 'font-weight:700;';
  if (field.fontSize && Number.isFinite(field.fontSize) && field.fontSize > 0) {
    css += `font-size:${field.fontSize}px;`;
  }
  return css;
}

export function getFieldInlineStyle(
  field?: ContractField
): { fontWeight?: number; fontSize?: string } | undefined {
  if (!field || (!field.bold && !(field.fontSize && field.fontSize > 0))) return undefined;
  const style: { fontWeight?: number; fontSize?: string } = {};
  if (field.bold) style.fontWeight = 700;
  if (field.fontSize && Number.isFinite(field.fontSize) && field.fontSize > 0) {
    style.fontSize = `${field.fontSize}px`;
  }
  return style;
}

/**
 * Replaces raw {{field_key}} tokens in HTML with clean final resolved HTML for PDF/preview export.
 */
export function resolveHtmlForExport(html: string, fields: ContractField[]): string {
  const fieldMap = getFieldMap(fields);
  // First normalize any interactive editor chips back to {{key}}
  const normalized = serializeEditorHtml(html);
  return normalized.replace(/\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g, (_match, key: string) => {
    const field = fieldMap[key];
    if (!field) return `[${key}]`;
    const css = getFieldInlineCss(field);
    if (field.type === 'list') {
      const items = (field.listItems || []).filter((i) => i.trim().length > 0);
      if (items.length === 0) return '<p><em>(No items added)</em></p>';
      return `<ul class="contract-resolved-list"${css ? ` style="${css}"` : ''}>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
    }
    const val = formatFieldDisplayValue(field);
    const valHtml = escapeHtml(val).replace(/\n/g, '<br />');
    return css ? `<span style="${css}">${valHtml}</span>` : valHtml;
  });
}

/**
 * Replaces {{field_key}} tokens in plain text (such as table cells) with resolved values.
 */
export function resolveTextTokens(text: string, fields: ContractField[]): string {
  const fieldMap = getFieldMap(fields);
  return (text || '').replace(/\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g, (_match, key: string) => {
    const field = fieldMap[key];
    if (!field) return `[${key}]`;
    return formatFieldDisplayValue(field);
  });
}

/**
 * Replaces {{field_key}} tokens in plain text with HTML preserving per-field bold/fontSize styling.
 */
export function resolveTextTokensToHtml(text: string, fields: ContractField[]): string {
  const fieldMap = getFieldMap(fields);
  const src = text || '';
  const regex = /\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g;
  let out = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(src)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(src.slice(lastIndex, match.index)).replace(/\n/g, '<br />');
    }
    const key = match[1];
    const field = fieldMap[key];
    if (!field) {
      out += `[${escapeHtml(key)}]`;
    } else {
      const valHtml = escapeHtml(formatFieldDisplayValue(field)).replace(/\n/g, '<br />');
      const css = getFieldInlineCss(field);
      out += css ? `<span style="${css}">${valHtml}</span>` : valHtml;
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < src.length) {
    out += escapeHtml(src.slice(lastIndex)).replace(/\n/g, '<br />');
  }
  return out;
}

/**
 * Splits plain text containing {{field_key}} tokens into styled runs for DOCX table cells and footers.
 */
export function resolveTextTokensToRuns(
  text: string,
  fields: ContractField[],
  baseBold?: boolean,
  baseFontSizePx?: number
): ResolvedTextRun[] {
  const fieldMap = getFieldMap(fields);
  const src = text || '';
  const regex = /\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g;
  const runs: ResolvedTextRun[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(src)) !== null) {
    if (match.index > lastIndex) {
      runs.push({
        text: src.slice(lastIndex, match.index),
        bold: baseBold,
        fontSizePx: baseFontSizePx,
      });
    }
    const key = match[1];
    const field = fieldMap[key];
    runs.push({
      text: field ? formatFieldDisplayValue(field) : `[${key}]`,
      bold: field?.bold ? true : baseBold,
      fontSizePx: field?.fontSize && field.fontSize > 0 ? field.fontSize : baseFontSizePx,
    });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < src.length || runs.length === 0) {
    runs.push({
      text: src.slice(lastIndex),
      bold: baseBold,
      fontSizePx: baseFontSizePx,
    });
  }
  return runs;
}

/**
 * Converts stored {{field_key}} tokens into interactive non-editable inline pills for rich editor surface.
 */
export function hydrateEditorHtml(
  html: string,
  fields: ContractField[]
): string {
  const fieldMap = getFieldMap(fields);
  const clean = serializeEditorHtml(html);
  const hydrated = clean.replace(/\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g, (_match, key: string) => {
    const field = fieldMap[key];
    const label = field ? field.label : key;
    const css = getFieldInlineCss(field);
    const labelStyleAttr = css ? ` style="${css}"` : '';
    if (field?.type === 'list') {
      const count = (field.listItems || []).filter((x) => x.trim()).length;
      const preview = count > 0
        ? `${label} (${count} items)`
        : `${label} (Empty list)`;
      return `<span class="contract-inline-token is-list-token" contenteditable="false" data-token-key="${escapeHtml(key)}"><span class="contract-token-label"${labelStyleAttr}>${escapeHtml(preview)}</span></span>`;
    }
    const val = field ? formatFieldDisplayValue(field) : `[${key}]`;
    return `<span class="contract-inline-token" contenteditable="false" data-token-key="${escapeHtml(key)}"><span class="contract-token-label"${labelStyleAttr}>${escapeHtml(val)}</span></span>`;
  });

  if (typeof DOMParser !== 'undefined' && hydrated.includes('<div') && hydrated.includes('data-token-key')) {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<div>${hydrated}</div>`, 'text/html');
      const root = doc.body.firstElementChild;
      if (root) {
        healSplitTokenParagraphs(root);
        return root.innerHTML;
      }
    } catch {
      // Fallback to hydrated string
    }
  }
  return hydrated;
}

/**
 * Converts interactive .contract-inline-token pills back into canonical {{field_key}} syntax.
 */
export function serializeEditorHtml(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return html || '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return html;
    const tokens = root.querySelectorAll('[data-token-key]');
    tokens.forEach((el) => {
      const key = el.getAttribute('data-token-key');
      if (key) {
        const textNode = doc.createTextNode(`{{${key}}}`);
        el.replaceWith(textNode);
      }
    });
    return root.innerHTML;
  } catch {
    return html;
  }
}

/**
 * Serializes a contentEditable table cell DOM (with badge chips) cleanly back into plain string + {{key}} tokens.
 */
export function serializeCellHtml(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return html || '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return html;
    root.querySelectorAll('[data-token-key]').forEach((el) => {
      const key = el.getAttribute('data-token-key');
      if (key) {
        el.replaceWith(doc.createTextNode(`{{${key}}}`));
      }
    });
    return (root.textContent || '').replace(/\u00A0/g, ' ');
  } catch {
    return html;
  }
}

/**
 * Splits plain text into literal text segments and {{field_key}} token segments.
 */
export function parseTextWithTokens(
  text: string
): Array<{ type: 'text' | 'token'; value: string }> {
  const result: Array<{ type: 'text' | 'token'; value: string }> = [];
  const src = text || '';
  const regex = /\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(src)) !== null) {
    if (m.index > lastIndex) {
      result.push({ type: 'text', value: src.slice(lastIndex, m.index) });
    }
    result.push({ type: 'token', value: m[1] });
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < src.length) {
    result.push({ type: 'text', value: src.slice(lastIndex) });
  }
  return result;
}

/**
 * Scans all blocks across all pages (plus optional footer text) and returns unique {{key}} tokens referenced anywhere in document.
 */
export function collectReferencedKeys(
  pages: { blocks: Array<{ type: string; contentHtml?: string; rows?: ContractTableCell[][] }> }[],
  extraText?: string
): string[] {
  const keys = new Set<string>();
  const regex = /\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g;
  for (const page of pages) {
    for (const block of page.blocks) {
      if (block.type === 'text' && block.contentHtml) {
        const normalized = serializeEditorHtml(block.contentHtml);
        let m: RegExpExecArray | null;
        while ((m = regex.exec(normalized)) !== null) {
          keys.add(m[1]);
        }
      } else if (block.type === 'table' && block.rows) {
        for (const row of block.rows) {
          for (const cell of row) {
            let m: RegExpExecArray | null;
            while ((m = regex.exec(cell.text || '')) !== null) {
              keys.add(m[1]);
            }
          }
        }
      }
    }
  }
  if (extraText) {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(extraText)) !== null) {
      keys.add(m[1]);
    }
  }
  return Array.from(keys);
}

/**
 * Formats page numbering badge in "1/20" or "1" mode.
 */
export function formatPageNumberLabel(
  pageNumber: number,
  totalPages: number,
  format: 'current_total' | 'number_only' = 'current_total'
): string {
  const safePage = Math.max(1, pageNumber);
  const safeTotal = Math.max(safePage, totalPages);
  return format === 'number_only' ? `${safePage}` : `${safePage}/${safeTotal}`;
}

/**
 * Returns sequential "Page N" for default page names so deleting/reordering keeps numbering synced.
 */
export function getDisplayPageTitle(title: string | undefined, pageIndex: number): string {
  const trimmed = (title || '').trim();
  if (!trimmed || /^Page\s+\d+$/i.test(trimmed)) {
    return `Page ${pageIndex + 1}`;
  }
  return trimmed;
}

export type SignPlacePresetId =
  | 'two_col_initials'
  | 'two_col_formal'
  | 'single_right'
  | 'three_col_witness';

function makeSignBoxId(): string {
  return `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function findLikelyPartyFieldToken(
  fields: ContractField[] | undefined,
  party: 'lessor' | 'lessee' | 'witness'
): string | null {
  if (!fields || fields.length === 0) return null;
  const patterns =
    party === 'lessor'
      ? ['lessor name', 'lessor_name', 'owner name', 'landlord', 'ผู้ให้เช่า', 'lessor']
      : party === 'lessee'
        ? ['lessee name', 'lessee_name', 'tenant name', 'renter', 'ผู้เช่า', 'lessee']
        : ['witness', 'พยาน'];

  for (const pat of patterns) {
    const found = fields.find(
      (f) =>
        f.label.toLowerCase().includes(pat) ||
        f.key.toLowerCase().includes(pat)
    );
    if (found) return `({{${found.key}}})`;
  }
  return null;
}

export function createDefaultSignPlaceConfig(
  presetId: SignPlacePresetId = 'two_col_initials',
  fields?: ContractField[]
): ContractSignPlaceConfig {
  const lessorName = findLikelyPartyFieldToken(fields, 'lessor') || '(Lessor Name)';
  const lesseeName = findLikelyPartyFieldToken(fields, 'lessee') || '(Lessee Name)';

  if (presetId === 'two_col_formal') {
    return {
      enabled: true,
      scope: 'last_page',
      columns: 2,
      fontSize: 11.5,
      boxes: [
        {
          id: makeSignBoxId(),
          lineStyle: 'inline_signed',
          prefixText: 'Signed',
          labelText: 'ผู้ให้เช่า (Lessor)',
          nameText: lessorName,
          showDateLine: true,
          dateLineText: '............ /............ /............',
          align: 'left',
        },
        {
          id: makeSignBoxId(),
          lineStyle: 'inline_signed',
          prefixText: 'Signed',
          labelText: 'ผู้เช่า (Lessee)',
          nameText: lesseeName,
          showDateLine: true,
          dateLineText: '............ /............ /............',
          align: 'right',
        },
      ],
    };
  }

  if (presetId === 'single_right') {
    return {
      enabled: true,
      scope: 'last_page',
      columns: 1,
      fontSize: 11.5,
      boxes: [
        {
          id: makeSignBoxId(),
          lineStyle: 'inline_signed',
          prefixText: 'Signed',
          labelText: 'ผู้เช่า (Lessee)',
          nameText: lesseeName,
          showDateLine: true,
          dateLineText: '............ /............ /............',
          align: 'right',
        },
      ],
    };
  }

  if (presetId === 'three_col_witness') {
    return {
      enabled: true,
      scope: 'last_page',
      columns: 3,
      fontSize: 11,
      boxes: [
        {
          id: makeSignBoxId(),
          lineStyle: 'dotted_top',
          labelText: 'ลงชื่อผู้ให้เช่า (Lessor)',
          nameText: lessorName,
          showDateLine: false,
          align: 'left',
        },
        {
          id: makeSignBoxId(),
          lineStyle: 'dotted_top',
          labelText: 'ลงชื่อผู้เช่า (Lessee)',
          nameText: lesseeName,
          showDateLine: false,
          align: 'center',
        },
        {
          id: makeSignBoxId(),
          lineStyle: 'dotted_top',
          labelText: 'พยาน (Witness)',
          nameText: '(Witness)',
          showDateLine: false,
          align: 'right',
        },
      ],
    };
  }

  // Default: 'two_col_initials' (matches Image 1 above footer)
  return {
    enabled: true,
    scope: 'all_pages',
    columns: 2,
    fontSize: 11.5,
    boxes: [
      {
        id: makeSignBoxId(),
        lineStyle: 'dotted_top',
        labelText: 'ลงชื่อผู้ให้เช่า (Lessor signed)',
        nameText: '',
        showDateLine: false,
        align: 'left',
      },
      {
        id: makeSignBoxId(),
        lineStyle: 'dotted_top',
        labelText: 'ลงชื่อผู้เช่า (Lessee signed)',
        nameText: '',
        showDateLine: false,
        align: 'right',
      },
    ],
  };
}

export function reconcileSignPlaceColumns(
  prev: ContractSignPlaceConfig,
  nextColumns: number,
  fields?: ContractField[]
): ContractSignPlaceConfig {
  const cols = Math.max(1, Math.min(4, nextColumns));
  const existing = [...(prev.boxes || [])];
  const sampleStyle = existing[0]?.lineStyle || 'dotted_top';
  const sampleDate = Boolean(existing[0]?.showDateLine);

  const smartRoleForIndex = (idx: number): { label: string; name: string } => {
    if (idx === 0) {
      return {
        label: sampleStyle === 'inline_signed' ? 'ผู้ให้เช่า (Lessor)' : 'ลงชื่อผู้ให้เช่า (Lessor signed)',
        name: sampleStyle === 'inline_signed' ? findLikelyPartyFieldToken(fields, 'lessor') || '(Lessor Name)' : '',
      };
    }
    if (idx === 1) {
      return {
        label: sampleStyle === 'inline_signed' ? 'ผู้เช่า (Lessee)' : 'ลงชื่อผู้เช่า (Lessee signed)',
        name: sampleStyle === 'inline_signed' ? findLikelyPartyFieldToken(fields, 'lessee') || '(Lessee Name)' : '',
      };
    }
    if (idx === 2) {
      return {
        label: 'พยาน (Witness)',
        name: sampleStyle === 'inline_signed' ? '(Witness)' : '',
      };
    }
    return {
      label: `Signer ${idx + 1}`,
      name: sampleStyle === 'inline_signed' ? `(Signer ${idx + 1})` : '',
    };
  };

  while (existing.length < cols) {
    const idx = existing.length;
    const role = smartRoleForIndex(idx);
    existing.push({
      id: makeSignBoxId(),
      lineStyle: sampleStyle,
      prefixText: sampleStyle === 'inline_signed' ? 'Signed' : '',
      labelText: role.label,
      nameText: role.name,
      showDateLine: sampleDate,
      dateLineText: '............ /............ /............',
      align:
        cols === 1
          ? 'right'
          : idx === 0
            ? 'left'
            : idx === cols - 1
              ? 'right'
              : 'center',
    });
  }

  const trimmed = existing.slice(0, Math.max(cols, existing.length > cols ? cols : existing.length));
  // Re-balance default edge alignments when switching between 1 / 2 / 3 / 4 columns
  const aligned: ContractSignBox[] = trimmed.map((box, idx) => {
    if (cols === 1 && trimmed.length === 1) return box;
    if (cols === 2 && idx === 1 && box.align === 'center') return { ...box, align: 'right' };
    return box;
  });

  return {
    ...prev,
    columns: cols,
    boxes: aligned,
  };
}

export function replaceFieldTokens(
  input: string,
  key: string,
  replacement: string,
  targetOccurrence?: number
): string {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tokenRegex = new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, 'g');
  if (targetOccurrence === undefined) {
    return input.replace(tokenRegex, replacement);
  }
  let idx = 0;
  return input.replace(tokenRegex, (match) => (idx++ === targetOccurrence ? replacement : match));
}

export function shouldShowFooterOnPage(
  style: Pick<ContractStyle, 'showFooter' | 'footerScope' | 'footerPageIds'>,
  pageId: string
): boolean {
  if (!style.showFooter) return false;
  if (style.footerScope === 'selected_pages') {
    return Boolean(style.footerPageIds?.includes(pageId));
  }
  return true;
}

export function shouldShowSignPlaceOnPage(
  style: ContractStyle,
  pageId: string,
  visiblePageIndex: number,
  totalVisiblePages: number,
  isPageVisible = true
): boolean {
  const sp = style.signPlace;
  if (!sp?.enabled || !sp.boxes || sp.boxes.length === 0) return false;
  if (sp.scope === 'all_pages') return true;
  if (sp.scope === 'last_page') {
    if (!isPageVisible) return false;
    return visiblePageIndex >= Math.max(0, totalVisiblePages - 1);
  }
  if (sp.scope === 'custom_pages') {
    return Boolean(sp.pageIds?.includes(pageId));
  }
  return false;
}

export function getSignPlaceReserveHeight(signPlace?: ContractSignPlaceConfig): number {
  if (!signPlace?.enabled || !signPlace.boxes?.length) return 0;
  const cols = Math.max(1, signPlace.columns || 2);
  const rows = Math.ceil(signPlace.boxes.length / cols);
  const hasName = signPlace.boxes.some((b) => Boolean(b.nameText?.trim()));
  const hasDate = signPlace.boxes.some((b) => Boolean(b.showDateLine));
  const rowHeight = 46 + (hasName ? 22 : 0) + (hasDate ? 22 : 0);
  return rows * rowHeight + Math.max(0, rows - 1) * 14 + 16;
}

export function collectSignPlaceText(signPlace?: ContractSignPlaceConfig): string {
  if (!signPlace?.enabled || !signPlace.boxes?.length) return '';
  return signPlace.boxes
    .map((b) => [b.prefixText, b.labelText, b.nameText, b.dateLineText].filter(Boolean).join(' '))
    .join(' ');
}

export function getEffectiveSignPlaceForPage(
  doc: Pick<ContractDocument, 'style'>,
  page: ContractPage,
  visiblePageIndex: number,
  totalVisiblePages: number
): ContractSignPlaceConfig | null {
  if (page.signPlace) {
    return page.signPlace.enabled && page.signPlace.boxes?.length ? page.signPlace : null;
  }
  if (
    shouldShowSignPlaceOnPage(
      doc.style,
      page.id,
      visiblePageIndex,
      totalVisiblePages,
      page.visible !== false
    ) &&
    doc.style.signPlace?.boxes?.length
  ) {
    return doc.style.signPlace;
  }
  return null;
}

export function collectAllDocSignPlaceText(doc: Pick<ContractDocument, 'style' | 'pages'>): string {
  const parts: string[] = [];
  const globalTxt = collectSignPlaceText(doc.style.signPlace);
  if (globalTxt) parts.push(globalTxt);
  for (const p of doc.pages) {
    const pTxt = collectSignPlaceText(p.signPlace);
    if (pTxt) parts.push(pTxt);
  }
  return parts.join(' ');
}

const ALIGN_BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
]);

const ALIGN_LEAF_SELECTOR = 'p, div, h1, h2, h3, h4, h5, h6, li, blockquote';

function isTokenSplitInlineNode(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as Element;
  return el.hasAttribute('data-token-key') || Boolean(el.querySelector('[data-token-key]'));
}

function isPureWhitespaceOrMarker(node: Node): boolean {
  if (node.nodeType === Node.COMMENT_NODE) return false;
  if (node.nodeType === Node.TEXT_NODE) return !(node.textContent || '').trim();
  return false;
}

/**
 * Heals paragraphs split into nested or sibling `<div style="text-align:...">` fragments
 * around inline `[data-token-key]` pills by legacy `execCommand('justify*')` edits.
 */
export function healSplitTokenParagraphs(root: Element): void {
  const nestedDivs = Array.from(
    root.querySelectorAll('p > div, h1 > div, h2 > div, h3 > div, h4 > div, h5 > div, h6 > div, li > div, blockquote > div')
  );
  nestedDivs.forEach((d) => {
    const parent = d.parentElement;
    const divAlign = (d as HTMLElement).style?.textAlign;
    if (parent && divAlign && !parent.style.textAlign) {
      parent.style.textAlign = divAlign;
    }
    d.before(...Array.from(d.childNodes));
    d.remove();
  });

  const isAlignDiv = (n: Node | null): n is HTMLDivElement =>
    Boolean(
      n &&
        n.nodeType === Node.ELEMENT_NODE &&
        (n as Element).tagName === 'DIV' &&
        (n as HTMLElement).style.textAlign &&
        !Array.from((n as Element).children).some((c) => ALIGN_BLOCK_TAGS.has(c.tagName))
    );

  let healed = true;
  while (healed) {
    healed = false;
    const children = Array.from(root.childNodes);
    for (let i = 0; i < children.length; i++) {
      const cur = children[i];
      if (!ALIGN_BLOCK_TAGS.has((cur as Element).tagName || '') && isTokenSplitInlineNode(cur)) {
        let runStart = i;
        while (
          runStart > 0 &&
          (children[runStart - 1].nodeType !== Node.ELEMENT_NODE ||
            !ALIGN_BLOCK_TAGS.has((children[runStart - 1] as Element).tagName))
        ) {
          runStart--;
        }
        let runEnd = i;
        while (
          runEnd < children.length - 1 &&
          (children[runEnd + 1].nodeType !== Node.ELEMENT_NODE ||
            !ALIGN_BLOCK_TAGS.has((children[runEnd + 1] as Element).tagName))
        ) {
          runEnd++;
        }
        const prevEl = runStart > 0 ? children[runStart - 1] : null;
        const nextEl = runEnd < children.length - 1 ? children[runEnd + 1] : null;
        const mergePrev = isAlignDiv(prevEl);
        const mergeNext = isAlignDiv(nextEl);
        if (mergePrev || mergeNext) {
          const p = document.createElement('p');
          const preservedAlign =
            (mergePrev && prevEl ? prevEl.style.textAlign : '') ||
            (mergeNext && nextEl ? nextEl.style.textAlign : '');
          if (preservedAlign) p.style.textAlign = preservedAlign;
          const anchor = mergePrev ? (prevEl as Node) : children[runStart];
          root.insertBefore(p, anchor);
          if (mergePrev && prevEl) {
            const beforePrev = p.previousSibling;
            if (
              beforePrev &&
              beforePrev.nodeType === Node.ELEMENT_NODE &&
              (beforePrev as Element).tagName === 'P' &&
              !(beforePrev.textContent || '').trim() &&
              !(beforePrev as Element).querySelector('[data-token-key], img, br')
            ) {
              beforePrev.remove();
            }
            p.append(...Array.from(prevEl.childNodes));
            prevEl.remove();
          }
          for (let k = runStart; k <= runEnd; k++) {
            p.appendChild(children[k]);
          }
          if (mergeNext && nextEl) {
            p.append(...Array.from(nextEl.childNodes));
            nextEl.remove();
          }
          healed = true;
          break;
        }
      }
    }
  }
}

/**
 * Applies paragraph/block text-alignment directly via inline CSS `text-align` instead of
 * `document.execCommand('justify*')`, which in Chromium splits paragraphs into nested `<div>`
 * fragments around `contenteditable="false"` field pills. Also heals prior `execCommand` splits.
 */
export function applyTextBlockAlignment(
  editorEl: HTMLElement,
  align: 'left' | 'center' | 'right' | 'justify',
  fallbackRange: Range | null
): Range | null {
  const sel = window.getSelection();
  let activeRange: Range | null = null;
  if (sel && sel.rangeCount > 0) {
    const r = sel.getRangeAt(0);
    if (editorEl.contains(r.commonAncestorContainer)) {
      activeRange = r;
    }
  }
  if (!activeRange && fallbackRange && editorEl.contains(fallbackRange.commonAncestorContainer)) {
    activeRange = fallbackRange;
  }

  let startMarker: Comment | null = null;
  let endMarker: Comment | null = null;

  try {
    if (activeRange) {
      const clampOutsideToken = (r: Range, toEnd: boolean) => {
        const node = toEnd ? r.endContainer : r.startContainer;
        const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
        const token = el?.closest('[data-token-key]');
        if (token && editorEl.contains(token)) {
          if (toEnd) r.setEndAfter(token);
          else r.setStartBefore(token);
        }
      };

      const endR = activeRange.cloneRange();
      clampOutsideToken(endR, true);
      endR.collapse(false);
      endMarker = document.createComment('__ea_sel_end__');
      endR.insertNode(endMarker);

      const startR = activeRange.cloneRange();
      clampOutsideToken(startR, false);
      startR.collapse(true);
      startMarker = document.createComment('__ea_sel_start__');
      startR.insertNode(startMarker);
    }

    healSplitTokenParagraphs(editorEl);

    // 3. Wrap any loose direct inline runs at editorEl root so alignment applies cleanly per block
    const preferParagraphTag = Boolean(editorEl.querySelector('p'));
    const rootChildren = Array.from(editorEl.childNodes);
    let idx = 0;
    while (idx < rootChildren.length) {
      const ch = rootChildren[idx];
      if (ch.nodeType === Node.ELEMENT_NODE && ALIGN_BLOCK_TAGS.has((ch as Element).tagName)) {
        idx++;
        continue;
      }
      let endIdx = idx;
      let hasMeaningful = false;
      while (
        endIdx < rootChildren.length &&
        (rootChildren[endIdx].nodeType !== Node.ELEMENT_NODE ||
          !ALIGN_BLOCK_TAGS.has((rootChildren[endIdx] as Element).tagName))
      ) {
        if (!isPureWhitespaceOrMarker(rootChildren[endIdx])) {
          hasMeaningful = true;
        }
        endIdx++;
      }
      if (hasMeaningful) {
        const wrapper = document.createElement(preferParagraphTag ? 'p' : 'div');
        editorEl.insertBefore(wrapper, rootChildren[idx]);
        for (let k = idx; k < endIdx; k++) {
          wrapper.appendChild(rootChildren[k]);
        }
      }
      idx = endIdx;
    }

    // 4. Identify target leaf blocks intersecting the selection (or all blocks if no range)
    const leafBlocks = Array.from(editorEl.querySelectorAll<HTMLElement>(ALIGN_LEAF_SELECTOR)).filter(
      (b) => !Array.from(b.children).some((c) => ALIGN_BLOCK_TAGS.has(c.tagName))
    );

    let targets: HTMLElement[] = leafBlocks;
    if (startMarker && endMarker && startMarker.parentNode && endMarker.parentNode) {
      const markerRange = document.createRange();
      markerRange.setStartAfter(startMarker);
      markerRange.setEndBefore(endMarker);

      targets = leafBlocks.filter((blk) => {
        if (!markerRange.intersectsNode(blk)) return false;
        if (blk.firstChild === endMarker && !blk.contains(startMarker)) return false;
        if (blk.lastChild === startMarker && !blk.contains(endMarker)) return false;
        return true;
      });

      if (targets.length === 0) {
        const parentBlock =
          startMarker.parentElement?.closest<HTMLElement>(ALIGN_LEAF_SELECTOR) || null;
        if (parentBlock && editorEl.contains(parentBlock)) {
          targets = [parentBlock];
        }
      }
    }

    targets.forEach((blk) => {
      blk.style.textAlign = align;
    });

    // 5. Restore selection across any wrapped/healed nodes
    if (startMarker && endMarker && startMarker.parentNode && endMarker.parentNode) {
      const restored = document.createRange();
      restored.setStartAfter(startMarker);
      restored.setEndBefore(endMarker);
      startMarker.remove();
      endMarker.remove();
      startMarker = null;
      endMarker = null;
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(restored);
      }
      return restored.cloneRange();
    }

    return null;
  } finally {
    if (startMarker?.parentNode) startMarker.remove();
    if (endMarker?.parentNode) endMarker.remove();
  }
}
