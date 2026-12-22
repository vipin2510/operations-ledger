import { describe, it, expect } from 'vitest';
import { renderLanding, landingRoute } from './landing.js';

describe('landing page', () => {
  it('explains the app, how it uses Google, and links to the legal pages and the app', () => {
    const h = renderLanding({ CONTACT_EMAIL: 'help@example.com' });
    for (const p of ['Task board', 'Daily reports', 'Roles &amp; permissions', 'AI assistant', 'Google Calendar', 'Limited Use', 'href="/privacy"', 'href="/terms"', 'href="/dashboard"', 'mailto:help@example.com']) expect(h).toContain(p);
    expect(h).not.toMatch(/[\u0900-\u097F]/);
  });
  it('stays visible when signed in (shows Open app), and escapes config', () => {
    const h = renderLanding({ APP_NAME: '<b>x</b>' });
    expect(h).toContain('ol_gtoken'); expect(h).toContain('Open app'); expect(h).not.toContain('location.replace');
    expect(h).not.toContain('<b>x</b>');
  });
  it('the route serves HTML with no sign-in', () => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; } };
    landingRoute({}, res);
    expect(res.code).toBe(200); expect(res.headers['Content-Type']).toContain('text/html');
  });
});
