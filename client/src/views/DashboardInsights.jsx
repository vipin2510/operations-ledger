import { useEffect, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { api } from '../lib/api.js';
import { formatDueDate, today } from '../lib/format.js';
import { approvalHealth, kindLabel } from '../lib/model.js';
import { Icon } from '../components/Icon.jsx';
import { can } from '../lib/perms.js';
import { useDeleteFollowup } from '../lib/useDeleteFollowup.js';
import { CardFilter } from '../components/CardFilter.jsx';
import { dueMatches, DUE_FILTERS } from '../lib/cardFilters.js';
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

export function DashboardInsights({ list = false }) {
  const { doc, me, setView, setExpandedId, setOwnerFocus } = useLedger();
  const report = useTodayReport();
  const deleteFollowup = useDeleteFollowup();
  const mayEditFu = a => can(me).editApproval(a);
  const [fMy, setFMy] = useState('all'), [fTeam, setFTeam] = useState('all'), [fLoad, setFLoad] = useState('all'), [fMeet, setFMeet] = useState('next'), [fFu, setFFu] = useState('all');
  const t = today();
  const full = seesEverything(me);

  const load = workloadByOwner(doc, t);
  const meetings = fMeet === 'next' ? upcomingMeetings(doc, t, 3)
    : upcomingMeetings(doc, t, 200).filter(m => dueMatches(fMeet, m.datetime.slice(0, 10), t)).slice(0, 12);
  const team = report ? report.people : [];
  const mePerson = report ? report.people.find(p => p.email === report.me.email) : null;
  const myItems = myDueItems(doc, me && me.name, t);
  // The nearest open follow-ups across all running chains.
  const allFus = (doc.approvals || []).map(a => ({ a, h: approvalHealth(a) })).filter(r => r.h.active)
    .flatMap(({ a }) => (a.followups || []).filter(f => !f.done).map(f => ({ a, f })))
    .sort((x, y) => (x.f.date || '9999').localeCompare(y.f.date || '9999'));
  const fus = allFus.filter(({ f }) => dueMatches(fFu, f.date, t));
  const myShown = myItems.filter(i => dueMatches(fMy, i.due, t));
  const teamShown = team.filter(p => fTeam === 'all' || (fTeam === 'reported') === reported(p));
  const loadShown = load.filter(r => fLoad === 'all' || (fLoad === 'overdue' ? r.overdue > 0 : r.week > 0));
  const none = <div className="dl-empty">Nothing matches this filter.</div>;

  return (
    <div className={'dash-grid' + (list ? ' dash-grid-list' : '')}>
      <div className="dash-pair">
      {/* ── My day: what's on your plate (everyone, but the whole story for people who only see their own work) ── */}
      {!full && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">My day</div><div className="dash-card-meta">{myItems.length} due or late</div></div>
          <CardFilter label="Filter my day" value={fMy} onChange={setFMy} options={[['all', 'All'], ['overdue', 'Overdue'], ['today', 'Due today']]} />
          <div className="dl-list">
            {myItems.length === 0 && <div className="dl-empty">Nothing due or late. Nice.</div>}
            {myItems.length > 0 && myShown.length === 0 && none}
            {myShown.map((i, n) => {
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
          <CardFilter label="Filter team" value={fTeam} onChange={setFTeam} options={[['all', 'All'], ['reported', 'Reported'], ['not', 'Not yet']]} />
          <div className="dl-list">
            {teamShown.length === 0 && none}
            {teamShown.map(p => (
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
          <CardFilter label="Filter workload" value={fLoad} onChange={setFLoad} options={[['all', 'All'], ['overdue', 'Has overdue'], ['week', 'Due this week']]} />
          <div className="dl-list">
            {load.length === 0 && <div className="dl-empty">No open work yet.</div>}
            {load.length > 0 && loadShown.length === 0 && none}
            {loadShown.map(r => (
              <div className={'dl-row' + (r.name === 'Unassigned' ? ' dl-static' : '')} key={r.name} {...(r.name === 'Unassigned' ? {} : activate(() => { setOwnerFocus(r.name); setView('board'); }))} title={r.name === 'Unassigned' ? undefined : 'Show ' + r.name + '’s tasks'}>
                <div className="dl-main"><span className="dl-name">{r.name}</span></div>
                <span className={'dl-pill ' + (r.overdue ? 'red' : 'none')}>{r.overdue} overdue</span>
                <span className={'dl-pill ' + (r.week ? 'amber' : 'none')}>{r.week} this week</span>
                <span className="dl-sub dl-count">{r.open} open</span>
              </div>
            ))}
          </div>
        </section>
      )}

      </div>
      <div className="dash-pair">
      {/* ── Upcoming meetings ── */}
      {me?.perms.meetings !== 'none' && (
        <section className="dash-card">
          <div className="dash-card-head"><div className="dash-card-title">Upcoming meetings</div><div className="dash-card-meta">{fMeet === 'next' ? 'next ' : ''}{meetings.length || 0}</div></div>
          <CardFilter label="Filter meetings" value={fMeet} onChange={setFMeet} options={[['next', 'Next 3'], ['today', 'Today'], ['week', 'This week']]} />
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

      {/* ── Follow-ups: what is due next across the chains ── */}
      <section className="dash-card">
        <div className="dash-card-head"><div className="dash-card-title">Follow-ups</div><div className="dash-card-meta">{fFu === 'all' ? allFus.length + ' open' : fus.length + ' of ' + allFus.length}</div></div>
        <CardFilter label="Filter follow-ups" value={fFu} onChange={setFFu} options={DUE_FILTERS} />
        <div className="dl-list">
          {allFus.length === 0 && <div className="dl-empty">No follow-ups pending.</div>}
          {allFus.length > 0 && fus.length === 0 && none}
          {fus.slice(0, 30).map(({ a, f }) => {
            const d = f.date ? formatDueDate(f.date) : null;
            return (
              <div className="dl-row" key={a.id + ':' + f.id} {...activate(() => setView('followups'))}>
                <div className="dl-main"><span className="dl-name">{f.text || 'Follow-up'}</span><span className="dl-sub">{a.title || a.name || kindLabel(a.kind)}</span></div>
                <span className={'ns-item-due ' + (d ? d.status : 'none')} title={d ? d.full : undefined}>{d ? d.text : ''}</span>
                {mayEditFu(a) && <button className="chev dl-del" title="Delete this follow-up" aria-label={'Delete follow-up: ' + (f.text || '')} onClick={e => { e.stopPropagation(); deleteFollowup(a.id, f); }}><Icon name="trash" /></button>}
              </div>
            );
          })}
        </div>
      </section>
      </div>
    </div>
  );
}
