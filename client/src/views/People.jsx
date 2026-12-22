import { can } from '../lib/perms.js';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { Icon, IconDot } from '../components/Icon.jsx';

export function People() {
  const { doc, commit, whatsappTo, me } = useLedger();
  const edit = can(me).people === 'edit';
  const { openModal } = useUI();
  const dialog = useDialog();
  const people = [...doc.people].sort((a, b) => a.name.localeCompare(b.name));

  const del = async p => {
    if (!await dialog.confirm({ title: 'Delete this profile?', message: '"' + p.name + '" — tasks already assigned keep the name.', confirmLabel: 'Delete', danger: true })) return;
    commit(d => { d.people = d.people.filter(x => x.id !== p.id); });
  };

  return (
    <>
      <div className="dash-section-head"><div className="dash-section-title">People</div>{edit && <button className="btn-primary" onClick={() => openModal('person', {})}><Icon name="plus" /> Add Person</button>}</div>
      {people.length ? (
        <div className="meeting-grid">
          {people.map(p => {
            const lc = p.name.toLowerCase();
            const openTasks = doc.tasks.filter(t => t.status !== 'done' && (t.assignees || []).some(a => a.toLowerCase() === lc)).length;
            const projCount = doc.projects.filter(pr => (pr.assignee || '').toLowerCase() === lc || (pr.members || []).some(m => m.toLowerCase() === lc)).length;
            return (
              <div className="meeting-card" key={p.id}>
                <div className="meeting-head">
                  <div>
                    <div className="meeting-title">{p.name}{p.role && <> <span className="firm-chip">{p.role}</span></>}</div>
                    <div className="meeting-time">
                      {p.phone ? '📱 ' + p.phone : <span style={{ color: 'var(--ink-4)' }}>No WhatsApp number</span>}{p.email && ' · ' + p.email}
                    </div>
                    {p.note && <div className="meeting-time" style={{ color: 'var(--ink-3)', whiteSpace: 'pre-wrap' }}>{p.note}</div>}
                    <div className="meeting-time">{openTasks} open task{openTasks === 1 ? '' : 's'} · {projCount} project{projCount === 1 ? '' : 's'}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {p.phone && <button className="btn-secondary" title="Open WhatsApp" onClick={() => whatsappTo(p.name)}><IconDot name="whatsapp" size={14} color="#25D366" /> WhatsApp</button>}
                    {edit && <button className="chev" title="Edit" onClick={() => openModal('person', { editId: p.id })}><Icon name="pencil" /></button>}
                    {edit && <button className="chev" title="Delete" onClick={() => del(p)}><Icon name="trash" /></button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <div className="empty-icon"><Icon name="user" /></div>
          <h3>No people yet</h3>
          <p>Add the people you work with once — their WhatsApp number and role — then assign tasks and projects to them and message them in one tap.</p>
          {edit && <button className="btn-primary" onClick={() => openModal('person', {})}><Icon name="plus" /> Add Person</button>}
        </div>
      )}
    </>
  );
}
