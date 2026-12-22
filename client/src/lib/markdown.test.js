import { describe, it, expect } from 'vitest';
import { renderMarkdown } from './markdown.js';

describe('project docs markdown', () => {
  it('renders headings, lists, emphasis, code, quotes, rules and links', () => {
    const h = renderMarkdown('# Plan\n\nSome **bold** and *soft* and `code`.\n\n- one\n- [x] two\n\n1. first\n2. second\n\n> note\n\n---\n[site](https://example.com)');
    for (const p of ['<h2>Plan</h2>', '<strong>bold</strong>', '<em>soft</em>', '<code>code</code>', '<ul><li>one</li>', 'type="checkbox" disabled checked', '<ol><li>first</li>', '<blockquote>note</blockquote>', '<hr>', 'href="https://example.com"']) expect(h).toContain(p);
  });
  it('is safe: HTML is escaped and only http(s)/mailto links become links', () => {
    const h = renderMarkdown('<script>alert(1)</script> <img src=x onerror=1>\n[bad](javascript:alert(1))\n[ok](mailto:a@b.co)');
    expect(h).not.toContain('<script'); expect(h).not.toContain('<img'); expect(h).toContain('&lt;script&gt;');
    expect(h).not.toContain('href="javascript'); expect(h).toContain('href="mailto:a@b.co"');
  });
  it('keeps fenced code literal and survives empty input', () => {
    expect(renderMarkdown('```\n# not a heading <b>\n```')).toContain('<pre><code># not a heading &lt;b&gt;</code></pre>');
    expect(renderMarkdown('')).toBe(''); expect(renderMarkdown(null)).toBe('');
  });
});
