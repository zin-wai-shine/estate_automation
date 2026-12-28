import JSZip from 'jszip';
import type { ContractDocument, ContractSignPlaceConfig, ContractTableBlock } from '../types';
import {
  resolveHtmlForExport,
  resolveTextTokens,
  resolveTextTokensToRuns,
  isTableCellHeader,
  getNormalizedColumnWidths,
  getTableCellPadding,
  getEffectiveSignPlaceForPage,
  shouldShowFooterOnPage,
} from './templateEngine';

function xmlEscape(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexClean(color: string | undefined, fallback = '0F172A'): string {
  if (!color) return fallback;
  const c = color.trim().replace('#', '');
  if (/^[0-9A-Fa-f]{6}$/.test(c)) return c.toUpperCase();
  if (/^[0-9A-Fa-f]{3}$/.test(c)) {
    return (c[0] + c[0] + c[1] + c[1] + c[2] + c[2]).toUpperCase();
  }
  return fallback;
}

function extractPrimaryFont(fontFamily: string): string {
  const first = (fontFamily || 'Inter').split(',')[0].replace(/['"]/g, '').trim();
  return first || 'Inter';
}

interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  fontSizePx?: number;
  fontFamily?: string;
}

function collectRuns(
  node: Node,
  inherited: {
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
    color?: string;
    fontSizePx?: number;
    fontFamily?: string;
  },
  out: InlineRun[]
) {
  if (node.nodeType === Node.TEXT_NODE) {
    const val = node.textContent || '';
    if (val.length > 0) {
      out.push({ ...inherited, text: val });
    }
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === 'br') {
    out.push({ ...inherited, text: '\n' });
    return;
  }
  const next = { ...inherited };
  if (tag === 'strong' || tag === 'b' || el.style.fontWeight === 'bold' || Number(el.style.fontWeight) >= 600) {
    next.bold = true;
  }
  if (tag === 'em' || tag === 'i' || el.style.fontStyle === 'italic') {
    next.italic = true;
  }
  if (tag === 'u' || el.style.textDecoration?.includes('underline')) {
    next.underline = true;
  }
  if (tag === 's' || tag === 'strike' || tag === 'del' || el.style.textDecoration?.includes('line-through')) {
    next.strike = true;
  }
  if (el.style.color && el.style.color.startsWith('#')) {
    next.color = hexClean(el.style.color);
  }
  if (el.style.fontSize) {
    const px = parseFloat(el.style.fontSize);
    if (!Number.isNaN(px) && px > 0) next.fontSizePx = px;
  }
  if (el.style.fontFamily) {
    next.fontFamily = extractPrimaryFont(el.style.fontFamily);
  }
  el.childNodes.forEach((child) => collectRuns(child, next, out));
}

function buildRunXml(run: InlineRun, fontName: string, halfPts: number, defaultHex: string): string {
  const colorHex = run.color || defaultHex;
  const runFont = run.fontFamily || fontName;
  const runHalfPts = run.fontSizePx ? Math.round(run.fontSizePx * 0.75 * 2) : halfPts;
  const rPr = [
    `<w:rFonts w:ascii="${xmlEscape(runFont)}" w:hAnsi="${xmlEscape(runFont)}" w:cs="${xmlEscape(runFont)}"/>`,
    `<w:sz w:val="${runHalfPts}"/><w:szCs w:val="${runHalfPts}"/>`,
    `<w:color w:val="${colorHex}"/>`,
    run.bold ? '<w:b/>' : '',
    run.italic ? '<w:i/>' : '',
    run.underline ? '<w:u w:val="single"/>' : '',
    run.strike ? '<w:strike/>' : '',
  ]
    .filter(Boolean)
    .join('');

  const parts = run.text.split('\n');
  return parts
    .map((part, idx) => {
      const br = idx > 0 ? '<w:br/>' : '';
      return `<w:r><w:rPr>${rPr}</w:rPr>${br}<w:t xml:space="preserve">${xmlEscape(part)}</w:t></w:r>`;
    })
    .join('');
}

function buildParagraphXml(
  runs: InlineRun[],
  opts: {
    fontName: string;
    halfPts: number;
    colorHex: string;
    align?: 'left' | 'center' | 'right' | 'both';
    spacingAfter?: number;
    spacingBefore?: number;
    bullet?: boolean;
    numbered?: boolean;
    boldAll?: boolean;
  }
): string {
  const jc = opts.align && opts.align !== 'left' ? `<w:jc w:val="${opts.align}"/>` : '';
  const numPr = opts.bullet
    ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
    : opts.numbered
      ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'
      : '';
  const spacing = `<w:spacing w:before="${opts.spacingBefore ?? 40}" w:after="${opts.spacingAfter ?? 120}" w:line="320" w:lineRule="auto"/>`;
  const runsXml = runs
    .map((r) =>
      buildRunXml(
        opts.boldAll ? { ...r, bold: true } : r,
        opts.fontName,
        opts.halfPts,
        opts.colorHex
      )
    )
    .join('');

  return `<w:p><w:pPr>${numPr}${spacing}${jc}</w:pPr>${runsXml || `<w:r><w:t xml:space="preserve"></w:t></w:r>`}</w:p>`;
}

function htmlToDocxParagraphs(
  html: string,
  fontName: string,
  baseFontSizePx: number,
  textHex: string,
  headingHex: string
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const baseHalfPts = Math.round(baseFontSizePx * 0.75 * 2); // px -> pt -> half-pt
  let out = '';

  const walkBlock = (el: Element) => {
    const tag = el.tagName.toLowerCase();
    const alignStyle = (el as HTMLElement).style?.textAlign;
    const align: 'left' | 'center' | 'right' | 'both' =
      alignStyle === 'center' || alignStyle === 'right'
        ? alignStyle
        : alignStyle === 'justify'
          ? 'both'
          : 'left';

    if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
      const runs: InlineRun[] = [];
      collectRuns(el, { bold: true }, runs);
      const scale = tag === 'h1' ? 1.55 : tag === 'h2' ? 1.35 : tag === 'h3' ? 1.15 : 1.05;
      out += buildParagraphXml(runs, {
        fontName,
        halfPts: Math.round(baseHalfPts * scale),
        colorHex: headingHex,
        align,
        spacingBefore: 160,
        spacingAfter: 100,
        boldAll: true,
      });
      return;
    }

    if (tag === 'ul' || tag === 'ol') {
      Array.from(el.children).forEach((li) => {
        const runs: InlineRun[] = [];
        collectRuns(li, {}, runs);
        out += buildParagraphXml(runs, {
          fontName,
          halfPts: baseHalfPts,
          colorHex: textHex,
          bullet: tag === 'ul',
          numbered: tag === 'ol',
          spacingBefore: 20,
          spacingAfter: 60,
        });
      });
      return;
    }

    if (tag === 'p' || tag === 'div' || tag === 'blockquote') {
      // Check if it contains nested block tags (like resolved <ul> or <p>)
      const hasBlockChildren = Array.from(el.children).some((c) =>
        ['p', 'div', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4'].includes(c.tagName.toLowerCase())
      );
      if (hasBlockChildren) {
        Array.from(el.childNodes).forEach((child) => {
          if (child.nodeType === Node.ELEMENT_NODE) {
            walkBlock(child as Element);
          } else if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim()) {
            out += buildParagraphXml([{ text: child.textContent || '' }], {
              fontName,
              halfPts: baseHalfPts,
              colorHex: textHex,
              align,
            });
          }
        });
        return;
      }

      const runs: InlineRun[] = [];
      collectRuns(el, {}, runs);
      out += buildParagraphXml(runs, {
        fontName,
        halfPts: baseHalfPts,
        colorHex: textHex,
        align,
      });
      return;
    }

    const runs: InlineRun[] = [];
    collectRuns(el, {}, runs);
    if (runs.length > 0) {
      out += buildParagraphXml(runs, { fontName, halfPts: baseHalfPts, colorHex: textHex, align });
    }
  };

  root.childNodes.forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      walkBlock(child as Element);
    } else if (child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim()) {
      out += buildParagraphXml([{ text: child.textContent || '' }], {
        fontName,
        halfPts: baseHalfPts,
        colorHex: textHex,
      });
    }
  });

  return out;
}

