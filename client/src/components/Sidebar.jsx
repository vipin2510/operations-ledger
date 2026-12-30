import { Fragment, useEffect, useState } from 'react';
import { Select } from './Select.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { arrangeNav, availableNav, PEOPLE_VIEWS, SETTINGS_VIEWS } from '../lib/nav.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from './Icon.jsx';
import { approvalHealth } from '../lib/model.js';
import { can, visiblePipelineKeys } from '../lib/perms.js';
import { useAuth } from '../context/AuthContext.jsx';
import { viewAs } from '../lib/api.js';

export function Sidebar() {
  const { doc, view, setView, setExpandedId, me } = useLedger();
  const { openModal } = useUI();
  const dialog = useDialog();
  const { gated, email, signOut } = useAuth();
  const { prefs } = usePrefs();
  const [pipesOpen, setPipesOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('ops_sidebar_collapsed') === '1'; } catch { return false; } });
  // Phones: the sidebar is an off-canvas drawer opened by the top-left menu button.
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(max-width: 860px)').matches);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    if (!window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 860px)');
    const on = () => { setMobile(mq.matches); if (!mq.matches) setDrawer(false); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => { document.body.classList.toggle('drawer-on', drawer); return () => document.body.classList.remove('drawer-on'); }, [drawer]);
  useEffect(() => {
    if (!drawer) return undefined;
    const k = e => { if (e.key === 'Escape') setDrawer(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [drawer]);
  const toggleCollapsed = () => setCollapsed(v => { const n = !v; try { localStorage.setItem('ops_sidebar_collapsed', n ? '1' : '0'); } catch { /* private mode */ } return n; });
  const c = can(me);
  const pipeKeys = visiblePipelineKeys(doc, me);

  const counts = {};
  for (const p of doc.projects) counts[p.pipeline] = (counts[p.pipeline] || 0) + 1;
  const openTasks = doc.tasks.filter(t => t.status !== 'done').length;
  const approvalsAttention = (doc.approvals || []).filter(a => approvalHealth(a).attention).length;

  const pipeActive = pipeKeys.includes(view) || view === 'all';
  const go = key => { setView(key); setExpandedId(null); setDrawer(false); };
  const Tab = ({ k, icon, label, badge, on }) => (
    <button className={'tab' + ((on || [k]).includes(view) ? ' active' : '')} onClick={() => go(k)} aria-label={isCollapsed ? label : undefined}>
      <span className="tab-ic"><Icon name={icon} /></span><span className="tab-label">{label}</span>
      {badge != null && <span className="badge">{badge}</span>}
    </button>
  );

  const isCollapsed = collapsed && !mobile;
  // Every entry the person may see, keyed by id — they put these in their own order (and hide some) from "Customise sidebar".
  const entries = {
    dashboard: <Tab k="dashboard" icon="grid" label="Dashboard" badge={doc.projects.length} />,
    pipelines: (
      <>
          <button className={'tab tab-acc' + (pipeActive && !pipesOpen ? ' active' : '')} aria-expanded={pipesOpen} aria-controls="pipelines-list"
            onClick={() => setPipesOpen(o => !o)} aria-label={isCollapsed ? 'Pipelines' : undefined}>
            <span className="tab-ic"><Icon name="layers" /></span><span className="tab-label">Pipelines</span>
            <span className="badge">{pipeKeys.length}</span>
          </button>
          {pipesOpen && (
            <div className="acc-list" id="pipelines-list">
              <Tab k="all" icon="list" label="All projects" badge={doc.projects.length} />
              {pipeKeys.map(k => (
                <Tab key={k} k={k} icon={doc.pipelines[k].icon || 'building'} label={doc.pipelines[k].label} badge={counts[k] || 0} />
              ))}
              {c.pipelines && (
                <button className="tab tab-add" onClick={() => openModal('section', { editKey: null })} title="Add a new pipeline">
                  <Icon name="plus" /> <span className="tab-label">Pipeline</span>
                </button>
              )}
            </div>
          )}
      </>
    ),
    board: <Tab k="board" icon="board" label="Todo" badge={openTasks || null} />,
    meetings: c.meetings !== 'none' ? <Tab k="meetings" icon="calendar" label="Meetings & Visits" badge={doc.meetings.length || null} /> : null,
    people: <Tab k={c.people !== 'none' ? 'people' : 'team'} on={PEOPLE_VIEWS} icon="user" label="People & Team" badge={c.people !== 'none' ? (doc.people.length || null) : null} />,
    followups: (c.manageApprovals || (doc.approvals || []).length > 0) ? <Tab k="followups" icon="check" label="Follow-ups" badge={approvalsAttention || null} /> : null,
    report: <Tab k="report" icon="clock" label="Daily Report" badge={null} />,
    settings: <Tab k="connectors" on={SETTINGS_VIEWS} icon="gear" label="Settings" badge={null} />,
  };
  const available = availableNav(c, doc);
  const { order } = arrangeNav(available);

  return (
    <>
    <button className="menu-btn" onClick={() => setDrawer(true)} aria-label="Open menu" aria-expanded={drawer}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></svg>
    </button>
    {drawer && <div className="drawer-back" onClick={() => setDrawer(false)} />}
    <nav className={'tabs' + (isCollapsed ? ' collapsed' : '') + (drawer ? ' drawer-open' : '')}>
      <div className="side-brand">
        <div className="side-brand-name"><img className="brand-logo" src="/logo.svg" alt="" width="26" height="26" />ledgeop</div>
        <button className="drawer-close" onClick={() => setDrawer(false)} aria-label="Close menu">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></svg>
        </button>
        <button className="side-toggle" onClick={toggleCollapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><line x1="9" y1="4" x2="9" y2="20" /></svg>
        </button>
      </div>

      <div className="tabs-row">
        {order.map(id => <Fragment key={id}>{entries[id]}</Fragment>)}
      </div>

      <div className="side-user">
        {me?.canSwitch && (
          me.viewAs
            ? <button className="btn-ghost side-switch on" onClick={() => { viewAs.set(null); window.location.reload(); }} title="Go back to your Admin rights">
                <Icon name="arrow" /> <span className="tab-label">Back to Admin (now: {me.roleLabel})</span>
              </button>
            : <Select className="side-viewas" aria-label="Use the app as another role" value="" title="Use the app exactly as someone in another role would see it"
                onChange={e => { if (e.target.value) { viewAs.set(e.target.value); window.location.reload(); } }}>
                <option value="">View as…</option>
                {(me.viewRoles && me.viewRoles.length ? me.viewRoles : [{ key: 'manager', label: 'Manager' }, { key: 'developer', label: 'Developer' }, { key: 'intern', label: 'Intern' }]).map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
              </Select>
        )}
        {gated && (me?.email || email) && <div className="side-user-id" title={me?.email || email}>{me?.name || me?.email || email}{me?.viewAs ? ' · as ' + me.roleLabel : ''}</div>}
        <div className="side-user-btns">
          <a className="btn-ghost" href="/?home=1" title="Go to the home page"><Icon name="home" /> <span className="tab-label">Home</span></a>
          {gated && <button className="btn-ghost" onClick={async () => { if (await dialog.confirm({ title: 'Sign out?', message: 'You will need to sign in with Google again on this device.', confirmLabel: 'Sign out' })) signOut(); }} title="Sign out"><Icon name="logout" /> <span className="tab-label">Sign out</span></button>}
        </div>
      </div>

    </nav>
    </>
  );
}
