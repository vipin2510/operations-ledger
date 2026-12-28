// Roles & access and Chains — the customisation panel for Admin and CEO.
//  · Roles: create roles, set their level and what they can do, and whether they can see the people below them or other chains.
//  · Chains: parallel groups of people (a CA office, a tender office …) that cannot see each other unless a role allows it.
import { useMemo, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { api } from '../lib/api.js';
import { Select } from '../components/Select.jsx';
import { Icon } from '../components/Icon.jsx';

const BUILTIN = { admin: 5, ceo: 5, manager: 3, developer: 2, intern: 1 };
const ORDER = ['admin', 'ceo', 'manager', 'developer', 'intern'];
export const MAIN = 'main';
export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '').slice(0, 24);
const levelOf = (k, r) => (k in BUILTIN ? BUILTIN[k] : (r && r.rank) || 2);
const sortKeys = (roles) => Object.keys(roles).sort((a, b) => levelOf(b, roles[b]) - levelOf(a, roles[a]) || (ORDER.indexOf(a) < 0 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) < 0 ? 99 : ORDER.indexOf(b)) || a.localeCompare(b));
export const LEVEL_HELP = { 1: 'Intern level', 2: 'Developer level', 3: 'Manager level', 4: 'Senior — just under the CEO' };

const SCOPE = [{ v: 'all', t: 'Everyone’s' }, { v: 'own', t: 'Only their own' }, { v: 'none', t: 'None' }];
const LEVELS = [{ v: 'edit', t: 'View and edit' }, { v: 'view', t: 'View only' }, { v: 'none', t: 'None' }];

function Row({ label, hint, children }) {
  return <div className="ac-row"><div className="ac-lbl">{label}{hint && <small>{hint}</small>}</div><div className="ac-ctl">{children}</div></div>;
}
function Check({ checked, onChange, disabled, children }) {
  return <label className={'ac-check' + (disabled ? ' off' : '')}><input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)} /> {children}</label>;
}
const Sel = ({ value, onChange, options, disabled, label }) => (
  <Select className="field-input ac-sel" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} aria-label={label}>
    {options.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
  </Select>
);

