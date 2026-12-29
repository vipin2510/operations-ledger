import { useEffect, useRef, useState } from 'react';
import { useTenderJobs } from '../context/TenderJobsContext.jsx';
import { useLedger } from '../context/LedgerContext.jsx';
import { useUI } from '../context/UIContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Modal, ModalHead, useAutoFocus, enterToSave } from '../components/Modal.jsx';
import { MicButton } from '../components/MicButton.jsx';
import { TenderPanel } from '../components/TenderPanel.jsx';
import { Icon } from '../components/Icon.jsx';
import { formatINR, indianGroup, parseDigits, today, isValidISO, newId } from '../lib/format.js';
import { clampToTender, normalizeProject, normalizeTask, nextTaskOrder, isPipeline, allPeople } from '../lib/model.js';
import { Select } from '../components/Select.jsx';
import { can } from '../lib/perms.js';
import { PeoplePicker } from '../components/PeoplePicker.jsx';
import { useDeleteProject } from '../lib/useDeleteProject.js';

const PLACEHOLDERS = {
  ai: { name: 'e.g. Forest Dept AI Command Suite', client: 'e.g. CG Mandi Board', clientLabel: 'Client / Department' },
  gem: { name: 'e.g. Forest Dept – Field Equipment Tender', client: 'e.g. CG Forest Dept', clientLabel: 'Tendering Department' },
  training: { name: 'e.g. Bilaspur Court – AI Workshop (2 days)', client: 'e.g. District & Sessions Court, Bilaspur', clientLabel: 'Sponsor / Institution' },
};
const FALLBACK_PH = { name: 'e.g. New engagement', client: 'e.g. Client / Department', clientLabel: 'Client / Department' };

export function ProjectModal({ editingId, pipeline, tenderJobId }) {
  const { doc } = useLedger();
  const { closeModal } = useUI();
  const editing = editingId ? doc.projects.find(p => p.id === editingId) : null;
  const [picked, setPicked] = useState(pipeline || null);
  const target = editing ? editing.pipeline : picked;

  // No pipeline chosen yet (Add from dashboard) → show the picker.
  if (!editing && !target) {
    return (
      <Modal onClose={closeModal} maxWidth={460}>
        <ModalHead eyebrow="New Project" title="Choose a pipeline" onClose={closeModal} />
        <div className="modal-body">
          {Object.keys(doc.pipelines).map(k => (
            <button key={k} className="btn-secondary" onClick={() => setPicked(k)} style={{ justifyContent: 'flex-start', padding: '14px 16px', fontSize: 14 }}>
              <span className="summary-icon" style={{ width: 28, height: 28 }}><Icon name={doc.pipelines[k].icon} /></span>
              {doc.pipelines[k].label}
            </button>
          ))}
        </div>
      </Modal>
    );
  }
  return <ProjectForm editing={editing} pipelineKey={target} tenderJobId={tenderJobId} />;
}

