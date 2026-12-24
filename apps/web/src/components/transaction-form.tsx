import { MAX_AMOUNT_CENTS, MAX_INSTALLMENTS, TransactionType } from "@gf/shared";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { dateInputToIso, toDateInput } from "@/lib/date";
import type { TransactionLocal } from "@/lib/db";
import { descriptionOptions } from "@/lib/descriptions";
import { formatMoney } from "@/lib/money";
import { createInstallments, createRecurringExpense, createTransaction, deleteInstallmentsFrom, deleteTransaction, hideDescription, restoreTransaction, updateTransaction } from "@/lib/sync";
import { useSync } from "@/lib/sync-engine";
import { useToast } from "@/lib/toast";
import { CategoryPicker } from "./category-picker";
import { DescriptionInput } from "./description-input";
import { MoneyInput } from "./money-input";
import { Button } from "./ui/button";
import { Field, FormError } from "./ui/field";
import { Segmented } from "./ui/segmented";
import { Sheet } from "./ui/sheet";
import { useWallet, useWalletData } from "./wallet-layout";

type Repeat = "once" | "monthly" | "installments";

export function TransactionForm({ row, onClose }: { row?: TransactionLocal; onClose: () => void }) {
  const { wallet } = useWallet();
  const data = useWalletData();
  const { runSync } = useSync();
  const toast = useToast();
  const [type, setType] = useState(row?.type ?? TransactionType.EXPENSE);
  const [cents, setCents] = useState(row?.amountCents ?? 0);
  const [description, setDescription] = useState(row?.description ?? "");
  const [categoryId, setCategoryId] = useState(row?.categoryId ?? "");
  const [day, setDay] = useState(row ? toDateInput(row.occurredAt) : toDateInput());
  const [repeat, setRepeat] = useState<Repeat>("once");
  const [count, setCount] = useState("");
  // Nulo: ninguem mexeu. Compra ate hoje ja foi paga; conta fixa e parcela so quando a pessoa disser.
  const [paidChoice, setPaidChoice] = useState<boolean | null>(row?.type === TransactionType.EXPENSE ? Boolean(row.paidAt) : null);
  const [paidDayChoice, setPaidDayChoice] = useState(row?.paidAt ? toDateInput(row.paidAt) : null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isExpense = type === TransactionType.EXPENSE;
  const kind = isExpense && !row ? repeat : "once";
  const installments = Number(count);
  const validCount = installments >= 2 && installments <= MAX_INSTALLMENTS;
  const today = toDateInput();
  const paid = paidChoice ?? (kind === "once" && day <= today);
  const paidDay = paidDayChoice ?? (row || day > today ? today : day);
  const suggestions = data ? descriptionOptions(data, type) : [];
  const categories = (data?.categories ?? [])
    .filter((category) => String(category.type) === String(type) && (!category.archivedAt || category.id === categoryId))
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const ruleActive = Boolean(row?.recurringExpenseId && data?.recurring.some((entry) => entry.id === row.recurringExpenseId && !entry.archivedAt));
  const hasNextInstallments = Boolean(row?.installmentId && (row.installmentNumber ?? 0) < (row.installmentCount ?? 0));

  const run = async (work: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
      void runSync();
      done();
      onClose();
    } catch {
      setBusy(false);
      setFailure("Não foi possível salvar neste aparelho. Confira os campos e tente de novo.");
    }
  };

  const submit = () => {
    const occurredAt = dateInputToIso(day);
    // Sem descricao, o nome da categoria ja diz o bastante: "Mercado, R$ 80".
    const text = description.trim() || categories.find((category) => category.id === categoryId)?.name || "";
    const next: Record<string, string> = {};
    if (!cents) next.cents = "Digite o valor.";
    if (cents > MAX_AMOUNT_CENTS) next.cents = "O valor é alto demais.";
    if (!text) next.description = "Escreva algo ou escolha uma categoria.";
    if (!occurredAt) next.day = "Escolha uma data.";
    const paidAt = isExpense && paid ? dateInputToIso(paidDay) : null;
    if (isExpense && paid && !paidAt) next.paidDay = "Escolha a data do pagamento.";
    if (paidAt && paidDay > today) next.paidDay = "A data do pagamento não pode ser depois de hoje.";
    if (kind === "installments" && !validCount) next.count = `Informe de 2 a ${MAX_INSTALLMENTS} parcelas.`;
    setErrors(next);
    if (Object.keys(next).length || !occurredAt) return;

    const input = {
      walletId: wallet.id,
      accountId: row?.accountId ?? wallet.accounts[0]?.id ?? "",
      type,
      amountCents: cents,
      occurredAt,
      description: text,
      categoryId: categoryId || null,
      paidAt
    };
    void run(
      () => {
        if (row) return updateTransaction(row, input);
        if (kind === "monthly") return createRecurringExpense({ ...input, dayOfMonth: Number(day.slice(8)), startMonth: day.slice(0, 7) }, paidAt);
        if (kind === "installments") return createInstallments(input, installments);
        return createTransaction(input);
      },
      () => toast(row ? "Alterações salvas." : kind === "monthly" ? "Conta fixa salva." : kind === "installments" ? `${installments} parcelas lançadas.` : "Lançamento salvo.")
    );
  };

  const remove = (rest: boolean) => {
    if (!row) return;
    let removed = [row];
    void run(
      async () => {
        if (rest) removed = await deleteInstallmentsFrom(row);
        else await deleteTransaction(row);
      },
      () =>
        toast(removed.length > 1 ? `${removed.length} parcelas excluídas.` : "Lançamento excluído.", {
          label: "Desfazer",
          run: () => void Promise.all(removed.map(restoreTransaction)).then(() => runSync())
        })
    );
  };

  return (
    <Sheet
      title={row ? "Editar lançamento" : "Novo lançamento"}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button type="submit" busy={busy} className="flex-1">
            {busy ? "Salvando…" : "Salvar"}
          </Button>
          {row && (
            <Button variant="danger" onClick={() => remove(false)} disabled={busy}>
              <Trash2 className="h-4 w-4" aria-hidden />
              Excluir
            </Button>
          )}
        </>
      }
    >
      <Segmented
        label="Tipo"
        value={type}
        onChange={(value) => {
          setType(value);
          setCategoryId("");
        }}
        options={[
          { value: TransactionType.EXPENSE, label: "Gasto" },
          { value: TransactionType.INCOME, label: "Receita" }
        ]}
      />
      <Field label={kind === "installments" ? "Valor da parcela" : "Valor"} error={errors.cents}>
        <MoneyInput cents={cents} onCentsChange={setCents} autoFocus={!row} className="h-16 pl-12 text-xl font-bold" />
      </Field>
      {!row && isExpense && (
        <div className="grid gap-4">
          <Segmented
            label="Repetição"
            value={repeat}
            onChange={setRepeat}
            options={[
              { value: "once", label: "Uma vez" },
              { value: "monthly", label: "Conta fixa" },
              { value: "installments", label: "Parcelado" }
            ]}
          />
          {kind === "installments" && (
            <Field label="Número de parcelas" error={errors.count} hint={validCount && cents ? `${installments} vezes de ${formatMoney(cents)}. Total: ${formatMoney(cents * installments)}` : undefined}>
              <input className="field" inputMode="numeric" value={count} onChange={(event) => setCount(event.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="Ex.: 10" />
            </Field>
          )}
          {kind === "monthly" && <p className="text-muted">Entra sozinha todo dia {Number(day.slice(8)) || 1}. Para mudar ou parar, abra Próximos.</p>}
        </div>
      )}
      <CategoryPicker categories={categories} value={categoryId} onChange={setCategoryId} />
      <Field label="Descrição" error={errors.description} hint="Opcional se você escolheu a categoria.">
        <DescriptionInput
          value={description}
          options={suggestions}
          onValueChange={setDescription}
          onPick={(option) => {
            setDescription(option.text);
            if (!categoryId && categories.some((category) => category.id === option.categoryId)) setCategoryId(option.categoryId ?? "");
          }}
          onRemove={(option) => void hideDescription(wallet.id, option.text).then(() => runSync())}
          placeholder={isExpense ? "Ex.: feira da semana" : "Ex.: salário"}
        />
      </Field>
      <Field label={kind === "installments" ? "Data da primeira parcela" : "Data"} error={errors.day}>
        <input type="date" className="field" value={day} onChange={(event) => setDay(event.target.value)} />
      </Field>
      {isExpense && (
        <div className="grid gap-4">
          <Segmented
            label="Pagamento"
            value={paid ? "paid" : "unpaid"}
            onChange={(value) => setPaidChoice(value === "paid")}
            options={[
              { value: "paid", label: "Já paguei" },
              { value: "unpaid", label: "Falta pagar" }
            ]}
          />
          {paid && (
            <Field label="Pago em" error={errors.paidDay} hint={kind === "installments" ? "As outras parcelas que já venceram também entram como pagas." : kind === "monthly" ? "Vale só para este mês. Nos próximos, você confirma quando pagar." : undefined}>
              <input type="date" className="field" value={paidDay} max={today} onChange={(event) => setPaidDayChoice(event.target.value)} />
            </Field>
          )}
        </div>
      )}
      {ruleActive && (
        <p className="rounded bg-well px-4 py-3">
          É uma conta fixa. A mudança vale só para este mês. Para mudar todos,{" "}
          <Link to={`/wallets/${wallet.id}/upcoming`} onClick={onClose} className="font-bold text-action underline underline-offset-4">
            abra Próximos
          </Link>
          .
        </p>
      )}
      {hasNextInstallments && row && (
        <div className="grid justify-items-start gap-3 rounded bg-well px-4 py-3">
          <p>
            Parcela {row.installmentNumber} de {row.installmentCount}. Quitou antes ou cancelou a compra?
          </p>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => remove(true)}>
            Excluir esta e as próximas
          </Button>
        </div>
      )}
      <FormError>{failure}</FormError>
    </Sheet>
  );
}
