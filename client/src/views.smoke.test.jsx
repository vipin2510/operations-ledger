// Render every screen against realistic data (server-side render) to catch crashes.
import { describe, it, expect, beforeAll } from 'vitest';
import { renderToString } from 'react-dom/server';
import { ToastProvider } from './context/ToastContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { LedgerProvider, STORAGE_KEY } from './context/LedgerContext.jsx';
import { UIProvider } from './context/UIContext.jsx';
import { Dashboard } from './views/Dashboard.jsx';
import { Matrix } from './views/Matrix.jsx';
import { StatsStrip } from './views/StatsStrip.jsx';
import { Board } from './views/Board.jsx';
import { Meetings } from './views/Meetings.jsx';
import { People } from './views/People.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { FloatingActions } from './components/FloatingActions.jsx';
import { VoiceModal } from './views/VoiceModal.jsx';
import { InfoTip } from './components/InfoTip.jsx';
import { PeoplePicker } from './components/PeoplePicker.jsx';
import { Select } from './components/Select.jsx';
import { TaskModal } from './views/TaskModal.jsx';
import { Approvals } from './views/Approvals.jsx';
import { ApprovalModal } from './views/ApprovalModal.jsx';
import { today } from './lib/format.js';

const seed = {
  projects: [
    { id: 'a', pipeline: 'ai', name: 'Forest <b>Suite</b>', client: 'CG Forest', firms: [{ firm: 'X', value: 100000 }, { firm: 'Y', value: 50000 }], status: 'sanctioned',
      assignee: 'Aman ji',
      stages: { lead: { status: 'done', date: '2020-01-01' }, proposal: { status: 'done', date: today() }, followup: { status: 'in_progress', date: today() } }, notes: 'n' },
    { id: 'b', pipeline: 'gem', name: 'Tender', stages: {} },
  ],
  targets: { ai: 1000000 },
  tasks: [{ id: 't3', title: 'Call DRM', projectId: 'a', due: '2020-01-01', assignees: ['Someone else'] }, { id: 't1', title: 'Call Railtel', due: '2020-01-01', assignees: ['Aman ji'], priority: 'high' }, { id: 't2', title: 'Done', status: 'done', completedAt: today() }],
  meetings: [{ id: 'm1', title: 'Demo', datetime: '2026-12-01T10:00', attendees: ['Aman ji'], agenda: 'x', summary: 's', taskIds: ['t1'], done: true, completedAt: '2026-12-02' }],
  people: [{ id: 'p1', name: 'Aman ji', phone: '+919876543210', role: 'Ops' }],
  approvals: [{ id: 'ap1', title: 'GeM verification <b>X</b>', kind: 'gem', owner: 'Aman ji', stage: 'query', nextDate: '2020-01-01', nextAction: 'Call GeM helpdesk', papers: [{ id: 'q1', name: 'PAN card', state: 'have' }, { id: 'q2', name: 'GST certificate', state: 'needed', who: 'Aman ji' }], blockers: [{ id: 'b1', text: 'Test report pending', with: 'STQC lab', owner: 'Aman ji', since: '2020-01-01' }], comments: [{ id: 'c1', text: 'Called', byName: 'Aman ji', at: '2026-12-01T10:00:00Z' }] }],
};

beforeAll(() => {
  globalThis.localStorage = { getItem: k => (k === STORAGE_KEY ? JSON.stringify(seed) : null), setItem() {}, removeItem() {} };
});

// SSR separates adjacent text nodes with <!-- -->; drop them so text assertions read naturally.
const strip = h => h.replace(/<!-- -->/g, '');
const wrap = node => strip(renderToString(
  <ToastProvider><AuthProvider><LedgerProvider><UIProvider>{node}</UIProvider></LedgerProvider></AuthProvider></ToastProvider>,
));

const asDev = node => strip(renderToString(
  <ToastProvider><AuthProvider>
    <LedgerProvider initialMe={{ email: 'dev@x.com', name: 'Aman ji', role: 'developer', perms: { projects: { view: 'own', edit: 'own', create: false, delete: false }, tasks: { view: 'own', edit: 'own', create: true, delete: false }, financials: false, targets: 'none', meetings: 'none', people: 'none', pipelines: false, users: false, comment: true, logTime: true } }}>
      <UIProvider>{node}</UIProvider>
    </LedgerProvider>
  </AuthProvider></ToastProvider>,
));

