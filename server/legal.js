// Public legal pages: /privacy and /terms. Served without sign-in (Google's OAuth review and every visitor must be able to read them).
// Optional env: CONTACT_EMAIL (shown as the contact address), PUBLIC_URL, APP_NAME, OPERATOR_NAME.

export const LAST_UPDATED = 'December 22, 2026';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function settings(env = process.env) {
  const contact = (env.CONTACT_EMAIL || '').trim();
  return {
    app: esc(env.APP_NAME || 'ledgeop'),
    operator: esc(env.OPERATOR_NAME || 'Cerebro Tech AI Pvt Ltd'),
    url: esc((env.PUBLIC_URL || '').trim().replace(/\/+$/, '')),
    contact: contact
      ? `<a href="mailto:${esc(contact)}">${esc(contact)}</a>`
      : 'the administrator of your workspace (the person who invited you to use this app)',
  };
}

const shell = (title, body, s) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — ${s.app}</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
  :root { --ink:#1c1917; --ink-3:#57534e; --line:#e7e2d8; --paper:#f6f3ea; --card:#fff; --forest:#1f4d3a; }
  * { box-sizing: border-box; scrollbar-width: none; -ms-overflow-style: none; }
  *::-webkit-scrollbar { display: none; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.7 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
  header { padding:22px 24px; border-bottom:1px solid var(--line); background:var(--card); }
  header a { display:inline-flex; align-items:center; gap:10px; color:var(--ink); text-decoration:none; font:600 22px Georgia,"Times New Roman",serif; }
  main { max-width:780px; margin:32px auto 64px; padding:0 20px; }
  article { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:32px 36px; }
  h1 { font:600 32px/1.2 Georgia,"Times New Roman",serif; margin:0 0 6px; }
  h2 { font:600 20px/1.3 Georgia,"Times New Roman",serif; margin:32px 0 8px; }
  p, li { color:var(--ink-3); } li { margin:4px 0; }
  .meta { color:#8a847a; font-size:14px; margin-bottom:20px; }
  a { color:var(--forest); }
  table { width:100%; border-collapse:collapse; margin:10px 0; font-size:15px; }
  th, td { text-align:left; vertical-align:top; padding:8px 10px; border:1px solid var(--line); color:var(--ink-3); }
  th { background:var(--paper); color:var(--ink); }
  footer { text-align:center; color:#8a847a; font-size:14px; padding:0 20px 40px; }
  @media (max-width:600px) { article { padding:22px 18px; } h1 { font-size:26px; } }
</style>
</head>
<body>
<header><a href="/"><img src="/logo.svg" alt="" width="32" height="32">${s.app}</a></header>
<main><article>
${body}
</article></main>
<footer><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a> · <a href="/">Back to ${s.app}</a></footer>
</body>
</html>`;

function privacyBody(s) {
  return `
<h1>Privacy Policy</h1>
<div class="meta">Last updated: ${LAST_UPDATED}</div>

<p>${s.app} is a private project and operations tool run by ${s.operator} ("we", "us"). Teams use it to track projects, tasks, meetings, daily reports and people. Access is by invitation only. This policy explains what information the app handles, why, and the choices you have.</p>

<h2>1. Information we handle</h2>
<table>
  <tr><th>Category</th><th>What it includes</th></tr>
  <tr><td>Account information</td><td>When you sign in with Google we receive your email address and name, and we check that your email is verified. We keep the email, display name, role and reporting line that an administrator sets for you.</td></tr>
  <tr><td>Content you or your team enter</td><td>Projects, clients and firms, project values, tasks, comments, time logs, meetings (titles, agenda, attendees, transcripts and summaries), people profiles (name, role, phone number, email) and daily-report entries.</td></tr>
  <tr><td>Google Calendar connection (optional)</td><td>If you choose "Connect Google Calendar", we store the Google account email and a refresh token that lets the app add events to your calendar on your behalf. See section 3.</td></tr>
  <tr><td>Chatbot messages</td><td>What you type or say to the assistant, and its replies, during a conversation. We do not keep chat history after the conversation ends.</td></tr>
  <tr><td>Technical data</td><td>Standard server logs (time, IP address, browser type, page requested) used for security and troubleshooting.</td></tr>
  <tr><td>Data stored in your browser</td><td>A cached copy of the ledger, your sign-in session, and interface preferences (for example the sidebar state and chat mode), kept in your browser's local storage.</td></tr>
</table>

<h2>2. How we use it</h2>
<ul>
  <li>To authenticate you and apply the permissions that your role allows.</li>
  <li>To run the features you use: tracking and reporting, notifications you request, calendar entries, and the chatbot.</li>
  <li>To keep the service secure, prevent abuse, and fix problems.</li>
</ul>
<p>We do not sell personal information, and we do not use it for advertising.</p>

<h2>3. Google user data</h2>
<p>The app uses Google sign-in and, only if you opt in, Google Calendar.</p>
<ul>
  <li><strong>Sign-in</strong> (OpenID, email, profile): used only to identify you and confirm you are on your organisation's user list.</li>
  <li><strong>Google Calendar</strong> (<code>calendar.events</code>): used only to create calendar events on your own calendar when you ask the app to, for example "Add to Calendar", or for tasks and meetings you are assigned to. We do not read, change or delete your existing events, and we do not browse your calendar.</li>
</ul>
<p>Your Calendar refresh token is stored on our server, is never sent to your browser, and is used only for the purpose above. You can disconnect at any time from the <em>Connectors</em> page; doing so revokes the token with Google and deletes it from our database. You can also remove access in your Google Account under <em>Security → Third-party access</em>.</p>
<p>${s.app}'s use and transfer to any other app of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy#limited-use" target="_blank" rel="noopener">Google API Services User Data Policy</a>, including its Limited Use requirements. We do not use Google user data to develop or improve generalised AI or machine-learning models, we do not transfer it to others except as needed to provide the features you use or to comply with law, and no humans read it except with your consent, for security or abuse investigation, or where required by law.</p>

<h2>4. AI assistant and voice</h2>
<ul>
  <li>When you use the chatbot or voice commands, your message and a compact summary of the ledger needed to answer (for example project names, stages, open tasks, meeting titles and people's names; phone numbers are not included) are sent to the AI provider configured by the administrator (currently Google Gemini, or alternatively OpenAI or Anthropic) so that it can reply and propose changes.</li>
  <li>Speech recognition and spoken replies run in your browser using its built-in Web Speech features. We never receive your audio. Depending on the browser, the browser vendor (for example Google for Chrome) may process audio to transcribe it, under its own privacy policy.</li>
  <li>AI replies can be wrong. Please check anything important before relying on it.</li>
</ul>

<h2>5. Who we share information with</h2>
<p>Information is visible inside your workspace according to each person's role. We share it outside the workspace only with service providers needed to operate the app, and only for that purpose:</p>
<ul>
  <li>Our hosting and database infrastructure, where the ledger is stored.</li>
  <li>Google, for sign-in and (if you connect it) Calendar.</li>
  <li>The AI provider described in section 4.</li>
</ul>
<p>We may also disclose information if the law requires it or to protect the rights, safety or security of users and the service.</p>

<h2>6. Security</h2>
<p>The app is served over HTTPS. Access requires a verified Google sign-in plus a place on the user list. Role-based permissions limit what each person can view or change. Integration tokens are kept server-side only. No system is perfectly secure, but we work to protect the information we hold.</p>

<h2>7. Retention and deletion</h2>
<p>We keep information for as long as your organisation uses the app. An administrator can deactivate or remove your access at any time. If you disconnect Google Calendar, your stored token is deleted immediately. To ask for your information to be corrected or deleted, contact ${s.contact}.</p>

<h2>8. Your choices</h2>
<ul>
  <li>Connecting Google Calendar is optional, and you can disconnect it at any time.</li>
  <li>You can clear the data stored in your browser through your browser settings; signing in again restores your session.</li>
  <li>You may ask us what information we hold about you and request corrections or deletion.</li>
</ul>

<h2>9. Children</h2>
<p>${s.app} is a workplace tool and is not directed to anyone under 18.</p>

<h2>10. Changes to this policy</h2>
<p>We may update this policy from time to time. The "Last updated" date above shows the latest version, and we will make reasonable efforts to tell users about significant changes.</p>

<h2>11. Contact</h2>
<p>Questions or requests about this policy: ${s.contact}. ${s.operator}, Chhattisgarh, India.</p>`;
}

function termsBody(s) {
  return `
<h1>Terms of Service</h1>
<div class="meta">Last updated: ${LAST_UPDATED}</div>

<p>These terms govern your use of ${s.app} (the "Service"), provided by ${s.operator} ("we", "us"). By signing in or using the Service you agree to them. If you do not agree, please do not use it.</p>

<h2>1. The Service</h2>
<p>${s.app} is a project and operations tracker for teams: projects and pipelines, tasks and boards, meetings, daily reports, team roles, an AI chatbot, and optional integrations such as Google Calendar.</p>

<h2>2. Access and accounts</h2>
<ul>
  <li>Access is by invitation. An administrator adds your Google account to the user list and assigns a role; the role decides what you can see and do.</li>
  <li>You must use your own Google account, keep it secure, and not let anyone else use your session. You are responsible for activity under your account.</li>
  <li>An administrator may change your role or remove your access at any time.</li>
</ul>

<h2>3. Acceptable use</h2>
<p>You agree not to:</p>
<ul>
  <li>break the law or use the Service to infringe anyone's rights;</li>
  <li>try to access data or features your role does not allow, or probe, disrupt or overload the Service;</li>
  <li>upload malware or content you have no right to share;</li>
  <li>use the Service to send spam or unsolicited messages.</li>
</ul>

<h2>4. Your content</h2>
<p>You and your organisation own the information you enter. You give us permission to store, process and display it as needed to run the Service for you and your team. You are responsible for having the right to enter that information, including other people's names and contact details.</p>

<h2>5. Third-party services and AI</h2>
<p>The Service works with third parties such as Google (sign-in and Calendar) and an AI provider that powers the chatbot. Their own terms and policies apply when you use those features. AI output may be inaccurate or incomplete and is provided for convenience; you are responsible for reviewing it before relying on it or accepting the changes it makes.</p>

<h2>6. Privacy</h2>
<p>Our <a href="/privacy">Privacy Policy</a> explains how information is handled and forms part of these terms.</p>

<h2>7. Availability and changes</h2>
<p>We aim to keep the Service available but do not promise it will be uninterrupted or error-free. We may change, suspend or discontinue features, with or without notice, and may perform maintenance at any time. Please keep your own backups of anything critical; the Service includes an export function.</p>

<h2>8. Termination</h2>
<p>You may stop using the Service at any time. We may suspend or end your access if you breach these terms, if your organisation asks us to, or to protect the Service or other users.</p>

<h2>9. Disclaimer</h2>
<p>The Service is provided "as is" and "as available", without warranties of any kind, to the fullest extent permitted by law, including warranties of merchantability, fitness for a particular purpose, and non-infringement.</p>

<h2>10. Limitation of liability</h2>
<p>To the fullest extent permitted by law, ${s.operator} will not be liable for any indirect, incidental, special, consequential or punitive damages, or for loss of profits, data or business, arising from your use of the Service. Our total liability for any claim relating to the Service will not exceed the amount you paid us for it in the twelve months before the claim, or INR 10,000 if you paid nothing.</p>

<h2>11. Governing law</h2>
<p>These terms are governed by the laws of India. Courts located in Chhattisgarh, India have jurisdiction over any dispute, subject to any mandatory rights you have under law.</p>

<h2>12. Changes to these terms</h2>
<p>We may update these terms. The "Last updated" date shows the latest version. If you keep using the Service after a change, you accept the updated terms.</p>

<h2>13. Contact</h2>
<p>Questions about these terms: ${s.contact}. ${s.operator}, Chhattisgarh, India.</p>`;
}

export function renderLegal(page, env = process.env) {
  const s = settings(env);
  if (page === 'privacy') return shell('Privacy Policy', privacyBody(s), s);
  if (page === 'terms') return shell('Terms of Service', termsBody(s), s);
  return null;
}

export function legalRoute(page) {
  return (req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(renderLegal(page));
  };
}