export function RolesEditor({ roles, chains, users, onSaved }) {
  const toast = useToast();
  const dialog = useDialog();
  const [draft, setDraft] = useState(() => structuredClone(roles));
  const [sel, setSel] = useState(sortKeys(roles).find(k => k !== 'admin') || 'admin');
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(roles);
  const keys = useMemo(() => sortKeys(draft), [draft]);
  const count = k => users.filter(u => u.role === k).length;
  const r = draft[sel];
  const isAdmin = sel === 'admin';
  const top = (levelOf(sel, r) >= 5);
  const builtin = sel in BUILTIN;
  const chainList = [{ key: MAIN, label: 'Main chain' }, ...Object.entries(chains || {}).map(([k, c]) => ({ key: k, label: c.label }))];

  const patch = fn => setDraft(d => { const n = structuredClone(d); fn(n[sel]); return n; });
  const perm = (k, v) => patch(x => { x.perms[k] = v; });
  const coll = (k, f, v) => patch(x => { x.perms[k] = { ...x.perms[k], [f]: v }; });

  const addRole = () => {
    const label = newName.trim();
    if (!label) { toast('Give the role a name.'); return; }
    let key = slug(label) || 'role', n = 2;
    while (draft[key]) key = (slug(label) || 'role').slice(0, 21) + '_' + n++;
    const dev = draft.developer || { perms: {} };
    setDraft(d => ({ ...d, [key]: { label, rank: 2, chain: '', seeBelow: true, seeChains: [], perms: structuredClone(dev.perms) } }));
    setSel(key); setNewName(''); setAdding(false);
    toast('“' + label + '” created — set what it can do, then press Save.');
  };
  const removeRole = async () => {
    if (count(sel)) { toast('Move the ' + count(sel) + ' ' + (count(sel) === 1 ? 'person' : 'people') + ' with this role to another role first.', 'error', 6000); return; }
    if (!await dialog.confirm({ title: 'Delete the role “' + r.label + '”?', message: 'Nobody has it. (Press Save to apply.)', confirmLabel: 'Delete', danger: true })) return;
    const next = structuredClone(draft); delete next[sel]; setDraft(next); setSel(sortKeys(next).find(k => k !== 'admin') || 'admin');
  };
  const save = async () => {
    setSaving(true);
    const res = await api('/api/access', { method: 'POST', body: { roles: draft } });
    setSaving(false);
    if (!res.ok) { toast(res.data.error || 'Could not save.', 'error', 7000); return; }
    setDraft(structuredClone(res.data.roles)); onSaved({ roles: res.data.roles, users: res.data.users, chains: res.data.chains }); toast('Roles saved.', 'success');
  };

  const p = (r && r.perms) || { projects: {}, tasks: {} };
  return (
    <div className="ac">
      <aside className="ac-list">
        {keys.map(k => (
          <button key={k} className={'ac-role' + (k === sel ? ' on' : '')} onClick={() => setSel(k)}>
            <span className="ac-role-name">{draft[k].label}</span>
            <span className="ac-role-meta">Level {levelOf(k, draft[k])} · {count(k)} {count(k) === 1 ? 'person' : 'people'}</span>
          </button>
        ))}
        {adding
          ? <div className="ac-new"><input className="field-input" autoFocus placeholder="Role name, e.g. CA Head" value={newName} maxLength={40} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addRole(); if (e.key === 'Escape') setAdding(false); }} /><button className="btn-primary" onClick={addRole}>Add</button></div>
          : <button className="btn-secondary ac-add" onClick={() => setAdding(true)}><Icon name="plus" /> New role</button>}
      </aside>

      {r && (
        <section className="ac-edit">
          <div className="ac-head">
            <input className="field-input ac-title" value={r.label} maxLength={40} disabled={isAdmin} aria-label="Role name" onChange={e => patch(x => { x.label = e.target.value; })} />
            <div className="ac-actions">
              {dirty && <button className="btn-ghost" onClick={() => { setDraft(structuredClone(roles)); }}>Discard</button>}
              <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save roles'}</button>
            </div>
          </div>
          {isAdmin && <div className="ac-note">Admin is built in: full rights, always. Only an admin can change the admin side.</div>}
          {sel === 'ceo' && <div className="ac-note">The CEO can do everything an admin can, except touch admins and the admin role. “Manage team & roles” stays on.</div>}

          <h4 className="ac-sec">Where this role sits</h4>
          <Row label="Level" hint={builtin ? 'fixed for the built-in roles' : 'higher levels can give work to lower levels; work for someone above is a request'}>
            {builtin ? <b>Level {levelOf(sel, r)}</b>
              : <Sel value={String(r.rank || 2)} onChange={v => patch(x => { x.rank = Number(v); })} label="Level" options={[1, 2, 3, 4].map(n => ({ v: String(n), t: n + ' — ' + LEVEL_HELP[n] }))} />}
          </Row>
          {!top && <Row label="Sits in chain" hint="where this role shows on the Structure chart; people given the role join this chain">
            <Sel value={r.chain || MAIN} onChange={v => patch(x => { x.chain = v === MAIN ? '' : v; })} label="Chain" options={chainList.map(c => ({ v: c.key, t: c.label }))} />
          </Row>}
          <Row label="People below them" hint="the people at their own level and below, in their chain">
            <Check checked={r.seeBelow !== false} disabled={top} onChange={v => patch(x => { x.seeBelow = v; })}>Can see and give work to them</Check>
          </Row>
          <Row label="Other chains" hint="by default a chain cannot see people in another chain">
            {top ? <span className="ac-muted">Admin and CEO see every chain.</span>
              : <div className="ac-chains">{chainList.map(c => (
                <Check key={c.key} checked={(r.seeChains || []).includes(c.key)} onChange={v => patch(x => { const s = new Set(x.seeChains || []); if (v) s.add(c.key); else s.delete(c.key); x.seeChains = [...s]; })}>{c.label}</Check>
              ))}</div>}
          </Row>

          <h4 className="ac-sec">What they can do</h4>
          <Row label="Projects"><div className="ac-multi">
            <label>See <Sel value={p.projects.view || 'none'} disabled={isAdmin} onChange={v => coll('projects', 'view', v)} options={SCOPE} label="See projects" /></label>
            <label>Edit <Sel value={p.projects.edit || 'none'} disabled={isAdmin} onChange={v => coll('projects', 'edit', v)} options={SCOPE} label="Edit projects" /></label>
            <Check checked={p.projects.create} disabled={isAdmin} onChange={v => coll('projects', 'create', v)}>Create</Check>
            <Check checked={p.projects.delete && top} disabled={isAdmin || !top} onChange={v => coll('projects', 'delete', v)}>Delete <small>(Admin/CEO only)</small></Check>
          </div></Row>
          <Row label="Tasks"><div className="ac-multi">
            <label>See <Sel value={p.tasks.view || 'none'} disabled={isAdmin} onChange={v => coll('tasks', 'view', v)} options={SCOPE} label="See tasks" /></label>
            <label>Edit <Sel value={p.tasks.edit || 'none'} disabled={isAdmin} onChange={v => coll('tasks', 'edit', v)} options={SCOPE} label="Edit tasks" /></label>
            <Check checked={p.tasks.delete} disabled={isAdmin} onChange={v => coll('tasks', 'delete', v)}>Delete</Check>
          </div></Row>
          <Row label="Money" hint="values, targets, financials"><Check checked={p.financials} disabled={isAdmin} onChange={v => perm('financials', v)}>Can see money</Check></Row>
          <Row label="Targets"><Sel value={p.targets || 'none'} disabled={isAdmin || !p.financials} onChange={v => perm('targets', v)} options={LEVELS} label="Targets" /></Row>
          <Row label="Meetings"><Sel value={p.meetings || 'none'} disabled={isAdmin} onChange={v => perm('meetings', v)} options={LEVELS} label="Meetings" /></Row>
          <Row label="People list & follow-ups" hint="“edit” also lets them run every follow-up chain"><Sel value={p.people || 'none'} disabled={isAdmin} onChange={v => perm('people', v)} options={LEVELS} label="People" /></Row>
          <Row label="Other"><div className="ac-multi">
            <Check checked={p.pipelines} disabled={isAdmin} onChange={v => perm('pipelines', v)}>Edit pipelines</Check>
            <Check checked={p.comment} disabled={isAdmin} onChange={v => perm('comment', v)}>Comment</Check>
            <Check checked={p.logTime} disabled={isAdmin} onChange={v => perm('logTime', v)}>Log time</Check>
            <Check checked={top} disabled onChange={() => {}}>Manage team &amp; roles <small>(Admin/CEO only)</small></Check>
          </div></Row>

          {!builtin && <div className="ac-danger"><button className="btn-ghost tm-remove" onClick={removeRole}><Icon name="trash" /> Delete this role</button></div>}
        </section>
      )}
    </div>
  );
}

