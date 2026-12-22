import { useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { Icon } from './Icon.jsx';
import { isPipeline } from '../lib/model.js';
import { can } from '../lib/perms.js';

const RADIUS = 132;       // px from the hub to each circle
// Spread n circles along a quarter circle: straight up (90°) round to straight left (180°).
const spot = (i, n) => {
  const deg = n === 1 ? 135 : 90 + (i * 90) / (n - 1);
  const r = (deg * Math.PI) / 180;
  return { dx: Math.round(RADIUS * Math.cos(r)), dy: Math.round(-RADIUS * Math.sin(r)) };
};

// One round button in the bottom-right corner. Hover (or tap / focus) it and the actions fan out along a quarter circle.
export function FloatingActions() {
  const { doc, view, me } = useLedger();
  const c = can(me);
  const { openModal, setNotesOpen, openVoice } = useUI();
  const [open, setOpen] = useState(false);
  const run = fn => () => { setOpen(false); fn(); };

  const items = [
    { icon: 'chat', label: 'Chatbot', hint: 'Talk or type — change many things at once', go: () => openVoice('assistant', {}) },
    c.createProject && { icon: 'plus', label: 'Add Project', hint: 'Create a new project', go: () => openModal('project', { pipeline: isPipeline(doc.pipelines, view) ? view : null }) },
    c.createTask && { icon: 'check', label: 'Add Task', hint: 'Anything to do — no project needed', go: () => openModal('task', {}) },
    c.meetings === 'edit' && { icon: 'calendar', label: 'Add Meeting', hint: 'Schedule a meeting', go: () => openModal('meeting', {}) },
    c.createProject && { icon: 'list', label: 'Notes', hint: 'Turn pasted notes into projects', go: () => setNotesOpen(true) },
  ].filter(Boolean);

  return (
    <div className={'fab-menu' + (open ? ' open' : '')}
      onMouseLeave={() => setOpen(false)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      {items.map((it, i) => {
        const { dx, dy } = spot(i, items.length);
        return (
          <button key={it.label} className="fab fab-arm" onClick={run(it.go)} aria-label={it.label} title={it.label}
            style={{ '--dx': dx + 'px', '--dy': dy + 'px', '--i': i }}>
            <span className="fab-icon"><Icon name={it.icon} /></span>
            <span className="fab-label"><strong>{it.label}</strong><small>{it.hint}</small></span>
          </button>
        );
      })}
      <button className="fab-hub" aria-label="Quick actions" aria-expanded={open}
        onMouseEnter={() => setOpen(true)} onFocus={() => setOpen(true)} onClick={() => setOpen(o => !o)}>
        <Icon name="plus" />
      </button>
    </div>
  );
}
