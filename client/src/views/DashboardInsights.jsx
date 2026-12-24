import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { api } from '../lib/api.js';
import { formatDueDate, today } from '../lib/format.js';
import { workloadByOwner, upcomingMeetings, myDueItems, seesEverything } from '../lib/insights.js';

const activate = fn => ({
  role: 'button', tabIndex: 0, onClick: fn,
  onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } },
});

// Today's report for you and your team (refreshes while the tab is open).
function useTodayReport() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      api(`/api/report?date=${today()}&tz=${new Date().getTimezoneOffset()}`).then(r => { if (alive && r.ok && Array.isArray(r.data.people) && r.data.me) setData(r.data); }).catch(() => {});
    };
    load();
    const id = setInterval(load, 30000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return data;
}

const reported = p => p.events.length > 0 || p.hours > 0 || p.entries.length > 0;

export function DashboardInsights() {
  const { doc, me, setView, setExpandedId } = useLedger();
  const report = useTodayReport();
  const t = today();
  const full = seesEverything(me);

  const load = workloadByOwner(doc, t);
  const meetings = upcomingMeetings(doc, t, 3);
  const team = report ? report.people : [];
  const mePerson = report ? report.people.find(p => p.email === report.me.email) : null;
  const myItems = myDueItems(doc, me && me.name, t);

  return (
    <div className="dash-grid">
      {/* ── My day: what's on your plate (everyone, but the whole story for people who only see their own work) ── */}
      {!full && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">My day</div><div className="dash-card-meta">{myItems.length} due or late</div></div>
          <div className="dl-list">
            {myItems.length === 0 && <div className="dl-empty">Nothing due or late. Nice.</div>}
            {myItems.map((i, n) => {
              const d = formatDueDate(i.due);
              return (
                <div className="dl-row" key={n} {...activate(() => setView(i.kind === 'task' ? 'board' : 'dashboard'))}>
                  <div className="dl-main"><span className="dl-name">{i.text}</span>{i.project && <span className="dl-sub">{i.project}</span>}</div>
                  <span className={'ns-item-due ' + (d ? d.status : 'none')} title={d ? d.full : undefined}>{d ? d.text : ''}</span>
                </div>
              );
            })}
          </div>
          <div className="dl-stat"><span>Logged today</span><b>{mePerson ? mePerson.hours + 'h · ' + mePerson.events.length + ' actions' : '—'}</b></div>
          <div className="dl-stat dl-link" {...activate(() => setView('report'))}><span>Add to today’s report</span><b>→</b></div>
        </section>
      )}

      {/* ── Team today: who has reported ── */}
      {team.length > 1 && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">Team today</div><div className="dash-card-meta">{team.filter(reported).length}/{team.length} reported</div></div>
          <div className="dl-list">
            {team.map(p => (
              <div className="dl-row" key={p.email} {...activate(() => setView('report'))} style={{ paddingLeft: 16 + Math.min(p.depth, 3) * 14 }}>
                <span className={'pulse-dot ' + (reported(p) ? 'on' : '')} title={reported(p) ? 'Has activity today' : 'Nothing yet'} />
                <div className="dl-main"><span className="dl-name">{p.name}</span><span className="dl-sub">{p.role}</span></div>
                <span className="dl-sub dl-count">{reported(p) ? `${p.events.length + p.entries.length} update${p.events.length + p.entries.length === 1 ? '' : 's'}${p.hours ? ' · ' + p.hours + 'h' : ''}` : 'not yet'}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Overdue & due this week, per person ── */}
      {full && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">Workload & deadlines</div><div className="dash-card-meta">per person</div></div>
          <div className="dl-list">
            {load.length === 0 && <div className="dl-empty">No open work yet.</div>}
            {load.map(r => (
              <div className="dl-row dl-static" key={r.name}>
                <div className="dl-main"><span className="dl-name">{r.name}</span></div>
                <span className={'dl-pill ' + (r.overdue ? 'red' : 'none')}>{r.overdue} overdue</span>
                <span className={'dl-pill ' + (r.week ? 'amber' : 'none')}>{r.week} this week</span>
                <span className="dl-sub dl-count">{r.open} open</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Upcoming meetings ── */}
      {me?.perms.meetings !== 'none' && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">Upcoming meetings</div><div className="dash-card-meta">next {meetings.length || 0}</div></div>
          <div className="dl-list">
            {meetings.length === 0 && <div className="dl-empty">No meetings coming up.</div>}
            {meetings.map(m => (
              <div className="dl-row" key={m.id} {...activate(() => { setView('meetings'); setExpandedId(null); })}>
                <span className="rp-time mt-when">{new Date(m.datetime).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                <div className="dl-main"><span className="dl-name">{m.title}</span>{m.location && <span className="dl-sub">{m.location}</span>}</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
