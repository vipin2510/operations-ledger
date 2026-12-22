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
  const [cal, setCal] = useState(null);          // { configured, sharedCalendar, serviceAccountEmail }
  const [connected, setConnected] = useState({}); // email → { google: true }
  const [calTest, setCalTest] = useState({});  // email → 'checking' | { ok, text }
  const [draft, setDraft] = useState({ email: '', name: '', role: 'developer', reportsTo: '' });

  useEffect(() => {
    api('/api/calendar').then(r => { if (r.ok) setCal(r.data); });
    api('/api/connectors?all=1').then(r => { if (r.ok) setConnected(r.data.people || {}); });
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
  const testCal = async u => {
    const id = (u.calendarId || '').trim();
    if (!id) return;
    setCalTest(t => ({ ...t, [u.email]: 'checking' }));
    const r = await api('/api/calendar?test=' + encodeURIComponent(id));
    setCalTest(t => ({ ...t, [u.email]: r.ok && r.data.ok ? { ok: true, text: 'Works — ' + r.data.calendar } : { ok: false, text: (r.data && r.data.error) || 'Could not check.' } }));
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

      <section className="dash-card" style={{ marginTop: 12 }}>
        <div className="dash-card-head"><div className="dash-card-title">Calendars</div><div className="dash-card-meta">People connect their own Google Calendar under Connectors</div></div>
        <div className="cal-note">
          <b>✓</b> = the person connected their own Google Calendar (nothing more needed). For anyone who hasn’t, you can instead fill a Calendar ID below (advanced).<br />
          {!cal ? 'Checking calendar setup…'
            : !cal.configured ? <>Google Calendar isn’t set up on the server yet. Add <code>GOOGLE_SERVICE_ACCOUNT</code> (a service-account JSON) to the server’s environment, then share each calendar with that account.</>
            : <>Share each calendar with <code>{cal.serviceAccountEmail || 'the service account'}</code> and give it “Make changes to events”, then paste the calendar’s ID below (for a personal Google calendar this is usually the person’s Gmail address).{cal.sharedCalendar ? ' A shared team calendar is also set, so every event is copied there too.' : ''}</>}
        </div>
        {users.map(u => {
          const t = calTest[u.email];
          const linked = !!(connected[u.email] && connected[u.email].google);
          return (
            <div className="cal-row" key={u.email}>
              <span className="cal-name" title={u.email}>{u.name}{linked && <span className="cal-linked" title="Connected their Google Calendar"> ✓</span>}</span>
              <input className="field-input" placeholder="Calendar ID (e.g. name@gmail.com)" value={u.calendarId || ''} onChange={e => { edit(u.email, { calendarId: e.target.value }); setCalTest(x => ({ ...x, [u.email]: undefined })); }} aria-label={'Calendar ID for ' + u.name} />
              <button className="btn-secondary" disabled={!u.calendarId || !cal || !cal.configured || t === 'checking'} onClick={() => testCal(u)}>{t === 'checking' ? 'Checking…' : 'Test'}</button>
              <span className={'cal-status ' + (t && t.ok ? 'ok' : t && t.text ? 'bad' : '')}>{t && t !== 'checking' ? t.text : ''}</span>
            </div>
          );
        })}
        <div className="cal-note">Remember to press <b>Save changes</b> after editing IDs. Events for a task or meeting are added to the calendar of each assignee or attendee who has one.</div>
      </section>
    </div>
  );
}
