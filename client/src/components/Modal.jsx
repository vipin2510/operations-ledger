import { useEffect, useRef } from 'react';
import { Icon } from './Icon.jsx';

// Overlay + dialog shell. Clicking the dark backdrop (not a drag that ends there) closes it.
export function Modal({ onClose, maxWidth, children }) {
  const downOnOverlay = useRef(false);
  return (
    <div
      className="modal-overlay"
      onMouseDown={e => { downOnOverlay.current = e.target === e.currentTarget; }}
      onClick={e => { if (downOnOverlay.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal" role="dialog" aria-modal="true" style={maxWidth ? { maxWidth } : undefined}>
        {children}
      </div>
    </div>
  );
}

export function ModalHead({ eyebrow, title, onClose }) {
  return (
    <div className="modal-head">
      <div>
        <div className="modal-eyebrow">{eyebrow}</div>
        <div className="modal-title">{title}</div>
      </div>
      <button className="modal-close" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
    </div>
  );
}

// Focus an element when a modal opens.
export function useAutoFocus() {
  const ref = useRef(null);
  useEffect(() => { const t = setTimeout(() => ref.current?.focus(), 50); return () => clearTimeout(t); }, []);
  return ref;
}

// Enter inside a form field saves the form — but only for a plain text box. Pickers and dropdowns (our Select, the people picker,
// anything with a suggestion list) use Enter for themselves, so it must never also submit the form.
export const enterToSave = save => e => {
  if (e.key !== 'Enter' || e.defaultPrevented || (e.nativeEvent && e.nativeEvent.isComposing)) return;
  const t = e.target;
  if (t.tagName !== 'INPUT' || t.list || t.getAttribute('role') === 'combobox' || t.closest('[role="combobox"], [role="listbox"], .picker')) return;
  e.preventDefault(); save();
};
