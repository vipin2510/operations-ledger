// Which modal is open. `modal` is the single editor/dialog (project, section, task, meeting,
// person…); the notes importer and the voice dialog can stack on top of it.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useLedger } from './LedgerContext.jsx';

export const UICtx = createContext(null);
export const useUI = () => useContext(UICtx);

export function UIProvider({ children }) {
  const { blockers } = useLedger();
  const [modal, setModal] = useState(null);   // { type, ...props }
  const [notesOpen, setNotesOpen] = useState(false);
  const [voice, setVoice] = useState(null);   // { mode: 'assistant'|'dictate', initial, onDone }

  const openModal = useCallback((type, props) => setModal({ type, ...props }), []);
  const closeModal = useCallback(() => setModal(null), []);
  const openVoice = useCallback((mode, opts) => setVoice({ mode, ...opts }), []);
  const closeVoice = useCallback(() => setVoice(null), []);

  useEffect(() => { blockers.current = !!(modal || notesOpen || voice); }, [modal, notesOpen, voice, blockers]);

  // Esc closes the top-most dialog (voice → notes → modal).
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!voice && !notesOpen && !modal) return;
      e.preventDefault();      // Esc belongs to the dialog now — not to the browser (full screen, stop loading …)
      if (voice) setVoice(null);
      else if (notesOpen) setNotesOpen(false);
      else if (modal) setModal(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [voice, notesOpen, modal]);

  const value = useMemo(() => ({
    modal, openModal, closeModal, notesOpen, setNotesOpen, voice, openVoice, closeVoice,
  }), [modal, openModal, closeModal, notesOpen, voice, openVoice, closeVoice]);
  return <UICtx.Provider value={value}>{children}</UICtx.Provider>;
}
