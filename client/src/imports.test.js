import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// A component used in JSX but never imported or declared only fails when that screen opens ("X is not defined" → blank page).
// Catch it for every screen at once.
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.jsx') && !e.name.includes('.test.') ? [path.join(d, e.name)] : []));
const ROOT = path.resolve(__dirname);

describe('every JSX component is imported or declared', () => {
  for (const file of walk(ROOT)) {
    it(path.relative(ROOT, file), () => {
      const src = fs.readFileSync(file, 'utf8');
      const used = new Set([...src.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>.]/g)].map(m => m[1]));
      const known = new Set();
      for (const m of src.matchAll(/import\s+([^'"]+?)\s+from\s+['"][^'"]+['"]/g)) for (const n of m[1].replace(/[{}*]/g, ' ').replace(/\bas\b/g, ' ').split(/[\s,]+/)) if (n) known.add(n);
      for (const m of src.matchAll(/(?:function|const|let|var|class)\s+([A-Z][A-Za-z0-9]*)/g)) known.add(m[1]);
      for (const n of ['Fragment']) known.add(n);
      expect([...used].filter(n => !known.has(n))).toEqual([]);
    });
  }
});
