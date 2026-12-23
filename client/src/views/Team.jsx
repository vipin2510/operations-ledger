// Team & Roles — a nested accordion: each role is a section (Admin, CEO, Manager, Developer, Intern, …) that opens to
// show the people in it; each person opens to show their details (reports to, calendar, remove).
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { api } from '../lib/api.js';
import { RANK } from '../lib/perms.js';
import { Select } from '../components/Select.jsx';
import { Icon } from '../components/Icon.jsx';

const rankOf = k => (k in RANK ? RANK[k] : 2);
const ORDER = ['admin', 'ceo', 'manager', 'developer', 'intern'];

// What a role can do, in plain words — so Admin and Manager (and the rest) are visibly different.
export function roleSummary(role) {
  const p = (role && role.perms) || {};
  const out = [];
  if (p.users) out.push('Manages team & roles');
  if (p.pipelines) out.push('Edits pipelines');
  out.push(p.financials ? 'Sees money' : 'No money access');
  const pv = p.projects || {};
  out.push(pv.view === 'all' ? 'All projects' : pv.view === 'own' ? 'Only own projects' : 'No projects');
  if (pv.create) out.push('Creates projects');
  if (p.meetings && p.meetings !== 'none') out.push('Meetings: ' + p.meetings);
  if (p.people && p.people !== 'none') out.push('People: ' + p.people);
  return out;
}
export const sortRoleKeys = keys => [...keys].sort((a, b) => {
  const ia = ORDER.indexOf(a), ib = ORDER.indexOf(b);
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return a.localeCompare(b);
});

