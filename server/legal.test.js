import { describe, it, expect } from 'vitest';
import { renderLegal, legalRoute } from './legal.js';

describe('legal pages', () => {
  it('privacy policy covers Google data, Limited Use, AI processing and deletion, in English', () => {
    const h = renderLegal('privacy', {});
    expect(h).toContain('<h1>Privacy Policy</h1>');
    for (const phrase of ['calendar.events', 'Limited Use', 'Google API Services User Data Policy', 'Google Gemini', 'refresh token', 'Retention and deletion', 'We do not sell personal information']) expect(h).toContain(phrase);
    expect(h).not.toMatch(/[\u0900-\u097F]/);                       // English only
  });
  it('terms cover access, acceptable use, liability and governing law, and link to the privacy policy', () => {
    const h = renderLegal('terms', {});
    expect(h).toContain('<h1>Terms of Service</h1>');
    for (const phrase of ['Acceptable use', 'Limitation of liability', 'Governing law', 'href="/privacy"']) expect(h).toContain(phrase);
  });
  it('shows the configured contact email, escapes it, and otherwise points to the workspace administrator', () => {
    expect(renderLegal('privacy', { CONTACT_EMAIL: 'help@example.com' })).toContain('mailto:help@example.com');
    expect(renderLegal('privacy', { CONTACT_EMAIL: '"><script>x</script>' })).not.toContain('<script>x');
    expect(renderLegal('terms', {})).toContain('administrator of your workspace');
    expect(renderLegal('nope', {})).toBeNull();
  });
  it('the route serves HTML with no sign-in', () => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, send(b) { this.body = b; } };
    legalRoute('terms')({}, res);
    expect(res.code).toBe(200); expect(res.headers['Content-Type']).toContain('text/html'); expect(res.body).toContain('Terms of Service');
  });
});
