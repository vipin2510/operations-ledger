import { useEffect, useMemo, useState } from 'react';
import { ToastProvider } from './context/ToastContext.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { LedgerProvider, useLedger } from './context/LedgerContext.jsx';
import { UIProvider, useUI } from './context/UIContext.jsx';
import { TenderJobsProvider } from './context/TenderJobsContext.jsx';
import { TenderTray } from './components/TenderTray.jsx';
import { DialogProvider } from './context/DialogContext.jsx';
import { PrefsProvider } from './context/PrefsContext.jsx';
import { Sidebar } from './components/Sidebar.jsx';
import { Splash } from './components/Splash.jsx';
import { useAuth } from './context/AuthContext.jsx';
import { FloatingActions } from './components/FloatingActions.jsx';
import { StatsStrip } from './views/StatsStrip.jsx';
import { Dashboard } from './views/Dashboard.jsx';
import { Matrix } from './views/Matrix.jsx';
import { Meetings } from './views/Meetings.jsx';
import { ProjectModal } from './views/ProjectModal.jsx';
import { SectionModal } from './views/SectionModal.jsx';
import { TaskModal } from './views/TaskModal.jsx';
import { MeetingModal, MeetingProcessModal } from './views/MeetingModals.jsx';
import { TenderReview } from './views/TenderReview.jsx';
import { TruncationTips } from './components/TruncationTips.jsx';
import { PersonModal } from './views/PersonModal.jsx';
import { NotesModal } from './views/NotesModal.jsx';
import { VoiceModal } from './views/VoiceModal.jsx';
import { Report } from './views/Report.jsx';
import { Board } from './views/Board.jsx';
import { Approvals } from './views/Approvals.jsx';
import { ApprovalModal } from './views/ApprovalModal.jsx';
import { ShortcutKeys } from './components/ShortcutKeys.jsx';
import { PeopleHub } from './views/PeopleHub.jsx';
import { SettingsHub } from './views/SettingsHub.jsx';
import { viewAllowed } from './lib/perms.js';
import { isPipeline, TEAM_DEFAULTS, FIRM_DEFAULTS, allPeople } from './lib/model.js';

function Shell() {
  const { doc, view, setView, me } = useLedger();
  const { gated, phase } = useAuth();
  const [late, setLate] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLate(true), 8000); return () => clearTimeout(t); }, []);      // never cover the app for ever if the server is slow
  const waiting = gated && phase === 'open' && !me && !late;          // signed in, but the server has not yet said who you are and what you may see
  const { modal, notesOpen, voice } = useUI();
  useEffect(() => { if (!viewAllowed(view, me)) setView('dashboard', { replace: true }); }, [view, me, setView]);
  const team = useMemo(() => [...new Set([...TEAM_DEFAULTS, ...allPeople(doc)])], [doc]);

  let body;
  if (view === 'dashboard') body = <Dashboard />;
  else if (view === 'board') body = <Board />;
  else if (view === 'meetings') body = <Meetings />;
  else if (view === 'people' || view === 'team') body = <PeopleHub />;
  else if (view === 'followups') body = <Approvals />;
  else if (view === 'report') body = <Report />;
  else if (['settings', 'connectors', 'shortcuts', 'sidebar', 'ai'].includes(view)) body = <SettingsHub />;
  else if (view === 'all' || isPipeline(doc.pipelines, view)) body = <Matrix pipelineKey={view} />;
  else body = <Dashboard />;

  return (
    <>
      <div className="layout">
        <Sidebar />
        <div className="content">
          <StatsStrip pipelineKey={view === 'all' || isPipeline(doc.pipelines, view) ? view : null} />
          <main className={"view-" + view}><div className="container">{body}</div></main>
        </div>
      </div>

      <FloatingActions />
      <TenderTray />
      <ShortcutKeys />
      <TruncationTips />
      <Splash show={waiting} />

      <datalist id="firmsList">{FIRM_DEFAULTS.map(f => <option key={f} value={f} />)}</datalist>
      <datalist id="teamList">{team.map(n => <option key={n} value={n} />)}</datalist>

      {modal?.type === 'project' && <ProjectModal {...modal} />}
      {modal?.type === 'section' && <SectionModal {...modal} />}
      {modal?.type === 'task' && <TaskModal {...modal} />}
      {modal?.type === 'meeting' && <MeetingModal {...modal} />}
      {modal?.type === 'tenderReview' && <TenderReview />}
      {modal?.type === 'process' && <MeetingProcessModal {...modal} />}
      {modal?.type === 'person' && <PersonModal {...modal} />}
      {modal?.type === 'approval' && <ApprovalModal {...modal} />}
      {notesOpen && <NotesModal />}
      {voice && <VoiceModal {...voice} />}
    </>
  );
}

export function App() {
  return (
    <ToastProvider>
      <DialogProvider>
      <AuthProvider>
        <LedgerProvider>
          <PrefsProvider>
          <UIProvider>
          <TenderJobsProvider>
            <Shell />
          </TenderJobsProvider>
          </UIProvider>
          </PrefsProvider>
        </LedgerProvider>
      </AuthProvider>
      </DialogProvider>
    </ToastProvider>
  );
}
