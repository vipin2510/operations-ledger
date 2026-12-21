// Fetch wrapper: attaches the Google ID token (if signed in) and parses JSON safely.
const KEY = 'ol_gtoken';
let token = null;
try { token = localStorage.getItem(KEY) || null; } catch { /* storage blocked */ }

export const authToken = {
  get: () => token,
  set(t) { token = t; try { localStorage.setItem(KEY, t); } catch { /* ignore */ } },
  clear() { token = null; try { localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

export function decodeEmail(tok) {
  try { return JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || null; } catch { return null; }
}

// → { ok, status, data }  (data is {} when the body isn't JSON)
export async function api(path, { method = 'GET', body, token: override } = {}) {
  const headers = {};
  const t = override === undefined ? token : override;
  if (t) headers.Authorization = 'Bearer ' + t;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON body */ }
  return { ok: res.ok, status: res.status, data };
}

export function voiceApiError(status, detail) {
  if (status === 404 || status === 501) return 'Voice API is unavailable. Start the API server (npm run dev).';
  return detail || ('Voice service error (' + status + ').');
}
