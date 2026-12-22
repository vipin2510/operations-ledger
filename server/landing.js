// Public home page at "/". Anyone can read it (Google's OAuth review needs a public home page that explains the app and
// links to the privacy policy and terms). It is always shown, signed in or not; signed-in people see "Open app" instead of "Sign in". The app itself lives at /dashboard, /board, /meetings, …
// Optional env: APP_NAME, OPERATOR_NAME, CONTACT_EMAIL.

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  board: '<rect x="3" y="3" width="5" height="18" rx="1.5"/><rect x="9.5" y="3" width="5" height="11" rx="1.5"/><rect x="16" y="3" width="5" height="14" rx="1.5"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  chat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.7 8.7 0 0 1-3.6-.8L3 21l1.9-5.1A8.3 8.3 0 0 1 3 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
};
const icon = n => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

const FEATURES = [
  ['layers', 'Projects & pipelines', 'Move every deal or project through stages you define — from first lead to payment received — and see what is stuck at a glance.'],
  ['board', 'Task board', 'A Kanban board and a simple list for the same tasks. Drag work between To do, Doing, Review and Done, with owners and due dates.'],
  ['calendar', 'Meetings & calendar', 'Plan meetings with attendees and agendas. Optionally connect your own Google Calendar so tasks and meetings appear where you already look.'],
  ['clock', 'Daily reports', 'Each person logs what they did today. Managers see their team’s work roll up automatically — no chasing for updates.'],
  ['users', 'Roles & permissions', 'Admin, CEO, Manager, Developer, Intern — each role sees and edits only what it should, including who can see money.'],
  ['chat', 'AI assistant', 'Talk or type to the built-in chatbot: ask what is due, or add projects, tasks and meetings — several changes in one message.'],
];

