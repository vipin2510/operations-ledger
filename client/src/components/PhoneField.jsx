// A phone number is typed as it is — no country code is forced on anyone. A plain 10-digit number is taken as Indian when it is saved (the server adds +91);
// anything with its own country code (+971…, 44…) is kept as typed. Spaces, dashes and brackets are tidied away.
export const typedPhone = v => { const s = String(v || '').trim(); return (s.startsWith('+') ? '+' : '') + s.replace(/[^\d]/g, '').slice(0, 15); };
// What to show in the box for a saved number: an Indian +91 number as its 10 digits (as it was typed), everything else as saved.
export const phoneInput = p => { const d = String(p || '').replace(/[^\d]/g, ''); return d.length === 12 && d.startsWith('91') ? d.slice(2) : (p || ''); };
export const showPhone = p => { const d = String(p || '').replace(/[^\d]/g, ''); return d.length === 12 && d.startsWith('91') ? '+91 ' + d.slice(2, 7) + ' ' + d.slice(7) : (p || ''); };
// '' for none, '+<digits>' for a usable number (10 digits = Indian), null when it is started but cannot be a number.
export const toPhone = v => {
  let d = String(v || '').replace(/[^\d]/g, '');
  if (!d) return '';
  if (d.length === 11 && d[0] === '0') d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 8 && d.length <= 15 ? '+' + d : null;
};

export function PhoneField({ value, onChange, onEnter, id, label }) {
  return (
    <div className="wa-field">
      <input id={id} className="field-input" type="tel" inputMode="tel" autoComplete="tel" placeholder="Phone number" aria-label={label || 'Phone number'}
        value={value} onChange={e => onChange(typedPhone(e.target.value))} onKeyDown={e => { if (e.key === 'Enter' && onEnter) onEnter(); }} />
    </div>
  );
}
