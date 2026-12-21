// Live voice dialog. Browser speech recognition stays in the browser; the optional Whisper
// fallback uploads a recording only after the user explicitly starts and stops it.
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
  'service-not-allowed': 'The browser speech recognition service is unavailable or blocked. Try Chrome or use the explicit Whisper fallback.',
  'audio-capture': 'No usable microphone was found. Check that a microphone is connected and available.',
  'no-speech': 'No speech detected. Tap the microphone to try again.',
  network: 'The browser recognition service reported a network error. Check your connection or use the explicit Whisper fallback.',
  'language-not-supported': 'This browser recognition service does not support the selected language.',
  aborted: 'Recognition was interrupted.',
};
const NO_LIVE = ['network', 'service-not-allowed', 'language-not-supported'];
const recognitionError = e => ERRORS[e] || `Speech recognition failed (${e || 'unknown error'}). Try again or use the explicit Whisper fallback.`;
const langName = l => (l === 'hi-IN' ? 'Hindi' : 'English (India)');

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error('Could not read audio.'));
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.readAsDataURL(blob);
  });
}

function DictateOverlay({ mode, initial = '', onDone }) {
  const { doc, applyVoiceAction } = useLedger();
  const { closeVoice } = useUI();
  const toast = useToast();
  const assistant = mode === 'assistant';

  const [text, setTextState] = useState(initial);
  const [live, setLive] = useState('');
  const [status, setStatusState] = useState({ text: 'Ready to listen.', cls: '' });
  const [listening, setListening] = useState(false);
  const [whisperRec, setWhisperRec] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const speakTimer = useRef(null);

  const textRef = useRef(initial);
  const setText = v => { textRef.current = v; setTextState(v); };
  const setStatus = (t, cls) => setStatusState({ text: t, cls: cls || '' });
  const S = useRef({
    recognition: null, listening: false, starting: false, manualStop: false, stopMessage: '', errorMessage: '',
    sessionFinals: new Set(), language: 'en-IN',
    fbRecorder: null, fbStream: null, fbCancelled: false, fbPending: false, fbStarting: false,
    doneRequested: false, closing: false, silenceTimer: null, silentEnds: 0, lastError: '', vadStop: null,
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
        if (s.fbPending) { s.fbPending = false; A.current.startWhisperRecording(); }
        else {
          setStatus(s.stopMessage);
          if (s.doneRequested) { s.doneRequested = false; A.current.done(); }
        }
      }
    } else {
      s.manualStop = false; setListening(false); setStatus(s.stopMessage);
    }
  };

  A.current.startCapture = () => {
    const s = S.current;
    if (typeof SpeechRecognition !== 'function') { setStatus('Browser speech recognition is not supported. Use the explicit Whisper fallback or try Chrome.', 'bad'); return; }
    if (s.listening || s.starting) return;
    if (s.fbStarting || s.fbRecorder || s.fbPending) { setStatus('Stop or cancel the Whisper fallback before starting browser recognition.', 'warn'); return; }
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
          if (ev.error !== 'aborted' && !NO_LIVE.includes(ev.error)) setStatus(msg, ev.error === 'no-speech' ? 'warn' : 'bad');
        };
        rec.onend = () => {
          const wasManual = s.manualStop, wasDone = s.doneRequested;
          s.listening = false; s.starting = false; setListening(false); setLive('');
          if (s.closing) return;
          if (s.fbPending) { s.fbPending = false; A.current.startWhisperRecording(); return; }
          if (s.manualStop) { s.manualStop = false; setStatus(s.stopMessage); }
          else if (s.errorMessage && !NO_LIVE.includes(s.lastError)) setStatus(s.errorMessage, s.errorMessage.indexOf('No speech detected') === 0 ? 'warn' : 'bad');
          if (s.doneRequested) { s.doneRequested = false; A.current.done(); return; }
          if (wasManual || wasDone) return;
          // The browser ended recognition on its own (silence/timeout).
          const hadText = textRef.current.trim().length > 0;
          const fatal = ['not-allowed', 'audio-capture'].includes(s.lastError);
          if (hadText) { clearTimeout(s.silenceTimer); A.current.done(); return; }
          if (NO_LIVE.includes(s.lastError)) { A.current.startWhisperRecording({ auto: true }); return; }   // e.g. Brave has no speech service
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

  // Records with automatic stop: sends after ~1.8s of silence following speech, gives up after 8s of nothing.
  const startVad = (stream, recorder) => {
    const s = S.current;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const an = ctx.createAnalyser(); an.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const t0 = Date.now();
    let heard = false, lastVoice = t0;
    const stop = giveUp => {
      if (s.vadStop) s.vadStop();
      if (giveUp) s.fbCancelled = true;
      try { recorder.stop(); } catch { /* ignore */ }
      if (giveUp) { toast('Didn’t hear anything — try again.'); closeVoice(); }
    };
    const id = setInterval(() => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const d = (buf[i] - 128) / 128; sum += d * d; }
      const loud = Math.sqrt(sum / buf.length) > 0.03;
      const now = Date.now();
      setSpeaking(loud);
      if (loud) { heard = true; lastVoice = now; }
      if (heard && now - lastVoice > 1800) stop(false);
      else if (!heard && now - t0 > 8000) stop(true);
      else if (now - t0 > 60000) stop(false);
    }, 100);
    s.vadStop = () => { clearInterval(id); try { ctx.close(); } catch { /* ignore */ } s.vadStop = null; };
  };

  /* ── Whisper fallback ── */
  A.current.cancelWhisper = () => {
    const s = S.current;
    s.fbCancelled = true;
    if (s.vadStop) s.vadStop();
    if (s.fbRecorder && s.fbRecorder.state !== 'inactive') { try { s.fbRecorder.stop(); } catch { /* ignore */ } }
    if (s.fbStream) s.fbStream.getTracks().forEach(t => t.stop());
    s.fbRecorder = null; s.fbStream = null;
    setWhisperRec(false);
  };

  A.current.startWhisper = () => {
    const s = S.current;
    if (s.fbPending) { setStatus('The Whisper transcription is still in progress.', 'warn'); return; }
    if (s.listening || s.starting) { s.fbPending = true; A.current.stopCapture('Switching to the explicitly selected Whisper fallback…'); return; }
    A.current.startWhisperRecording();
  };

  A.current.startWhisperRecording = async (opts = {}) => {
    const s = S.current;
    if (s.closing || s.fbStarting || s.fbRecorder || s.fbPending) return;
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) || typeof MediaRecorder === 'undefined') {
      setStatus('Whisper fallback needs microphone access and MediaRecorder support in this browser.', 'bad'); return;
    }
    s.fbCancelled = false; s.fbStarting = true;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) {
      s.fbStarting = false;
      if (s.closing || s.fbCancelled) return;
      setStatus(e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError'
        ? 'Microphone permission was denied for the Whisper fallback. Allow access and try again.'
        : e.name === 'NotFoundError' || e.name === 'DevicesNotFoundError'
          ? 'No microphone is available for the Whisper fallback.'
          : 'Could not access the microphone for the Whisper fallback: ' + e.message, 'bad');
      return;
    }
    s.fbStarting = false;
    if (s.closing || s.fbCancelled) { stream.getTracks().forEach(t => t.stop()); return; }
    let recorder;
    try { recorder = new MediaRecorder(stream); }
    catch (e) { stream.getTracks().forEach(t => t.stop()); setStatus('Could not start the Whisper fallback recorder: ' + e.message, 'bad'); return; }
    const chunks = [];
    s.fbStream = stream; s.fbRecorder = recorder;
    recorder.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    recorder.onstop = async () => {
      if (s.vadStop) s.vadStop();
      stream.getTracks().forEach(t => t.stop());
      s.fbStream = null; s.fbRecorder = null;
      if (s.closing) return;
      setWhisperRec(false); setBusy(false);
      if (s.fbCancelled) return;
      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
      if (!blob.size) { setStatus('No audio was captured. Nothing was uploaded.', 'warn'); return; }
      s.fbPending = true; setBusy(true);
      setStatus('Uploading your recording to the configured transcription provider…', 'warn');
      try {
        const audio = await blobToBase64(blob);
        const r = await api('/api/voice', { method: 'POST', body: { mode: 'transcribe', audio, mimeType: blob.type || 'audio/webm' } });
        if (!r.ok) throw new Error(voiceApiError(r.status, r.data.error));
        if (s.closing) return;
        if (r.data.text) { appendFinal(r.data.text); setStatus('Transcribed.', 'ok'); s.fbPending = false; A.current.done(); return; }
        else setStatus('No speech was detected in the recording.', 'warn');
      } catch (e) { if (!s.closing) setStatus('Whisper fallback failed: ' + e.message, 'bad'); }
      finally { s.fbPending = false; if (!s.closing) setBusy(false); }
    };
    try {
      recorder.start();
      if (opts.auto) startVad(stream, recorder);
      setWhisperRec(true); setListening(false);
      setStatus(opts.auto ? 'Listening…' : 'Recording. Tap the blob to stop and send.', 'ok');
    } catch (e) {
      stream.getTracks().forEach(t => t.stop());
      s.fbRecorder = null; s.fbStream = null;
      setStatus('Could not record audio for the Whisper fallback: ' + e.message, 'bad');
    }
  };

  /* ── finish ── */
  A.current.done = async () => {
    const s = S.current;
    clearTimeout(s.silenceTimer);
    if (s.fbRecorder || s.fbStarting || s.fbPending) { setStatus('Stop or cancel the Whisper recording and wait for transcription before continuing.', 'warn'); return; }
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
    if (typeof SpeechRecognition !== 'function') setStatus('This browser has no live speech recognition. Tap the blob to record, tap again to send (uses the server’s Whisper). Chrome works best.', 'bad');
    const t = setTimeout(() => { if (typeof SpeechRecognition === 'function') A.current.startCapture(); }, 150);
    return () => {
      clearTimeout(t); clearTimeout(speakTimer.current); clearTimeout(s.silenceTimer);
      s.closing = true;
      if (s.recognition) { try { s.recognition.abort(); } catch { /* ignore */ } }
      A.current.cancelWhisper();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Tap the blob: pause/resume listening — or, where live recognition is missing, record/send with Whisper.
  const toggleListen = () => {
    const x = S.current;
    if (typeof SpeechRecognition !== 'function') {
      if (x.fbRecorder) { setStatus('Sending recording…', 'warn'); try { x.fbRecorder.stop(); } catch { /* ignore */ } }
      else A.current.startWhisper();
      return;
    }
    if (x.listening || x.starting) A.current.stopCapture(); else A.current.startCapture();
  };

  return (
    <div className="vo-overlay" role="dialog" aria-modal="true" aria-label={assistant ? 'Voice assistant' : 'Voice dictation'}
      onClick={e => { if (e.target === e.currentTarget) closeVoice(); }}>
      <div className="vo-stage">
        <button className={'vo-blob' + (listening || whisperRec ? ' on' : '') + (speaking ? ' talk' : '') + (busy ? ' think' : '')}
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
