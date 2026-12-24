// @vitest-environment jsdom
// Opens every sidebar screen of the real <App/> with realistic data and fails on any crash.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { App } from './App.jsx';
import { STORAGE_KEY } from './context/LedgerContext.jsx';
import { today } from './lib/format.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const errors = [];
const origError = console.error;
const seed = {
  projects: [
    { id: 'a', pipeline: 'ai', name: 'Forest Suite', client: 'CG Forest', firms: [{ firm: 'X', value: 100000 }, { firm: 'Y', value: 50000 }], status: 'sanctioned', assignee: 'Aman ji',
      steps: [{ id: 's1', text: 'Call DRM', assignee: 'Aman ji', due: '2020-01-01' }], stages: { lead: { status: 'done', date: today() } }, notes: 'n' },
    { id: 'b', pipeline: 'gem', name: 'Tender', stages: {} },
  ],
  targets: { ai: 1000000 },
  tasks: [{ id: 't1', title: 'Call Railtel', due: '2020-01-01', assignees: ['Aman ji'], priority: 'high' }],
  meetings: [{ id: 'm1', title: 'Demo', datetime: '2027-01-01T10:00', attendees: ['Aman ji'], agenda: 'x' }],
  people: [{ id: 'p1', name: 'Aman ji', phone: '+919876543210', role: 'Ops' }],
};

beforeAll(() => {
  console.error = (...a) => { errors.push(a.map(String).join(' ')); };
  window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  window.scrollTo = () => {}; Element.prototype.scrollIntoView = () => {};
  localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  globalThis.fetch = async url => {
    const u = String(url);
    const body = u.includes('auth-config') ? { enabled: false }
      : u.includes('/api/ledger') ? { data: {}, me: null }
        : u.includes('/api/report') ? { date: today(), me: { email: 'local@dev', name: 'Local admin' }, people: [{ email: 'local@dev', name: 'Local admin', role: 'admin', depth: 0, events: [], timeLogs: [], hours: 0, done: 0, entries: [], teamSize: 0, rollup: {} }] }
          : u.includes('/api/access') ? { users: [], roles: { admin: { label: 'Admin' } } } : {};
    return { ok: true, status: 200, json: async () => body };
  };
});
afterAll(() => { console.error = origError; });

const click = async el => { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); }); };
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });

