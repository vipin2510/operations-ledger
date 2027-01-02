// Date + number formatting helpers (timezone-safe, local).

// ISO yyyy-mm-dd in the browser's LOCAL timezone (not UTC) — avoids off-by-one near IST midnight.
export function toLocalISO(d) {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}
export const today = () => toLocalISO(new Date());
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isValidISO = s => typeof s === 'string' && ISO_RE.test(s) && !isNaN(new Date(s + 'T00:00:00').getTime());

let idCounter = 0;
export function newId() {
  const rnd = (typeof crypto !== 'undefined' && crypto.getRandomValues)
    ? Array.from(crypto.getRandomValues(new Uint8Array(4))).map(b => b.toString(36)).join('').slice(0, 5)
    : Math.random().toString(36).slice(2, 7);
  return 'p_' + Date.now().toString(36) + '_' + (idCounter++).toString(36) + rnd;
}

export function formatINR(n) {
  if (n === '' || n == null) return '—';
  const num = Number(n);
  if (!Number.isFinite(num) || num === 0) return '—';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 10000000) return sign + '₹' + (abs / 10000000).toFixed(2) + ' Cr';
  if (abs >= 100000) return sign + '₹' + (abs / 100000).toFixed(2) + ' L';
  if (abs >= 1000) return sign + '₹' + (abs / 1000).toFixed(1) + 'K';
  return sign + '₹' + abs;
}
// Indian digit grouping (lakh/thousand): 550000 → "5,50,000".
export function indianGroup(digits) {
  digits = String(digits == null ? '' : digits).replace(/\D/g, '');
  if (!digits) return '';
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
}
export function parseDigits(s) { const d = String(s == null ? '' : s).replace(/\D/g, ''); return d ? Number(d) : 0; }
// Each person sees their own name as "Myself" on tasks, follow-ups and meetings.
export const asMe = (name, me) => (me && me.name && String(name || '').trim().toLowerCase() === String(me.name).trim().toLowerCase() ? 'Myself' : name);
export const asMeList = (names, me) => (Array.isArray(names) ? names : []).map(n => asMe(n, me));
// One name, then "+3" for the rest: "Rakesh +3".
export const whoShort = (names, me) => { const l = asMeList(names, me); return l.length > 1 ? l[0] + ' +' + (l.length - 1) : (l[0] || ''); };
export function daysSince(dateStr) {
  if (!isValidISO(dateStr)) return null;
  return Math.floor((Date.now() - new Date(dateStr + 'T00:00:00').getTime()) / 86400000);
}
export function formatShort(dateStr) {
  if (!isValidISO(dateStr)) return '';
  const d = new Date(dateStr + 'T00:00:00');
  return d.getDate() + '/' + (d.getMonth() + 1);
}
// How many whole days from today (negative = already past) a YYYY-MM-DD date is.
export function daysLeft(dateStr) {
  if (!isValidISO(dateStr)) return null;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(dateStr + 'T00:00:00') - t) / 86400000);
}
// The same words everywhere — todos, follow-ups, meetings: "5 days left", "1 day left", "Due today", "3 days overdue".
export function countdownText(diff) {
  if (diff == null) return '';
  if (diff === 0) return 'Due today';
  const n = Math.abs(diff);
  return n + (n === 1 ? ' day ' : ' days ') + (diff > 0 ? 'left' : 'overdue');
}
export function formatDueDate(dateStr) {
  if (!isValidISO(dateStr)) return null;
  const d = new Date(dateStr + 'T00:00:00');
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  const diff = Math.round((d - t) / 86400000);
  const dateLabel = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  let status = 'future', text = dateLabel;
  text = countdownText(diff);
  if (diff < 0) status = 'overdue';
  else if (diff === 0) status = 'today';
  else if (diff <= 3) status = 'soon';
  const full = diff < 0 ? `${text} (was due ${dateLabel})` : `${text} — due ${dateLabel}`;
  return { status, text, diff, dateLabel, full };
}
export const slugify = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24);

// "26 Dec, 3:45 pm" — for the exact moment something was opened or finished (stored as an ISO time).
export function fmtWhen(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
}
