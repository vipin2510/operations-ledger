// Team & Roles as a picture: Admin and CEO on top, then one column per chain (the main team, the CA office, the tender office …),
// each column a ladder of levels. Click a level and the people in it open on the right.
import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon.jsx';

const MAIN = 'main';
const BUILTIN = { admin: 5, ceo: 5, manager: 3, developer: 2, intern: 1 };
const levelOf = (k, r) => (k in BUILTIN ? BUILTIN[k] : (r && r.rank) || 2);
const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';

// Pure: users + roles + chains → what to draw.
export function buildChart(users, roles, chains) {
  const keys = Object.keys(roles || {});
  const top = ['admin', 'ceo'].filter(k => roles[k]).concat(keys.filter(k => !['admin', 'ceo'].includes(k) && levelOf(k, roles[k]) >= 5));
  const cols = [{ key: MAIN, label: 'Main chain' }, ...Object.entries(chains || {}).map(([k, c]) => ({ key: k, label: c.label }))];
  const colKeys = new Set(cols.map(c => c.key));
  const grid = new Map(cols.map(c => [c.key, new Map()]));
  const put = (col, role, user) => { const m = grid.get(col); if (!m.has(role)) m.set(role, []); if (user) m.get(role).push(user); };
  for (const k of keys) if (!top.includes(k)) { const home = roles[k].chain; put(colKeys.has(home) ? home : MAIN, k, null); }      // a role sits in its home chain even when nobody has it yet
  for (const u of users) {
    if (top.includes(u.role) || !roles[u.role]) continue;
    const col = colKeys.has(u.chain) ? u.chain : MAIN;
    put(col, u.role, u);
  }
  return {
    top: top.map(k => ({ key: k, label: roles[k].label, level: levelOf(k, roles[k]), people: users.filter(u => u.role === k) })),
    columns: cols.map(c => ({
      ...c,
      levels: [...grid.get(c.key).entries()].map(([k, people]) => ({ key: k, label: roles[k].label, level: levelOf(k, roles[k]), people }))
        .sort((a, b) => b.level - a.level || a.label.localeCompare(b.label)),
    })),
  };
}

function Node({ col, node, sel, pick }) {
  const on = !!sel && sel.col === col && sel.role === node.key;
  return (
    <button type="button" className={'oc-node' + (on ? ' on' : '') + (node.people.length ? '' : ' empty')} aria-pressed={on} onClick={() => pick(col, node)}>
      <span className="oc-node-name">{node.label}</span>
      <span className="oc-node-meta">Level {node.level}</span>
      <span className="oc-node-count" aria-label={node.people.length + ' people'}>{node.people.length}</span>
    </button>
  );
}

export function OrgChart({ users, roles, chains, admin, onEdit, onAdd, onToggle, onRemove, onSave, dirty, saving }) {
  const [form, setForm] = useState({ name: '', email: '' });
  const chart = useMemo(() => buildChart(users, roles, chains), [users, roles, chains]);
  const [sel, setSel] = useState(null);          // { col, role }
  const pick = (col, node) => setSel(s => (s && s.col === col && s.role === node.key ? null : { col, role: node.key }));
  const selected = useMemo(() => {
    if (!sel) return null;
    if (sel.col === 'top') { const n = chart.top.find(x => x.key === sel.role); return n && { node: n, chain: '', chainKey: '' }; }
    const c = chart.columns.find(x => x.key === sel.col); const n = c && c.levels.find(x => x.key === sel.role);
    return n && { node: n, chain: c.label, chainKey: c.key === MAIN ? '' : c.key };
  }, [sel, chart]);

  return (
    <div className={'oc' + (selected ? ' has-side' : '')}>
      <div className="oc-chart" role="tree" aria-label="Team structure">
        <div className="oc-top">{chart.top.map(n => <Node key={n.key} col="top" node={n} sel={sel} pick={pick} />)}</div>
        <div className="oc-stem" aria-hidden="true" />
        <div className="oc-cols">
          {chart.columns.map((c, i, all) => (
            <div key={c.key} className={'oc-col' + (all.length === 1 ? ' only' : i === 0 ? ' first' : i === all.length - 1 ? ' last' : '')}>
              <div className="oc-chain">{c.label}</div>
              {c.levels.length === 0 && <div className="oc-none">No roles here yet — set a role’s chain under Roles &amp; access.</div>}
              {c.levels.map((n, j) => (
                <div key={n.key} className="oc-step">
                  {j > 0 && <span className="oc-link" aria-hidden="true" />}
                  <Node col={c.key} node={n} sel={sel} pick={pick} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {selected && (
        <aside className="oc-side" aria-live="polite">
          <button className="oc-close chev" aria-label="Close" onClick={() => setSel(null)}><Icon name="close" /></button>
          <div className="oc-side-head">
            <div className="oc-side-title">{selected.node.label}</div>
            <div className="oc-side-sub">Level {selected.node.level}{selected.chain ? ' · ' + selected.chain : ''}</div>
          </div>
          <div className="oc-side-label">In this level <span className="tm-count">{selected.node.people.length}</span></div>
          <div className="oc-side-scroll">
            {selected.node.people.length === 0 && <div className="oc-side-empty">Nobody here yet{admin ? ' — add the first person below.' : '.'}</div>}
            <ul className="oc-people">
              {selected.node.people.map(u => (
                <li key={u.email} className={u.active === false ? 'off' : ''}>
                  <span className="tm-av" aria-hidden="true">{initials(u.name)}</span>
                  <span className="oc-p">
                    <span className="oc-p-name">{u.name}{u.active === false && <em> · inactive</em>}</span>
                    <span className="oc-p-sub">{u.email}</span>
                  </span>
                  {admin && <span className="oc-acts">
                    <label className="oc-on" title="Can sign in"><input type="checkbox" checked={u.active !== false} onChange={e => onToggle(u.email, e.target.checked)} aria-label={'Active: ' + u.name} /></label>
                    <button className="chev" title="More details" aria-label={'Details of ' + u.name} onClick={() => onEdit(u.email)}><Icon name="pencil" /></button>
                    <button className="chev" title="Remove" aria-label={'Remove ' + u.name} onClick={() => onRemove(u)}><Icon name="trash" /></button>
                  </span>}
                </li>
              ))}
            </ul>
          </div>
          {admin && (
            <div className="oc-add">
              <div className="oc-side-label">Add a person as {selected.node.label}</div>
              <input className="field-input" placeholder="Name" value={form.name} maxLength={80} aria-label="New person name" onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
              <input className="field-input" placeholder="Google email" value={form.email} aria-label="New person email" onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (onAdd({ ...form, role: selected.node.key, chain: selected.chainKey })) setForm({ name: '', email: '' }); } }} />
              <button className="btn-secondary" onClick={() => { if (onAdd({ ...form, role: selected.node.key, chain: selected.chainKey })) setForm({ name: '', email: '' }); }}><Icon name="plus" /> Add</button>
              <button className="btn-primary oc-save" disabled={!dirty || saving} onClick={onSave}>{saving ? 'Saving…' : dirty ? 'Save changes' : 'All saved'}</button>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
