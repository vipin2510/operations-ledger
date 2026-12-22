// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { DialogProvider, useDialog } from './DialogContext.jsx';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ onReady }) { onReady(useDialog()); return null; }
async function mount() {
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  let dialog;
  await act(async () => { root.render(<DialogProvider><Probe onReady={d => { dialog = d; }} /></DialogProvider>); });
  return { dialog, unmount: () => root.unmount() };
}
const btn = label => [...document.querySelectorAll('.dlg .modal-foot button')].find(b => b.textContent.trim() === label);
const click = el => act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

describe('themed dialogs', () => {
  it('confirm resolves true on the confirm button and false on cancel; no browser dialog is used', async () => {
    const m = await mount();
    let p; await act(async () => { p = m.dialog.confirm({ title: 'Delete this?', message: 'Gone forever', confirmLabel: 'Delete', danger: true }); });
    expect(document.querySelector('.dlg-title').textContent).toBe('Delete this?');
    expect(btn('Delete').className).toContain('btn-danger');
    await click(btn('Delete')); expect(await p).toBe(true);
    expect(document.querySelector('.dlg')).toBeNull();
    await act(async () => { p = m.dialog.confirm({}); });
    await click(btn('Cancel')); expect(await p).toBe(false);
    m.unmount();
  });
  it('prompt returns the typed text, null on cancel, and refuses an empty answer when required', async () => {
    const m = await mount();
    let p; await act(async () => { p = m.dialog.prompt({ title: 'Why late?', required: true, confirmLabel: 'Save' }); });
    await click(btn('Save'));                                          // empty → blocked
    expect(document.querySelector('.dlg-err')).toBeTruthy();
    const input = document.querySelector('.dlg input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Waiting on client');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(btn('Save')); expect(await p).toBe('Waiting on client');
    await act(async () => { p = m.dialog.prompt({ title: 'x' }); });
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(await p).toBeNull();
    m.unmount();
  });
});
