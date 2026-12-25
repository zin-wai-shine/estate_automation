import type {
  ContractField,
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
  gridMode: 'all',
  fontSize: 13,
  hasHeaderRow: true,
  headerPosition: 'top',
};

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
    if (field.type === 'list') {
      const items = (field.listItems || []).filter((i) => i.trim().length > 0);
      if (items.length === 0) return '<p><em>(No items added)</em></p>';
      return `<ul class="contract-resolved-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
    }
    const val = formatFieldDisplayValue(field);
    return escapeHtml(val).replace(/\n/g, '<br />');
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
 * Converts stored {{field_key}} tokens into interactive non-editable inline pills for rich editor surface.
 */
export function hydrateEditorHtml(
  html: string,
  fields: ContractField[],
  showTagKeyOnly = false
): string {
  const fieldMap = getFieldMap(fields);
  const clean = serializeEditorHtml(html);
  return clean.replace(/\{\{\s*([a-zA-Z0-9_\u0E00-\u0E7F]+)\s*\}\}/g, (_match, key: string) => {
    const field = fieldMap[key];
    const label = field ? field.label : key;
    const removeIconSvg = `<svg width="9" height="9" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>`;
    if (field?.type === 'list') {
      const count = (field.listItems || []).filter((x) => x.trim()).length;
      const preview = count > 0
        ? `${label} (${count} items)`
        : `${label} (Empty list)`;
      return `<span class="contract-inline-token is-list-token" contenteditable="false" data-token-key="${escapeHtml(key)}" title="Assigned List Field: ${escapeHtml(label)}"><span class="contract-token-label">${escapeHtml(showTagKeyOnly ? `{{${key}}}` : preview)}</span><button type="button" class="contract-token-remove-btn" data-remove-token-key="${escapeHtml(key)}" title="Remove field">${removeIconSvg}</button></span>`;
    }
    const val = field ? formatFieldDisplayValue(field) : `[${key}]`;
    const displayText = showTagKeyOnly ? `{{${key}}}` : val;
    return `<span class="contract-inline-token" contenteditable="false" data-token-key="${escapeHtml(key)}" title="Assigned Field: ${escapeHtml(label)} — Click to edit"><span class="contract-token-label">${escapeHtml(displayText)}</span><button type="button" class="contract-token-remove-btn" data-remove-token-key="${escapeHtml(key)}" title="Remove field">${removeIconSvg}</button></span>`;
  });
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
