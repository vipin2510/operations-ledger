// Listens for the person's own shortcuts and runs them. Renders nothing.
import { useEffect, useRef } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { usePrefs } from '../context/PrefsContext.jsx';
import { eventToCombo, shortcutActions } from '../lib/shortcuts.js';
import { isPipeline } from '../lib/model.js';

export function ShortcutKeys() {
  const { doc, view, setView, setExpandedId, me } = useLedger();
  const { openModal, setNotesOpen, openVoice } = useUI();
  const { prefs } = usePrefs();
  const ref = useRef({});
  ref.current = { doc, view, setView, setExpandedId, me, openModal, setNotesOpen, openVoice, shortcuts: prefs.shortcuts || [] };

  useEffect(() => {
    const onKey = e => {
      if (e.defaultPrevented || e.repeat || window.__capturingShortcut) return;
      const combo = eventToCombo(e);
      if (!combo) return;
      const x = ref.current;
      const hit = x.shortcuts.find(s => s.combo === combo);
      if (!hit) return;
      const allowed = shortcutActions(x.doc, x.me).some(a => a.id === hit.action);
      if (!allowed) return;
      e.preventDefault();
      const a = hit.action;
      if (a === 'chatbot') x.openVoice('assistant', {});
      else if (a === 'new_task') x.openModal('task', {});
      else if (a === 'new_project') x.openModal('project', { pipeline: isPipeline(x.doc.pipelines, x.view) ? x.view : null });
      else if (a === 'new_meeting') x.openModal('meeting', {});
      else if (a === 'notes') x.setNotesOpen(true);
      else if (a.startsWith('go:')) { x.setView(a.slice(3)); x.setExpandedId(null); window.scrollTo({ top: 0 }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
