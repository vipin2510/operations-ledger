// Project documentation: one page per project, written in simple Markdown. Everyone who can see a project can read
// its docs; whoever can edit the project can edit them. Route: /docs and /docs/<projectId>.
import { useEffect, useMemo, useState } from 'react';
import { useLedger } from '../context/LedgerContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Icon } from '../components/Icon.jsx';
import { can } from '../lib/perms.js';
import { today } from '../lib/format.js';
import { renderMarkdown } from '../lib/markdown.js';

const TEMPLATE = `# Overview
What this project is, who it is for, and why it matters.

## Scope
- 

## People & contacts
- Client contact: 
- Our owner: 

## Timeline
- 

## Decisions & notes
- 

## Links
- [Proposal](https://)
`;

export function Docs() {
  const { doc, commit, docId, openDoc, me } = useLedger();
  const dialog = useDialog();
  const toast = useToast();
  const c = can(me);
  const [q, setQ] = useState('');
  const [draft, setDraft] = useState(null);       // null = nothing being edited
  const [mode, setMode] = useState('read');       // read | edit

  const projects = useMemo(() => [...doc.projects].sort((a, b) => (!!b.docs - !!a.docs) || a.name.localeCompare(b.name)), [doc.projects]);
  const list = projects.filter(p => !q.trim() || (p.name + ' ' + (p.client || '')).toLowerCase().includes(q.trim().toLowerCase()));
  const current = docId ? doc.projects.find(p => p.id === docId) : null;
  const canEdit = !!current && c.editProject(current);

  // switching project resets the editor
  useEffect(() => { setDraft(null); setMode(current && !current.docs && canEdit ? 'edit' : 'read'); }, [docId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mode === 'edit' && draft == null && current) setDraft(current.docs || ''); }, [mode, draft, current]);

  const dirty = mode === 'edit' && draft != null && current && draft !== (current.docs || '');
  const go = async id => {
    if (dirty && !await dialog.confirm({ title: 'Discard unsaved changes?', message: 'You have edits in this document that are not saved.', confirmLabel: 'Discard', danger: true })) return;
    openDoc(id);
  };
  const save = () => {
    if (!current || draft == null) return;
    commit(d => { const p = d.projects.find(x => x.id === current.id); if (p) { p.docs = draft.slice(0, 60000); p.docsAt = new Date().toISOString(); p.docsBy = me ? me.name : 'You'; p.updatedAt = today(); } });
    setMode('read'); setDraft(null);
    toast('Documentation saved.', 'success', 3000);
  };
  const onKey = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } };

  return (
    <div className="docs-page">
      <aside className="docs-side">
        <div className="dash-section-title" style={{ marginBottom: 8 }}>Docs</div>
        <input className="field-input" placeholder="Search projects…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search projects" />
        <div className="docs-list">
          {list.length === 0 && <div className="kb-empty">{doc.projects.length ? 'No match.' : 'No projects yet.'}</div>}
          {list.map(p => (
            <button key={p.id} className={'docs-item' + (p.id === docId ? ' on' : '')} onClick={() => go(p.id)}>
              <span className="docs-item-name">{p.name}</span>
              <span className="docs-item-sub">{p.client || p.pipeline}</span>
              <span className={'docs-badge' + (p.docs ? ' has' : '')}>{p.docs ? 'Doc' : 'Empty'}</span>
            </button>
          ))}
        </div>
      </aside>

      <section className="docs-main">
        {!current ? (
          <div className="docs-empty"><Icon name="doc" /><div>Pick a project to read or write its documentation.</div></div>
        ) : (
          <>
            <div className="docs-head">
              <div className="docs-title">
                <h2>{current.name}</h2>
                <div className="docs-meta">
                  {current.client && <span>{current.client}</span>}
                  {[current.assignee, ...(current.members || [])].filter(Boolean).length > 0 && <span>Team: {[current.assignee, ...(current.members || [])].filter(Boolean).join(', ')}</span>}
                  {current.docsAt && <span>Updated {current.docsAt.slice(0, 10)}{current.docsBy ? ' by ' + current.docsBy : ''}</span>}
                </div>
              </div>
              {canEdit && (
                <div className="docs-actions">
                  {mode === 'read'
                    ? <button className="btn-primary" onClick={() => setMode('edit')}><Icon name="plus" /> {current.docs ? 'Edit' : 'Write docs'}</button>
                    : <>
                      <button className="btn-ghost" onClick={async () => { if (dirty && !await dialog.confirm({ title: 'Discard changes?', message: 'Your edits will be lost.', confirmLabel: 'Discard', danger: true })) return; setMode('read'); setDraft(null); }}>Cancel</button>
                      <button className="btn-primary" disabled={!dirty} onClick={save}><Icon name="save" /> Save</button>
                    </>}
                </div>
              )}
            </div>

            {mode === 'edit' ? (
              <div className="docs-editor">
                <div className="docs-edit-bar">
                  <span>Markdown: <code>#</code> headings, <code>-</code> lists, <code>**bold**</code>, <code>[text](https://…)</code>. Ctrl+S saves.</span>
                  {!(draft || '').trim() && <button className="btn-ghost" onClick={() => setDraft(TEMPLATE)}>Use a starter template</button>}
                </div>
                <div className="docs-split">
                  <textarea className="field-input docs-text" value={draft || ''} onChange={e => setDraft(e.target.value)} onKeyDown={onKey}
                    placeholder="Write the documentation for this project…" aria-label="Documentation" spellCheck />
                  <div className="docs-body docs-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(draft || '') || '<p class="docs-dim">Preview appears here.</p>' }} />
                </div>
              </div>
            ) : current.docs ? (
              <div className="docs-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(current.docs) }} />
            ) : (
              <div className="docs-empty"><Icon name="doc" /><div>No documentation for this project yet.{canEdit ? '' : ' Ask someone who can edit it to write one.'}</div></div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