export function ChainsEditor({ chains, users, roles, onSaved }) {
  const toast = useToast();
  const dialog = useDialog();
  const [draft, setDraft] = useState(() => structuredClone(chains || {}));
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(chains || {});
  const members = k => users.filter(u => (u.chain || MAIN) === k);
  const who = k => Object.entries(roles).filter(([rk, r]) => (r.seeChains || []).includes(k) && rk !== 'admin' && rk !== 'ceo').map(([, r]) => r.label);
  const add = () => {
    const label = name.trim();
    if (!label) return;
    let key = slug(label) || 'chain', n = 2;
    while (draft[key] || key === MAIN) key = (slug(label) || 'chain').slice(0, 21) + '_' + n++;
    setDraft(d => ({ ...d, [key]: { label } })); setName('');
  };
  const remove = async k => {
    if (members(k).length) { toast('Move the people in “' + draft[k].label + '” to another chain first.', 'error', 6000); return; }
    if (!await dialog.confirm({ title: 'Delete the chain “' + draft[k].label + '”?', message: 'It has nobody in it. (Press Save to apply.)', confirmLabel: 'Delete', danger: true })) return;
    setDraft(d => { const n = { ...d }; delete n[k]; return n; });
  };
  const save = async () => {
    setSaving(true);
    const res = await api('/api/access', { method: 'POST', body: { chains: draft } });
    setSaving(false);
    if (!res.ok) { toast(res.data.error || 'Could not save.', 'error', 7000); return; }
    setDraft(structuredClone(res.data.chains || {})); onSaved({ roles: res.data.roles, users: res.data.users, chains: res.data.chains || {} }); toast('Chains saved.', 'success');
  };
  const card = (k, label, fixed) => (
    <div key={k} className="ch-card">
      <div className="ch-top">
        {fixed ? <b className="ch-name">{label}</b> : <input className="field-input ch-name" value={label} maxLength={40} aria-label="Chain name" onChange={e => setDraft(d => ({ ...d, [k]: { label: e.target.value } }))} />}
        <span className="tm-count">{members(k).length}</span>
        {!fixed && <button className="chev" title="Delete chain" aria-label={'Delete ' + label} onClick={() => remove(k)}><Icon name="trash" /></button>}
      </div>
      <div className="ch-people">{members(k).length ? members(k).map(u => <span key={u.email} className="ch-chip">{u.name}<small>{(roles[u.role] || {}).label || u.role}</small></span>) : <span className="ac-muted">Nobody yet — put people here from the People tab.</span>}</div>
      {who(k).length > 0 && <div className="ch-see">Also visible to: {who(k).join(', ')}</div>}
    </div>
  );
  return (
    <div className="ch">
      <div className="ac-note">A chain is a group of people who work together — the main team under the CEO, a CA office, a tender office. People in one chain cannot see people in another unless their role allows it (Roles tab → “Other chains”). Admin and CEO see all.</div>
      <div className="ch-grid">
        {card(MAIN, 'Main chain', true)}
        {Object.entries(draft).map(([k, c]) => card(k, c.label, false))}
      </div>
      <div className="ac-new ch-add"><input className="field-input" placeholder="New chain, e.g. CA office" value={name} maxLength={40} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /><button className="btn-secondary" onClick={add}><Icon name="plus" /> Add chain</button>
        <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save chains'}</button></div>
    </div>
  );
}