export function renderLanding(env = process.env) {
  const app = esc(env.APP_NAME || 'ledgeop');
  const operator = esc(env.OPERATOR_NAME || 'Cerebro Tech AI Pvt Ltd');
  const contact = (env.CONTACT_EMAIL || '').trim();
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${app} — project and operations tracker for teams</title>
<meta name="description" content="${app} helps teams track projects, tasks, meetings and daily reports in one place, with role-based access, an AI assistant and optional Google Calendar sync.">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#1f4d3a">
<style>
  :root { --ink:#1c1917; --ink-2:#44403c; --ink-3:#57534e; --ink-4:#8a847a; --line:#e7e2d8; --paper:#f6f3ea; --card:#fff; --forest:#1f4d3a; --forest-soft:#e3efe8; --copper:#b8743a; }
  * { box-sizing: border-box; scrollbar-width: none; -ms-overflow-style: none; }
  *::-webkit-scrollbar { display: none; }
  html { scroll-behavior: smooth; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  a { color:var(--forest); }
  .wrap { max-width:1080px; margin:0 auto; padding:0 24px; }
  nav { display:flex; align-items:center; justify-content:space-between; padding:20px 0; }
  .logo { display:inline-flex; align-items:center; gap:10px; font:600 26px Georgia,"Times New Roman",serif; color:var(--ink); text-decoration:none; letter-spacing:-0.01em; }
  .nav-links { display:flex; gap:22px; align-items:center; font-size:15px; }
  .nav-links a { color:var(--ink-3); text-decoration:none; }
  .nav-links a:hover { color:var(--forest); }
  .btn { display:inline-flex; align-items:center; gap:8px; padding:12px 24px; border-radius:999px; font-weight:600; font-size:16px; text-decoration:none; border:1px solid var(--ink); background:var(--ink); color:var(--paper) !important; transition:transform .15s ease, box-shadow .15s ease; }
  .btn:hover { transform:translateY(-1px); box-shadow:0 8px 20px rgba(28,25,23,.18); }
  .btn.ghost { background:transparent; color:var(--ink) !important; border-color:var(--line); }
  .btn.small { padding:8px 18px; font-size:14px; }
  .hero { display:grid; grid-template-columns:1.15fr 1fr; gap:48px; align-items:center; padding:56px 0 72px; }
  .eyebrow { display:inline-block; font:600 12px/1 ui-monospace,Menlo,monospace; letter-spacing:.14em; text-transform:uppercase; color:var(--copper); margin-bottom:18px; }
  h1 { font:600 clamp(36px,5.2vw,58px)/1.08 Georgia,"Times New Roman",serif; letter-spacing:-0.02em; margin:0 0 20px; }
  h1 em { font-style:italic; color:var(--forest); }
  .lead { font-size:19px; color:var(--ink-3); max-width:540px; margin:0 0 30px; }
  .cta { display:flex; gap:12px; flex-wrap:wrap; }
  .note { margin-top:16px; font-size:14px; color:var(--ink-4); }
  /* decorative board */
  .mock { background:var(--card); border:1px solid var(--line); border-radius:22px; padding:16px; box-shadow:0 30px 60px -30px rgba(28,25,23,.35); transform:rotate(1.2deg); }
  .mock-bar { display:flex; gap:6px; margin-bottom:14px; } .mock-bar i { width:10px; height:10px; border-radius:50%; background:var(--line); }
  .cols { display:grid; grid-template-columns:repeat(3,1fr); gap:10px; }
  .col { background:var(--paper); border-radius:14px; padding:10px; border-top:3px solid var(--ink-4); }
  .col.doing { border-top-color:#c9822b; } .col.done { border-top-color:#2f7d55; }
  .col h4 { margin:0 0 10px; font-size:12px; color:var(--ink-3); font-weight:600; }
  .card { background:#fff; border:1px solid var(--line); border-radius:10px; padding:9px 10px; font-size:12px; color:var(--ink-2); margin-bottom:8px; }
  .card small { display:block; color:var(--ink-4); margin-top:3px; font-size:10.5px; }
  .card.hi { box-shadow:inset 3px 0 0 var(--forest); }
  section { padding:56px 0; }
  h2 { font:600 clamp(26px,3.4vw,36px)/1.15 Georgia,"Times New Roman",serif; margin:0 0 10px; letter-spacing:-0.01em; }
  .sub { color:var(--ink-3); max-width:620px; margin:0 0 34px; }
  .grid { display:grid; grid-template-columns:repeat(3,1fr); gap:16px; }
  .feat { background:var(--card); border:1px solid var(--line); border-radius:18px; padding:22px; }
  .feat .ic { width:44px; height:44px; border-radius:12px; background:var(--forest-soft); color:var(--forest); display:flex; align-items:center; justify-content:center; margin-bottom:14px; }
  .feat h3 { margin:0 0 6px; font-size:17px; }
  .feat p { margin:0; font-size:15px; color:var(--ink-3); }
  .band { background:var(--card); border-top:1px solid var(--line); border-bottom:1px solid var(--line); }
  .two { display:grid; grid-template-columns:1fr 1fr; gap:40px; }
  .two ul { margin:0; padding-left:20px; color:var(--ink-3); } .two li { margin:8px 0; }
  .callout { background:var(--forest); color:#eaf3ee; border-radius:22px; padding:36px; text-align:center; }
  .callout h2 { color:#fff; } .callout p { color:#cfe3d8; max-width:560px; margin:0 auto 22px; }
  .callout .btn { background:#fff; color:var(--forest) !important; border-color:#fff; }
  footer { padding:36px 0 48px; color:var(--ink-4); font-size:14px; display:flex; justify-content:space-between; gap:16px; flex-wrap:wrap; }
  footer a { color:var(--ink-3); }
  .in-only { display:none; } .in .in-only { display:inline-flex; } .in .out-only { display:none; }
  @media (max-width:880px) { .hero { grid-template-columns:1fr; padding-top:28px; } .mock { transform:none; } .grid { grid-template-columns:1fr 1fr; } .two { grid-template-columns:1fr; } }
  @media (max-width:560px) { .grid { grid-template-columns:1fr; } .nav-links a:not(.btn) { display:none; } }
</style>
<script>try { if (localStorage.getItem('ol_gtoken')) document.documentElement.className = 'in'; } catch (e) {}</script>
</head>
<body>
<div class="wrap">
  <nav>
    <a class="logo" href="/?home=1"><img src="/logo.svg" alt="" width="34" height="34">${app}</a>
    <div class="nav-links">
      <a href="#features">Features</a>
      <a href="#google">Google &amp; your data</a>
      <a href="/privacy">Privacy</a>
      <a class="btn small out-only" href="/dashboard">Sign in</a><a class="btn small in-only" href="/dashboard">Open app</a>
    </div>
  </nav>

  <header class="hero">
    <div>
      <span class="eyebrow">Project &amp; operations tracker</span>
      <h1>Every project, task and meeting — <em>in one calm place.</em></h1>
      <p class="lead">${app} gives your team a shared ledger for projects, tasks, meetings and daily reports, with the right access for every role and an assistant you can talk to.</p>
      <div class="cta">
        <a class="btn out-only" href="/dashboard">Sign in with Google</a><a class="btn in-only" href="/dashboard">Open app</a>
        <a class="btn ghost" href="#features">See what it does</a>
      </div>
      <p class="note">Access is by invitation. If you cannot sign in, ask the administrator of your workspace to add your Google account.</p>
    </div>
    <div class="mock" aria-hidden="true">
      <div class="mock-bar"><i></i><i></i><i></i></div>
      <div class="cols">
        <div class="col"><h4>To do</h4><div class="card hi">Send quotation<small>Due Fri · Priya</small></div><div class="card">Call the DFO<small>Due Mon</small></div></div>
        <div class="col doing"><h4>Doing</h4><div class="card hi">Prepare tender papers<small>Railways · Aman</small></div></div>
        <div class="col done"><h4>Done</h4><div class="card">Demo completed<small>Sports · Vipin</small></div><div class="card">Payment received<small>Forest</small></div></div>
      </div>
    </div>
  </header>
</div>

<div class="band" id="features">
  <div class="wrap">
    <section>
      <h2>Everything your operations team needs</h2>
      <p class="sub">One shared place instead of scattered sheets and chats — so nothing slips and everyone knows what is next.</p>
      <div class="grid">
${FEATURES.map(([i, t, d]) => `        <div class="feat"><div class="ic">${icon(i)}</div><h3>${esc(t)}</h3><p>${esc(d)}</p></div>`).join('\n')}
      </div>
    </section>
  </div>
</div>

<div class="wrap">
  <section id="google">
    <div class="two">
      <div>
        <h2>How ${app} uses Google</h2>
        <p class="sub" style="margin-bottom:0">We ask for as little as we need, and only when you use the feature.</p>
      </div>
      <ul>
        <li><strong>Sign in with Google</strong> — to confirm who you are. We receive your name and verified email address.</li>
        <li><strong>Google Calendar (optional)</strong> — only if you click “Connect Google Calendar”. The app then creates events on your own calendar for tasks and meetings you choose. It does not read or change your existing events.</li>
        <li>You can disconnect at any time from the Connectors page, which revokes access with Google.</li>
        <li>${app}’s use of information received from Google APIs follows the <a href="https://developers.google.com/terms/api-services-user-data-policy#limited-use" target="_blank" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements.</li>
        <li>Details are in our <a href="/privacy">Privacy Policy</a> and <a href="/terms">Terms of Service</a>.</li>
      </ul>
    </div>
  </section>

  <section style="padding-top:0">
    <div class="callout">
      <h2>Ready to get organised?</h2>
      <p>Sign in with the Google account your administrator added.</p>
      <a class="btn" href="/dashboard">Open ${app}</a>
    </div>
  </section>

  <footer>
    <div>© ${new Date().getFullYear()} ${operator}${contact ? ` · <a href="mailto:${esc(contact)}">${esc(contact)}</a>` : ''}</div>
    <div><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a></div>
  </footer>
</div>
</body>
</html>`;
}

export function landingRoute(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.status(200).send(renderLanding());
}
