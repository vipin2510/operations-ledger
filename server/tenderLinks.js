// A GeM bid PDF links to its real documents (Scope of Work, specifications, the buyer's extra terms). Find those links in the PDF
// and download them — only from gem.gov.in, only PDFs, with a size and time limit — so the AI can read them too.
const HOST = /(^|\.)gem\.gov\.in$/i;
export const MAX_ATTACH_BYTES = 12 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;

export const allowedUrl = u => {
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol !== 'https:' || x.username || x.password || (x.port && x.port !== '443') || !HOST.test(x.hostname)) return null;
  return x;
};

const unescapePdf = s => s.replace(/\\([()\\])/g, '$1').replace(/\\\r?\n/g, '');
// The web addresses sitting in link annotations, in page order, without repeats. The standard GeM general terms (GTC) are skipped; the bid's own terms page (bidsla) and the product catalogue page (showCatalogue, the minimum specifications) are read as text.
export function extractGemLinks(buf) {
  const text = Buffer.isBuffer(buf) ? buf.toString('latin1') : String(buf || '');
  const seen = new Set(); const out = [];
  for (const m of text.matchAll(/\/URI\s*\(((?:\\.|[^()\\])*)\)/g)) {
    const url = unescapePdf(m[1]).trim();
    const x = allowedUrl(url);
    if (!x || seen.has(x.href)) continue;
    if (/\/apis\/v1\/gtc\//i.test(x.pathname)) continue;
    if (!/\.(pdf|xlsx)$/i.test(x.pathname) && !/downloadBuyerDoc|slafds|\/bidsla\/|\/showCatalogue\//i.test(x.pathname + x.search)) continue;
    seen.add(x.href); out.push(x.href);
    if (out.length >= MAX_ATTACHMENTS) break;
  }
  return out;
}

import { xlsxText } from './xlsxText.js';

// A web page as plain text (scripts, styles and the GeM site menu around the terms removed).
export function htmlText(h) {
  let t = String(h).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ');
  t = t.replace(/&nbsp;/g, ' ').replace(/&rsquo;|&lsquo;/g, "'").replace(/&ndash;/g, '-').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const a = t.search(/Catalogue values for|PREAMBLE|Terms and Conditions governing|Service Level Agreement/i);
  const b = t.search(/WEB INFO|ABOUT GeM/);
  return t.slice(a > 0 ? a : 0, b > a ? b : undefined).slice(0, 60000);
}

// → { ok:true, data:base64, bytes } | { ok:true, text, bytes } | { ok:false, error }
export async function fetchAttachment(url, fetchImpl = fetch) {
  let cur = url;
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (!allowedUrl(cur)) return { ok: false, error: 'not a gem.gov.in address' };
      const r = await fetchImpl(cur, { redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { 'user-agent': 'Mozilla/5.0 (ledgeop tender reader)', accept: 'application/pdf,text/html;q=0.8,*/*;q=0.5' } });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { cur = new URL(r.headers.get('location'), cur).href; continue; }
      if (!r.ok) return { ok: false, error: 'GeM answered ' + r.status };
      const len = Number(r.headers.get('content-length') || 0);
      if (len > MAX_ATTACH_BYTES) return { ok: false, error: 'file is too big (' + Math.round(len / 1048576) + ' MB)' };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > MAX_ATTACH_BYTES) return { ok: false, error: 'file is too big' };
      if (buf.slice(0, 2).toString('latin1') === 'PK') {      // an Excel sheet (the bill of quantities)
        try { const text = xlsxText(buf); return text.length > 40 ? { ok: true, text, bytes: buf.length } : { ok: false, error: 'the sheet was empty' }; }
        catch { return { ok: false, error: 'could not open the Excel sheet' }; }
      }
      if (buf.slice(0, 5).toString('latin1') !== '%PDF-') {
        // The bid's own terms page is a web page, not a PDF: keep its text.
        if (/\/(bidsla|showCatalogue)\//i.test(cur) && /html/i.test(r.headers.get('content-type') || '')) {
          const text = htmlText(buf.toString('utf8'));
          return text.length > 200 ? { ok: true, text, bytes: buf.length } : { ok: false, error: 'the terms page was empty' };
        }
        return { ok: false, error: 'it is not a PDF (GeM may want a login)' };
      }
      return { ok: true, data: buf.toString('base64'), bytes: buf.length };
    }
    return { ok: false, error: 'too many redirects' };
  } catch (e) { return { ok: false, error: String(e && e.name === 'TimeoutError' ? 'GeM took too long' : (e.message || e)).slice(0, 120) }; }
}
