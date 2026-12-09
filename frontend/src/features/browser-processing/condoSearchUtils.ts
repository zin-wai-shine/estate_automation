/**
 * Smart condo/folder name normalization & matching utilities.
 * Ignores case, spaces, dashes (-, –, —), and punctuation/symbols so queries like
 * "Lumpini Place Srinakarin - Huamak Station" or "lumpini srinakarin huamak"
 * match folder names consistently.
 */
export function normalizeCondoSearchText(str: string): string {
  if (!str) return '';
  return String(str)
    .split('\n')[0]
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(condo name|project name|condominium|project|ชื่อโครงการ|โครงการ|ให้เช่า|เช่า|ขาย|คอนโด|for rent|for sale|\(owner post\)|owner post)[\s:：\-–—]*/i, '')
    .replace(/[\u{1D400}-\u{1D7FF}]/gu, (c) => {
      const code = c.codePointAt(0);
      if (code === undefined) return c;
      if (code >= 0x1d400 && code <= 0x1d419) return String.fromCharCode(65 + code - 0x1d400);
      if (code >= 0x1d41a && code <= 0x1d433) return String.fromCharCode(97 + code - 0x1d41a);
      if (code >= 0x1d7ce && code <= 0x1d7d7) return String.fromCharCode(48 + code - 0x1d7ce);
      if (code >= 0x1d5d4 && code <= 0x1d5ed) return String.fromCharCode(65 + code - 0x1d5d4);
      if (code >= 0x1d5ee && code <= 0x1d607) return String.fromCharCode(97 + code - 0x1d5ee);
      return c;
    })
    .toLowerCase()
    .replace(/^(condo name|project name|condominium|project|ชื่อโครงการ|โครงการ|ให้เช่า|เช่า|ขาย|คอนโด|for rent|for sale|\(owner post\)|owner post)[\s:：\-–—]*/i, '')
    .replace(/[:\/_,\.\(\)\[\]"'`\*#•&+@!\-\u2010-\u2015\u2212]/g, ' ')
    .replace(/\bon\s+nut\b/g, 'onnut')
    .replace(/\bhuai\s+kh?wang\b/g, 'huaikhwang')
    .replace(/\blat\s+phrao\b/g, 'ladprao')
    .replace(/\bphrama\b/g, 'rama')
    .replace(/\bsrinagarindra\b/g, 'srinakarin')
    .replace(/\bhuamark\b/g, 'huamak')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesCondoFolder(folderName: string, query: string): boolean {
  const normQuery = normalizeCondoSearchText(query);
  if (!normQuery) return true;
  const normFolder = normalizeCondoSearchText(folderName);
  if (!normFolder) return false;

  if (normFolder.includes(normQuery)) return true;

  const compactFolder = normFolder.replace(/\s+/g, '');
  const compactQuery = normQuery.replace(/\s+/g, '');
  if (compactQuery.length >= 2 && compactFolder.includes(compactQuery)) return true;

  const qTokens = normQuery.split(' ').filter(Boolean);
  return qTokens.every((t) => normFolder.includes(t) || compactFolder.includes(t));
}

export function findBestMatchingCondoFolder(query: string, folders: string[]): string | null {
  const rawTrimmed = String(query || '').trim();
  if (!rawTrimmed || !Array.isArray(folders) || folders.length === 0) return null;

  const exactRaw = folders.find((d) => d.trim().toLowerCase() === rawTrimmed.toLowerCase());
  if (exactRaw) return exactRaw;

  const normQ = normalizeCondoSearchText(rawTrimmed);
  if (!normQ) return null;
  const compactQ = normQ.replace(/\s+/g, '');

  for (const d of folders) {
    const nd = normalizeCondoSearchText(d);
    if (nd === normQ || (compactQ.length >= 4 && nd.replace(/\s+/g, '') === compactQ)) {
      return d;
    }
  }

  const qTokens = normQ.split(' ').filter((t) => t.length >= 1);
  let best: string | null = null;
  let bestScore = 0;

  for (const d of folders) {
    const nd = normalizeCondoSearchText(d);
    if (!nd) continue;
    const dTokens = nd.split(' ').filter((t) => t.length >= 1);
    const candCompact = nd.replace(/\s+/g, '');
    let score = 0;

    if (nd.includes(normQ) || normQ.includes(nd) || (compactQ.length >= 2 && (candCompact.includes(compactQ) || compactQ.includes(candCompact)))) {
      score += 5;
    }

    for (const qt of qTokens) {
      if (dTokens.includes(qt)) {
        score += 3;
      } else if (qt.length >= 3 && (dTokens.some((dt) => dt.includes(qt) || qt.includes(dt)) || candCompact.includes(qt))) {
        score += 1.5;
      }
    }

    const extraTokens = Math.abs(dTokens.length - qTokens.length);
    const finalScore = score - extraTokens * 0.15;
    if (finalScore > bestScore) {
      bestScore = finalScore;
      best = d;
    }
  }

  return bestScore >= 2.0 ? best : null;
}
