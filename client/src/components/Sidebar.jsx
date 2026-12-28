import { Fragment, useEffect, useRef, useState } from 'react';
import { usePrefs } from '../context/PrefsContext.jsx';
import { NavCustomize } from './NavCustomize.jsx';
import { arrangeNav } from '../lib/nav.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon } from './Icon.jsx';
import { today } from '../lib/format.js';
import { normalizeProject, approvalHealth } from '../lib/model.js';
import { can, visiblePipelineKeys } from '../lib/perms.js';
import { useAuth } from '../context/AuthContext.jsx';
import { viewAs } from '../lib/api.js';

export function Sidebar() {
  const { doc, commit, view, setView, setExpandedId, me } = useLedger();
  const { openModal } = useUI();
  const dialog = useDialog();
  const toast = useToast();
  const { gated, email, signOut } = useAuth();
  const fileRef = useRef(null);
  const { prefs, setPref } = usePrefs();
  const [customizing, setCustomizing] = useState(false);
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

  const exportJson = () => {
    try {
      const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `ops-ledger-${today()}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast(`Exported ${doc.projects.length} project${doc.projects.length === 1 ? '' : 's'}.`, 'success');
    } catch (e) { toast('Export failed: ' + e.message, 'error'); }
  };

  const importJson = file => {
    const reader = new FileReader();
    reader.onerror = () => toast('Could not read the file.', 'error');
    reader.onload = async e => {
      let data;
      try { data = JSON.parse(e.target.result); } catch { toast('Import failed — that file is not valid JSON.', 'error', 5000); return; }
      const list = Array.isArray(data) ? data : (data && Array.isArray(data.projects) ? data.projects : null);
      if (!list) { toast('Import failed — expected a projects array or an exported ledger file.', 'error', 5000); return; }
      const normalized = list.map(p => normalizeProject(p, doc.pipelines)).filter(Boolean);
      const dropped = list.length - normalized.length;
      if (!normalized.length) { toast(`No valid projects found in that file${dropped ? ` (${dropped} skipped)` : ''}.`, 'error', 5000); return; }
      const existing = new Set(doc.projects.map(p => p.id));
      const fresh = normalized.filter(p => !existing.has(p.id));
      if (!await dialog.confirm({ title: `Import ${fresh.length} new project${fresh.length === 1 ? '' : 's'}?`, message: `This merges with your existing data (matching IDs are kept as-is).${dropped ? ` ${dropped} invalid record${dropped === 1 ? '' : 's'} will be skipped.` : ''}`, confirmLabel: 'Import' })) return;
      commit(d => { d.projects.push(...fresh); });
      toast(`Imported ${fresh.length} project${fresh.length === 1 ? '' : 's'}${dropped ? `, skipped ${dropped}` : ''}.`, 'success', 5000);
    };
    reader.readAsText(file);
  };

  const counts = {};
  for (const p of doc.projects) counts[p.pipeline] = (counts[p.pipeline] || 0) + 1;
  const openTasks = doc.tasks.filter(t => t.status !== 'done').length;
  const approvalsAttention = (doc.approvals || []).filter(a => approvalHealth(a).attention).length;

  const pipeActive = pipeKeys.includes(view) || view === 'all';
  const go = key => { setView(key); setExpandedId(null); setDrawer(false); };
  const Tab = ({ k, icon, label, badge }) => (
    <button className={'tab' + (view === k ? ' active' : '')} onClick={() => go(k)} title={isCollapsed ? label : undefined}>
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
            onClick={() => setPipesOpen(o => !o)} title={isCollapsed ? 'Pipelines' : undefined}>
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
    meetings: c.meetings !== 'none' ? <Tab k="meetings" icon="calendar" label="Meetings" badge={doc.meetings.length || null} /> : null,
    people: c.people !== 'none' ? <Tab k="people" icon="user" label="People" badge={doc.people.length || null} /> : null,
    followups: (c.manageApprovals || (doc.approvals || []).length > 0) ? <Tab k="followups" icon="check" label="Follow-ups" badge={approvalsAttention || null} /> : null,
    report: <Tab k="report" icon="clock" label="Daily Report" badge={null} />,
    connectors: <Tab k="connectors" icon="layers" label="Connectors" badge={null} />,
    shortcuts: <Tab k="shortcuts" icon="target" label="My shortcuts" badge={null} />,
    team: <Tab k="team" icon="gear" label="Team & Roles" badge={null} />,
    settings: c.users ? <Tab k="settings" icon="spark" label="AI settings" badge={null} /> : null,
  };
  const available = Object.keys(entries).filter(id => entries[id]);
  const { order } = arrangeNav(available, prefs.nav);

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
        <button className="tab tab-custom" onClick={() => setCustomizing(true)} title="Put the sidebar in your own order">
          <span className="tab-ic"><Icon name="gear" /></span><span className="tab-label">Customise sidebar</span>
        </button>
      </div>

      <div className="side-user">
        {me?.canSwitch && (
          me.viewAs
            ? <button className="btn-ghost side-switch on" onClick={() => { viewAs.set(null); window.location.reload(); }} title="Go back to your Admin rights">
                <Icon name="arrow" /> <span className="tab-label">Back to Admin (now: {me.roleLabel})</span>
              </button>
            : <select className="side-viewas" aria-label="Use the app as another role" value="" title="Use the app exactly as someone in another role would see it"
                onChange={e => { if (e.target.value) { viewAs.set(e.target.value); window.location.reload(); } }}>
                <option value="">View as…</option>
                {(me.viewRoles && me.viewRoles.length ? me.viewRoles : [{ key: 'manager', label: 'Manager' }, { key: 'developer', label: 'Developer' }, { key: 'intern', label: 'Intern' }]).map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
              </select>
        )}
        {gated && (me?.email || email) && <div className="side-user-id" title={me?.email || email}>{me?.name || me?.email || email}{me?.viewAs ? ' · as ' + me.roleLabel : ''}</div>}
        <div className="side-user-btns">
          <a className="btn-ghost" href="/?home=1" title="Go to the home page"><Icon name="home" /> <span className="tab-label">Home</span></a>
          {gated && <button className="btn-ghost" onClick={async () => { if (await dialog.confirm({ title: 'Sign out?', message: 'You will need to sign in with Google again on this device.', confirmLabel: 'Sign out' })) signOut(); }} title="Sign out"><Icon name="logout" /> <span className="tab-label">Sign out</span></button>}
        </div>
      </div>

      {c.createProject && <div className="side-foot">
        <div className="side-foot-btns">
          <button className="btn-ghost" onClick={exportJson} title="Export all data as JSON"><Icon name="save" /> Export</button>
          <button className="btn-ghost" onClick={() => fileRef.current?.click()} title="Import data from JSON"><Icon name="arrow" /> Import</button>
          <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }}
            onChange={e => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; }} />
        </div>
      </div>}
    </nav>
    {customizing && <NavCustomize available={available} nav={prefs.nav} onSave={v => setPref({ nav: v })} onClose={() => setCustomizing(false)} />}
    </>
  );
}
