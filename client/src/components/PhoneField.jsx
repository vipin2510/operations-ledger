// Indian mobile numbers everywhere: "+91" is already there, you only type the 10 digits. Pasting +91…, 91… or 0… is tidied up.
export const tenDigits = v => { let d = String(v || '').replace(/[^\d]/g, ''); if (d.length > 10 && d.startsWith('91')) d = d.slice(2); if (d.length > 10 && d.startsWith('0')) d = d.slice(1); return d.slice(0, 10); };
export const showPhone = p => { const d = String(p || '').replace(/[^\d]/g, ''); return d.length === 12 && d.startsWith('91') ? '+91 ' + d.slice(2, 7) + ' ' + d.slice(7) : (p || ''); };
// '' for none, '+91XXXXXXXXXX' for ten digits, null when it is started but not complete.
export const toPhone = digits => (!digits ? '' : digits.length === 10 ? '+91' + digits : null);
// A saved number that is not an Indian mobile (another country, a landline): kept as it is, edited as plain text.
export const isForeign = p => { const d = String(p || '').replace(/[^\d]/g, ''); return !!d && !(d.length === 10 || (d.length === 12 && d.startsWith('91'))); };

export function PhoneField({ value, onChange, onEnter, id, label }) {
  return (
    <div className="wa-field">
      <span className="wa-cc">+91</span>
      <input id={id} className="field-input" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="98765 43210" aria-label={label || 'Mobile number'}
        value={value} onChange={e => onChange(tenDigits(e.target.value))} onKeyDown={e => { if (e.key === 'Enter' && onEnter) onEnter(); }} />
    </div>
  );
}