function tableBlockToDocxXml(
  block: ContractTableBlock,
  doc: ContractDocument,
  fontName: string
): string {
  const ts = block.tableStyle;
  const rows = block.rows || [];
  if (rows.length === 0) return '';

  const numCols = Math.max(...rows.map((r) => r.length), 1);
  const totalTwips = 9360; // ~6.5 inches printable A4 width
  const pctWidths = getNormalizedColumnWidths(block.columnWidths, numCols);
  const colTwips = pctWidths.map((pct) => Math.max(400, Math.round((totalTwips * pct) / 100)));

  const borderColor = hexClean(ts.borderColor, 'CBD5E1');
  const borderSz = Math.max(4, Math.round((ts.borderWidth || 1) * 6));
  const innerLine = ts.gridMode === 'all' ? `w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"` : 'w:val="none"';
  const hLine =
    ts.gridMode === 'all' || ts.gridMode === 'horizontal'
      ? `w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"`
      : 'w:val="none"';
  const outerLine = `w:val="single" w:sz="${borderSz}" w:space="0" w:color="${borderColor}"`;

  const tblGrid = `<w:tblGrid>${colTwips.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const cellPad = getTableCellPadding(ts);
  const padYTwips = Math.max(0, Math.round(cellPad.y * 15));
  const padXTwips = Math.max(0, Math.round(cellPad.x * 15));

  let captionXml = '';
  if (block.caption && block.caption.trim()) {
    captionXml = buildParagraphXml([{ text: block.caption.trim(), bold: true }], {
      fontName,
      halfPts: Math.round((ts.fontSize || 13) * 0.75 * 2),
      colorHex: hexClean(doc.style.headingColor),
      spacingBefore: 120,
      spacingAfter: 60,
      boldAll: true,
    });
  }

  const trXml = rows
    .map((row, rIdx) => {
      const tcs = row
        .map((cell, cIdx) => {
          if (cell.mergedInto) {
            const master = rows[cell.mergedInto.row]?.[cell.mergedInto.col];
            // If merged horizontally with master on the same row, skip emitting a <w:tc> (gridSpan handles it)
            if (cell.mergedInto.row === rIdx) {
              return '';
            }
            // Vertically merged continuation cell
            if (master && cell.mergedInto.col === cIdx) {
              const span = master.colSpan && master.colSpan > 1 ? `<w:gridSpan w:val="${master.colSpan}"/>` : '';
              return `<w:tc><w:tcPr>${span}<w:vMerge/></w:tcPr><w:p/></w:tc>`;
            }
            return '';
          }

          const isHeaderCell = isTableCellHeader(
            ts,
            rIdx,
            cIdx,
            row.length,
            cell.colSpan || 1
          );
          const colSpan = cell.colSpan && cell.colSpan > 1 ? `<w:gridSpan w:val="${cell.colSpan}"/>` : '';
          const vMergeStart = cell.rowSpan && cell.rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : '';

          const fillHex = cell.bg
            ? hexClean(cell.bg)
            : isHeaderCell
              ? hexClean(ts.headerBg, '0F172A')
              : ts.striped && rIdx % 2 === 1
                ? hexClean(ts.stripedBg, 'F8FAFC')
                : 'FFFFFF';
          const textHex = cell.color
            ? hexClean(cell.color)
            : isHeaderCell
              ? hexClean(ts.headerTextColor, 'FFFFFF')
              : hexClean(doc.style.textColor, '0F172A');

          const cellRuns = resolveTextTokensToRuns(cell.text, doc.fields, isHeaderCell || cell.bold, ts.fontSize);
          const halfPts = Math.round((ts.fontSize || 13) * 0.75 * 2);
          const align =
            cell.align === 'center'
              ? 'center'
              : cell.align === 'right'
                ? 'right'
                : cell.align === 'justify'
                  ? 'both'
                  : 'left';

          const pXml = buildParagraphXml(cellRuns, {
            fontName,
            halfPts,
            colorHex: textHex,
            align,
            spacingBefore: 20,
            spacingAfter: 20,
          });

          const spanWidthTwips = colTwips
            .slice(cIdx, cIdx + (cell.colSpan || 1))
            .reduce((a, b) => a + b, 0) || colTwips[0];

          return `<w:tc>
            <w:tcPr>
              <w:tcW w:w="${spanWidthTwips}" w:type="dxa"/>
              ${colSpan}
              ${vMergeStart}
              <w:shd w:val="clear" w:color="auto" w:fill="${fillHex}"/>
              <w:tcMar>
                <w:top w:w="${padYTwips}" w:type="dxa"/>
                <w:bottom w:w="${padYTwips}" w:type="dxa"/>
                <w:left w:w="${padXTwips}" w:type="dxa"/>
                <w:right w:w="${padXTwips}" w:type="dxa"/>
              </w:tcMar>
            </w:tcPr>
            ${pXml}
          </w:tc>`;
        })
        .join('');

      return `<w:tr>${tcs}</w:tr>`;
    })
    .join('');

  return `${captionXml}<w:tbl>
    <w:tblPr>
      <w:tblW w:w="${totalTwips}" w:type="dxa"/>
      <w:tblBorders>
        <w:top ${outerLine}/>
        <w:left ${outerLine}/>
        <w:bottom ${outerLine}/>
        <w:right ${outerLine}/>
        <w:insideH ${hLine}/>
        <w:insideV ${innerLine}/>
      </w:tblBorders>
    </w:tblPr>
    ${tblGrid}
    ${trXml}
  </w:tbl><w:p><w:pPr><w:spacing w:after="120"/></w:pPr></w:p>`;
}

function buildSignPlaceDocxXml(
  sp: ContractSignPlaceConfig | null | undefined,
  doc: ContractDocument,
  fontName: string,
  textHex: string
): string {
  if (!sp?.enabled || !sp.boxes?.length) return '';
  const cols = Math.max(1, Math.min(4, sp.columns || 2));
  const contentWidthTwips = 9360;
  const colWidthTwip = Math.round(contentWidthTwips / cols);
  const tblGrid = `<w:tblGrid>${Array.from({ length: cols })
    .map(() => `<w:gridCol w:w="${colWidthTwip}"/>`)
    .join('')}</w:tblGrid>`;
  const halfPts = Math.round((sp.fontSize || 11.5) * 0.75 * 2);

  let trXml = '';
  for (let i = 0; i < sp.boxes.length; i += cols) {
    const slice = sp.boxes.slice(i, i + cols);
    let cellsXml = '';
    for (let c = 0; c < cols; c++) {
      const box = slice[c];
      if (!box) {
        cellsXml += `<w:tc><w:tcPr><w:tcW w:w="${colWidthTwip}" w:type="dxa"/></w:tcPr><w:p/></w:tc>`;
        continue;
      }
      const align = box.align || 'center';
      let cellParas = '';
      if (box.lineStyle === 'inline_signed') {
        const lineStr = `${box.prefixText || ''}............................${box.labelText || ''}`.trim();
        cellParas += buildParagraphXml([{ text: lineStr }], {
          fontName,
          halfPts,
          colorHex: textHex,
          align,
          spacingAfter: 60,
        });
      } else {
        cellParas += buildParagraphXml([{ text: '........................................' }], {
          fontName,
          halfPts,
          colorHex: textHex,
          align,
          spacingAfter: 40,
        });
        cellParas += buildParagraphXml([{ text: box.labelText || '' }], {
          fontName,
          halfPts,
          colorHex: textHex,
          align,
          spacingAfter: 40,
        });
      }

      if (box.nameText?.trim()) {
        const nameRuns = resolveTextTokensToRuns(box.nameText, doc.fields, false, sp.fontSize || 11.5);
        cellParas += buildParagraphXml(nameRuns, {
          fontName,
          halfPts,
          colorHex: textHex,
          align,
          spacingAfter: 40,
        });
      }

      if (box.showDateLine) {
        cellParas += buildParagraphXml(
          [{ text: box.dateLineText || '............ /............ /............' }],
          {
            fontName,
            halfPts,
            colorHex: textHex,
            align,
            spacingAfter: 60,
          }
        );
      }

      cellsXml += `<w:tc><w:tcPr><w:tcW w:w="${colWidthTwip}" w:type="dxa"/><w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr>${cellParas}</w:tc>`;
    }
    trXml += `<w:tr>${cellsXml}</w:tr>`;
  }

  return `<w:p><w:pPr><w:spacing w:before="140" w:after="40"/></w:pPr></w:p><w:tbl>
    <w:tblPr>
      <w:tblW w:w="${contentWidthTwips}" w:type="dxa"/>
      <w:tblLayout w:type="fixed"/>
      <w:tblBorders>
        <w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/><w:insideH w:val="none"/><w:insideV w:val="none"/>
      </w:tblBorders>
    </w:tblPr>
    ${tblGrid}
    ${trXml}
  </w:tbl>`;
}

export async function exportContractToDocx(doc: ContractDocument): Promise<void> {
  const zip = new JSZip();
  const fontName = extractPrimaryFont(doc.style.fontFamily);
  const textHex = hexClean(doc.style.textColor, '0A2540');
  const headingHex = hexClean(doc.style.headingColor, '0A2540');

  // Optional embedded logo dataUrl
  let hasLogoImg = false;
  let logoBase64 = '';
  let logoExt = 'png';
  let logoContentType = 'image/png';
  if (doc.style.logoUrl && doc.style.logoUrl.startsWith('data:image/')) {
    const match = doc.style.logoUrl.match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    if (match) {
      hasLogoImg = true;
      logoExt = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      logoContentType = logoExt === 'jpg' ? 'image/jpeg' : `image/${logoExt}`;
      logoBase64 = match[2];
    }
  }

  const visiblePages = doc.pages.filter((p) => p.visible);
  const pagesToExport = visiblePages.length > 0 ? visiblePages : doc.pages;

  const hasCustomPageSignPlace = pagesToExport.some((p) => Boolean(p.signPlace));
  const useUniformFooterSignPlace =
    !hasCustomPageSignPlace &&
    Boolean(doc.style.signPlace?.enabled && doc.style.signPlace.scope === 'all_pages');
  const useUniformDocFooter =
    Boolean(doc.style.showFooter) && doc.style.footerScope !== 'selected_pages';

  let bodyXml = '';
  pagesToExport.forEach((page, pIdx) => {
    if (pIdx > 0) {
      bodyXml += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    }

    // Top brand logo / text on page 1
    if (pIdx === 0) {
      const align = doc.style.logoPosition === 'center' ? 'center' : doc.style.logoPosition === 'left' ? 'left' : 'right';
      if (hasLogoImg) {
        const cx = Math.round((doc.style.logoHeight || 34) * 3.2 * 9525);
        const cy = Math.round((doc.style.logoHeight || 34) * 9525);
        bodyXml += `<w:p><w:pPr><w:jc w:val="${align}"/><w:spacing w:after="180"/></w:pPr>
          <w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
            <wp:extent cx="${cx}" cy="${cy}"/>
            <wp:docPr id="1" name="BrandLogo"/>
            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                  <pic:nvPicPr><pic:cNvPr id="0" name="logo.${logoExt}"/><pic:cNvPicPr/></pic:nvPicPr>
                  <pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
                  <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline></w:drawing></w:r></w:p>`;
      } else if (doc.style.logoText && doc.style.logoText.trim()) {
        bodyXml += buildParagraphXml([{ text: doc.style.logoText.trim(), bold: true }], {
          fontName,
          halfPts: 26,
          colorHex: hexClean(doc.style.accentColor, headingHex),
          align,
          spacingAfter: 200,
          boldAll: true,
        });
      }
    }

    for (const block of page.blocks) {
      if (!block.visible) continue;
      if (block.type === 'text') {
        const resolved = resolveHtmlForExport(block.contentHtml, doc.fields);
        bodyXml += htmlToDocxParagraphs(resolved, fontName, doc.style.fontSize || 13.5, textHex, headingHex);
      } else if (block.type === 'table') {
        bodyXml += tableBlockToDocxXml(block, doc, fontName);
      }
    }

    if (!useUniformFooterSignPlace) {
      const pageSignPlace = getEffectiveSignPlaceForPage(doc, page, pIdx, pagesToExport.length);
      if (pageSignPlace) {
        bodyXml += buildSignPlaceDocxXml(pageSignPlace, doc, fontName, textHex);
      }
    }

    if (!useUniformDocFooter && shouldShowFooterOnPage(doc.style, page.id)) {
      const pageRawFooter = (doc.style.footerText || '').trim();
      if (pageRawFooter && resolveTextTokens(pageRawFooter, doc.fields).trim()) {
        const pageFooterAlign = doc.style.footerAlign || 'left';
        const runsXml = resolveTextTokensToRuns(pageRawFooter, doc.fields, false, 10.5)
          .map((run) => {
            const szVal = Math.round(((run.fontSizePx && run.fontSizePx > 0 ? run.fontSizePx : 10.5) * 0.75) * 2);
            const boldXml = run.bold ? '<w:b/>' : '';
            return `<w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:i/>${boldXml}<w:sz w:val="${szVal}"/><w:szCs w:val="${szVal}"/><w:color w:val="${textHex}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(run.text)}</w:t></w:r>`;
          })
          .join('');
        bodyXml += `<w:p><w:pPr><w:jc w:val="${pageFooterAlign}"/><w:spacing w:before="140" w:after="40"/></w:pPr>${runsXml}</w:p>`;
      }
    }
  });

  const showPageNum = Boolean(doc.style.showPageNumbers);
  const pageNumPos = doc.style.pageNumberPosition || 'bottom-right';
  const pageNumIsTop = pageNumPos.startsWith('top-');
  const pageNumAlign = pageNumPos.endsWith('-left') ? 'left' : 'right';
  const pageNumFormat = doc.style.pageNumberFormat || 'current_total';

  const rawFooterText = useUniformDocFooter ? (doc.style.footerText || '').trim() : '';
  const resolvedFooterText = rawFooterText
    ? resolveTextTokens(rawFooterText, doc.fields).trim()
    : '';
  const hasFooterText = Boolean(useUniformDocFooter && resolvedFooterText);
  const footerAlign = doc.style.footerAlign || 'left';

  const pageNumRunXml =
    pageNumFormat === 'number_only'
      ? `<w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="${textHex}"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>`
      : `<w:fldSimple w:instr=" PAGE "><w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="${textHex}"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple><w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="${textHex}"/></w:rPr><w:t>/</w:t></w:r><w:fldSimple w:instr=" NUMPAGES "><w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="${textHex}"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>`;

  const signPlaceFooterXml = useUniformFooterSignPlace
    ? buildSignPlaceDocxXml(doc.style.signPlace, doc, fontName, textHex)
    : '';

  const hasBottomPageNum = showPageNum && !pageNumIsTop;
  const hasTopPageNum = showPageNum && pageNumIsTop;
  const hasFooterPart = hasBottomPageNum || hasFooterText || Boolean(signPlaceFooterXml);

  const headerPartXml = hasTopPageNum
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p><w:pPr><w:jc w:val="${pageNumAlign}"/></w:pPr>${pageNumRunXml}</w:p>
</w:hdr>`
    : '';

  const footerRunsXml = hasFooterText
    ? resolveTextTokensToRuns(rawFooterText, doc.fields, false, 10.5)
        .map((run) => {
          const szVal = Math.round(((run.fontSizePx && run.fontSizePx > 0 ? run.fontSizePx : 10.5) * 0.75) * 2);
          const boldXml = run.bold ? '<w:b/>' : '';
          return `<w:r><w:rPr><w:rFonts w:ascii="${xmlEscape(fontName)}" w:hAnsi="${xmlEscape(fontName)}" w:cs="${xmlEscape(fontName)}"/><w:i/>${boldXml}<w:sz w:val="${szVal}"/><w:szCs w:val="${szVal}"/><w:color w:val="${textHex}"/></w:rPr><w:t xml:space="preserve">${xmlEscape(run.text)}</w:t></w:r>`;
        })
        .join('')
    : '';

  const footerTextParaXml = hasFooterText
    ? `<w:p><w:pPr><w:jc w:val="${footerAlign}"/><w:spacing w:after="40"/></w:pPr>${footerRunsXml}</w:p>`
    : '';

  const footerPartXml = hasFooterPart
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  ${signPlaceFooterXml}
  ${footerTextParaXml}
  ${hasBottomPageNum ? `<w:p><w:pPr><w:jc w:val="${pageNumAlign}"/></w:pPr>${pageNumRunXml}</w:p>` : ''}
</w:ftr>`
    : '';

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasLogoImg ? `<Default Extension="${logoExt}" ContentType="${logoContentType}"/>` : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
  ${hasTopPageNum ? `<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>` : ''}
  ${hasFooterPart ? `<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>` : ''}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
  ${hasLogoImg ? `<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.${logoExt}"/>` : ''}
  ${hasTopPageNum ? `<Relationship Id="rIdHeader1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>` : ''}
  ${hasFooterPart ? `<Relationship Id="rIdFooter1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>` : ''}
</Relationships>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="1">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="540" w:hanging="270"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="2">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="540" w:hanging="270"/></w:pPr></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>
</w:numbering>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document
  xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
  <w:body>
    ${bodyXml}
    <w:sectPr>
      ${hasTopPageNum ? '<w:headerReference w:type="default" r:id="rIdHeader1"/>' : ''}
      ${hasFooterPart ? '<w:footerReference w:type="default" r:id="rIdFooter1"/>' : ''}
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1080" w:right="1152" w:bottom="1080" w:left="1152" w:header="720" w:footer="720" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('word/_rels/document.xml.rels', docRelsXml);
  zip.file('word/numbering.xml', numberingXml);
  zip.file('word/document.xml', documentXml);
  if (hasTopPageNum) {
    zip.file('word/header1.xml', headerPartXml);
  }
  if (hasFooterPart) {
    zip.file('word/footer1.xml', footerPartXml);
  }
  if (hasLogoImg && logoBase64) {
    zip.file(`word/media/logo.${logoExt}`, logoBase64, { base64: true });
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const safeName = (doc.name || 'contract').replace(/[^a-zA-Z0-9_\-\s]/g, '').trim() || 'contract';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.docx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