export function Team() {
  const toast = useToast();
  const dialog = useDialog();
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [cal, setCal] = useState(null);           // { configured, sharedCalendar, serviceAccountEmail }
  const [connected, setConnected] = useState({}); // email → { google: true }
  const [calTest, setCalTest] = useState({});     // email → 'checking' | { ok, text }
  const [openRole, setOpenRole] = useState(() => new Set(['admin', 'manager']));
  const [openUser, setOpenUser] = useState(null);
  const [drafts, setDrafts] = useState({});       // role → { name, email }

  useEffect(() => {
    api('/api/calendar').then(r => { if (r.ok) setCal(r.data); });
    api('/api/connectors?all=1').then(r => { if (r.ok) setConnected(r.data.people || {}); });
    api('/api/access').then(r => {
      if (!r.ok) { setErr(r.data.error || 'Could not load users.'); return; }
      setUsers(r.data.users); setRoles(r.data.roles);
    });
  }, []);

  const roleKeys = useMemo(() => sortRoleKeys(Object.keys(roles)), [roles]);
  if (err) return <div className="rp-err">{err}</div>;
  if (!users) return <div className="dl-empty">Loading…</div>;

  const edit = (email, patch) => setUsers(us => us.map(u => (u.email === email ? { ...u, ...patch } : u)));
  const remove = async u => {
    if (!await dialog.confirm({ title: 'Remove ' + u.name + '?', message: 'They will no longer be able to sign in. (Press “Save changes” to apply.)', confirmLabel: 'Remove', danger: true })) return;
    setUsers(us => us.filter(x => x.email !== u.email).map(x => (x.reportsTo === u.email ? { ...x, reportsTo: '' } : x)));
  };
  const draftOf = r => drafts[r] || { name: '', email: '' };
  const setDraft = (r, patch) => setDrafts(d => ({ ...d, [r]: { ...draftOf(r), ...patch } }));
  const add = role => {
    const d = draftOf(role);
    const email = d.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email address.'); return; }
    if (users.some(u => u.email === email)) { toast('That person is already on the list.'); return; }
    setUsers([...users, { email, name: d.name.trim() || email.split('@')[0], role, reportsTo: '', active: true }]);
    setDrafts(x => ({ ...x, [role]: { name: '', email: '' } }));
    setOpenRole(s => new Set([...s, role]));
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
  const toggleRole = k => setOpenRole(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="rp">
      <div className="dash-section-head">
        <div className="dash-section-title">Team &amp; Roles</div>
        <button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
      </div>
      <div className="tmx-note">
        Roles are ranked top to bottom — someone can allot work to people at their own level or below; for anyone above they raise a request.
        {' '}<b>Admin</b> runs the system; <b>Manager</b> runs projects and people but not the team, pipelines or settings.
        {cal && !cal.configured && <> Calendar: Google Calendar isn’t set up on the server yet — people can still connect their own under <b>Connectors</b>.</>}
        {cal && cal.configured && <> Shared calendars: share each one with <code>{cal.serviceAccountEmail || 'the service account'}</code> (“Make changes to events”).</>}
      </div>

      <div className="tmx">
        {roleKeys.map(rk => {
          const role = roles[rk];
          const people = users.filter(u => u.role === rk);
          const open = openRole.has(rk);
          const d = draftOf(rk);
          return (
            <section key={rk} className={'tmx-role' + (open ? ' open' : '') + ' tmx-r-' + rk}>
              <button className="tmx-role-head" aria-expanded={open} onClick={() => toggleRole(rk)}>
                <span className="tmx-caret">{open ? '▾' : '▸'}</span>
                <span className="tmx-role-name">{role.label}</span>
                <span className="tmx-count">{people.length}</span>
                <span className="tmx-rank">Level {rankOf(rk)}</span>
                <span className="tmx-chips">{roleSummary(role).map(t => <span key={t} className="tmx-chip">{t}</span>)}</span>
              </button>
              {open && (
                <div className="tmx-body">
                  {people.length === 0 && <div className="tmx-empty">Nobody has this role yet.</div>}
                  {people.map(u => {
                    const uo = openUser === u.email;
                    const t = calTest[u.email];
                    const linked = !!(connected[u.email] && connected[u.email].google);
                    return (
                      <div key={u.email} className={'tmx-person' + (uo ? ' open' : '') + (u.active === false ? ' off' : '')}>
                        <div className="tmx-person-head">
                          <button className="tmx-person-toggle" aria-expanded={uo} onClick={() => setOpenUser(uo ? null : u.email)}>
                            <span className="tmx-caret">{uo ? '▾' : '▸'}</span>
                            <span className="tmx-person-name">{u.name}{linked && <span className="cal-linked" title="Connected their Google Calendar"> ✓</span>}</span>
                            <span className="tmx-email" title={u.email}>{u.email}</span>
                          </button>
                          <Select className="field-input tmx-role-sel" value={u.role} onChange={e => edit(u.email, { role: e.target.value })} aria-label={'Role of ' + u.name}>
                            {roleKeys.map(k => <option key={k} value={k}>{roles[k].label}</option>)}
                          </Select>
                          <label className="tmx-active" title="Can sign in"><input type="checkbox" checked={u.active !== false} onChange={e => edit(u.email, { active: e.target.checked })} aria-label={'Active: ' + u.name} /> Active</label>
                        </div>
                        {uo && (
                          <div className="tmx-detail">
                            <label className="tmx-field"><span>Name</span>
                              <input className="field-input" value={u.name} onChange={e => edit(u.email, { name: e.target.value })} aria-label="Name" /></label>
                            <label className="tmx-field"><span>Reports to <em>(sees their daily report)</em></span>
                              <Select className="field-input" value={u.reportsTo || ''} onChange={e => edit(u.email, { reportsTo: e.target.value })} aria-label="Reports to">
                                <option value="">— nobody —</option>
                                {users.filter(x => x.email !== u.email).map(x => <option key={x.email} value={x.email}>{x.name} ({(roles[x.role] || {}).label || x.role})</option>)}
                              </Select></label>
                            <label className="tmx-field tmx-wide"><span>Calendar ID <em>{linked ? '(not needed — they connected Google Calendar)' : '(advanced — a calendar shared with the service account)'}</em></span>
                              <div className="tmx-cal">
                                <input className="field-input" placeholder="e.g. name@gmail.com" value={u.calendarId || ''}
                                  onChange={e => { edit(u.email, { calendarId: e.target.value }); setCalTest(x => ({ ...x, [u.email]: undefined })); }} aria-label={'Calendar ID for ' + u.name} />
                                <button className="btn-secondary" disabled={!u.calendarId || !cal || !cal.configured || t === 'checking'} onClick={() => testCal(u)}>{t === 'checking' ? 'Checking…' : 'Test'}</button>
                                <span className={'cal-status ' + (t && t.ok ? 'ok' : t && t.text ? 'bad' : '')}>{t && t !== 'checking' ? t.text : ''}</span>
                              </div></label>
                            <div className="tmx-actions"><button className="btn-ghost tmx-remove" onClick={() => remove(u)}><Icon name="trash" /> Remove</button></div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className="tmx-add">
                    <input className="field-input" placeholder={'Name of new ' + role.label.toLowerCase()} value={d.name} onChange={e => setDraft(rk, { name: e.target.value })} aria-label={'New ' + role.label + ' name'} />
                    <input className="field-input" placeholder="their Google email" value={d.email} onChange={e => setDraft(rk, { email: e.target.value })} onKeyDown={e => e.key === 'Enter' && add(rk)} aria-label={'New ' + role.label + ' email'} />
                    <button className="btn-secondary" onClick={() => add(rk)}><Icon name="plus" /> Add {role.label}</button>
                  </div>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="tmx-foot">Remember to press <b>Save changes</b> after editing. Events for allotted work go to the calendar of each person who connected Google Calendar (or has a Calendar ID).</div>
    </div>
  );
}
