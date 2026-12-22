// Live voice dialog. Speech-to-text is the browser's own SpeechRecognition — no audio ever leaves the browser.
//   mode 'dictate'  → onDone(text) writes the transcript into a field.
//   mode 'assistant' → the transcript is sent to the AI and applied as a ledger action.
import { useEffect, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, voiceApiError } from '../lib/api.js';
import { today } from '../lib/format.js';
import { ChatOverlay } from './ChatOverlay.jsx';

const SpeechRecognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

const ERRORS = {
  'not-allowed': 'Microphone permission was denied. Allow microphone access in browser settings and try again.',
  'service-not-allowed': 'The browser speech recognition service is unavailable or blocked. Try Chrome or Edge.',
  'audio-capture': 'No usable microphone was found. Check that a microphone is connected and available.',
  'no-speech': 'No speech detected. Tap the microphone to try again.',
  network: 'The browser recognition service reported a network error. Check your connection, or use Chrome or Edge (Brave blocks the speech service).',
  'language-not-supported': 'This browser recognition service does not support the selected language.',
  aborted: 'Recognition was interrupted.',
};
const recognitionError = e => ERRORS[e] || `Speech recognition failed (${e || 'unknown error'}). Try again.`;
const langName = l => (l === 'hi-IN' ? 'Hindi' : 'English (India)');

