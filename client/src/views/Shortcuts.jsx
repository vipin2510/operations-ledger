// My shortcuts — personal keyboard shortcuts: press a key combination to add a task, a project, or open any page.
import { useEffect, useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { Select } from '../components/Select.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { eventToCombo, comboProblem, shortcutActions } from '../lib/shortcuts.js';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const pretty = combo => combo.split('+').map(p => (isMac ? { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' }[p] : null) || p).join(isMac ? ' ' : ' + ');

// A button that records the next key combination you press.
function KeyBox({ combo, onChange, onProblem }) {
  const [rec, setRec] = useState(false);
  useEffect(() => {
    if (!rec) return undefined;
    window.__capturingShortcut = true;
    const onKey = e => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') { setRec(false); return; }
      const c = eventToCombo(e);
      if (!c) return;
      const bad = comboProblem(c);
      onProblem(bad);
      if (!bad) { onChange(c); setRec(false); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.__capturingShortcut = false; };
  }, [rec, onChange, onProblem]);
  return (
    <button type="button" className={'sc-key' + (rec ? ' rec' : '')} onClick={() => { onProblem(''); setRec(r => !r); }} onBlur={() => setRec(false)}
      aria-label={rec ? 'Press the keys now, Escape to cancel' : 'Shortcut keys: ' + (combo || 'not set') + '. Click to change.'}>
      {rec ? 'Press keys… (Esc cancels)' : combo ? <kbd>{pretty(combo)}</kbd> : <span className="sc-none">Click, then press keys</span>}
    </button>
  );
}

export function Shortcuts() {
  const { doc, me } = useLedger();
  const toast = useToast();
  const { prefs, setPref } = usePrefs();
  const list = Array.isArray(prefs.shortcuts) ? prefs.shortcuts : [];
  const [problem, setProblem] = useState('');
  const actions = useMemo(() => shortcutActions(doc, me), [doc, me]);
  const groups = useMemo(() => [...new Set(actions.map(a => a.group))], [actions]);

  const commit = next => setPref({ shortcuts: next });
  const add = () => commit([...list, { id: 's' + Date.now().toString(36), combo: '', action: actions[1] ? actions[1].id : actions[0].id }]);
  const patch = (id, p) => commit(list.map(s => (s.id === id ? { ...s, ...p } : s)));
  const setCombo = (id, combo) => {
    if (list.some(s => s.id !== id && s.combo === combo)) { setProblem(pretty(combo) + ' is already used by another shortcut.'); return; }
    setProblem(''); patch(id, { combo }); toast('Shortcut saved.', 'success', 2000);
  };
  const del = id => commit(list.filter(s => s.id !== id));

  return (
    <div className="rp">
      <div className="dash-section-head">
        <div className="dash-section-title">My shortcuts</div>
        <div className="dash-card-meta">only for you</div>
      </div>
      <p className="set-note">Press a key combination to jump straight to a page or start something new — e.g. <kbd>Alt + T</kbd> for a new task. Shortcuts are saved to your account, so they follow you to any device. Use Ctrl, Alt or ⌘ in the combination; browser-reserved keys such as Ctrl+T can’t be used.</p>

      {list.length === 0 && <div className="dl-empty">No shortcuts yet. Add your first one.</div>}
      <div className="sc-list">
        {list.map(s => (
          <div className="sc-row" key={s.id}>
            <KeyBox combo={s.combo} onChange={c => setCombo(s.id, c)} onProblem={setProblem} />
            <span className="sc-arrow" aria-hidden="true">→</span>
            <Select className="field-select sc-action" aria-label="What the shortcut does" value={actions.some(a => a.id === s.action) ? s.action : ''} onChange={e => patch(s.id, { action: e.target.value })}>
              {!actions.some(a => a.id === s.action) && <option value="">(no longer available)</option>}
              {groups.map(g => <optgroup key={g} label={g}>{actions.filter(a => a.group === g).map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</optgroup>)}
            </Select>
            <button className="btn-ghost sc-del" onClick={() => del(s.id)} aria-label="Delete this shortcut" title="Delete"><Icon name="trash" /></button>
          </div>
        ))}
      </div>
      {problem && <div className="set-test bad" role="alert">{problem}</div>}
      <div className="set-actions"><button className="btn-primary" onClick={add}><Icon name="plus" /> Add shortcut</button></div>
    </div>
  );
}
