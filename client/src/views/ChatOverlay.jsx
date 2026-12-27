// Chatbot for the ledger, in two modes (switch at the top):
//   Voice — hands-free: listen → (you pause) → send to /api/chat → apply any ledger changes → speak the reply → listen again.
//   Chat  — type instead: same assistant, same changes, replies stay on screen (nothing is spoken or listened to).
// One message can carry several requests ("add X, assign Y, and note Z in my report") — every change is applied in order.
// Speech-to-text and text-to-speech both use the browser's own engines (Web Speech API: Chrome/Edge on
// desktop and Android) — no audio is uploaded anywhere. Tap the waves to pause, resume, or interrupt.
import { useEffect, useRef, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { api, voiceApiError } from '../lib/api.js';
import { today } from '../lib/format.js';
import { projectTasks } from '../lib/model.js';
import { Waves } from '../components/Waves.jsx';
import { Icon } from '../components/Icon.jsx';

const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
const FATAL = {
  'not-allowed': 'Microphone permission was denied. Allow microphone access in your browser settings, then tap the waves.',
  'audio-capture': 'No usable microphone was found. Connect one, then tap the waves.',
  network: 'This browser’s speech service isn’t reachable (Brave blocks it). Use Chrome or Edge, and check your internet.',
  'service-not-allowed': 'This browser blocks speech recognition. Use Chrome or Edge.',
  'language-not-supported': 'This browser doesn’t support the selected language for speech recognition.',
};
const UNSUPPORTED = 'This browser has no built-in speech recognition. Open the app in Chrome or Edge (desktop) or Chrome (Android).';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const MODE_KEY = 'ops_chat_mode';
const loadMode = () => { try { return localStorage.getItem(MODE_KEY) === 'voice' ? 'voice' : 'chat'; } catch { return 'chat'; } };
const SUGGESTIONS = [
  'What is due this week?',
  'Add a task “Call the DFO” for Friday and note it in my report',
  'Schedule a meeting with Vipin tomorrow 4pm about the Railtel project',
];

// A short human label for each change the assistant made, shown under its reply.
function actionLabel(a) {
  const q = v => (v ? '“' + v + '”' : '');
  switch (a.action) {
    case 'add_project': return 'Project added ' + q(a.name);
    case 'add_task': return 'Task added ' + q(a.title || a.name);
    case 'add_meeting': return 'Meeting added ' + q(a.title);
    case 'delete_task': return 'Task deleted ' + q(a.title);
    case 'update_task': return 'Task updated ' + q(a.title);
    case 'complete_task': return 'Task done ' + q(a.title);
    case 'log_followup': return 'Follow-up logged ' + q(a.title);
    case 'add_report': return 'Added to your report';
    default: return a.action;
  }
}

// A compact, phone-number-free snapshot of the ledger for the model.
function buildContext(doc, team, me, above) {
  return {
    today: today(),
    pipelines: Object.fromEntries(Object.entries(doc.pipelines).map(([k, p]) => [k, { label: p.label }])),
    projects: doc.projects.slice(0, 150).map(p => {
      const open = projectTasks(doc, p.id);
      return {
        name: p.name, pipeline: p.pipeline, client: p.client, value: p.value, status: p.status, assignee: p.assignee,
        openTasks: open.length, nextTask: open[0] ? { title: open[0].title, assignees: open[0].assignees, due: open[0].due } : null,
      };
    }),
    tasks: doc.tasks.filter(t => t.status !== 'done').slice(0, 80).map(t => ({ title: t.title, assignees: t.assignees, due: t.due, priority: t.priority, project: (doc.projects.find(p => p.id === t.projectId) || {}).name || null })),
    approvals: (doc.approvals || []).filter(a => a.stage !== 'done' && a.stage !== 'dropped').slice(0, 40).map(a => ({
      title: a.title, kind: a.kindLabel || a.kind, owner: a.owner, stage: a.stage, authority: a.authority, nextDate: a.nextDate, nextAction: a.nextAction,
      stuck: (a.blockers || []).filter(b => !b.resolvedAt).map(b => ({ what: b.text, with: b.with, toClear: b.owner })),
      papersNeeded: (a.papers || []).filter(p => p.state === 'needed').map(p => p.name),
    })),
    meetings: doc.meetings.filter(m => !m.done).slice(0, 20).map(m => ({ title: m.title, datetime: m.datetime, location: m.location })),
    people: doc.people.map(p => ({ name: p.name, role: p.role })),
    me: (me && me.name) || '',
    team: Array.isArray(team) ? team : [],
    above: Array.isArray(above) ? above : [],      // the organisation: the only people a task can be assigned to
  };
}

export function ChatOverlay() {
  const { doc, applyVoiceAction, team, me, above, refreshTeam } = useLedger();
  useEffect(() => { refreshTeam && refreshTeam(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const { closeVoice } = useUI();

  const [msgs, setMsgs] = useState([]);
  const [mode, setModeState] = useState(loadMode);       // voice | chat
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  const modeRef = useRef(mode);
  const [phase, setPhaseState] = useState('idle');     // idle | listening | thinking | speaking
  const [live, setLive] = useState('');
  const [err, setErr] = useState('');
  const logRef = useRef(null);
  const levelRef = useRef(0);

  const msgsRef = useRef([]);
  const phaseRef = useRef('idle');
  const docRef = useRef(doc);        docRef.current = doc;
  const teamRef = useRef(team);      teamRef.current = team;
  const meRef = useRef(me);          meRef.current = me;
  const aboveRef = useRef(above);    aboveRef.current = above;
  const applyRef = useRef(applyVoiceAction); applyRef.current = applyVoiceAction;
  const R = useRef({ closing: false, silent: 0, turn: 0, sess: null, rec: null, decay: null, utter: null, speakDone: null });
  const E = useRef({});

  const setPhase = p => { phaseRef.current = p; setPhaseState(p); };
  const addMsg = (role, content, did) => { msgsRef.current = [...msgsRef.current, { role, content, did }]; setMsgs(msgsRef.current); };

  /* ── listening ── */
  E.current.stopListening = () => {
    const r = R.current;
    if (r.sess) r.sess.cancelled = true;
    if (r.rec) { try { r.rec.abort(); } catch { /* ignore */ } r.rec = null; }
  };

  E.current.listen = () => {
    const r = R.current;
    if (r.closing || modeRef.current !== 'voice') return;
    E.current.stopListening();
    setErr(''); setLive('');
    if (!SR) { setErr(UNSUPPORTED); setPhase('idle'); return; }
    E.current.listenLive();
  };

  E.current.listenLive = () => {
    const r = R.current;
    const sess = { cancelled: false };
    r.sess = sess;
    let finalText = '', interim = '', errCode = '';
    const rec = new SR();
    rec.lang = 'en-IN'; rec.continuous = false; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onstart = () => { if (!sess.cancelled) { setPhase('listening'); levelRef.current = 0.12; } };
    rec.onresult = ev => {
      interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const t = res && res[0] ? res[0].transcript : '';
        if (res.isFinal) finalText += (finalText ? ' ' : '') + t.trim(); else interim += t;
      }
      levelRef.current = 0.45 + Math.random() * 0.45;     // pulse the waves as words arrive
      setLive([finalText, interim].filter(Boolean).join(' ').trim());
    };
    rec.onerror = ev => { errCode = ev.error || ''; };
    rec.onend = () => {
      if (r.rec === rec) r.rec = null;
      if (sess.cancelled || r.closing) return;
      const t = (finalText || interim).trim();
      if (t) { E.current.submit(t); return; }
      if (FATAL[errCode]) { setErr(FATAL[errCode]); setPhase('idle'); return; }
      if (errCode && errCode !== 'no-speech' && errCode !== 'aborted') { setErr('Speech recognition failed (' + errCode + '). Tap the waves to retry.'); setPhase('idle'); return; }
      if (++r.silent >= 4) { r.silent = 0; setPhase('idle'); return; }                  // nobody's talking → rest
      setTimeout(() => { if (!r.closing && !sess.cancelled) E.current.listen(); }, 200);
    };
    r.rec = rec;
    try { rec.start(); }
    catch (e) { r.rec = null; setErr('Could not start speech recognition: ' + e.message); setPhase('idle'); }
  };

  /* ── one conversational turn ── */
  E.current.submit = async text => {
    const r = R.current;
    const turn = ++r.turn;
    r.silent = 0;
    addMsg('user', text);
    setLive(''); setErr(''); setPhase('thinking');
    try {
      const res = await api('/api/chat', { method: 'POST', body: { messages: msgsRef.current.slice(-12).map(m => ({ role: m.role, content: m.content })), context: buildContext(docRef.current, teamRef.current, meRef.current, aboveRef.current) } });
      if (r.closing || turn !== r.turn) return;
      if (!res.ok) throw new Error(voiceApiError(res.status, res.data.error || ('Service error (' + res.status + ').')));
      const reply = String(res.data.reply || '').trim() || 'Done.';
      const actions = Array.isArray(res.data.actions) ? res.data.actions : [];
      for (const a of actions) {          // one at a time so each sees the previous change
        applyRef.current(a, text);
        await sleep(80);
        if (r.closing) return;
      }
      addMsg('assistant', reply, actions.map(actionLabel));
      if (modeRef.current === 'voice') E.current.speak(reply); else setPhase('idle');
    } catch (e) {
      if (r.closing || turn !== r.turn) return;
      setErr(e.message); setPhase('idle');
      msgsRef.current = msgsRef.current.slice(0, -1);      // drop the unanswered turn so the history stays well-formed
      setMsgs(msgsRef.current);
    }
  };

  E.current.speak = text => {
    const r = R.current;
    setPhase('speaking');
    let finished = false;
    const done = () => {
      if (finished) return; finished = true; r.speakDone = null;
      if (r.closing || phaseRef.current !== 'speaking') return;
      setPhase('idle');
      setTimeout(() => { if (!r.closing && phaseRef.current === 'idle') E.current.listen(); }, 250);
    };
    r.speakDone = done;
    const synth = typeof window !== 'undefined' && window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { setTimeout(done, Math.min(9000, 800 + text.length * 55)); return; }
    const u = new SpeechSynthesisUtterance(text.slice(0, 700));
    u.lang = /[\u0900-\u097F]/.test(text) ? 'hi-IN' : 'en-IN';
    const voice = synth.getVoices().find(v => v.lang && v.lang.toLowerCase().startsWith(u.lang.slice(0, 2).toLowerCase()));
    if (voice) u.voice = voice;
    u.onend = done; u.onerror = done;
    r.utter = u;
    synth.cancel(); synth.speak(u);
    setTimeout(done, 4000 + text.length * 90);        // some browsers never fire onend
  };

  /* ── switch between voice and chat ── */
  const setMode = m => {
    if (m === modeRef.current) return;
    const r = R.current;
    modeRef.current = m; setModeState(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ }
    setErr(''); setLive('');
    if (m === 'chat') {
      E.current.stopListening();
      r.speakDone = null;
      if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
      if (phaseRef.current !== 'thinking') setPhase('idle');
      setTimeout(() => inputRef.current && inputRef.current.focus(), 50);
    } else {
      if (!SR) setErr(UNSUPPORTED);
      r.silent = 0;
      if (phaseRef.current !== 'thinking') setTimeout(() => E.current.listen(), 100);
    }
  };
  const send = text => {
    const t = String(text == null ? draft : text).trim();
    if (!t || phaseRef.current === 'thinking') return;
    setDraft('');
    E.current.submit(t);
  };

  /* ── tap the waves ── */
  const tap = () => {
    const r = R.current;
    const p = phaseRef.current;
    if (p === 'speaking') { if (window.speechSynthesis) window.speechSynthesis.cancel(); r.speakDone = null; setPhase('idle'); E.current.listen(); }
    else if (p === 'listening') { E.current.stopListening(); setLive(''); setPhase('idle'); }
    else if (p === 'idle') { r.silent = 0; E.current.listen(); }
  };

  /* ── lifecycle ── */
  useEffect(() => {
    const r = R.current;
    r.closing = false;
    const t = setTimeout(() => { if (modeRef.current === 'voice') E.current.listen(); else if (inputRef.current) inputRef.current.focus(); }, 200);
    const decay = setInterval(() => { levelRef.current *= 0.85; }, 60);
    if (!SR && modeRef.current === 'voice') setErr(UNSUPPORTED);
    return () => {
      clearTimeout(t); clearInterval(decay);
      r.closing = true;
      E.current.stopListening();
      if (window.speechSynthesis) { try { window.speechSynthesis.cancel(); } catch { /* ignore */ } }
    };
  }, []);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [msgs, live]);

  const label = phase === 'listening' ? (live ? '' : 'Listening…')
    : phase === 'thinking' ? 'Thinking…'
      : phase === 'speaking' ? 'Speaking — tap to interrupt'
        : 'Tap the waves to talk';

  const chatMode = mode === 'chat';
  const thinking = phase === 'thinking';

  return (
    <div className={'vo-overlay chat' + (chatMode ? ' chat-typed' : '')} role="dialog" aria-modal="true" aria-label="Chatbot"
      onClick={e => { if (e.target === e.currentTarget || e.target === logRef.current) closeVoice(); }}>
      <div className="chat-top">
        <div className="chat-title"><Icon name="chat" /> Assistant</div>
        <div className="seg chat-seg" role="group" aria-label="Mode">
          <button className={!chatMode ? 'on' : ''} aria-pressed={!chatMode} onClick={() => setMode('voice')}><Icon name="mic" /> Voice</button>
          <button className={chatMode ? 'on' : ''} aria-pressed={chatMode} onClick={() => setMode('chat')}><Icon name="chat" /> Chat</button>
        </div>
        <button className="chat-x" onClick={closeVoice} aria-label="Close">✕</button>
      </div>

      <div className="chat-log" ref={logRef}>
        {msgs.length === 0 && !live && (
          <div className="chat-hello">
            <div>Ask about your projects, or tell me what to add or change — several things in one go is fine.</div>
            {chatMode && <div className="chat-sugg">{SUGGESTIONS.map(t => <button key={t} onClick={() => send(t)}>{t}</button>)}</div>}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={'chat-msg ' + m.role}>
            {m.content}
            {m.did && m.did.length > 0 && <div className="chat-did">{m.did.map((d, k) => <span key={k}>✓ {d}</span>)}</div>}
          </div>
        ))}
        {chatMode && thinking && <div className="chat-msg assistant chat-typing" aria-label="Thinking"><i /><i /><i /></div>}
      </div>

      <div className="chat-bottom">
        {err && <div className="chat-err" role="alert">{err}</div>}
        {chatMode ? (
          <form className="chat-input" onSubmit={e => { e.preventDefault(); send(); }}>
            <textarea ref={inputRef} rows={1} value={draft} placeholder="Type a message — you can ask for several things at once"
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <button type="submit" className="btn-primary" disabled={!draft.trim() || thinking}>Send</button>
          </form>
        ) : (
          <>
            <div className="chat-live" aria-live="polite">{live || label}</div>
            <div className={'chat-waves ' + phase} role="button" tabIndex={0} aria-label="Tap to talk, pause, or interrupt"
              onClick={tap} onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); tap(); } }}>
              <Waves mode={phase} levelRef={levelRef} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
