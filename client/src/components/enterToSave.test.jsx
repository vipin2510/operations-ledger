import { describe, it, expect, vi } from 'vitest';
import { enterToSave } from './Modal.jsx';

const ev = (attrs = {}, tag = 'INPUT', extra = {}) => {
  const el = { tagName: tag, list: null, getAttribute: k => attrs[k] || null, closest: sel => (attrs.closest && sel.includes(attrs.closest) ? {} : null) };
  const e = { key: 'Enter', defaultPrevented: false, nativeEvent: {}, target: el, preventDefault: vi.fn(), ...extra };
  return e;
};

describe('Enter-to-save in forms', () => {
  it('saves from a plain text input', () => {
    const save = vi.fn(); const e = ev();
    enterToSave(save)(e);
    expect(save).toHaveBeenCalledTimes(1); expect(e.preventDefault).toHaveBeenCalled();
  });
  it('never saves from a dropdown, a suggestion-list input, a picker, a button or a textarea', () => {
    const save = vi.fn();
    enterToSave(save)(ev({ role: 'combobox' }, 'BUTTON'));             // our Select
    const withList = ev(); withList.target.list = {};                    // <input list="…"> (datalist suggestions)
    enterToSave(save)(withList);
    enterToSave(save)(ev({ closest: '[role="combobox"]' }));            // an input inside a combobox
    enterToSave(save)(ev({}, 'TEXTAREA'));
    enterToSave(save)(ev({}, 'BUTTON'));
    enterToSave(save)(ev({}, 'INPUT', { defaultPrevented: true }));    // someone already handled the key
    enterToSave(save)(ev({}, 'INPUT', { nativeEvent: { isComposing: true } }));
    expect(save).not.toHaveBeenCalled();
  });
});