function ProjectForm({ editing, pipelineKey, tenderJobId }) {
  const { doc, commit, setView, me } = useLedger();
  const deleteProject = useDeleteProject();
  const { closeModal } = useUI();
  const toast = useToast();
  const tj = useTenderJobs();
  const [formId] = useState(() => newId());
  const pipe = doc.pipelines[pipelineKey];
  const ph = PLACEHOLDERS[pipelineKey] || FALLBACK_PH;
  const nameRef = useAutoFocus();

  const initFirms = (editing && editing.firms && editing.firms.length)
    ? editing.firms
    : (editing && (editing.firm || editing.value) ? [{ firm: editing.firm, value: editing.value }] : [{ firm: '', value: '' }]);

  const [f, setF] = useState({
    name: editing?.name || '', client: editing?.client || '', status: editing?.status || 'pipeline',
    contact: editing?.contact || '', assignee: editing?.assignee || '',
    nextStep: '', nextDue: '', notes: editing?.notes || '',
    section: editing?.pipeline || pipelineKey,
  });
  const [members, setMembers] = useState(editing?.members || []);
  const [tender, setTender] = useState(editing?.tender || null);      // GeM only: what the AI read out of the tender document
  const [firms, setFirms] = useState(initFirms.map(x => ({ firm: x.firm || '', value: x.value ? indianGroup(x.value) : '' })));
  const [target, setTarget] = useState(editing?.target ? indianGroup(editing.target) : '');
  const showMoney = can(me).money;
  const [nameErr, setNameErr] = useState(false);
  const [tab, setTab] = useState(editing ? 'manual' : 'ai');      // GeM projects: 'ai' = upload the tender and let the AI fill everything | 'manual' = type it in
  const set = k => v => setF(prev => ({ ...prev, [k]: v }));
  const total = firms.reduce((s, x) => s + parseDigits(x.value), 0);
  const patchFirm = (i, patch) => setFirms(list => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  // A tender was read: fill the project's own fields from it — only the ones still empty, never what was typed.
  const fillFromTender = t => {
    setTender(t);
    if (!t) return;
    const first = clampToTender({ tender: t }, '', true).date;
    const filled = []; const n = { ...f };
    if (!f.name.trim() && t.title) { n.name = t.title; filled.push('name'); setNameErr(false); }
    if (!f.client.trim() && t.department) { n.client = t.department; filled.push('client'); }
    const scopeText = ((t.scope || []).find(a => a.ok && a.summary) || {}).summary;
    if (!f.notes.trim() && (t.summary || t.bidNo || scopeText)) { n.notes = [t.bidNo && 'Bid no: ' + t.bidNo, t.summary, scopeText && scopeText !== t.summary ? 'Scope: ' + scopeText : ''].filter(Boolean).join('\n'); filled.push('notes'); }
    if (!f.nextStep.trim() && t.closing) { n.nextStep = 'Submit the bid on GeM' + (t.bidNo ? ' (' + t.bidNo + ')' : ''); if (!isValidISO(f.nextDue)) n.nextDue = first; filled.push('first task'); }
    setF(n);
    if (t.estimatedValue && !firms.some(x => parseDigits(x.value) > 0)) { setFirms(list => list.map((x, i) => (i === 0 ? { ...x, value: indianGroup(t.estimatedValue) } : x))); filled.push('value'); }
    if (filled.length) toast('Filled from the tender: ' + filled.join(', ') + '. Check them.', 'success', 7000);
  };

  // Opened from the "tender is ready" box for a project that does not exist yet: load what was read in the background.
  const picked = useRef(false);
  useEffect(() => {
    if (picked.current || !tenderJobId || editing) return;
    const j = tj.jobs.find(x => x.id === tenderJobId);
    if (j && j.status === 'done' && j.tender) { picked.current = true; fillFromTender(j.tender); tj.take(j.id); }
  });   // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    const name = f.name.trim();
    if (!name) { setNameErr(true); nameRef.current?.focus(); return; }
    const cleanFirms = firms.map(x => ({ firm: x.firm.trim(), value: parseDigits(x.value) })).filter(x => x.firm || x.value);
    const stepText = f.nextStep.trim();
    const stepDue = isValidISO(f.nextDue) ? f.nextDue : '';
    const data = {
      name, client: f.client.trim(), firm: cleanFirms[0] ? cleanFirms[0].firm : '', firms: cleanFirms,
      value: cleanFirms.reduce((s, x) => s + x.value, 0), target: parseDigits(target), status: f.status,
      contact: f.contact.trim(), assignee: f.assignee.trim(), notes: f.notes.trim(),
      members: members.filter(m => m.toLowerCase() !== f.assignee.trim().toLowerCase()),
      ...(pipelineKey === 'gem' && tender ? { tender } : {}),
    };
    let movedTo = null;

    if (editing) {
      commit(d => {
        const p = d.projects.find(x => x.id === editing.id);
        if (isPipeline(d.pipelines, f.section) && f.section !== p.pipeline) {
          const valid = new Set(d.pipelines[f.section].stages.map(s => s.id));
          p.stages = Object.fromEntries(Object.entries(p.stages || {}).filter(([k]) => valid.has(k)));
          p.pipeline = f.section;
          movedTo = f.section;
        }
        Object.assign(p, data, { updatedAt: today() });
        if (!data.tender) delete p.tender;
      });
      if (f.section !== editing.pipeline && isPipeline(doc.pipelines, f.section)) { movedTo = f.section; setView(f.section); }
    } else {
      const np = normalizeProject({
        id: newId(), pipeline: pipelineKey, stages: {}, createdAt: today(), updatedAt: today(),
        ...data,
      }, doc.pipelines);
      commit(d => {
        d.projects.push(np);
        // An optional first task, linked to the new project.
        if (stepText) {
          const t = normalizeTask({ title: stepText, assignee: np.assignee, due: clampToTender(np, stepDue).date, projectId: np.id, pipeline: np.pipeline, source: 'project', order: nextTaskOrder(d.tasks) }, d.pipelines);
          if (t) d.tasks.push(t);
        }
      });
    }
    toast(movedTo ? 'Moved to ' + doc.pipelines[movedTo].label + '.' : (editing ? 'Changes saved.' : 'Project added.'), 'success');
    closeModal();
  };

  const isGem = f.section === 'gem' || pipelineKey === 'gem';
  const aiTab = isGem && tab === 'ai';
  return (
    <Modal onClose={closeModal}>
      <div onKeyDown={enterToSave(save)}>
        <ModalHead eyebrow={pipe.label + ' Pipeline'} title={editing ? 'Edit Project' : 'New Project'} onClose={closeModal} />
        <div className="modal-body">
          {isGem && (
            <div className="pm-tabs" role="tablist" aria-label="How to fill this tender project">
              <button type="button" role="tab" aria-selected={tab === 'ai'} className={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}><Icon name="spark" /> AI upload <small>upload the tender, AI fills everything</small></button>
              <button type="button" role="tab" aria-selected={tab === 'manual'} className={tab === 'manual' ? 'on' : ''} onClick={() => setTab('manual')}><Icon name="pencil" /> Manual <small>type the details yourself</small></button>
            </div>
          )}
          {aiTab && (
            <div>
              <TenderPanel mode="ai" tender={tender} canEdit ctx={editing ? 'p:' + editing.id : 'new:' + formId} who={me && me.name} onChange={fillFromTender} onEdit={setTender} />
              {tender && <div className="pm-ai-note">Project name, client, value and first task were filled from the tender where they were empty. <button type="button" className="btn-ghost" onClick={() => setTab('manual')}>Review &amp; edit in Manual</button></div>}
            </div>
          )}
          <div>
            <div className="label-row"><label className="field-label" htmlFor="f_name">Project Name *</label><MicButton value={f.name} onText={set('name')} /></div>
            <input ref={nameRef} className={'field-input' + (nameErr ? ' invalid' : '')} id="f_name" value={f.name} maxLength={200} placeholder={ph.name}
              onChange={e => { set('name')(e.target.value); setNameErr(false); }} />
            <div className={'field-error' + (nameErr ? ' show' : '')}>Project name is required.</div>
          </div>
          {!aiTab && editing && (
            <div>
              <label className="field-label" htmlFor="f_move">Section <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(move to another head)</span></label>
              <Select className="field-select" id="f_move" value={f.section} onChange={e => set('section')(e.target.value)}>
                {Object.keys(doc.pipelines).map(k => <option key={k} value={k}>{doc.pipelines[k].label}</option>)}
              </Select>
            </div>
          )}
          {!aiTab && <>
          <div>
            <label className="field-label" htmlFor="f_client">{ph.clientLabel}</label>
            <input className="field-input" id="f_client" value={f.client} maxLength={200} placeholder={ph.client} onChange={e => set('client')(e.target.value)} />
          </div>
          <div>
            <div className="label-row">
              <label className="field-label">Firms &amp; values <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(one row per firm — total = sum)</span></label>
              <button type="button" className="btn-secondary" style={{ padding: '4px 10px' }} onClick={() => setFirms(l => [...l, { firm: '', value: '' }])}>+ Firm</button>
            </div>
            <div>
              {firms.map((x, i) => (
                <div className="firm-row" key={i}>
                  <input className="field-input" list="firmsList" placeholder="Firm (e.g. Bhavin Service)" maxLength={120} value={x.firm} onChange={e => patchFirm(i, { firm: e.target.value })} />
                  <input className="field-input mono" inputMode="numeric" placeholder="Value ₹" value={x.value} onChange={e => patchFirm(i, { value: indianGroup(e.target.value) })} />
                  <button type="button" className="chev" title="Remove firm"
                    onClick={() => setFirms(l => (l.length > 1 ? l.filter((_, j) => j !== i) : [{ firm: '', value: '' }]))}><Icon name="trash" /></button>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--line-soft)' }}>
              <span className="field-label" style={{ margin: 0 }}>Total value</span>
              <span className="mono" style={{ fontWeight: 700, fontSize: 15, color: 'var(--ink-1)' }}>{total ? '₹' + indianGroup(total) + '  ·  ' + formatINR(total) : '—'}</span>
            </div>
          </div>
          {showMoney && (
            <div>
              <label className="field-label" htmlFor="f_target">Target ₹ <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional — what you aim to win from this)</span></label>
              <input className="field-input mono" id="f_target" inputMode="numeric" placeholder="e.g. 25,00,000" value={target} onChange={e => setTarget(indianGroup(e.target.value))} />
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="f_contact">Contact Person <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(at client side)</span></label>
            <input className="field-input" id="f_contact" value={f.contact} maxLength={120} placeholder="e.g. Ramvichar ji" onChange={e => set('contact')(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="f_status">Status</label>
            <Select className="field-select" id="f_status" value={f.status} onChange={e => set('status')(e.target.value)}>
              <option value="pipeline">In Pipeline</option>
              <option value="sanctioned">Sanctioned (work won)</option>
              <option value="completed">Completed (received)</option>
            </Select>
          </div>

          <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 14, marginTop: 4 }}>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 9, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--copper)', fontWeight: 600, marginBottom: 10 }}>Action Tracking</div>
            <div>
              <label className="field-label" htmlFor="f_assignee">Assigned To <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(who owns this on your side)</span></label>
              <input className="field-input" list="teamList" id="f_assignee" value={f.assignee} maxLength={120} placeholder="e.g. Divij ji, Aman ji" onChange={e => set('assignee')(e.target.value)} />
            </div>
            <div style={{ marginTop: 12 }}>
              <label className="field-label" htmlFor="f_members">Team on this project <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(everyone listed here sees it; you can add people at your level or below — for someone senior, a request is raised)</span></label>
              <PeoplePicker id="f_members" value={members} onChange={setMembers} options={allPeople(doc)} placeholder="Type a name to add…" />
            </div>
            {!editing && <>
            <div style={{ marginTop: 12 }}>
              <div className="label-row">
                <label className="field-label" htmlFor="f_nextStep">First task <span style={{ color: 'var(--ink-4)', fontWeight: 400 }}>(optional — add more tasks after, from the project row)</span></label>
                <MicButton value={f.nextStep} onText={set('nextStep')} />
              </div>
              <input className="field-input" id="f_nextStep" value={f.nextStep} maxLength={240} placeholder="e.g. Call DRM ji to schedule demo" onChange={e => set('nextStep')(e.target.value)} />
            </div>
            <div style={{ marginTop: 12 }}>
              <label className="field-label" htmlFor="f_nextDue">Due</label>
              <input className="field-input mono" id="f_nextDue" type="date" value={f.nextDue} onChange={e => set('nextDue')(e.target.value)} />
            </div>
            </>}
          </div>

          {isGem && (
            <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 14, marginTop: 4 }}>
              <div className="field-label">Tender details</div>
              <TenderPanel mode="manual" tender={tender} canEdit ctx={editing ? 'p:' + editing.id : 'new:' + formId} who={me && me.name} onChange={fillFromTender} onEdit={setTender} />
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 14, marginTop: 4 }}>
            <div className="label-row"><label className="field-label" htmlFor="f_notes">Notes</label><MicButton value={f.notes} onText={set('notes')} /></div>
            <textarea className="field-textarea" id="f_notes" maxLength={4000} value={f.notes} onChange={e => set('notes')(e.target.value)}
              placeholder={pipelineKey === 'training' ? 'Audience size, mode (online/offline), key topics, dates…' : 'Key details, blockers, history…'} />
          </div>
          </>}
        </div>
        <div className="modal-foot">
          {editing && can(me).deleteProject(editing) && <button className="btn-danger" style={{ marginRight: 'auto' }} onClick={async () => { if (await deleteProject(editing)) closeModal(); }}><Icon name="trash" /> Delete project</button>}
          <button className="btn-ghost" onClick={closeModal}>Cancel</button>
          <button className="btn-primary" onClick={save}>{editing ? 'Save Changes' : 'Add Project'}</button>
        </div>
      </div>
    </Modal>
  );
}
