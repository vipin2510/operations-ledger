import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from './Icon.jsx';
import { isPipeline } from '../lib/model.js';
import { can } from '../lib/perms.js';

function Fab({ slot, icon, label, hint, onClick }) {
  return (
    <button className={'fab fab-arm fab-' + slot} onClick={onClick} aria-label={label} title={label}>
      <span className="fab-icon"><Icon name={icon} /></span>
      <span className="fab-label"><strong>{label}</strong><small>{hint}</small></span>
    </button>
  );
}

// One round button in the bottom-right corner. Hover (or tap / focus) it and the actions fan out around it in a plus shape.
const SLOTS = ['up', 'left', 'right', 'down'];
export function FloatingActions() {
  const { doc, view, me } = useLedger();
  const c = can(me);
  const { openModal, setNotesOpen, openVoice } = useUI();
  const [open, setOpen] = useState(false);
  const run = fn => () => { setOpen(false); fn(); };

  const items = [
    c.createProject && { icon: 'plus', label: 'Add Project', hint: 'Create a new project', go: () => openModal('project', { pipeline: isPipeline(doc.pipelines, view) ? view : null }) },
    c.createTask && { icon: 'check', label: 'Add Task', hint: 'Anything to do — no project needed', go: () => openModal('task', {}) },
    c.createProject && { icon: 'list', label: 'Notes', hint: 'Turn pasted notes into projects', go: () => setNotesOpen(true) },
    { icon: 'mic', label: 'Voice', hint: 'Add or update by speaking', go: () => openVoice('assistant', {}) },
  ].filter(Boolean);

  return (
    <div className={'fab-menu' + (open ? ' open' : '')}
      onMouseLeave={() => setOpen(false)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      {items.map((it, i) => <Fab key={it.label} slot={SLOTS[i]} icon={it.icon} label={it.label} hint={it.hint} onClick={run(it.go)} />)}
      <button className="fab-hub" aria-label="Quick actions" aria-expanded={open}
        onMouseEnter={() => setOpen(true)} onFocus={() => setOpen(true)} onClick={() => setOpen(o => !o)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
