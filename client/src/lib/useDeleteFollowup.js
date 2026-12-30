// Delete one follow-up of a chain: ask first, then remove it. Resolves true when it was deleted.
import { useLedger } from '../context/LedgerContext.jsx';
import { useDialog } from '../context/DialogContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function useDeleteFollowup() {
  const { commit } = useLedger();
  const dialog = useDialog();
  const toast = useToast();
  return async (approvalId, f) => {
    if (!await dialog.confirm({ title: 'Delete this follow-up?', message: '“' + (f.text || 'Follow-up') + '” will be removed from the chain for everyone. This cannot be undone.', confirmLabel: 'Delete', danger: true })) return false;
    commit(d => { const a = (d.approvals || []).find(x => x.id === approvalId); if (a) a.followups = (a.followups || []).filter(x => x.id !== f.id); });
    toast('Follow-up deleted.', 'success', 3000);
    return true;
  };
}
