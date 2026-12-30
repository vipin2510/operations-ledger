// The OEMs (manufacturers / authorised sources) a project's tender depends on: who they are, who to call, where the authorisation and the quote stand.
export const OEM_STATUS = [
  ['to_find', 'To find'], ['contacted', 'Contacted'], ['quote', 'Quote received'], ['authorised', 'Authorisation received'], ['declined', 'Declined / not available'],
];
const S = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const id = () => 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function cleanOem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = S(raw.name, 160);
  if (!name) return null;
  const q = Math.round(Number(String(raw.quote == null ? '' : raw.quote).replace(/[^\d.]/g, '')) || 0);
  return {
    id: S(raw.id, 40) || id(), name, product: S(raw.product, 200), contact: S(raw.contact, 120),
    phone: S(raw.phone, 40).replace(/[^\d+\s-]/g, ''), email: S(raw.email, 160),
    status: OEM_STATUS.some(s => s[0] === raw.status) ? raw.status : 'to_find',
    quote: q > 0 ? q : 0, notes: S(raw.notes, 1500), updatedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.updatedAt || '')) ? raw.updatedAt : new Date().toISOString().slice(0, 10),
  };
}
export const cleanOems = raw => (Array.isArray(raw) ? raw.map(cleanOem).filter(Boolean).slice(0, 30) : []);