function DictateOverlay({ mode, initial = '', onDone }) {
  const { doc, applyVoiceAction } = useLedger();
  const { closeVoice } = useUI();
  const toast = useToast();
  const assistant = mode === 'assistant';

  const [text, setTextState] = useState(initial);
  const [live, setLive] = useState('');
  const [status, setStatusState] = useState({ text: 'Ready to listen.', cls: '' });
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const speakTimer = useRef(null);

  const textRef = useRef(initial);
  const setText = v => { textRef.current = v; setTextState(v); };
  const setStatus = (t, cls) => setStatusState({ text: t, cls: cls || '' });
  const S = useRef({
    recognition: null, listening: false, starting: false, manualStop: false, stopMessage: '', errorMessage: '',
    sessionFinals: new Set(), language: 'en-IN',
    doneRequested: false, closing: false, silenceTimer: null, silentEnds: 0, lastError: '',
  });
  const A = useRef({});   // always-latest functions, so long-lived handlers never go stale

  const appendFinal = t => {
    const f = String(t || '').trim();
    if (!f) return;
    setText((textRef.current.trim() ? textRef.current.trim() + ' ' : '') + f);
    setLive('');
  };

  /* ── browser recognition ── */
  A.current.stopCapture = message => {
    const s = S.current;
    s.manualStop = true;
    s.stopMessage = message || 'Stopped. Your transcript is kept; tap the microphone to resume.';
    if (s.recognition && (s.listening || s.starting)) {
      setStatus('Stopping listening…', 'warn');
      try { s.recognition.stop(); }
      catch {
        s.listening = false; s.starting = false; setListening(false);
        setStatus(s.stopMessage);
        if (s.doneRequested) { s.doneRequested = false; A.current.done(); }
      }
    } else {
      s.manualStop = false; setListening(false); setStatus(s.stopMessage);
    }
  };

  A.current.startCapture = () => {
    const s = S.current;
    if (typeof SpeechRecognition !== 'function') { setStatus('This browser has no speech recognition. Use Chrome or Edge.', 'bad'); return; }
    if (s.listening || s.starting) return;
    if (!s.recognition) {
      try {
        const rec = new SpeechRecognition();
        rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1; rec.lang = s.language;
        rec.onstart = () => {
          s.starting = false; s.listening = true; s.manualStop = false; s.errorMessage = '';
          setListening(true); setStatus(`Listening in ${langName(s.language)}…`, 'ok');
        };
        rec.onresult = ev => {
          let interim = '';
          for (let i = 0; i < ev.results.length; i++) {
            const r = ev.results[i];
            const t = r && r[0] ? r[0].transcript : '';
            if (r.isFinal) {
              if (i >= ev.resultIndex && !s.sessionFinals.has(i)) { s.sessionFinals.add(i); appendFinal(t); }
            } else interim += t;
          }
          setLive(interim);
          setSpeaking(true); clearTimeout(speakTimer.current); speakTimer.current = setTimeout(() => setSpeaking(false), 700);
          s.silentEnds = 0;
          // Stopped talking for ~2s with something captured → finish automatically.
          clearTimeout(s.silenceTimer);
          s.silenceTimer = setTimeout(() => { if (textRef.current.trim()) A.current.done(); }, 2000);
        };
        rec.onerror = ev => {
          const msg = recognitionError(ev.error);
          s.errorMessage = msg; s.lastError = ev.error;
          if (ev.error !== 'aborted') setStatus(msg, ev.error === 'no-speech' ? 'warn' : 'bad');
        };
        rec.onend = () => {
          const wasManual = s.manualStop, wasDone = s.doneRequested;
          s.listening = false; s.starting = false; setListening(false); setLive('');
          if (s.closing) return;
          if (s.manualStop) { s.manualStop = false; setStatus(s.stopMessage); }
          else if (s.errorMessage) setStatus(s.errorMessage, s.errorMessage.indexOf('No speech detected') === 0 ? 'warn' : 'bad');
          if (s.doneRequested) { s.doneRequested = false; A.current.done(); return; }
          if (wasManual || wasDone) return;
          // The browser ended recognition on its own (silence/timeout).
          const hadText = textRef.current.trim().length > 0;
          const fatal = ['not-allowed', 'audio-capture'].includes(s.lastError);
          if (hadText) { clearTimeout(s.silenceTimer); A.current.done(); return; }
          if (['network', 'service-not-allowed', 'language-not-supported'].includes(s.lastError)) return;   // the browser's speech service is unavailable — the error message stays on screen
          if (fatal) return;
          if (++s.silentEnds >= 3) { toast('Didn’t hear anything — try again.'); closeVoice(); return; }
          setTimeout(() => { if (!s.closing && !s.listening && !s.starting) A.current.startCapture(); }, 250);
        };
        s.recognition = rec;
      } catch (e) { setStatus('Could not initialize browser speech recognition: ' + e.message, 'bad'); return; }
    }
    s.recognition.lang = s.language;
    s.sessionFinals = new Set();
    s.manualStop = false; s.errorMessage = ''; s.lastError = ''; s.starting = true;
    setStatus('Requesting microphone access…', 'warn');
    try { s.recognition.start(); }
    catch (e) {
      s.starting = false; setListening(false);
      setStatus(e.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow access in browser settings and try again.' : 'Could not start speech recognition: ' + e.message, 'bad');
    }
  };

  /* ── finish ── */
  A.current.done = async () => {
    const s = S.current;
    clearTimeout(s.silenceTimer);
    if (s.listening || s.starting) {
      if (s.doneRequested) return;
      s.doneRequested = true;
      A.current.stopCapture('Stopped. Capturing the final transcript…');
      return;
    }
    const t = textRef.current.trim();
    if (!t) { toast('Nothing to ' + (assistant ? 'run' : 'insert') + ' yet.'); return; }
    if (!assistant) { onDone && onDone(t); closeVoice(); return; }
    setBusy(true);
    try {
      const r = await api('/api/voice', { method: 'POST', body: { mode: 'command_text', text: t, context: { today: today(), projects: doc.projects.map(p => ({ name: p.name, pipeline: p.pipeline })) } } });
      if (!r.ok) throw new Error(voiceApiError(r.status, r.data.error || ('Service error (' + r.status + ').')));
      closeVoice();
      applyVoiceAction(r.data.action, t);
    } catch (e) { toast(e.message, 'error', 7000); setBusy(false); }
  };

  // Start listening as soon as the overlay opens; tear everything down when it goes away.
  useEffect(() => {
    const s = S.current;
    s.closing = false;
    if (typeof SpeechRecognition !== 'function') setStatus('This browser has no speech recognition. Use Chrome or Edge.', 'bad');
    const t = setTimeout(() => { if (typeof SpeechRecognition === 'function') A.current.startCapture(); }, 150);
    return () => {
      clearTimeout(t); clearTimeout(speakTimer.current); clearTimeout(s.silenceTimer);
      s.closing = true;
      if (s.recognition) { try { s.recognition.abort(); } catch { /* ignore */ } }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Tap the blob: pause / resume listening.
  const toggleListen = () => {
    const x = S.current;
    if (typeof SpeechRecognition !== 'function') return;
    if (x.listening || x.starting) A.current.stopCapture(); else A.current.startCapture();
  };

  return (
    <div className="vo-overlay" role="dialog" aria-modal="true" aria-label={assistant ? 'Voice assistant' : 'Voice dictation'}
      onClick={e => { if (e.target === e.currentTarget) closeVoice(); }}>
      <div className="vo-stage">
        <button className={'vo-blob' + (listening ? ' on' : '') + (speaking ? ' talk' : '') + (busy ? ' think' : '')}
          onClick={toggleListen} aria-label={listening ? 'Pause listening' : 'Start listening'}>
          <span className="vo-b vo-b3" /><span className="vo-b vo-b2" /><span className="vo-b vo-b1" />
        </button>
      </div>
      <div className="vo-transcript" aria-live="polite">
        <div className="vo-text">{text}{live && <span className="vo-live"> {live}</span>}</div>
        {status.cls === 'bad' && <div className="vo-err">{status.text}</div>}
      </div>
    </div>
  );
}

// Assistant mode is a hands-free chat; dictation mode (the mic buttons inside forms) keeps the simple overlay.
export function VoiceModal(props) {
  return props.mode === 'assistant' ? <ChatOverlay /> : <DictateOverlay {...props} />;
}
