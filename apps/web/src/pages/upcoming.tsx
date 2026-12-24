import { useState } from "react";
import { CategoryPicker } from "@/components/category-picker";
import { CategoryIcon } from "@/components/category-icon";
import { MoneyInput } from "@/components/money-input";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { UpcomingList } from "@/components/upcoming-list";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { currentMonth, formatMonth } from "@/lib/date";
import type { RecurringExpenseLocal } from "@/lib/db";
import { forecast, openInstallments, unpaidFromBefore } from "@/lib/forecast";
import { formatMoney, formatMoneyCompact } from "@/lib/money";
import { stopRecurringExpense, updateRecurringExpense } from "@/lib/sync";
import { useSync } from "@/lib/sync-engine";
import { useToast } from "@/lib/toast";

function RuleForm({ rule, onClose }: { rule: RecurringExpenseLocal; onClose: () => void }) {
  const data = useWalletData();
  const { runSync } = useSync();
  const toast = useToast();
  const [description, setDescription] = useState(rule.description);
  const [cents, setCents] = useState(rule.amountCents);
  const [day, setDay] = useState(String(rule.dayOfMonth));
  const [categoryId, setCategoryId] = useState(rule.categoryId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const categories = (data?.categories ?? []).filter((category) => category.type === "EXPENSE" && (!category.archivedAt || category.id === categoryId)).sort((a, b) => a.sortOrder - b.sortOrder);

  const run = async (work: () => Promise<unknown>, message: string) => {
    setBusy(true);
    try {
      await work();
      void runSync();
      toast(message);
      onClose();
    } catch {
      setBusy(false);
      setError("Não foi possível salvar neste aparelho. Confira os campos e tente de novo.");
    }
  };
  const submit = () => {
    const dayOfMonth = Number(day);
    if (!description.trim() || !cents) return setError("Preencha o nome e o valor.");
    if (dayOfMonth < 1 || dayOfMonth > 31) return setError("O dia vai de 1 a 31.");
    void run(() => updateRecurringExpense(rule, { description: description.trim(), amountCents: cents, categoryId: categoryId || null, dayOfMonth }), "Conta fixa atualizada.");
  };
  return (
    <Sheet
      title="Conta fixa"
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button type="submit" busy={busy} className="flex-1">Salvar</Button>
          <Button variant="danger" disabled={busy} onClick={() => void run(() => stopRecurringExpense(rule), "A conta não se repete mais.")}>Parar de repetir</Button>
        </>
      }
    >
      <p className="text-muted">A mudança vale daqui para a frente. O que já foi pago fica como está.</p>
      <Field label="Nome"><input className="field" maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} /></Field>
      <Field label="Valor por mês"><MoneyInput cents={cents} onCentsChange={setCents} /></Field>
      <Field label="Dia do mês" hint="Em meses mais curtos, vale o último dia."><input className="field" inputMode="numeric" value={day} onChange={(event) => setDay(event.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
      <CategoryPicker categories={categories} value={categoryId} onChange={setCategoryId} />
      <FormError>{error}</FormError>
    </Sheet>
  );
}

export function UpcomingPage() {
  const { canEdit, openTransaction } = useWallet();
  const data = useWalletData();
  const [selected, setSelected] = useState(currentMonth);
  const [rule, setRule] = useState<RecurringExpenseLocal | null>(null);
  if (!data) return <><PageHeader title="Próximos gastos" /><div className="panel mt-4"><RowsSkeleton /></div></>;

  const months = forecast(data.transactions, data.recurring, data.removed);
  const current = months.find((entry) => entry.month === selected) ?? months[0];
  const late = unpaidFromBefore(data.transactions);
  const highest = Math.max(1, ...months.map((entry) => entry.totalCents));
  const rules = data.recurring.filter((entry) => !entry.archivedAt).sort((a, b) => a.dayOfMonth - b.dayOfMonth);
  const plans = openInstallments(data.transactions);
  const byId = new Map(data.categories.map((category) => [category.id, category]));

  if (!rules.length && !late.length && months.every((entry) => !entry.items.length)) {
    return (
      <>
        <PageHeader title="Próximos gastos" />
        <div className="panel mt-4">
          <EmptyState title="Nada previsto por enquanto" action={canEdit && <Button onClick={() => openTransaction()}>Lançar um gasto</Button>}>
            Ao lançar um gasto, marque Conta fixa ou Parcelado. Os próximos meses aparecem aqui.
          </EmptyState>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Próximos gastos" />
      {late.length > 0 && (
        <section className="panel mt-4 overflow-hidden pb-2">
          <h2 className="flex items-baseline justify-between gap-4 px-4 pb-1 pt-4 sm:px-5">
            <span className="text-base font-bold">Ficou sem pagar em meses anteriores</span>
            <span className="text-lg font-bold">{formatMoney(late.reduce((sum, item) => sum + item.amountCents, 0))}</span>
          </h2>
          <UpcomingList items={late} categories={data.categories} canPay={canEdit} onOpen={canEdit ? (item) => openTransaction(item.row) : undefined} />
        </section>
      )}
      <section className="panel mt-4 overflow-hidden pb-2">
        <div role="group" aria-label="Previsão por mês" className="grid grid-cols-6 gap-1 px-3 pt-4 sm:gap-3 sm:px-5">
          {months.map((entry) => {
            const active = entry === current;
            return (
              <button
                key={entry.month}
                type="button"
                aria-pressed={active}
                aria-label={`${formatMonth(entry.month)}: ${formatMoney(entry.totalCents)}`}
                onClick={() => setSelected(entry.month)}
                className="group rounded pb-1 text-center"
              >
                <span className={`block text-xs ${active ? "font-bold" : "text-muted"}`}>{formatMoneyCompact(entry.totalCents)}</span>
                <span className="mt-1 flex h-24 items-end justify-center">
                  <span className={`w-full max-w-10 rounded-t-sm transition-colors duration-150 ${active ? "bg-action" : "bg-well group-hover:bg-control"}`} style={{ height: `${Math.max(3, (entry.totalCents / highest) * 100)}%` }} />
                </span>
                <span className={`mt-1.5 block text-xs ${active ? "font-bold text-action" : "text-muted"}`}>{formatMonth(entry.month, "short")}</span>
              </button>
            );
          })}
        </div>
        {current && (
          <>
            <h2 className="mt-3 flex items-baseline justify-between gap-4 border-t border-line px-4 pb-1 pt-4 sm:px-5" aria-live="polite">
              <span className="text-base font-bold">{current.month === currentMonth() ? `Falta pagar em ${formatMonth(current.month, "name")}` : formatMonth(current.month).replace(/^./, (letter) => letter.toUpperCase())}</span>
              <span className="text-lg font-bold">{formatMoney(current.totalCents)}</span>
            </h2>
            {current.items.length ? (
              <UpcomingList items={current.items} categories={data.categories} canPay={canEdit} onOpen={canEdit ? (item) => (item.row ? openTransaction(item.row) : item.rule && setRule(item.rule)) : undefined} />
            ) : (
              <p className="px-4 py-3 text-muted sm:px-5">{current.month === currentMonth() ? "Tudo pago neste mês." : "Nada previsto para este mês."}</p>
            )}
          </>
        )}
      </section>

      <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {rules.length > 0 && (
          <section className="panel overflow-hidden pb-2">
            <h2 className="flex items-baseline justify-between gap-4 px-4 pb-1 pt-4 sm:px-5">
              <span className="text-base font-bold">Contas fixas</span>
              <span className="text-muted">{formatMoney(rules.reduce((sum, entry) => sum + entry.amountCents, 0))} por mês</span>
            </h2>
            <ul>
              {rules.map((entry) => {
                const category = byId.get(entry.categoryId ?? "");
                const content = (
                  <>
                    <CategoryIcon icon={category?.icon} color={category?.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base leading-snug">{entry.description}</span>
                      <span className="text-xs text-muted">Todo dia {entry.dayOfMonth}</span>
                    </span>
                    <span className="whitespace-nowrap font-bold">{formatMoney(entry.amountCents)}</span>
                  </>
                );
                const className = "flex w-full items-center gap-3 px-4 py-2.5 text-left sm:px-5";
                return <li key={entry.id}>{canEdit ? <button type="button" onClick={() => setRule(entry)} aria-label={`Editar conta fixa ${entry.description}`} className={`${className} hover:bg-well focus-visible:-outline-offset-2`}>{content}</button> : <div className={className}>{content}</div>}</li>;
              })}
            </ul>
          </section>
        )}
        {plans.length > 0 && (
          <section className="panel overflow-hidden pb-2">
            <h2 className="flex items-baseline justify-between gap-4 px-4 pb-1 pt-4 sm:px-5">
              <span className="text-base font-bold">Parcelados</span>
              <span className="text-muted">faltam {formatMoney(plans.reduce((sum, plan) => sum + plan.remainingCents, 0))}</span>
            </h2>
            <ul>
              {plans.map((plan) => (
                <li key={plan.id} className="px-4 py-2.5 sm:px-5">
                  <p className="flex justify-between gap-4">
                    <span className="truncate text-base">{plan.next.description}</span>
                    <span className="whitespace-nowrap font-bold">{formatMoney(plan.remainingCents)}</span>
                  </p>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-well" aria-hidden><span className="block h-full rounded-full bg-action" style={{ width: `${((plan.count - plan.left) / plan.count) * 100}%` }} /></div>
                  <p className="mt-1.5 text-xs text-muted">{plan.left === 1 ? "Falta 1 parcela" : `Faltam ${plan.left} de ${plan.count} parcelas`}. Termina em {formatMonth(plan.lastAt.slice(0, 7))}.</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      {rule && <RuleForm rule={rule} onClose={() => setRule(null)} />}
    </>
  );
}
