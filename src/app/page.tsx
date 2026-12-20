import { loadLedger } from "@/lib/ledger";
import { LedgerApp } from "@/components/ledger-app";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { ledger, ok, error } = await loadLedger();
  return <LedgerApp ledger={ledger} ok={ok} error={error ?? null} />;
}
