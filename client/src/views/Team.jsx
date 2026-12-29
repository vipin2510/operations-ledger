// Team & Roles — one card, one list, split into a compartment per role (highest rank first).
// Everyone signed in can see who is on the team and what each role can do; only people with the "manage users" right can change anything.
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useLedger } from '../context/LedgerContext.jsx';
import { api } from '../lib/api.js';
import { RANK, can } from '../lib/perms.js';
import { Select } from '../components/Select.jsx';
import { Icon } from '../components/Icon.jsx';
import { RolesEditor, ChainsEditor, MAIN } from './AccessPanel.jsx';
import { OrgChart } from './OrgChart.jsx';

const rankOf = (k, roles) => (k in RANK ? RANK[k] : (roles && roles[k] && roles[k].rank) || 2);
const ORDER = ['admin', 'ceo', 'manager', 'developer', 'intern'];
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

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

export function Team({ embedded = false, tab: tabProp, onTab } = {}) {
  const toast = useToast();
  const dialog = useDialog();
  const { me } = useLedger();
  const admin = !!can(me).users;       // (no sign-in at all = the open local mode = full rights)
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState({});
  const [chains, setChains] = useState({});
  const [tabState, setTabState] = useState('chart');       // chart | people | roles | chains (the last two: Admin and CEO)
  const tab = embedded && tabProp ? tabProp : tabState;      // inside People & Team the hub owns the tabs
  const setTab = embedded && onTab ? onTab : setTabState;
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [cal, setCal] = useState(null);           // { configured, sharedCalendar, serviceAccountEmail }
  const [connected, setConnected] = useState({}); // email → { google: true }
  const [calTest, setCalTest] = useState({});     // email → 'checking' | { ok, text }
  const [openUser, setOpenUser] = useState(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ name: '', email: '', role: 'intern' });

  useEffect(() => {
    if (admin) {
      api('/api/calendar').then(r => { if (r.ok) setCal(r.data); });
      api('/api/connectors?all=1').then(r => { if (r.ok) setConnected(r.data.people || {}); });
    }
    api('/api/access').then(r => {
      if (!r.ok) { setErr(r.data.error || 'Could not load the team.'); return; }
      setUsers(r.data.users); setRoles(r.data.roles); setChains(r.data.chains || {});
    });
  }, [admin]);

  const roleKeys = useMemo(() => sortRoleKeys(Object.keys(roles)), [roles]);
  if (err) return <div className="rp-err">{err}</div>;
  if (!users) return <div className="dl-empty">Loading…</div>;

  const nameOf = email => (users.find(u => u.email === email) || {}).name || '';
  // giving someone a role that sits in a chain (a CA office role …) puts them in that chain too
  const edit = (email, patch) => { setDirty(true); setUsers(us => us.map(u => (u.email === email ? { ...u, ...patch, ...(patch.role && roles[patch.role] && roles[patch.role].chain && patch.chain === undefined ? { chain: roles[patch.role].chain } : {}) } : u))); };
  const remove = async u => {
    if (!await dialog.confirm({ title: 'Remove ' + u.name + '?', message: 'They will no longer be able to sign in. (Press “Save changes” to apply.)', confirmLabel: 'Remove', danger: true })) return;
    setDirty(true); setUsers(us => us.filter(x => x.email !== u.email).map(x => (x.reportsTo === u.email ? { ...x, reportsTo: '' } : x)));
  };
  // Add someone to the list (used by the Add person form and by the Structure sidebar). Returns true if added.
  const addUser = ({ name, email: rawEmail, role, chain }) => {
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Enter a valid email address.'); return false; }
    if (users.some(u => u.email === email)) { toast('That email is already on the list — one person can have only one role.'); return false; }
    const nm = (String(name || '').trim() || email.split('@')[0]).toLowerCase();
    if (users.some(u => u.name.trim().toLowerCase() === nm)) { toast('Someone with that name is already on the list — one person can have only one role.'); return false; }
    setDirty(true); setUsers([...users, { email, name: String(name || '').trim() || email.split('@')[0], role, chain: chain !== undefined ? chain : ((roles[role] && roles[role].chain) || ''), reportsTo: '', active: true }]);
    toast('Added — press “Save changes” to apply.');
    return true;
  };
  const add = () => { if (addUser(draft)) { setDraft(d => ({ ...d, name: '', email: '' })); setAdding(false); } };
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
    setUsers(r.data.users); setChains(r.data.chains || chains); setDirty(false); toast('Team saved.', 'success');
  };

  const active = users.filter(u => u.active !== false).length;
  return (
    <div className="rp">
      <div className="dash-section-head">
        {embedded ? <span /> : <div className="dash-section-title">Team &amp; Roles</div>}
        {admin && tab === 'people' && <div className="tm-head-actions">
          <button className="btn-secondary" onClick={() => setAdding(a => !a)}><Icon name="plus" /> Add person</button>
          <button className="btn-primary" disabled={saving || !dirty} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>}
      </div>

      {!embedded && (
        <div className="tm-tabs" role="tablist">
          {[['chart', 'Structure'], ['people', 'People'], ...(admin ? [['roles', 'Roles & access'], ['chains', 'Chains']] : [])].map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={'tm-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{t}</button>
          ))}
        </div>
      )}
      {tab === 'chart' && <OrgChart users={users} roles={roles} chains={chains} admin={admin} dirty={dirty} saving={saving} onSave={save} onAdd={addUser}
        onToggle={(email, on) => edit(email, { active: on })} onRemove={remove} onEdit={email => { setOpenUser(email); setTab('people'); }} />}
      {admin && tab === 'roles' && <RolesEditor key={JSON.stringify(Object.keys(roles))} roles={roles} chains={chains} users={users} onSaved={d => { setRoles(d.roles); setUsers(d.users); setChains(d.chains); }} />}
      {admin && tab === 'chains' && <ChainsEditor chains={chains} roles={roles} users={users} onSaved={d => { setRoles(d.roles); setUsers(d.users); setChains(d.chains); }} />}

      {tab === 'people' && <div className="tm-card">
        <div className="tm-intro">
          <span><b>{active}</b> {active === 1 ? 'person' : 'people'} · one organisation. Ranked top to bottom: you can allot work to your own level or below; for anyone above, a request is raised.</span>
          {!admin && <span className="tm-ro">View only — an admin manages the team.</span>}
        </div>

        {admin && adding && (
          <div className="tm-add">
            <input className="field-input" placeholder="Name" value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} aria-label="New person name" />
            <input className="field-input" placeholder="Google email" value={draft.email} onChange={e => setDraft(d => ({ ...d, email: e.target.value }))} onKeyDown={e => e.key === 'Enter' && add()} aria-label="New person email" />
            <Select className="field-input" value={draft.role} onChange={e => setDraft(d => ({ ...d, role: e.target.value }))} aria-label="New person role">
              {roleKeys.map(k => <option key={k} value={k}>{roles[k].label}</option>)}
            </Select>
            <button className="btn-primary" onClick={add}>Add</button>
          </div>
        )}

        {roleKeys.map(rk => {
          const role = roles[rk];
          const people = users.filter(u => u.role === rk);
          if (!people.length && !admin) return null;
          return (
            <section key={rk} className={'tm-sec tm-r-' + rk}>
              <header className="tm-sec-head">
                <span className="tm-sec-name">{role.label}</span>
                <span className="tm-count">{people.length}</span>
                <span className="tm-lvl">Level {rankOf(rk, roles)}</span>
                <span className="tm-sum">{roleSummary(role).join(' · ')}</span>
              </header>
              <ul className="tm-list">
                {people.length === 0 && <li className="tm-empty">Nobody has this role yet.</li>}
                {people.map(u => {
                  const open = admin && openUser === u.email;
                  const t = calTest[u.email];
                  const linked = !!(connected[u.email] && connected[u.email].google);
                  const boss = u.reportsTo ? nameOf(u.reportsTo) : '';
                  return (
                    <li key={u.email} className={'tm-person' + (open ? ' open' : '') + (u.active === false ? ' off' : '')}>
                      <div className="tm-row">
                        <span className="tm-av" aria-hidden="true">{initials(u.name)}</span>
                        <span className="tm-who">
                          <span className="tm-name">{u.name}{linked && <span className="cal-linked" title="Connected their Google Calendar"> ✓</span>}{u.active === false && <span className="tm-off"> · inactive</span>}</span>
                          <span className="tm-sub">{admin ? u.email : (boss ? 'Reports to ' + boss : '')}{admin && boss ? ' · reports to ' + boss : ''}{u.chain && chains[u.chain] ? ' · ' + chains[u.chain].label : ''}</span>
                        </span>
                        {admin && <>
                          <Select className="field-input tm-sel" value={u.role} onChange={e => edit(u.email, { role: e.target.value })} aria-label={'Role of ' + u.name}>
                            {roleKeys.map(k => <option key={k} value={k}>{roles[k].label}</option>)}
                          </Select>
                          <label className="tm-active" title="Can sign in"><input type="checkbox" checked={u.active !== false} onChange={e => edit(u.email, { active: e.target.checked })} aria-label={'Active: ' + u.name} /> Active</label>
                          <button className="chev" title={open ? 'Close details' : 'Details'} aria-expanded={open} aria-label={'Details of ' + u.name} onClick={() => setOpenUser(open ? null : u.email)}><Icon name="pencil" /></button>
                        </>}
                      </div>
                      {open && (
                        <div className="tm-detail">
                          <label className="tm-field"><span>Name</span>
                            <input className="field-input" value={u.name} onChange={e => edit(u.email, { name: e.target.value })} aria-label="Name" /></label>
                          {Object.keys(chains).length > 0 && <label className="tm-field"><span>Chain <em>(who they can see)</em></span>
                            <Select className="field-input" value={u.chain || MAIN} onChange={e => edit(u.email, { chain: e.target.value === MAIN ? '' : e.target.value })} aria-label="Chain">
                              <option value={MAIN}>Main chain</option>
                              {Object.entries(chains).map(([k, c]) => <option key={k} value={k}>{c.label}</option>)}
                            </Select></label>}
                          <label className="tm-field"><span>Reports to <em>(sees their daily report)</em></span>
                            <Select className="field-input" value={u.reportsTo || ''} onChange={e => edit(u.email, { reportsTo: e.target.value })} aria-label="Reports to">
                              <option value="">— nobody —</option>
                              {users.filter(x => x.email !== u.email).map(x => <option key={x.email} value={x.email}>{x.name} ({(roles[x.role] || {}).label || x.role})</option>)}
                            </Select></label>
                          <label className="tm-field tm-wide"><span>Calendar ID <em>{linked ? '(not needed — they connected Google Calendar)' : '(advanced — a calendar shared with the service account)'}</em></span>
                            <div className="tm-cal">
                              <input className="field-input" placeholder="e.g. name@gmail.com" value={u.calendarId || ''}
                                onChange={e => { edit(u.email, { calendarId: e.target.value }); setCalTest(x => ({ ...x, [u.email]: undefined })); }} aria-label={'Calendar ID for ' + u.name} />
                              <button className="btn-secondary" disabled={!u.calendarId || !cal || !cal.configured || t === 'checking'} onClick={() => testCal(u)}>{t === 'checking' ? 'Checking…' : 'Test'}</button>
                              <span className={'cal-status ' + (t && t.ok ? 'ok' : t && t.text ? 'bad' : '')}>{t && t !== 'checking' ? t.text : ''}</span>
                            </div></label>
                          <div className="tm-actions"><button className="btn-ghost tm-remove" onClick={() => remove(u)}><Icon name="trash" /> Remove</button></div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>}
      {admin && tab === 'people' && <div className="tm-foot">
        {cal && !cal.configured && <>Google Calendar isn’t set up on the server — people can still connect their own under <b>Connectors</b>. </>}
        {cal && cal.configured && <>Shared calendars: share each with <code>{cal.serviceAccountEmail || 'the service account'}</code> (“Make changes to events”). </>}
        Press <b>Save changes</b> after editing.
      </div>}
    </div>
  );
}
