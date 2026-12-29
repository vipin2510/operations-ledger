// Settings — admin only. Which AI provider the chatbot uses, the model name for each, and the API keys.
// Keys are write-only: the server never sends one back, only whether it is set (and whether it came from here or from the server's environment).
import { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { api } from '../lib/api.js';
import { Select } from '../components/Select.jsx';
import { ClaudeAccessList } from './Connectors.jsx';

const PROVIDERS = [
  { id: 'gemini', label: 'Google Gemini', keyHint: 'Key from Google AI Studio', note: 'Cheapest default: gemini-3.5-flash-lite' },
  { id: 'openai', label: 'OpenAI', keyHint: 'sk-…', note: 'Default: gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', keyHint: 'sk-ant-…', note: 'Default: claude-opus-4-8' },
];
const SOURCE = { panel: 'Saved here', env: 'From the server environment', '': 'Not set' };

export function Settings() {
  const toast = useToast();
  const dialog = useDialog();
  const [s, setS] = useState(null);
  const [err, setErr] = useState('');
  const [provider, setProvider] = useState('');
  const [models, setModels] = useState({});
  const [keys, setKeys] = useState({});        // typed-in replacements only
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState(null);      // null | 'running' | { ok, reply|error, ms }

  const load = raw => {
    const data = { provider: '', activeProvider: 'gemini', defaults: {}, models: {}, keys: {}, ...(raw && typeof raw === 'object' ? raw : {}) };
    setS(data); setProvider(data.provider || ''); setModels({ ...data.models }); setKeys({});
  };
  useEffect(() => {
    api('/api/settings').then(r => { if (r.ok) load(r.data); else setErr(r.data.error || 'Could not load settings.'); });
  }, []);

  if (err) return <div className="rp-err">{err}</div>;
  if (!s) return <div className="dl-empty">Loading…</div>;

  const active = provider || s.activeProvider;
  const dirty = provider !== (s.provider || '') || PROVIDERS.some(p => (models[p.id] || '') !== ((s.models || {})[p.id] || '') || (keys[p.id] || '').trim());

  const save = async (extra = {}) => {
    setSaving(true);
    const body = { provider, models, keys: { ...Object.fromEntries(Object.entries(keys).filter(([, v]) => (v || '').trim())), ...extra } };
    const r = await api('/api/settings', { method: 'POST', body });
    setSaving(false);
    if (!r.ok) { toast(r.data.error || 'Could not save.', 'error', 7000); return false; }
    load(r.data); setTest(null); toast('Settings saved.', 'success');
    return true;
  };
  const clearKey = async p => {
    if (!await dialog.confirm({ title: 'Remove the ' + p.label + ' key?', message: 'The chatbot stops working with this provider until a key is added again (a key in the server environment, if any, is used instead).', confirmLabel: 'Remove', danger: true })) return;
    await save({ [p.id]: null });
  };
  const runTest = async () => {
    if (dirty && !await save()) return;
    setTest('running');
    const r = await api('/api/settings?test=1', { method: 'POST', body: {} });
    setTest(r.ok ? r.data : { ok: false, error: r.data.error || 'Test failed.' });
  };

  return (
    <div className="rp">
      <div className="dash-section-head">
        <div className="dash-section-title">AI settings</div>
        <div className="dash-card-meta">admin only</div>
      </div>
      <p className="set-note">Used by the chatbot and by “Process with AI”. Keys are stored on the server and never shown again — type a new one to replace it.</p>

      <div className="set-card">
        <label className="field-label" htmlFor="set_provider">Provider in use</label>
        <Select className="field-select" id="set_provider" value={provider} onChange={e => setProvider(e.target.value)}>
          <option value="">Server default ({(PROVIDERS.find(p => p.id === s.activeProvider) || PROVIDERS[0]).label})</option>
          {PROVIDERS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </Select>
      </div>

      {PROVIDERS.map(p => (
        <div className={'set-card' + (active === p.id ? ' on' : '')} key={p.id}>
          <div className="set-head">
            <div className="set-title">{p.label}{active === p.id && <span className="set-pill">in use</span>}</div>
            <div className={'set-src ' + (s.keys[p.id] ? 'ok' : '')}>{SOURCE[s.keys[p.id]]}</div>
          </div>
          <div className="set-grid">
            <div>
              <label className="field-label" htmlFor={'set_m_' + p.id}>Model name</label>
              <input className="field-input" id={'set_m_' + p.id} value={models[p.id] || ''} placeholder={s.defaults[p.id] || ''} maxLength={100} autoComplete="off" spellCheck={false}
                onChange={e => setModels(m => ({ ...m, [p.id]: e.target.value }))} />
              <div className="set-hint">{p.note}. Leave empty for the default.</div>
            </div>
            <div>
              <label className="field-label" htmlFor={'set_k_' + p.id}>API key</label>
              <input className="field-input mono" id={'set_k_' + p.id} type="password" value={keys[p.id] || ''} maxLength={400} autoComplete="new-password" spellCheck={false}
                placeholder={s.keys[p.id] ? '•••••••• (set — type to replace)' : p.keyHint}
                onChange={e => setKeys(k => ({ ...k, [p.id]: e.target.value }))} />
              {s.keys[p.id] === 'panel' && <button className="btn-ghost set-remove" onClick={() => clearKey(p)}>Remove saved key</button>}
            </div>
          </div>
        </div>
      ))}

      <ClaudeAccessList />

      <div className="set-actions">
        <button className="btn-primary" disabled={!dirty || saving} onClick={() => save()}>{saving ? 'Saving…' : 'Save settings'}</button>
        <button className="btn-secondary" disabled={saving || test === 'running'} onClick={runTest}>{test === 'running' ? 'Testing…' : 'Save & test (say “hi”)'}</button>
      </div>
      {test && test !== 'running' && (
        <div className={'set-test ' + (test.ok ? 'ok' : 'bad')} role="status">
          {test.ok ? <>✓ Working ({test.ms} ms): “{test.reply}”</> : <>✗ {test.error}</>}
        </div>
      )}
    </div>
  );
}
