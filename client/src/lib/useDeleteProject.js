// One way to delete a project everywhere: ask first, then remove it. Its tasks are kept (they become General tasks).
import { useLedger } from '../context/LedgerContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function useDeleteProject() {
  const { commit, doc, setExpandedId } = useLedger();
  const dialog = useDialog();
  const toast = useToast();
  // Resolves true when the project was deleted.
  return async p => {
    const n = doc.tasks.filter(t => t.projectId === p.id).length;
    const keep = n ? ' Its ' + n + ' task' + (n === 1 ? '' : 's') + ' will stay, as General tasks.' : '';
    if (!await dialog.confirm({ title: 'Delete this project?', message: '“' + p.name + '” will be removed for everyone.' + keep + ' This cannot be undone.', confirmLabel: 'Delete', danger: true })) return false;
    commit(d => {
      d.projects = d.projects.filter(x => x.id !== p.id);
      d.tasks.forEach(t => { if (t.projectId === p.id) { t.projectId = null; t.pipeline = null; } });
    });
    if (setExpandedId) setExpandedId(null);
    toast('Project deleted.', 'success', 4000);
    return true;
  };
}
