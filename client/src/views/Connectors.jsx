import { useCallback, useEffect, useState } from 'react';
import { Select } from '../components/Select.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { api } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';
import { PhoneField, tenDigits, showPhone } from '../components/PhoneField.jsx';
import { Modal, ModalHead } from '../components/Modal.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { today } from '../lib/format.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { can } from '../lib/perms.js';

// Each user links their own accounts here. Google Calendar is live; the rest are placeholders for later.
// Delete everything on your own Google Calendar between two dates. Preview first; the delete needs a tick and names the exact count.
function ClearCalendarModal({ account, connected, onClose }) {
  const toast = useToast();
  const { me } = useLedger();
  const admin = !!(me && can(me).users);
  const [people, setPeople] = useState([]);
  const [target, setTarget] = useState('');     // '' = my own calendar
  useEffect(() => {
    if (!admin) return;
    api('/api/access').then(r => { if (r.ok) setPeople((r.data.users || []).filter(u => u.active !== false && u.email.toLowerCase() !== String(me.email || '').toLowerCase())); });
  }, [admin, me]);
  useEffect(() => { if (!connected && !target && people.length) setTarget(people[0].email); }, [connected, target, people]);
  const who = people.find(u => u.email === target);
  const { prefs, setPref } = usePrefs();
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [prev, setPrev] = useState(null);     // { count, sample, tooMany } for the range it was made for
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const stale = prev && (prev.from !== from || prev.to !== to || prev.target !== target);
  const reset = () => { setPrev(null); setSure(false); };
  const pickTarget = v => { setTarget(v); reset(); };

  const preview = async () => {
    setBusy(true); setSure(false);
    const r = await api('/api/calendar', { method: 'POST', body: { action: 'clear', from, to, target } });
    setBusy(false);
    if (!r.ok) { setPrev(null); toast(r.data.error || 'Could not check your calendar.', 'error', 7000); return; }
    setPrev({ ...r.data, from, to, target });
  };
  const [progress, setProgress] = useState(0);
  const run = async () => {
    setBusy(true); setProgress(0);
    // A big range is deleted in rounds: the server does what fits in ~40 s and says how many are left; we keep asking until none are.
    let deleted = 0, failed = 0, firstErr = '', r = null, stuck = 0;
    let sentFirst = false, hiccups = 0;
    for (let round = 0; round < 3000; round++) {
      r = await api('/api/calendar', { method: 'POST', body: { action: 'clear', from: prev.from, to: prev.to, target: prev.target, confirm: true, ...(sentFirst ? { resume: true } : { expect: prev.count }) } });
      sentFirst = true;                            // even a round that timed out may have deleted some — never send the exact-count check twice
      if (!r.ok) { if ((!r.status || r.status >= 500) && hiccups++ < 8) continue; break; }   // a slow round (proxy timeout) is just tried again
      hiccups = 0;
      deleted += r.data.deleted; failed += r.data.failed; firstErr = firstErr || r.data.error || '';
      setProgress(deleted);
      if (!r.data.more) break;
      stuck = r.data.deleted ? 0 : stuck + 1;
      if (stuck >= 2) break;                       // nothing is going through (e.g. Google keeps refusing) — stop instead of looping
    }
    setBusy(false);
    if (!r.ok && !deleted) { toast(r.data.error || 'Could not clear.', 'error', 8000); if (r.status === 409) reset(); return; }
    if (!r.ok) { failed = failed || 1; firstErr = firstErr || r.data.error || 'connection lost'; }
    // Tasks you had put there are gone, so they can be added again (only relevant for your own calendar).
    if (!prev.target) { const drop = m => Object.fromEntries(Object.entries(m || {}).filter(([, due]) => due < prev.from || due > prev.to));
    setPref({ calendarTasks: drop(prefs.calendarTasks), calendarAll: drop(prefs.calendarAll) }); }
    toast('Deleted ' + deleted + ' event' + (deleted === 1 ? '' : 's') + (failed ? ' — some could not be deleted (' + firstErr + '). Press Preview to see what is left.' : '') + '.', failed ? 'error' : 'success', 8000);
    reset();
    if (!failed) onClose();
  };

  return (
    <Modal onClose={onClose} maxWidth={520}>
      <ModalHead eyebrow="Google Calendar" title={who ? 'Clear ' + who.name + '’s calendar' : 'Clear my calendar'} onClose={onClose} />
      <div className="modal-body cn-clear">
      {admin && people.length > 0 && (
        <label className="cn-clear-who">Whose calendar
          <Select className="field-select" value={target} onChange={e => pickTarget(e.target.value)}>
            <option value="" disabled={!connected}>{connected ? 'Mine (' + account + ')' : 'Mine — connect Google Calendar first'}</option>
            {people.map(u => <option key={u.email} value={u.email}>{u.name} — {u.email}</option>)}
          </Select>
        </label>
      )}
      <div className="cn-clear-sub">Deletes <b>every</b> event on {who ? <><b>{who.name}</b>’s</> : 'your'} Google Calendar (<b>{who ? who.email : account}</b>) between two dates — yours too, not only what ledgeop added. It can’t be undone from here.</div>
      <div className="cn-clear-row">
        <label>From <input type="date" className="field-input mono" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
        <label>To <input type="date" className="field-input mono" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
        <button className="btn-secondary" disabled={busy || !from || !to || (!target && !connected)} onClick={preview}>{busy && !prev ? 'Checking…' : 'Preview'}</button>
      </div>
      {prev && !stale && (
        <div className="cn-clear-prev">
          {prev.count === 0 ? <>Nothing on your calendar between <b>{prev.from}</b> and <b>{prev.to}</b>.</> : (
            <>
              <div><b>{prev.count}</b> event{prev.count === 1 ? '' : 's'} between <b>{prev.from}</b> and <b>{prev.to}</b> will be deleted{prev.capped ? ' (at least — a very large range is cleared in several rounds)' : ''}:</div>
              <ul>{prev.sample.map((e, i) => <li key={i}>{e.summary} <span>{String(e.start).slice(0, 16).replace('T', ' ')}</span></li>)}{prev.count > prev.sample.length && <li className="more">…and {prev.count - prev.sample.length} more</li>}</ul>
              {<>
                <label className="cn-clear-sure"><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> I understand these {prev.count} events will be permanently deleted from {who ? who.name + '’s' : 'my'} Google Calendar.</label>
                <button className="btn-danger" disabled={!sure || busy} onClick={run}><Icon name="trash" /> {busy ? 'Deleting… ' + progress + ' / ' + prev.count : 'Delete ' + prev.count + ' event' + (prev.count === 1 ? '' : 's')}</button>
              </>}
            </>
          )}
        </div>
      )}
      {stale && <div className="cn-clear-prev">Dates changed — press <b>Preview</b> again.</div>}
      </div>
    </Modal>
  );
}

