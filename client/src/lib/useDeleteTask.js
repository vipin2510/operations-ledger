// One way to delete a task everywhere: ask first, then remove it (and unlink it from any meeting that listed it).
import { useLedger } from '../context/LedgerContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function useDeleteTask() {
  const { commit } = useLedger();
  const dialog = useDialog();
  const toast = useToast();
  // Resolves true when the task was deleted.
  return async t => {
    if (!await dialog.confirm({ title: 'Delete this task?', message: '“' + t.title + '” will be removed for everyone. This cannot be undone.', confirmLabel: 'Delete', danger: true })) return false;
    commit(d => {
      d.tasks = d.tasks.filter(x => x.id !== t.id);
      (d.meetings || []).forEach(m => { if (Array.isArray(m.taskIds)) m.taskIds = m.taskIds.filter(id => id !== t.id); });
    });
    toast('Task deleted.', 'success', 3000);
    return true;
  };
}