describe('views render with data', () => {
  it('approvals tracker shows owner, impediment, documents as follow-ups and overdue follow-up (and escapes HTML)', () => {
    const html = wrap(<Approvals />);
    expect(html).toContain('GeM verification &lt;b&gt;X&lt;/b&gt;');
    expect(html).toContain('Test report pending'); expect(html).toContain('STQC lab'); expect(html).toContain('Get GST certificate'); expect(html).toContain('Call GeM helpdesk');
    expect(html).toMatch(/days overdue/); expect(html).toContain('Add another follow-up'); expect(html).not.toContain('Query raised');
    const modal = wrap(<ApprovalModal editId="ap1" />);
    expect(modal).toContain('Follow-ups'); expect(modal).not.toContain('Documents required'); expect(modal).toContain('Get GST certificate'); expect(modal).not.toContain('what was done'); expect(html).not.toContain('Log'); expect(modal).not.toContain('Impediments');
    expect(wrap(<ApprovalModal kind="stqc" />)).toContain('Get Application form');
  });
  it('chrome', () => {
    expect(wrap(<><Sidebar /><FloatingActions /></>)).toMatch(/Dashboard[\s\S]*Chatbot[\s\S]*Add Project[\s\S]*Add Task[\s\S]*Add Meeting[\s\S]*Notes/);
  });
  it('dashboard shows next tasks and escapes HTML', () => {
    const html = wrap(<Dashboard />);
    expect(html).toContain('Call DRM');
    expect(html).toContain('overdue');
    expect(html).not.toContain('<b>Suite</b>');
  });
  it('dashboard second row: workload, targets and meetings (full-access view)', () => {
    const html = wrap(<Dashboard />);
    expect(html).toContain('Workload &amp; deadlines');
    expect(html).not.toContain('Targets');
    expect(html).toContain('Upcoming meetings');
    expect(html).toContain('Aman ji');
    expect(html).not.toContain('My day');
  });
  it('a developer does not get admin controls or money', () => {
    const nav = asDev(<><Sidebar /><FloatingActions /></>);
    for (const gone of ['Meetings', 'People', 'Add Project', 'Notes', 'Export', 'Pipeline</button>']) expect(nav).not.toContain(gone);
    expect(nav).toContain('Settings');   // everyone has Settings (connectors, shortcuts, sidebar)
    expect(nav).not.toContain('Team &amp; Roles');
    expect(nav).toContain('Daily Report'); expect(nav).toContain('Chatbot');
    const sec = asDev(<><StatsStrip pipelineKey="ai" /><Matrix pipelineKey="ai" /></>);
    expect(sec).not.toContain('Pipeline value'); expect(sec).not.toContain('Edit section'); expect(sec).not.toContain('>Value<');
    const dash = asDev(<Dashboard />);
    expect(dash).toContain('My day'); expect(dash).not.toContain('Workload');
    expect(dash).not.toContain('Pipeline value'); expect(dash).not.toContain('Upcoming meetings');
  });
  it('matrix + stats strip', () => {
    const html = wrap(<><StatsStrip pipelineKey="ai" /><Matrix pipelineKey="ai" /></>);
    expect(html).toContain('2 firms');
    expect(html).toContain('Open tasks');
    expect(html).toContain('Next pending task');
    expect(html).toContain('Call DRM');
    expect(html).not.toMatch(/Missed steps|>Idle<|Proposal/);
    expect(html).toContain('Sanctioned');
  });
  it('empty pipeline shows the empty state', () => {
    expect(wrap(<Matrix pipelineKey="training" />)).toContain('No projects yet in Training Dept');
  });
  it('project target is a column on the section table and a detail on the project', () => {
    const html = wrap(<Matrix pipelineKey="ai" />);
    expect(html).toContain('>Target<');
  });
  it('board has three lanes (To do, Doing, On hold) plus a small Done dump', () => {
    const html = wrap(<Board />);
    for (const col of ['To do', 'Doing', 'On hold']) expect(html).toContain(col);
    expect(html).not.toContain('Review');
    expect(html).toContain('kb-dump-bar'); expect(html).toContain('Drop finished tasks here');
    expect(html).not.toContain('kb-done');                              // Done is no longer a lane
    expect(html).toContain('Call Railtel');
    expect(html).toContain('Aman ji');
    expect(html).toContain('General');
    expect((html.match(/Add task/g) || []).length).toBeGreaterThanOrEqual(3);   // To do, Doing, On hold each get their own
    expect(html).toContain('Add a task to Doing');
    expect(html).not.toContain('Add a task to Done');
  });
  it('a developer can move only the cards they own', () => {
    const html = asDev(<Board />);
    expect(html).toContain('Add Task');
    expect((html.match(/Move right/g) || []).length).toBe(1);        // their own task…
    expect((html.match(/draggable="true"/g) || []).length).toBe(1);  // …and nothing else is draggable
  });
  it('meetings', () => expect(wrap(<Meetings />)).toContain('Completed'));
  it('the chatbot opens in chat mode: a message box with a Voice / Chat switch', () => {
    const html = wrap(<VoiceModal mode="assistant" />);
    expect(html).toContain('chat-input'); expect(html).toContain('Voice'); expect(html).toContain('Chat');
    expect(html).not.toContain('chat-waves');
    expect(html).not.toContain('vo-blob');
  });
  it('dictation keeps the simple blob overlay', () => {
    const html = wrap(<VoiceModal mode="dictate" />);
    expect(html).toContain('vo-blob');
    expect((html.match(/<button/g) || []).length).toBe(1);
  });
  it('people picker shows chosen names as chips', () => {
    const html = wrap(<PeoplePicker value={['Aman ji', 'Vipin ji']} onChange={() => {}} options={['Aman ji', 'Vipin ji', 'DRM sir']} />);
    expect(html).toContain('Aman ji');
    expect(html).toContain('Remove Vipin ji');
    expect(html).not.toContain('DRM sir');
  });
  it('themed select shows the chosen label, handles fragments/maps, and is not a native select', () => {
    const html = wrap(<Select value="b" onChange={() => {}} aria-label="Pick"><option value="a">Alpha</option><>{['b', 'c'].map(k => <option key={k} value={k}>{'Item ' + k}</option>)}</></Select>);
    expect(html).toContain('Item b');
    expect(html).toContain('aria-label="Pick"');
    expect(html).not.toContain('<select');
    expect(html).not.toContain('Alpha');           // list is closed until clicked
    expect(wrap(<Select defaultValue="x"><option value="y">Why</option></Select>)).toContain('Select…');
  });
  it('info tip is closed until clicked', () => {
    const html = wrap(<InfoTip>secret help</InfoTip>);
    expect(html).not.toContain('secret help');
  });
  it('people', () => expect(wrap(<People />)).toContain('WhatsApp'));
});