function ClearCalendar({ account, connected }) {
  const { me } = useLedger();
  const [open, setOpen] = useState(false);
  const admin = !!(me && can(me).users);
  if (!connected && !admin) return <div className="cn-detail">To clear events from your calendar, connect it first.</div>;
  return (
    <>
      <button className="btn-ghost cn-clear-btn" onClick={() => setOpen(true)}><Icon name="trash" /> Clear calendar…</button>
      {open && <ClearCalendarModal account={account} connected={connected} onClose={() => setOpen(false)} />}
    </>
  );
}

// WhatsApp: give your number and you are connected. The follow-up buttons then reach you on it. Admin and CEO can set anybody's.
function WhatsAppCard({ info, reload }) {
  const toast = useToast();
  const { me } = useLedger();
  const manager = !!(me && can(me).users);
  const mine = (info.whatsapp && info.whatsapp.phone) || '';
  const [num, setNum] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async (action, body, done) => {
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action, ...body } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'Could not save.', 'error', 6000); return false; }
    toast(done, 'success'); reload(); return true;
  };
  const connect = async () => { if (num.length !== 10) { toast('Enter your 10-digit mobile number.'); return; } if (await send('whatsapp-save', { phone: num }, 'WhatsApp connected.')) { setNum(''); setEditing(false); } };
  const disconnect = async () => { if (await send('whatsapp-remove', {}, 'WhatsApp disconnected.')) setEditing(false); };

  return (
    <section className="dash-card cn-card">
      <div className="cn-head">
        <span className="cn-ic"><Icon name="whatsapp" /></span>
        <div><div className="cn-title">WhatsApp</div><div className="cn-sub">Add your mobile number and you’re connected. Follow-up buttons across ledgeop then message you on it.</div></div>
        <span className={'cn-badge ' + (mine ? 'on' : '')}>{mine ? 'Connected' : 'Not connected'}</span>
      </div>
      {mine && !editing && <div className="cn-detail">Connected as <b>{showPhone(mine)}</b></div>}
      {(!mine || editing) && (
        <div className="wa-connect">
          <PhoneField id="wa_mine" value={num} onChange={setNum} onEnter={connect} label="Your WhatsApp number" />
          <button className="btn-primary" disabled={busy || num.length !== 10} onClick={connect}>{busy ? 'Connecting…' : mine ? 'Save number' : 'Connect WhatsApp'}</button>
          {editing && <button className="btn-ghost" onClick={() => { setEditing(false); setNum(''); }}>Cancel</button>}
        </div>
      )}
      {mine && !editing && (
        <div className="cn-actions">
          <button className="btn-ghost" onClick={() => { setEditing(true); setNum(tenDigits(mine)); }}>Change number</button>
          <button className="btn-ghost" disabled={busy} onClick={disconnect}>Disconnect</button>
        </div>
      )}

      {manager && <div className="cn-detail">To set or change anyone else’s number, go to People &amp; Team → WhatsApp numbers.</div>}
    </section>
  );
}

