import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { can } from '../lib/perms.js';
import { People } from './People.jsx';
import { Team } from './Team.jsx';
import { WhatsAppTeam } from './Connectors.jsx';

// People & Team: one sidebar button, tabs inside. Contacts (the address book of clients and officials) is /people;
// the team tabs — structure, members, roles & access, chains — are /team (Admin and CEO).
export function PeopleHub() {
  const { view, setView, me } = useLedger();
  const c = can(me);
  const [sub, setSub] = useState('chart');          // chart | people | roles | chains — inside the team tabs
  const contacts = c.people !== 'none';
  const team = !!c.users;
  const tabs = [
    ...(contacts ? [['contacts', 'Contacts']] : []),
    ...(team ? [['chart', 'Structure'], ['people', 'Team members'], ['roles', 'Roles & access'], ['chains', 'Chains'], ['whatsapp', 'WhatsApp numbers']] : []),
  ];
  const cur = view === 'people' && contacts ? 'contacts' : sub;
  const pick = k => { if (k === 'contacts') setView('people'); else { setSub(k); setView('team'); } };
  return (
    <>
      <div className="dash-section-head"><div className="dash-section-title">People &amp; Team</div></div>
      {tabs.length > 1 && (
        <div className="tm-tabs" role="tablist">
          {tabs.map(([k, t]) => <button key={k} role="tab" aria-selected={cur === k} className={'tm-tab' + (cur === k ? ' on' : '')} onClick={() => pick(k)}>{t}</button>)}
        </div>
      )}
      {cur === 'contacts' ? <People /> : cur === 'whatsapp' ? <WhatsAppTeam /> : <Team embedded tab={sub} onTab={setSub} />}
    </>
  );
}
