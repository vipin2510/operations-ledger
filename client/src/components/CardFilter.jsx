// The small filter chips in a dashboard card's header. `options` = [[key, label, count?]]; the open key is held by the card.
export function CardFilter({ options, value, onChange, label }) {
  return (
    <div className="cf" role="group" aria-label={label || 'Filter'}>
      {options.map(([k, l, n]) => (
        <button key={k} type="button" className={'cf-chip' + (value === k ? ' on' : '')} aria-pressed={value === k} onClick={() => onChange(k)}>
          {l}{n != null ? <span className="cf-n">{n}</span> : null}
        </button>
      ))}
    </div>
  );
}
