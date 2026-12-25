import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { ContractDocument, ContractPage, ContractTableBlock } from '../types';
import {
  resolveHtmlForExport,
  resolveTextTokens,
  escapeHtml,
  formatPageNumberLabel,
  isTableCellHeader,
  getNormalizedColumnWidths,
} from './templateEngine';

function buildTableHtmlForPdf(block: ContractTableBlock, doc: ContractDocument): string {
  const ts = block.tableStyle;
  const rows = block.rows || [];
  if (rows.length === 0) return '';

  const bw = ts.borderWidth || 1;
  const bc = ts.borderColor || '#CBD5E1';
  const br = ts.borderRadius || 0;
  const pad = ts.cellPadding || 10;

  const captionHtml = block.caption?.trim()
    ? `<div style="font-weight:600;font-size:${(ts.fontSize || 13) + 1}px;margin-bottom:6px;color:${escapeHtml(doc.style.headingColor)};">${escapeHtml(block.caption)}</div>`
    : '';

  const rowsHtml = rows
    .map((row, rIdx) => {
      const cellsHtml = row
        .map((cell, cIdx) => {
          if (cell.mergedInto) return '';
          const isHeader = isTableCellHeader(
            ts,
            rIdx,
            cIdx,
            row.length,
            cell.colSpan || 1
          );
          const bg = cell.bg
            ? cell.bg
            : isHeader
              ? ts.headerBg
              : ts.striped && rIdx % 2 === 1
                ? ts.stripedBg
                : '#FFFFFF';
          const color = cell.color
            ? cell.color
            : isHeader
              ? ts.headerTextColor
              : doc.style.textColor;
          const borderRight =
            ts.gridMode === 'all' && cIdx + (cell.colSpan || 1) < row.length
              ? `${bw}px solid ${bc}`
              : 'none';
          const borderBottom =
            (ts.gridMode === 'all' || ts.gridMode === 'horizontal') && rIdx + (cell.rowSpan || 1) < rows.length
              ? `${bw}px solid ${bc}`
              : 'none';

          const resolved = resolveTextTokens(cell.text, doc.fields);
          return `<td
            colspan="${cell.colSpan || 1}"
            rowspan="${cell.rowSpan || 1}"
            style="
              padding:${pad}px ${Math.round(pad * 1.25)}px;
              background:${bg};
              color:${color};
              text-align:${cell.align || 'left'};
              font-weight:${isHeader || cell.bold ? '600' : '400'};
              font-size:${ts.fontSize || 13}px;
              border-right:${borderRight};
              border-bottom:${borderBottom};
              vertical-align:middle;
              word-break:break-word;
            "
          >${escapeHtml(resolved).replace(/\n/g, '<br />')}</td>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  const colCount = Math.max(...rows.map((r) => r.length), 1);
  const colWidths = getNormalizedColumnWidths(block.columnWidths, colCount);
  const colgroupHtml = `<colgroup>${colWidths
    .map((w) => `<col style="width:${w}%;" />`)
    .join('')}</colgroup>`;

  return `<div style="margin:14px 0 18px 0;">
    ${captionHtml}
    <div style="
      border:${bw}px solid ${bc};
      border-radius:${br}px;
      overflow:hidden;
    ">
      <table style="width:100%;border-collapse:collapse;table-layout:fixed;">
        ${colgroupHtml}
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </div>`;
}

export function getContractSheetBottomPadding(doc: ContractDocument): number {
  const basePad = doc.style.paddingY || 44;
  const pos = doc.style.pageNumberPosition || 'bottom-right';
  const hasBottomNum = Boolean(doc.style.showPageNumbers && pos.startsWith('bottom-'));
  const footerReserve = doc.style.showFooter ? 78 : hasBottomNum ? 52 : basePad;
  return Math.max(basePad, footerReserve);
}

/**
 * Builds resolved A4 HTML (brand header, blocks, tables, pinned footer, and corner page numbers)
 * shared by both PDF export and the in-app Contract Preview page.
 */
export function buildContractPageInnerHtml(
  page: ContractPage,
  pageIndex: number,
  totalPages: number,
  doc: ContractDocument
): string {
  const pos = doc.style.pageNumberPosition || 'bottom-right';
  const horizontalInsetNum = Math.max(24, doc.style.paddingX || 48);
  const horizontalInset = `${horizontalInsetNum}px`;
  const hasBottomNum = Boolean(doc.style.showPageNumbers && pos.startsWith('bottom-'));
  const pageNumHtml = doc.style.showPageNumbers
    ? `<div style="position:absolute;${pos.startsWith('top-') ? 'top:16px;' : 'bottom:18px;'}${pos.endsWith('-left') ? `left:${horizontalInset};` : `right:${horizontalInset};`}font-size:11px;font-weight:500;opacity:0.7;color:${escapeHtml(doc.style.textColor || '#0A2540')};line-height:1;">${escapeHtml(formatPageNumberLabel(pageIndex + 1, totalPages, doc.style.pageNumberFormat || 'current_total'))}</div>`
    : '';

  const resolvedFooter = doc.style.showFooter
    ? resolveTextTokens(doc.style.footerText || '', doc.fields).trim()
    : '';
  const footerHtml =
    doc.style.showFooter && resolvedFooter
      ? `<div style="position:absolute;bottom:18px;left:${horizontalInset};right:${horizontalInset};${hasBottomNum && pos === 'bottom-right' ? 'padding-right:58px;' : ''}${hasBottomNum && pos === 'bottom-left' ? 'padding-left:58px;' : ''}text-align:${doc.style.footerAlign || 'left'};font-size:10.5px;font-style:italic;font-weight:500;line-height:1.35;opacity:0.78;color:${escapeHtml(doc.style.textColor || '#0A2540')};word-break:break-word;">${escapeHtml(resolvedFooter).replace(/\n/g, '<br />')}</div>`
      : '';

  let headerBrand = '';
  if (pageIndex === 0) {
    const align = doc.style.logoPosition || 'right';
    if (doc.style.logoUrl) {
      headerBrand = `<div style="display:flex;justify-content:${align === 'left' ? 'flex-start' : align === 'center' ? 'center' : 'flex-end'};margin-bottom:22px;">
        <img src="${doc.style.logoUrl}" alt="Logo" style="height:${doc.style.logoHeight || 34}px;object-fit:contain;" />
      </div>`;
    } else if (doc.style.logoText?.trim()) {
      headerBrand = `<div style="text-align:${align};font-weight:700;font-size:17px;letter-spacing:-0.02em;color:${escapeHtml(doc.style.headingColor)};margin-bottom:22px;">
        ${escapeHtml(doc.style.logoText)}
      </div>`;
    }
  }

  const blocksHtml = page.blocks
    .filter((b) => b.visible)
    .map((block) => {
      if (block.type === 'text') {
        return `<div class="contract-pdf-text-block">${resolveHtmlForExport(block.contentHtml, doc.fields)}</div>`;
      }
      return buildTableHtmlForPdf(block, doc);
    })
    .join('');

  return `
    <style>
      .contract-pdf-text-block h1, .contract-pdf-text-block h2, .contract-pdf-text-block h3 {
        color: ${escapeHtml(doc.style.headingColor || doc.style.textColor)};
        margin: 14px 0 8px 0;
        line-height: 1.3;
      }
      .contract-pdf-text-block h2 { font-size: 1.45em; font-weight: 700; }
      .contract-pdf-text-block h3 { font-size: 1.12em; font-weight: 600; }
      .contract-pdf-text-block p { margin: 0 0 10px 0; }
      .contract-pdf-text-block ul, .contract-pdf-text-block ol { margin: 6px 0 12px 22px; padding: 0; }
      .contract-pdf-text-block li { margin-bottom: 4px; }
    </style>
    ${headerBrand}
    ${blocksHtml}
    ${footerHtml}
    ${pageNumHtml}
  `;
}

export async function exportContractToPdf(doc: ContractDocument): Promise<void> {
  const visiblePages = doc.pages.filter((p) => p.visible);
  const pages = visiblePages.length > 0 ? visiblePages : doc.pages;

  // Offscreen clean A4 rendering host (794px x 1123px @ 96dpi)
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  try {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      const pageEl = document.createElement('div');
      pageEl.className = 'contract-pdf-render-page';
      pageEl.style.width = '794px';
      pageEl.style.minHeight = '1123px';
      pageEl.style.backgroundColor = doc.style.pageBg || '#FFFFFF';
      pageEl.style.color = doc.style.textColor || '#0A2540';
      pageEl.style.fontFamily = doc.style.fontFamily || 'Inter, sans-serif';
      pageEl.style.fontSize = `${doc.style.fontSize || 13.5}px`;
      pageEl.style.lineHeight = `${doc.style.lineHeight || 1.6}`;
      pageEl.style.padding = `${doc.style.paddingY || 44}px ${doc.style.paddingX || 48}px ${getContractSheetBottomPadding(doc)}px ${doc.style.paddingX || 48}px`;
      pageEl.style.boxSizing = 'border-box';
      pageEl.style.position = 'relative';

      pageEl.innerHTML = buildContractPageInnerHtml(page, i, pages.length, doc);

      host.appendChild(pageEl);

      // Wait a tick for images/fonts to settle
      await new Promise((r) => setTimeout(r, 60));

      const canvas = await html2canvas(pageEl, {
        scale: 2,
        useCORS: true,
        backgroundColor: doc.style.pageBg || '#FFFFFF',
        width: 794,
        windowWidth: 794,
      });

      const imgData = canvas.toDataURL('image/png', 0.95);
      const pdfW = 210;
      const pdfH = (canvas.height * pdfW) / canvas.width;

      if (i > 0) pdf.addPage();
      pdf.addImage(imgData, 'PNG', 0, 0, pdfW, Math.min(pdfH, 297));
      host.removeChild(pageEl);
    }

    const safeName = (doc.name || 'contract').replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'contract';
    pdf.save(`${safeName}.pdf`);
  } finally {
    host.remove();
  }
}
