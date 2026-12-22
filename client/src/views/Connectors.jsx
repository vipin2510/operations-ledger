import { useCallback, useEffect, useState } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { api } from '../lib/api.js';
import { Icon } from '../components/Icon.jsx';

// Each user links their own accounts here. Google Calendar is live; the rest are placeholders for later.
export function Connectors() {
  const toast = useToast();
  const dialog = useDialog();
  const [info, setInfo] = useState(null);     // { google: { available, connected, account, connectedAt }, redirectUri? }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const r = await api('/api/connectors');
    if (!r.ok) { setErr(r.data.error || 'Could not load connectors.'); return; }
    setInfo(r.data);
  }, []);

  useEffect(() => {
    load();
    const q = new URLSearchParams(window.location.search);
    if (q.get('connected') === 'google') toast('Google Calendar connected.', 'success', 5000);
    if (q.get('error')) toast('Could not connect: ' + q.get('error'), 'error', 9000);
    if (q.has('connected') || q.has('error')) window.history.replaceState(null, '', '/connectors');
  }, [load, toast]);

  const connect = async () => {
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action: 'google-start' } });
    if (!r.ok) { setBusy(false); toast(r.data.error || 'Could not start Google connect.', 'error', 7000); return; }
    window.location.href = r.data.url;      // off to Google's consent screen; it returns to /api/connectors/google/callback
  };
  const disconnect = async () => {
    if (!await dialog.confirm({ title: 'Disconnect Google Calendar?', message: 'Tasks and meetings will stop being added to your calendar. You can reconnect any time.', confirmLabel: 'Disconnect', danger: true })) return;
    setBusy(true);
    const r = await api('/api/connectors', { method: 'POST', body: { action: 'google-disconnect' } });
    setBusy(false);
    if (!r.ok) { toast(r.data.error || 'Could not disconnect.', 'error'); return; }
    toast('Disconnected.', 'success'); load();
  };

  if (err) return <div className="rp-err">{err}</div>;
  if (!info) return <div className="dl-empty">Loading…</div>;
  const g = info.google || { available: false, connected: false };

  return (
    <div className="rp">
      <div className="dash-section-head"><div className="dash-section-title">Connectors</div></div>
      <div className="cn-grid">
        <section className="dash-card cn-card">
          <div className="cn-head">
            <span className="cn-ic"><Icon name="calendar" /></span>
            <div><div className="cn-title">Google Calendar</div><div className="cn-sub">Tasks you’re assigned and meetings you attend are added to your own calendar.</div></div>
            <span className={'cn-badge ' + (g.connected ? 'on' : '')}>{g.connected ? 'Connected' : 'Not connected'}</span>
          </div>
          {g.connected && <div className="cn-detail">Connected as <b>{g.account}</b>{g.connectedAt ? ' · ' + g.connectedAt.slice(0, 10) : ''}</div>}
          {!g.available && (
            <div className="cn-detail cn-warn">
              One-click connect isn’t switched on yet on this server. An admin needs to set <code>GOOGLE_CLIENT_SECRET</code> in the server environment
              {info.redirectUri ? <>, add <code>{info.redirectUri}</code> as an authorized redirect URI in Google Cloud, and enable the Google Calendar API</> : ''}.
            </div>
          )}
          <div className="cn-actions">
            {g.connected
              ? <button className="btn-ghost" disabled={busy} onClick={disconnect}>Disconnect</button>
              : <button className="btn-primary" disabled={busy || !g.available} onClick={connect}>{busy ? 'Opening Google…' : 'Connect Google Calendar'}</button>}
          </div>
        </section>

        <section className="dash-card cn-card cn-soon">
          <div className="cn-head">
            <span className="cn-ic"><Icon name="whatsapp" /></span>
            <div><div className="cn-title">WhatsApp</div><div className="cn-sub">Sharing a task or project to WhatsApp already works with no connection. Automatic reminders will come here.</div></div>
            <span className="cn-badge">Coming soon</span>
          </div>
        </section>
        <section className="dash-card cn-card cn-soon">
          <div className="cn-head">
            <span className="cn-ic"><Icon name="export" /></span>
            <div><div className="cn-title">Gmail</div><div className="cn-sub">Turn emails into tasks and send updates from your own address.</div></div>
            <span className="cn-badge">Coming soon</span>
          </div>
        </section>
      </div>
      <div className="cn-legal">How your data is handled: <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a> · <a href="/terms" target="_blank" rel="noopener">Terms of Service</a></div>
    </div>
  );
}
