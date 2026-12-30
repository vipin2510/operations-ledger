// Fetch wrapper: attaches the Google ID token (if signed in) and parses JSON safely.
const KEY = 'ol_gtoken';
let token = null;
try { token = localStorage.getItem(KEY) || null; } catch { /* storage blocked */ }

export const authToken = {
  get: () => token,
  set(t) { token = t; try { localStorage.setItem(KEY, t); } catch { /* ignore */ } },
  clear() { token = null; try { localStorage.removeItem(KEY); } catch { /* ignore */ } },
};

// An admin can work "as" another role (the server downgrades that request only for real admins).
const VKEY = 'ops_view_as';
let viewAsRole = null;
try { viewAsRole = localStorage.getItem(VKEY) || null; } catch { /* storage blocked */ }
export const viewAs = {
  get: () => viewAsRole,
  set(r) { viewAsRole = r || null; try { if (r) localStorage.setItem(VKEY, r); else localStorage.removeItem(VKEY); } catch { /* ignore */ } },
};

export function decodeEmail(tok) {
  try { return JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email || null; } catch { return null; }
}

// → { ok, status, data }  (data is {} when the body isn't JSON)
export async function api(path, { method = 'GET', body, token: override } = {}) {
  const headers = {};
  const t = override === undefined ? token : override;
  if (t) headers.Authorization = 'Bearer ' + t;
  if (viewAsRole) headers['X-View-As'] = viewAsRole;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON body */ }
  return { ok: res.ok, status: res.status, data };
}

// A file from the API (with the sign-in header) as a local address a viewer can show. → { ok, url } | { ok:false, status }
export async function apiFileUrl(path) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (viewAsRole) headers['X-View-As'] = viewAsRole;
  const res = await fetch(path, { headers });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, url: URL.createObjectURL(await res.blob()) };
}

export function voiceApiError(status, detail) {
  if (status === 404 || status === 501) return 'Voice API is unavailable. Start the API server (npm run dev).';
  return detail || ('Voice service error (' + status + ').');
}
