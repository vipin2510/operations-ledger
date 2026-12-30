import { useLedger } from '../context/LedgerContext.jsx';
import { can } from '../lib/perms.js';
import { Connectors } from './Connectors.jsx';
import { Shortcuts } from './Shortcuts.jsx';
import { Settings } from './Settings.jsx';

// Settings: one sidebar button, tabs inside. Each tab is its own address (/connectors, /shortcuts, /sidebar, /ai) so links and shortcuts keep working.
export function SettingsHub() {
  const { view, setView, me } = useLedger();
  const admin = !!can(me).users;
  const tabs = [['connectors', 'Connectors'], ['shortcuts', 'My shortcuts'], ...(admin ? [['ai', 'AI settings']] : [])];
  const cur = ['connectors', 'shortcuts', 'ai'].includes(view) ? view : 'connectors';
  return (
    <>
      <div className="dash-section-head"><div className="dash-section-title">Settings</div></div>
      <div className="tm-tabs" role="tablist">
        {tabs.map(([k, t]) => <button key={k} role="tab" aria-selected={cur === k} className={'tm-tab' + (cur === k ? ' on' : '')} onClick={() => setView(k)}>{t}</button>)}
      </div>
      {cur === 'connectors' && <Connectors />}
      {cur === 'shortcuts' && <Shortcuts />}
      {cur === 'ai' && admin && <Settings />}
    </>
  );
}
