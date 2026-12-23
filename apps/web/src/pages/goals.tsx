import { CategoryType, type CategoryDto } from "@gf/shared";
import { useState } from "react";
import { Link } from "react-router-dom";
import { CategoryIcon } from "@/components/category-icon";
import { GoalBar } from "@/components/goal-bar";
import { MoneyInput } from "@/components/money-input";
import { NotificationToggle } from "@/components/notification-toggle";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { api, errorMessage } from "@/lib/api";
import { currentMonth, formatMonth } from "@/lib/date";
import { db } from "@/lib/db";
import { averageSpending, buildGoals, spendingByCategory } from "@/lib/goals";
import { formatMoney } from "@/lib/money";
import { useToast } from "@/lib/toast";

const NEW = "new";

function GoalForm({ category, onClose }: { category?: CategoryDto; onClose: () => void }) {
  const { wallet } = useWallet();
  const data = useWalletData();
  const toast = useToast();
  const options = (data?.categories ?? []).filter((entry) => entry.type === CategoryType.EXPENSE && !entry.archivedAt && !entry.monthlyLimitCents).sort((a, b) => a.sortOrder - b.sortOrder);
  const [id, setId] = useState(category?.id ?? options[0]?.id ?? NEW);
  const [name, setName] = useState("");
  const [cents, setCents] = useState(category?.monthlyLimitCents ?? 0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const average = id === NEW ? 0 : averageSpending(data?.transactions ?? [], id, currentMonth());

  const save = async (monthlyLimitCents: number | null, message: string) => {
    setBusy(true);
    setError(null);
    try {
      const path = `/wallets/${wallet.id}/categories`;
      const saved =
        id === NEW
          ? await api<CategoryDto>(path, { method: "POST", body: { name: name.trim(), type: CategoryType.EXPENSE, monthlyLimitCents } })
          : await api<CategoryDto>(`${path}/${id}`, { method: "PATCH", body: { monthlyLimitCents } });
      await db.categories.put(saved);
      toast(message);
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  };
  const submit = () => {
    if (id === NEW && name.trim().length < 2) return setError("Dê um nome com pelo menos 2 letras.");
    if (!cents) return setError("Digite quanto quer gastar por mês.");
    void save(cents, "Meta salva.");
  };

  return (
    <Sheet
      title={category?.monthlyLimitCents ? `Meta de ${category.name}` : "Nova meta"}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <Button type="submit" busy={busy} className="flex-1">Salvar meta</Button>
          {category?.monthlyLimitCents && <Button variant="danger" disabled={busy} onClick={() => void save(null, "Meta removida.")}>Remover</Button>}
        </>
      }
    >
      {!category?.monthlyLimitCents && (
        <Field label="Para qual gasto?">
          <select className="field" value={id} onChange={(event) => setId(event.target.value)}>
            {options.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            <option value={NEW}>Criar outro tipo de gasto…</option>
          </select>
        </Field>
      )}
      {id === NEW && <Field label="Nome do gasto"><input className="field" maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: cartão da loja" /></Field>}
      <Field label="Gastar no máximo, por mês" hint={average ? `Nos últimos meses, a média foi ${formatMoney(average)}.` : undefined}>
        <MoneyInput cents={cents} onCentsChange={setCents} className="h-16 pl-12 text-xl font-bold" />
      </Field>
      <p className="text-muted">O app avisa em 80% da meta, quando as contas marcadas vão fazer passar, e quando passar. A contagem recomeça todo mês.</p>
      <FormError>{error}</FormError>
    </Sheet>
  );
}

export function GoalsPage() {
  const { wallet, canEdit } = useWallet();
  const data = useWalletData();
  const [form, setForm] = useState<{ category?: CategoryDto } | null>(null);
  const goals = data ? buildGoals(data.transactions, data.categories) : [];
  const others = data
    ? spendingByCategory(data.transactions, data.categories).filter((entry) => !entry.category.monthlyLimitCents && entry.spentCents + entry.plannedCents > 0).sort((a, b) => b.spentCents + b.plannedCents - a.spentCents - a.plannedCents)
    : [];

  return (
    <>
      <PageHeader title={`Metas de ${formatMonth(currentMonth(), "name")}`}>{canEdit && goals.length > 0 && <Button onClick={() => setForm({})}>Nova meta</Button>}</PageHeader>
      <div className="mt-4 grid gap-4">
        <div className="panel overflow-hidden py-2">
          {!data ? (
            <RowsSkeleton rows={3} />
          ) : goals.length ? (
            <ul>
              {goals.map((goal) => {
                const content = (
                  <>
                    <CategoryIcon icon={goal.category.icon} color={goal.category.color} />
                    <span className="min-w-0 flex-1">
                      <span className="mb-2 flex flex-wrap justify-between gap-x-3">
                        <span className="text-base font-bold">{goal.category.name}</span>
                        <span className="whitespace-nowrap text-muted"><strong className="text-base text-ink">{formatMoney(goal.spentCents)}</strong> de {formatMoney(goal.limitCents)}</span>
                      </span>
                      <GoalBar goal={goal} />
                    </span>
                  </>
                );
                const className = "flex w-full gap-3 px-4 py-3.5 text-left sm:px-5";
                return <li key={goal.category.id}>{canEdit ? <button type="button" onClick={() => setForm({ category: goal.category })} className={`${className} hover:bg-well focus-visible:-outline-offset-2`}>{content}</button> : <div className={className}>{content}</div>}</li>;
              })}
            </ul>
          ) : (
            <EmptyState title="Quanto vocês querem gastar por mês?" action={canEdit && <Button onClick={() => setForm({})}>Criar a primeira meta</Button>}>
              Crie uma meta para cada tipo de gasto, como contas da casa ou cartão. O app avisa antes de passar.
            </EmptyState>
          )}
        </div>
        {others.length > 0 && (
          <section className="panel overflow-hidden pb-2">
            <h2 className="px-4 pb-1 pt-4 text-base font-bold sm:px-5">Gastos sem meta</h2>
            <ul>
              {others.map(({ category, spentCents, plannedCents }) => (
                <li key={category.id} className="flex items-center gap-3 py-2 pl-4 pr-2 sm:pl-5">
                  <CategoryIcon icon={category.icon} color={category.color} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{category.name}</span>
                    <span className="text-xs text-muted">{formatMoney(spentCents + plannedCents)} neste mês</span>
                  </span>
                  {canEdit && <Button variant="ghost" size="sm" className="h-11 text-action" onClick={() => setForm({ category })}>Definir meta</Button>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {goals.length > 0 && <section className="panel px-4 py-4 sm:px-5"><h2 className="mb-1 text-base font-bold">Avisos no celular</h2><NotificationToggle /></section>}
        {canEdit && <Link to={`/wallets/${wallet.id}/categories`} className="w-fit rounded py-2 font-bold text-action underline-offset-4 hover:underline">Editar tipos de gasto</Link>}
      </div>
      {form && <GoalForm category={form.category} onClose={() => setForm(null)} />}
    </>
  );
}
