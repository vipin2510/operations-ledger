import { useLedger } from '../context/LedgerContext.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { can } from '../lib/perms.js';
import { availableNav } from '../lib/nav.js';
import { Connectors } from './Connectors.jsx';
import { Shortcuts } from './Shortcuts.jsx';
import { Settings } from './Settings.jsx';
import { NavCustomize } from '../components/NavCustomize.jsx';

function SidebarSettings() {
  const { doc, me } = useLedger();
  const { prefs, setPref } = usePrefs();
  const toast = useToast();
  return (
    <div className="rp">
      <div className="dash-section-head"><div className="dash-section-title">Customise sidebar</div></div>
      <NavCustomize available={availableNav(can(me), doc)} nav={prefs.nav} onSave={v => { setPref({ nav: v }); toast('Sidebar saved.', 'success'); }} />
    </div>
  );
}

// Settings: one sidebar button, tabs inside. Each tab is its own address (/connectors, /shortcuts, /sidebar, /ai) so links and shortcuts keep working.
export function SettingsHub() {
  const { view, setView, me } = useLedger();
  const admin = !!can(me).users;
  const tabs = [['connectors', 'Connectors'], ['shortcuts', 'My shortcuts'], ['sidebar', 'Sidebar'], ...(admin ? [['ai', 'AI settings']] : [])];
  const cur = view === 'settings' ? 'connectors' : view;
  return (
    <>
      <div className="dash-section-head"><div className="dash-section-title">Settings</div></div>
      <div className="tm-tabs" role="tablist">
        {tabs.map(([k, t]) => <button key={k} role="tab" aria-selected={cur === k} className={'tm-tab' + (cur === k ? ' on' : '')} onClick={() => setView(k)}>{t}</button>)}
      </div>
      {cur === 'connectors' && <Connectors />}
      {cur === 'shortcuts' && <Shortcuts />}
      {cur === 'sidebar' && <SidebarSettings />}
      {cur === 'ai' && admin && <Settings />}
    </>
  );
}
