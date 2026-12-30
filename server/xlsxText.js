// Reads an .xlsx (a zip of XML files) as plain text, one line per row, cells separated by " | " — enough for a BOQ.
// No dependency: the zip is read with node's zlib.
import { inflateRawSync } from 'node:zlib';

function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10); let p = buf.readUInt32LE(e + 16);
  const files = {};
  for (let i = 0; i < n && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString('utf8');
    p += 46 + nl + xl + cl;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml|workbook\.xml)$/.test(name)) continue;
    const ln = buf.readUInt16LE(off + 26), lx = buf.readUInt16LE(off + 28), start = off + 30 + ln + lx;
    const raw = buf.slice(start, start + csize);
    files[name] = (method === 0 ? raw : inflateRawSync(raw, { maxOutputLength: 8 * 1024 * 1024 })).toString('utf8');
  }
  return files;
}
const dec = s => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function xlsxText(buf, maxChars = 40000) {
  const f = unzip(buf);
  const shared = [...(f['xl/sharedStrings.xml'] || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m => dec([...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join('')));
  const out = [];
  for (const name of Object.keys(f).filter(k => /worksheets\//.test(k)).sort()) {
    out.push('--- ' + name.replace(/^.*\//, '').replace('.xml', '') + ' ---');
    for (const r of f[name].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const t = /t="(\w+)"/.exec(c[1]); const body = c[2] || '';
        let v = '';
        if (t && t[1] === 's') v = shared[Number((/<v>(\d+)<\/v>/.exec(body) || [])[1])] || '';
        else if (t && t[1] === 'inlineStr') v = dec(body);
        else v = dec((/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1] || '');
        cells.push(v.trim());
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.some(Boolean)) out.push(cells.join(' | '));
    }
  }
  return out.join('\n').slice(0, maxChars);
}
