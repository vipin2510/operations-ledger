import { createContext, useCallback, useContext, useRef, useState } from 'react';
import { IconDot } from '../components/Icon.jsx';

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const idRef = useRef(0);

  const remove = useCallback(id => {
    setItems(list => list.map(t => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setItems(list => list.filter(t => t.id !== id)), 220);
  }, []);

  const toast = useCallback((message, kind, ms, action) => {      // action: { label, onClick } — a button in the toast (for example Undo)
    const id = ++idRef.current;
    setItems(list => [...list, { id, message, kind, action }]);
    setTimeout(() => remove(id), ms || 3500);
  }, [remove]);

  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toast-stack">
        {items.map(t => (
          <div key={t.id} className={'toast' + (t.kind ? ' ' + t.kind : '') + (t.leaving ? ' leaving' : '')} onClick={() => remove(t.id)}>
            <IconDot name={t.kind === 'error' ? 'warn' : t.kind === 'success' ? 'check' : 'info'} size={15} />
            <span>{t.message}</span>
            {t.action && <button type="button" className="toast-act" onClick={e => { e.stopPropagation(); remove(t.id); t.action.onClick(); }}>{t.action.label}</button>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
