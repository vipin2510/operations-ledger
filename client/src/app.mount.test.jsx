// @vitest-environment jsdom
// Mounts the real <App/> in a DOM (effects included) — catches blank-page crashes that string rendering can't.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { App } from './App.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const errors = [];
const origError = console.error;

beforeAll(() => {
  console.error = (...a) => { errors.push(a.map(String).join(' ')); };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  window.scrollTo = () => {};
  globalThis.fetch = async url => {
    const u = String(url);
    const body = u.includes('auth-config') ? { enabled: false } : u.includes('/api/ledger') ? { data: {}, me: null } : {};
    return { ok: true, status: 200, json: async () => body };
  };
});
afterAll(() => { console.error = origError; });

describe('app mounts', () => {
  beforeEach(() => { window.history.replaceState(null, '', '/'); });
  it('renders the shell without crashing', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); });
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(el.textContent).toContain('ledgeop');
    expect(el.textContent).toContain('Dashboard');
    expect(el.textContent).toContain('Projects');
    expect(errors.filter(e => !/not wrapped in act|ReactDOMTestUtils/.test(e))).toEqual([]);
    root.unmount();
  });
});
