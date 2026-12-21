import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from './Icon.jsx';
import { isPipeline } from '../lib/model.js';
import { can } from '../lib/perms.js';

function Fab({ primary, icon, emoji, label, hint, onClick }) {
  return (
    <button className={'fab' + (primary ? ' fab-primary' : '')} onClick={onClick} aria-label={label}>
      <span className="fab-icon">{icon ? <Icon name={icon} /> : <span className="fab-emoji">{emoji}</span>}</span>
      <span className="fab-label"><strong>{label}</strong><small>{hint}</small></span>
    </button>
  );
}

// Three icon buttons stacked in the bottom-right corner; hovering one expands it into a card.
export function FloatingActions() {
  const { doc, view, me } = useLedger();
  const c = can(me);
  const { openModal, setNotesOpen, openVoice } = useUI();
  return (
    <div className="fab-stack">
      {c.createProject && <Fab primary icon="plus" label="Add Project" hint="Create a new project"
        onClick={() => openModal('project', { pipeline: isPipeline(doc.pipelines, view) ? view : null })} />}
      {c.createTask && <Fab icon="check" label="Add Task" hint="Anything to do — no project needed" onClick={() => openModal('task', {})} />}
      {c.createProject && <Fab icon="list" label="Notes" hint="Turn pasted notes into projects" onClick={() => setNotesOpen(true)} />}
      <Fab icon="mic" label="Voice" hint="Add or update by speaking" onClick={() => openVoice('assistant', {})} />
    </div>
  );
}
