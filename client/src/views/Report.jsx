import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { MicButton } from '../components/MicButton.jsx';
import { api } from '../lib/api.js';
import { toLocalISO, today } from '../lib/format.js';

const shift = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return toLocalISO(d); };
const hhmm = iso => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const niceDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

export function Report() {
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const dateRef = useRef(date);
  dateRef.current = date;

  const load = useCallback(async () => {
    const r = await api(`/api/report?date=${date}&tz=${new Date().getTimezoneOffset()}`);
    if (!r.ok) { setErr(r.data.error || 'Could not load the report.'); return; }
    if (dateRef.current !== date) return;     // the day changed while this was loading
    if (!Array.isArray(r.data.people) || !r.data.me) { setErr('The report service sent an unexpected answer. Is the API server running?'); return; }
    setErr(''); setData(r.data);
  }, [date]);
  useEffect(() => { load(); }, [load]);

  // Keep it live: refresh while the tab is visible, so your team's work shows up as it happens.
  useEffect(() => {
    if (date !== today()) return undefined;
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 15000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [date, load]);

  const addEntry = async () => {
    const t = text.trim();
    if (!t || saving) return;
    setSaving(true);
    const r = await api('/api/report', { method: 'POST', body: { date, text: t } });
    setSaving(false);
    if (!r.ok) { toast(r.data.error || 'Could not add that.', 'error'); return; }
    setText(''); load();
  };
  const removeEntry = async id => {
    const r = await api('/api/report', { method: 'POST', body: { date, remove: id } });
    if (!r.ok) { toast(r.data.error || 'Could not remove that.', 'error'); return; }
    load();
  };

  return (
    <div className="rp">
      <div className="dash-section-head">
        <div className="dash-section-title">Daily Report</div>
        <div className="rp-nav">
          <button className="btn-ghost" onClick={() => setDate(shift(date, -1))} aria-label="Previous day">‹</button>
          <input className="field-input mono" type="date" value={date} max={today()} onChange={e => e.target.value && setDate(e.target.value)} />
          <button className="btn-ghost" disabled={date >= today()} onClick={() => setDate(shift(date, 1))} aria-label="Next day">›</button>
          {date !== today() && <button className="btn-ghost" onClick={() => setDate(today())}>Today</button>}
        </div>
      </div>
      <div className="rp-date">{niceDate(date)}</div>
      {err && <div className="rp-err">{err}</div>}

      <section className="dash-card rp-note">
        <div className="dash-card-head"><div className="dash-card-title">What did you just do?</div><div className="dash-card-meta">each line is added to {date === today() ? 'today' : niceDate(date)}</div></div>
        <div className="rp-add">
          <input className="field-input" value={text} maxLength={1000} placeholder="e.g. Called the DRM about the tender — meeting fixed for Friday"
            onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addEntry(); }} />
          <MicButton value={text} onText={t => setText(t)} />
          <button className="btn-primary" disabled={saving || !text.trim()} onClick={addEntry}>Add</button>
        </div>
        <div className="rp-hint">Tip: open the Voice assistant (mic button, bottom right) and just say “maine DRM ko call kiya” — it adds the line for you.</div>
      </section>

      {data && data.people.map(p => {
        const mine = p.email === data.me.email;
        const idle = !p.events.length && !p.timeLogs.length && !p.entries.length && !(p.doneTasks || []).length;
        return (
          <section key={p.email} className="dash-card rp-person" style={{ marginLeft: Math.min(p.depth, 4) * 22 }}>
            <div className="dash-card-head">
              <div className="dash-card-title">{p.name}{mine && <span className="rp-you">you</span>}<span className="rp-role">{p.role}</span></div>
              <div className="dash-card-meta">
                {p.events.length} action{p.events.length === 1 ? '' : 's'} · {p.hours}h{p.done ? ` · ${p.done} done` : ''}
                {p.teamSize > 0 && <span className="rp-team"> · team of {p.teamSize}: {p.rollup.actions} actions, {p.rollup.hours}h, {p.rollup.reported}/{p.teamSize + 1} reported</span>}
              </div>
            </div>
            <div className="dl-list rp-lines">
              {idle && <div className="dl-empty">Nothing recorded for this day.</div>}
              {p.entries.map(en => (
                <div className="dl-row rp-row" key={en.id}>
                  <span className="rp-time">{hhmm(en.at)}</span>
                  <div className="dl-main rp-wrap"><span className="dl-name">{en.text}</span></div>
                  {mine && <button className="chev" title="Remove this line" onClick={() => removeEntry(en.id)}>✕</button>}
                </div>
              ))}
              {(p.doneTasks || []).map(t => (
                <div className="dl-row rp-row" key={'d' + t.id}><span className="rp-time">{t.at ? hhmm(t.at) : '✓'}</span><div className="dl-main"><span className="dl-name">✓ {t.title}</span><span className="dl-sub">completed{t.delayReason ? ' · delayed: ' + t.delayReason : ''}</span></div></div>
              ))}
              {p.timeLogs.map((l, i) => (
                <div className="dl-row rp-row" key={'l' + i}><span className="rp-time">{l.hours}h</span><div className="dl-main"><span className="dl-name">{l.entityName || 'Time logged'}</span>{l.note && <span className="dl-sub">{l.note}</span>}</div></div>
              ))}
              {p.events.map((e, i) => (
                <div className="dl-row rp-row" key={'e' + i}><span className="rp-time">{hhmm(e.at)}</span><div className="dl-main"><span className="dl-name">{e.entityName}</span><span className="dl-sub">{e.text}</span></div></div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
