import { useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { Select } from '../components/Select.jsx';

export function Team() {
  const toast = useToast();
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState({ email: '', name: '', role: 'developer', reportsTo: '' });

  useEffect(() => {
    api('/api/access').then(r => {
      if (!r.ok) { setErr(r.data.error || 'Could not load users.'); return; }
      setUsers(r.data.users); setRoles(r.data.roles);
    });
  }, []);

  if (err) return <div className="rp-err">{err}</div>;
  if (!users) return <div className="dl-empty">Loading…</div>;

  const roleKeys = Object.keys(roles);
  const edit = (email, patch) => setUsers(us => us.map(u => (u.email === email ? { ...u, ...patch } : u)));
  const remove = email => setUsers(us => us.filter(u => u.email !== email).map(u => (u.reportsTo === email ? { ...u, reportsTo: '' } : u)));
  const add = () => {
    const email = draft.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email address.'); return; }
    if (users.some(u => u.email === email)) { toast('That person is already on the list.'); return; }
    setUsers([...users, { email, name: draft.name.trim() || email.split('@')[0], role: draft.role, reportsTo: draft.reportsTo, active: true }]);
    setDraft({ email: '', name: '', role: draft.role, reportsTo: '' });
  };
  const save = async () => {
    setSaving(true);
    const r = await api('/api/access', { method: 'POST', body: { users } });
    setSaving(false);
    if (!r.ok) { toast(r.data.error || 'Could not save.', 'error', 7000); return; }
    setUsers(r.data.users); toast('Team saved.', 'success');
  };

  return (
    <div className="rp">
      <div className="dash-section-head">
        <div className="dash-section-title">Team & Roles</div>
        <button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
      <section className="dash-card">
        <div className="dash-card-head"><div className="dash-card-title">People who can sign in</div><div className="dash-card-meta">Google accounts · “Reports to” sets who sees whose daily report</div></div>
        <div className="tm-grid tm-head"><span>Name</span><span>Email</span><span>Role</span><span>Reports to</span><span>Active</span><span /></div>
        {users.map(u => (
          <div className="tm-grid tm-row" key={u.email}>
            <input className="field-input" value={u.name} onChange={e => edit(u.email, { name: e.target.value })} aria-label="Name" />
            <span className="tm-email" title={u.email}>{u.email}</span>
            <Select className="field-input" value={u.role} onChange={e => edit(u.email, { role: e.target.value })} aria-label="Role">
              {roleKeys.map(k => <option key={k} value={k}>{roles[k].label}</option>)}
            </Select>
            <Select className="field-input" value={u.reportsTo || ''} onChange={e => edit(u.email, { reportsTo: e.target.value })} aria-label="Reports to">
              <option value="">— nobody —</option>
              {users.filter(x => x.email !== u.email).map(x => <option key={x.email} value={x.email}>{x.name}</option>)}
            </Select>
            <input type="checkbox" checked={u.active !== false} onChange={e => edit(u.email, { active: e.target.checked })} aria-label="Active" />
            <button className="chev" title="Remove" onClick={() => remove(u.email)}>✕</button>
          </div>
        ))}
        <div className="tm-grid tm-row tm-add">
          <input className="field-input" placeholder="Name" value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} />
          <input className="field-input" placeholder="their Google email" value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })} onKeyDown={e => e.key === 'Enter' && add()} />
          <Select className="field-input" value={draft.role} onChange={e => setDraft({ ...draft, role: e.target.value })}>{roleKeys.map(k => <option key={k} value={k}>{roles[k].label}</option>)}</Select>
          <Select className="field-input" value={draft.reportsTo} onChange={e => setDraft({ ...draft, reportsTo: e.target.value })}>
            <option value="">— nobody —</option>{users.map(x => <option key={x.email} value={x.email}>{x.name}</option>)}
          </Select>
          <span /><button className="btn-secondary" onClick={add}>Add</button>
        </div>
      </section>
    </div>
  );
}
