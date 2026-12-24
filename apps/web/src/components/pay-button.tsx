import { Check } from "lucide-react";
import { dateInputToIso, toDateInput } from "@/lib/date";
import type { TransactionLocal } from "@/lib/db";
import { setPaid } from "@/lib/sync";
import { useSync } from "@/lib/sync-engine";
import { useToast } from "@/lib/toast";

/** Um toque marca como pago hoje. Para outra data, abra o lancamento. */
export function PayButton({ row }: { row: TransactionLocal }) {
  const { runSync } = useSync();
  const toast = useToast();
  const save = async (paidAt: string | null) => {
    await setPaid(row.id, paidAt);
    void runSync();
  };
  const pay = () =>
    save(dateInputToIso(toDateInput())).then(
      () => toast(`${row.description}: pago hoje.`, { label: "Desfazer", run: () => void save(null) }),
      () => toast("Não foi possível salvar neste aparelho. Tente de novo.")
    );
  return (
    <button type="button" onClick={() => void pay()} aria-label={`Marcar ${row.description} como pago`} className="flex h-11 shrink-0 items-center w-11 justify-center gap-1 rounded bg-action-soft font-bold sm:w-auto sm:px-3 text-action hover:outline hover:outline-1 hover:outline-action">
      <Check className="h-5 w-5 sm:h-4 sm:w-4" aria-hidden />
      <span className="hidden sm:inline">Paguei</span>
    </button>
  );
}