// Admin and CEO: see and set everybody's WhatsApp number (People & Team → WhatsApp numbers).
export function WhatsAppTeam() {
  const toast = useToast();
  const [team, setTeam] = useState(null);                 // everybody + their numbers
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const loadTeam = useCallback(async () => {
    const [u, w] = await Promise.all([api('/api/access'), api('/api/connectors?all=1')]);
    if (u.ok) setTeam({ users: (u.data.users || []).filter(x => x.active !== false), phones: (w.ok && w.data.whatsapp) || {} });
  }, []);
  useEffect(() => { loadTeam(); }, [loadTeam]);
  const send = async (action, body, done) => {
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action, ...body } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'Could not save.', 'error', 6000); return false; }
    toast(done, 'success'); loadTeam(); return true;
  };
  const clear = email => setDrafts(d => { const n = { ...d }; delete n[email]; return n; });
  if (!team) return <div className="dl-empty">Loading…</div>;
  return (
    <section className="dash-card cn-card wa-team-card">
      <div className="cn-head">
        <span className="cn-ic"><Icon name="whatsapp" /></span>
        <div><div className="cn-title">WhatsApp numbers</div><div className="cn-sub">Follow-up buttons message people on these. You can set anyone’s; each person can also add their own in Settings → Connectors.</div></div>
      </div>
      <div className="wa-team">
        {team.users.map(u => {
          const cur = team.phones[u.email] || '';
          const v = drafts[u.email] !== undefined ? drafts[u.email] : tenDigits(cur);
          const changed = v !== tenDigits(cur);
          const save = async () => { if (await send('whatsapp-save', { email: u.email, phone: v }, u.name + '’s WhatsApp saved.')) clear(u.email); };
          return (
            <div key={u.email} className="wa-team-row">
              <span className="wa-team-name">{u.name}<small>{cur ? 'Connected' : 'Not connected'}</small></span>
              <PhoneField value={v} onChange={x => setDrafts(d => ({ ...d, [u.email]: x }))} label={'WhatsApp number of ' + u.name} onEnter={() => changed && v.length === 10 && save()} />
              <button className="btn-secondary" disabled={busy || !changed || v.length !== 10} onClick={save}>Save</button>
              {cur && <button className="chev" title="Disconnect" aria-label={'Disconnect ' + u.name} disabled={busy} onClick={() => send('whatsapp-remove', { email: u.email }, u.name + '’s WhatsApp disconnected.')}><Icon name="trash" /></button>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// Which accounts may link their Claude: the list itself is edited in Settings → AI settings (ClaudeAccessList); this card only shows the link to paste into Claude.
function ClaudeCard() {
  const toast = useToast();
  const { setView } = useLedger();
  const [info, setInfo] = useState(null);     // { emails, url }
  useEffect(() => { api('/api/claude-access').then(r => { if (r.ok) setInfo(r.data); }); }, []);
  if (!info) return null;
  const copy = () => { try { navigator.clipboard.writeText(info.url); toast('Link copied.', 'success'); } catch { toast(info.url); } };
  return (
    <section className="dash-card cn-card">
      <div className="cn-head">
        <span className="cn-ic"><Icon name="spark" /></span>
        <div><div className="cn-title">Claude</div><div className="cn-sub">Let a person’s own Claude add tenders and tasks to ledgeop just by chatting.</div></div>
        <span className={'cn-badge ' + (info.emails.length ? 'on' : '')}>{info.emails.length ? info.emails.length + ' allowed' : 'Nobody yet'}</span>
      </div>
      <div className="cn-detail">In Claude: Settings → Connectors → Add custom connector → paste <code>{info.url}</code></div>
      <div className="cn-actions">
        <button className="btn-secondary" onClick={copy}>Copy link</button>
        <button className="btn-ghost" onClick={() => setView('ai')}>Who may connect →</button>
      </div>
    </section>
  );
}

// The allow list: only these Google accounts can sign in from Claude, and each gets exactly their own ledgeop rights.
export function ClaudeAccessList() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/claude-access').then(r => { if (r.ok) setInfo(r.data); }); }, []);
  if (!info) return null;
  const save = async emails => {
    setBusy(true);
    const r = await api('/api/claude-access', { method: 'POST', body: { emails } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'Could not save.', 'error'); return; }
    setInfo(r.data); setEmail(''); toast('Saved.', 'success');
  };
  const add = () => { const v = email.trim().toLowerCase(); if (v && !info.emails.includes(v)) save([...info.emails, v]); };
  return (
    <div className="set-card">
      <div className="set-head"><div className="set-title">Claude connector — who may connect</div><div className={'set-src ' + (info.emails.length ? 'ok' : '')}>{info.emails.length ? info.emails.length + ' allowed' : 'Nobody yet'}</div></div>
      <p className="set-hint">These Google accounts can link their own Claude to ledgeop (link: <code>{info.url}</code>). They sign in with that account and get exactly their own ledgeop rights. Removing one cuts it off at once.</p>
      {info.emails.map(e => (
        <div key={e} className="wa-team-row"><span className="wa-team-name">{e}</span>
          <button className="chev" title="Remove" aria-label={'Remove ' + e} disabled={busy} onClick={() => save(info.emails.filter(x => x !== e))}><Icon name="close" /></button></div>
      ))}
      <div className="wa-connect">
        <input className="field-input" style={{ flex: 1, minWidth: 180 }} type="email" value={email} placeholder="name@gmail.com" aria-label="Google account to allow" onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <button className="btn-secondary" disabled={busy || !email.trim()} onClick={add}>Allow</button>
      </div>
    </div>
  );
}

export function Connectors() {
  const { me } = useLedger();
  const toast = useToast();
  const dialog = useDialog();
  const [info, setInfo] = useState(null);     // { google: { available, connected, account, connectedAt }, redirectUri? }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const r = await api('/api/connectors');
    if (!r.ok) { setErr(r.data.error || 'Could not load connectors.'); return; }
    setInfo(r.data);
  }, []);

  useEffect(() => {
    load();
    const q = new URLSearchParams(window.location.search);
    if (q.get('connected') === 'google') toast('Google Calendar connected.', 'success', 5000);
    if (q.get('error')) toast('Could not connect: ' + q.get('error'), 'error', 9000);
    if (q.has('connected') || q.has('error')) window.history.replaceState(null, '', '/connectors');
  }, [load, toast]);

  const connect = async () => {
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action: 'google-start' } });
    if (!r.ok) { setBusy(false); toast(r.data.error || 'Could not start Google connect.', 'error', 7000); return; }
    window.location.href = r.data.url;      // off to Google's consent screen; it returns to /api/connectors/google/callback
  };
  const disconnect = async () => {
    if (!await dialog.confirm({ title: 'Disconnect Google Calendar?', message: 'Tasks and meetings will stop being added to your calendar. You can reconnect any time.', confirmLabel: 'Disconnect', danger: true })) return;
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action: 'google-disconnect' } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'Could not disconnect.', 'error'); return; }
    toast('Disconnected.', 'success'); load();
  };

  if (err) return <div className="rp-err">{err}</div>;
  if (!info) return <div className="dl-empty">Loading…</div>;
  const g = info.google || { available: false, connected: false };

  return (
    <div className="rp">
      <div className="dash-section-head"><div className="dash-section-title">Connectors</div></div>
      <div className="cn-grid">
        <section className="dash-card cn-card">
          <div className="cn-head">
            <span className="cn-ic"><Icon name="calendar" /></span>
            <div><div className="cn-title">Google Calendar</div><div className="cn-sub">Tasks you’re assigned and meetings you attend are added to your own calendar.</div></div>
            <span className={'cn-badge ' + (g.connected ? 'on' : '')}>{g.connected ? 'Connected' : 'Not connected'}</span>
          </div>
          {g.connected && <div className="cn-detail">Connected as <b>{g.account}</b>{g.connectedAt ? ' · ' + g.connectedAt.slice(0, 10) : ''}</div>}
          {!g.available && (
            <div className="cn-detail cn-warn">
              One-click connect isn’t switched on yet on this server. An admin needs to set <code>GOOGLE_CLIENT_SECRET</code> in the server environment
              {info.redirectUri ? <>, add <code>{info.redirectUri}</code> as an authorized redirect URI in Google Cloud, and enable the Google Calendar API</> : ''}.
            </div>
          )}
                    <div className="cn-actions">
            <ClearCalendar account={g.account} connected={!!g.connected} />
            {g.connected
              ? <button className="btn-ghost" disabled={busy} onClick={disconnect}>Disconnect</button>
              : <button className="btn-primary" disabled={busy || !g.available} onClick={connect}>{busy ? 'Opening Google…' : 'Connect Google Calendar'}</button>}
          </div>
        </section>

        <WhatsAppCard info={info} reload={load} />
        {me && can(me).users && <ClaudeCard />}
      </div>
      <div className="cn-legal">How your data is handled: <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener">Terms of Service</a></div>
    </div>
  );
}