describe('click through every screen', () => {
  beforeEach(() => { window.history.replaceState(null, '', '/'); });
  it('never crashes or shows a blank page', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const tabs = () => [...el.querySelectorAll('nav.tabs button.tab')];
    const labels = tabs().map(b => b.textContent.replace(/\d+$/, '').trim());
    expect(labels).toEqual(expect.arrayContaining(['Dashboard', 'Board', 'Meetings', 'People', 'Daily Report']));
    for (let i = 0; i < labels.length; i++) {
      const btn = tabs()[i];
      if (!btn || /^\+/.test(btn.textContent.trim()) || /Pipeline/.test(btn.textContent) && !btn.className.includes('tab-add') && btn.getAttribute('aria-expanded') !== null) continue;
      await click(btn); await settle();
      expect(el.querySelector('main')?.textContent.length, 'blank page after clicking ' + labels[i]).toBeGreaterThan(20);
    }
    // floating buttons open their dialogs
    for (const label of ['Add Project', 'Notes']) {
      const fab = [...el.querySelectorAll('.fab')].find(b => b.textContent.includes(label));
      expect(fab, label + ' button').toBeTruthy();
      await click(fab); await settle();
      expect(document.body.querySelector('.modal, [role="dialog"], .modal-overlay'), label + ' dialog').toBeTruthy();
      await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await settle();
    }
    expect(errors.filter(e => !/not wrapped in act|ReactDOMTestUtils/.test(e))).toEqual([]);
    root.unmount();
  });

  it('adding a task from a board column puts it in that column', async () => {
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const tab = [...el.querySelectorAll('nav.tabs button.tab')].find(b => b.textContent.trim().startsWith('Board'));
    await click(tab); await settle();
    const doing = () => el.querySelector('.kb-doing');
    expect(doing().querySelectorAll('.kb-card').length).toBe(0);
    await click(doing().querySelector('.kb-add')); await settle();
    const input = document.querySelector('#tk_title');
    expect(input, 'task form').toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Fix the printer');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...document.querySelectorAll('.modal-foot .btn-primary')].find(b => b.textContent.trim() === 'Add');
    await click(save); await settle();
    expect(doing().textContent).toContain('Fix the printer');
    expect(el.querySelector('.kb-todo').textContent).not.toContain('Fix the printer');
    root.unmount();
  });

  it('the board can be switched to a list view and back, and remembers the choice', async () => {
    localStorage.removeItem('ops_task_view'); localStorage.removeItem('ops_prefs:local');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    await click([...el.querySelectorAll('nav.tabs button.tab')].find(b => b.textContent.trim().startsWith('Board'))); await settle();
    expect(el.querySelector('.kb')).toBeTruthy();
    await click([...el.querySelectorAll('.seg button')].find(b => b.textContent.trim() === 'List')); await settle();
    expect(el.querySelector('.kb')).toBeNull();
    expect(el.querySelector('.tl-scroll')).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('ops_prefs:local')).taskView).toBe('list');      // saved per person (and sent to the server)
    await click([...el.querySelectorAll('.seg button')].find(b => b.textContent.trim() === 'Board')); await settle();
    expect(el.querySelector('.kb')).toBeTruthy();
    root.unmount();
  });

  it('every page has its own URL, back works, and a deep link opens that page', async () => {
    window.history.replaceState(null, '', '/meetings');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const active = () => el.querySelector('nav.tabs button.tab.active').textContent.trim();
    expect(active()).toContain('Meetings');                       // deep link
    await click([...el.querySelectorAll('nav.tabs button.tab')].find(b => b.textContent.trim().startsWith('Board'))); await settle();
    expect(window.location.pathname).toBe('/board');
    await act(async () => { window.history.back(); window.dispatchEvent(new PopStateEvent('popstate')); }); await settle();
    expect(window.location.pathname).toBe('/meetings');
    expect(active()).toContain('Meetings');
    root.unmount();
  });

  it('finishing a task dumps it into the Done tray, and it can be reopened', async () => {
    window.history.replaceState(null, '', '/board');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    expect([...el.querySelectorAll('.kb-title')].map(t => t.textContent)).toEqual(['To do', 'Doing', 'On hold']);
    const bar = () => el.querySelector('.kb-dump-bar');
    const before = Number(bar().querySelector('.kb-count').textContent);
    const card = [...el.querySelectorAll('.kb-card')].find(c => c.textContent.includes('Call Railtel'));
    expect(card, 'seed task card').toBeTruthy();
    // overdue → asks for a reason first (themed prompt), then the card leaves the board and the count goes up
    await click(card.querySelector('.kb-tick')); await settle();
    const input = document.querySelector('.dlg input, .dlg textarea');
    expect(input, 'delay reason prompt').toBeTruthy();
    await act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, 'client was away'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    await click([...document.querySelectorAll('.dlg button')].find(b => /Complete task/.test(b.textContent))); await settle();
    expect([...el.querySelectorAll('.kb-card')].some(c => c.textContent.includes('Call Railtel'))).toBe(false);
    expect(Number(bar().querySelector('.kb-count').textContent)).toBe(before + 1);
    await click(bar()); await settle();
    const row = [...el.querySelectorAll('.kb-dump-row')].find(r => r.textContent.includes('Call Railtel'));
    expect(row, 'listed in the dump').toBeTruthy();
    await click(row.querySelector('.kb-dump-undo')); await settle();
    expect([...el.querySelectorAll('.kb-card')].some(c => c.textContent.includes('Call Railtel'))).toBe(true);
    root.unmount();
  });

  it('every project has a documentation page: pick it, write markdown, save, read it back', async () => {
    window.history.replaceState(null, '', '/docs');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const item = [...el.querySelectorAll('.docs-item')].find(b => b.textContent.includes('Forest Suite'));
    expect(item, 'project listed').toBeTruthy();
    await click(item); await settle();
    expect(window.location.pathname).toBe('/docs/a');
    expect(el.querySelector('.docs-text'), 'empty project opens the editor').toBeTruthy();
    const box = el.querySelector('.docs-text');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, '# Plan\n\n- **Scope** done <b>x</b>'); box.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(el.querySelector('.docs-preview').innerHTML).toContain('<strong>Scope</strong>');
    expect(el.querySelector('.docs-preview').innerHTML).not.toContain('<b>x</b>');
    await click([...el.querySelectorAll('.docs-actions .btn-primary')].find(b => b.textContent.includes('Save'))); await settle();
    expect(el.querySelector('.docs-body').innerHTML).toContain('<h2>Plan</h2>');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)).projects.find(p => p.id === 'a').docs).toContain('# Plan');
    root.unmount();
  });

  it('Team & Roles is a nested accordion: role sections open to people, people open to details', async () => {
    const realFetch = globalThis.fetch;
    const rolesBody = { admin: { label: 'Admin', perms: { users: true, pipelines: true, financials: true, projects: { view: 'all', create: true }, meetings: 'edit', people: 'edit' } },
      manager: { label: 'Manager', perms: { users: false, pipelines: false, financials: true, projects: { view: 'all', create: true }, meetings: 'edit', people: 'edit' } },
      developer: { label: 'Developer', perms: { users: false, pipelines: false, financials: false, projects: { view: 'own', create: false }, meetings: 'view', people: 'view' } } };
    const users = [{ email: 'boss@x.com', name: 'Boss', role: 'admin', active: true }, { email: 'mira@x.com', name: 'Mira', role: 'manager', active: true }, { email: 'dev@x.com', name: 'Dev', role: 'developer', active: true }];
    globalThis.fetch = async (url, o) => String(url).includes('/api/access') ? { ok: true, status: 200, json: async () => ({ users, roles: rolesBody }) } : realFetch(url, o);
    window.history.replaceState(null, '', '/team');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const heads = [...el.querySelectorAll('.tmx-role-name')].map(x => x.textContent);
    expect(heads).toEqual(['Admin', 'Manager', 'Developer']);
    expect(el.querySelector('.tmx-r-admin .tmx-body'), 'Admin starts open').toBeTruthy();
    expect(el.querySelector('.tmx-r-developer .tmx-body'), 'Developer starts closed').toBeNull();
    expect(el.querySelector('.tmx-r-manager').textContent).not.toContain('Manages team');   // Manager ≠ Admin
    expect(el.querySelector('.tmx-r-admin').textContent).toContain('Manages team');
    await click(el.querySelector('.tmx-r-developer .tmx-role-head')); await settle();
    expect(el.querySelector('.tmx-r-developer .tmx-person-name').textContent).toContain('Dev');
    expect(el.querySelector('.tmx-detail')).toBeNull();
    await click(el.querySelector('.tmx-r-developer .tmx-person-toggle')); await settle();
    expect(el.querySelector('.tmx-detail')).toBeTruthy();
    globalThis.fetch = realFetch; root.unmount();
  });

  it('the quick actions fan out as five circles, and the chatbot works in chat mode with several changes at once', async () => {
    localStorage.removeItem('ops_chat_mode');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      if (String(url).includes('/api/chat')) {
        const sent = JSON.parse(opts.body);
        expect(sent.messages.every(m => Object.keys(m).sort().join() === 'content,role')).toBe(true);
        return { ok: true, status: 200, json: async () => ({ reply: 'Done, added both.', actions: [
          { action: 'add_task', title: 'Call the DFO', due: '2026-12-25' },
          { action: 'add_meeting', title: 'Railtel sync', datetime: '2026-12-26T16:00', attendees: ['Aman ji'] },
        ] }) };
      }
      return realFetch(url, opts);
    };
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const arms = [...el.querySelectorAll('.fab-menu .fab-arm')];
    expect(arms.map(a => a.getAttribute('aria-label'))).toEqual(['Chatbot', 'Add Project', 'Add Task', 'Add Meeting', 'Notes']);
    expect(arms[0].getAttribute('style')).toContain('--dx: 0px');       // first circle straight up …
    expect(arms[4].getAttribute('style')).toContain('--dy: 0px');       // … last straight left: a quarter circle
    expect(el.querySelector('.fab-menu').className).not.toContain('open');
    await click(el.querySelector('.fab-hub')); expect(el.querySelector('.fab-menu').className).toContain('open');
    await click(arms[0]); await settle();
    expect(document.querySelector('.chat-input textarea'), 'opens in chat mode').toBeTruthy();
    expect(document.querySelector('.chat-waves')).toBeNull();
    const box = document.querySelector('.chat-input textarea');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'add a task and a meeting');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(document.querySelector('.chat-input .btn-primary'));
    await act(async () => { await new Promise(r => setTimeout(r, 400)); });      // the assistant applies each change in turn
    const log = document.querySelector('.chat-log').textContent;
    expect(log).toContain('add a task and a meeting'); expect(log).toContain('Done, added both.');
    expect(log).toContain('Task added'); expect(log).toContain('Meeting added');
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    expect(saved.tasks.some(t => t.title === 'Call the DFO')).toBe(true);
    expect(saved.meetings.some(m => m.title === 'Railtel sync')).toBe(true);
    await click([...document.querySelectorAll('.chat-seg button')].find(b => b.textContent.includes('Voice'))); await settle();
    expect(document.querySelector('.chat-waves'), 'voice mode shows the waves').toBeTruthy();
    expect(localStorage.getItem('ops_chat_mode')).toBe('voice');
    await click([...document.querySelectorAll('.chat-seg button')].find(b => b.textContent.includes('Chat'))); await settle();
    expect(document.querySelector('.chat-input textarea')).toBeTruthy();
    globalThis.fetch = realFetch; root.unmount();
  });

  it('the sidebar collapses to an icon rail, remembers it, and has no tagline', async () => {
    localStorage.removeItem('ops_sidebar_collapsed');
    const el = document.createElement('div'); document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => { root.render(<App />); }); await settle();
    const nav = () => el.querySelector('nav.tabs');
    expect(nav().textContent).not.toContain('Cerebro');
    expect(nav().classList.contains('collapsed')).toBe(false);
    await click(el.querySelector('.side-toggle')); await settle();
    expect(nav().classList.contains('collapsed')).toBe(true);
    expect(localStorage.getItem('ops_sidebar_collapsed')).toBe('1');
    expect(el.querySelector('.side-toggle').getAttribute('aria-label')).toBe('Expand sidebar');
    const tab = [...nav().querySelectorAll('button.tab')].find(b => b.getAttribute('title') === 'Board');
    expect(tab, 'icon-only tabs keep a tooltip').toBeTruthy();
    await click(tab); await settle();                       // still navigates while collapsed
    expect(el.querySelector('.kb')).toBeTruthy();
    await click(el.querySelector('.side-toggle')); await settle();
    expect(nav().classList.contains('collapsed')).toBe(false);
    root.unmount(); localStorage.removeItem('ops_sidebar_collapsed');
  });
});
