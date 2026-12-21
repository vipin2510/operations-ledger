import { useUI } from '../context/UIContext.jsx';
import { Icon } from './Icon.jsx';

// Mic icon next to a text field: opens the dictation dialog, then writes the text back.
export function MicButton({ value, onText }) {
  const { openVoice } = useUI();
  return (
    <button type="button" className="mic-btn" title="Dictate"
      onClick={() => openVoice('dictate', { initial: value || '', onDone: onText })}><Icon name="mic" /></button>
  );
}
