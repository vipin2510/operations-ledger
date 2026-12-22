// Themed replacements for window.confirm / window.prompt.
//   const dialog = useDialog();
//   if (await dialog.confirm({ title, message, confirmLabel, danger })) …
//   const text = await dialog.prompt({ title, message, placeholder, required, multiline });  // string, or null if cancelled
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const DialogCtx = createContext(null);

// Without a provider (isolated renders) fall back to the browser's own dialogs.
const fallback = {
  confirm: async o => (typeof window !== 'undefined' && window.confirm ? window.confirm(o.message || o.title) : false),
  prompt: async o => (typeof window !== 'undefined' && window.prompt ? window.prompt(o.message || o.title, o.defaultValue || '') : null),
};
export const useDialog = () => useContext(DialogCtx) || fallback;

export function DialogProvider({ children }) {
  const [dlg, setDlg] = useState(null);       // { kind, ...options, resolve }
  const [text, setText] = useState('');
  const [touched, setTouched] = useState(false);
  const inputRef = useRef(null);

  const open = useCallback((kind, o) => new Promise(resolve => {
    setText(o.defaultValue || ''); setTouched(false);
    setDlg({ kind, ...o, resolve });
  }), []);
  const api = useMemo(() => ({
    confirm: o => open('confirm', o || {}),
    prompt: o => open('prompt', o || {}),
  }), [open]);

  const close = useCallback(result => { setDlg(d => { if (d) d.resolve(result); return null; }); }, []);
  const cancel = useCallback(() => close(dlg && dlg.kind === 'confirm' ? false : null), [close, dlg]);
  const submit = () => {
    if (!dlg) return;
    if (dlg.kind === 'confirm') { close(true); return; }
    if (dlg.required && !text.trim()) { setTouched(true); return; }
    close(text);
  };

  useEffect(() => {
    if (!dlg) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); cancel(); }
      else if (e.key === 'Enter' && !(dlg.multiline && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); e.stopPropagation(); submit(); }
    };
    document.addEventListener('keydown', onKey, true);
    const t = setTimeout(() => inputRef.current && inputRef.current.focus(), 30);
    return () => { document.removeEventListener('keydown', onKey, true); clearTimeout(t); };
  });

  const invalid = dlg && dlg.kind === 'prompt' && dlg.required && touched && !text.trim();
  return (
    <DialogCtx.Provider value={api}>
      {children}
      {dlg && (
        <div className="modal-overlay dlg-overlay" onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
          <div className="modal dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title">
            <div className="modal-body dlg-body">
              <div className="dlg-title" id="dlg-title">{dlg.title || (dlg.kind === 'confirm' ? 'Are you sure?' : 'Enter a value')}</div>
              {dlg.message && <div className="dlg-msg">{dlg.message}</div>}
              {dlg.kind === 'prompt' && (dlg.multiline
                ? <textarea ref={inputRef} className={'field-textarea' + (invalid ? ' invalid' : '')} rows={3} value={text} placeholder={dlg.placeholder || ''} onChange={e => setText(e.target.value)} />
                : <input ref={inputRef} className={'field-input' + (invalid ? ' invalid' : '')} value={text} placeholder={dlg.placeholder || ''} maxLength={300} onChange={e => setText(e.target.value)} />)}
              {invalid && <div className="dlg-err">This is required.</div>}
            </div>
            <div className="modal-foot">
              <button className="btn-ghost" onClick={cancel}>{dlg.cancelLabel || 'Cancel'}</button>
              <button ref={dlg.kind === 'confirm' ? inputRef : undefined} className={dlg.danger ? 'btn-danger' : 'btn-primary'} onClick={submit}>{dlg.confirmLabel || (dlg.kind === 'confirm' ? 'Confirm' : 'OK')}</button>
            </div>
          </div>
        </div>
      )}
    </DialogCtx.Provider>
  );
}
