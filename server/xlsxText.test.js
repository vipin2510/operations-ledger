import { describe, it, expect } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { xlsxText } from './xlsxText.js';
import { extractGemLinks, fetchAttachment } from './tenderLinks.js';

const crc = b => { let c, t = [], r = 0xffffffff; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nm = Buffer.from(name), raw = Buffer.from(text), d = deflateRawSync(raw), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc(raw), 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, d); cen.push(c, nm); off += 30 + nm.length + d.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cen.length / 2, 8); e.writeUInt16LE(cen.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
const BOQ = zip({
  'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><t>Qty</t></si><si><t>75&quot; Smart panel</t></si><si><r><t>Cable </t></r><r><t>&amp; wiring</t></r></si></sst>',
  'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>30</v></c></row><row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>12</v></c></row><row r="4"><c r="A4"/></row></sheetData></worksheet>',
});

describe('BOQ spreadsheets', () => {
  it('turns an .xlsx into one line per row', () => {
    expect(xlsxText(BOQ)).toBe('--- sheet1 ---\nItem | Qty\n75" Smart panel | 30\nCable & wiring | 12');
  });
  it('finds .xlsx links in a bid PDF and reads them when fetched', async () => {
    const links = extractGemLinks(Buffer.from('/URI (https://bidplus.gem.gov.in/boq/abc.xlsx) /URI (https://evil.com/x.xlsx)'));
    expect(links).toEqual(['https://bidplus.gem.gov.in/boq/abc.xlsx']);
    const got = await fetchAttachment(links[0], async () => ({ status: 200, ok: true, headers: new Headers({ 'content-type': 'application/vnd.ms-excel' }), arrayBuffer: async () => BOQ }));
    expect(got.ok).toBe(true); expect(got.text).toContain('75" Smart panel | 30');
  });
  it('says so when the file is not a readable sheet', async () => {
    const got = await fetchAttachment('https://bidplus.gem.gov.in/boq/abc.xlsx', async () => ({ status: 200, ok: true, headers: new Headers(), arrayBuffer: async () => Buffer.from('PKnotazip') }));
    expect(got.ok).toBe(false);
  });
});

describe('GeM drops connections now and then', () => {
  it('tries again when the socket is cut, and reads the PDF on the next try', async () => {
    let n = 0;
    const pdf = Buffer.from('%PDF-1.4 hello');
    const f = async () => { n++; if (n < 3) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }); return { status: 200, ok: true, headers: new Headers({ 'content-type': 'application/pdf' }), arrayBuffer: async () => pdf }; };
    const got = await fetchAttachment('https://bidplus.gem.gov.in/showbidDocument/1', f);
    expect(got.ok).toBe(true); expect(n).toBe(3);
  });
  it('says so plainly when every try fails', async () => {
    const f = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }); };
    const got = await fetchAttachment('https://bidplus.gem.gov.in/showbidDocument/1', f);
    expect(got.ok).toBe(false); expect(got.error).toContain('UND_ERR_SOCKET');
  });
});
