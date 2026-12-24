import { GoalLevel } from "@gf/shared";
import { AlertTriangle, ChartNoAxesColumn, CheckCircle2, ChevronRight, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CategoryIcon } from "@/components/category-icon";
import { GoalBar } from "@/components/goal-bar";
import { TransactionList } from "@/components/transaction-list";
import { Button } from "@/components/ui/button";
import { EmptyState, RowsSkeleton } from "@/components/ui/page";
import { UpcomingList } from "@/components/upcoming-list";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { analyzeMonth, buildInsights } from "@/lib/analysis";
import { currentMonth, formatMonth, toDateInput } from "@/lib/date";
import { forecast, monthSummary, paymentStatus, unpaidFromBefore, type UpcomingItem } from "@/lib/forecast";
import { buildGoals } from "@/lib/goals";
import { formatMoney } from "@/lib/money";

function Block({ title, to, link = "Ver tudo", children }: { title: string; to: string; link?: string; children: ReactNode }) {
  return (
    <section className="panel overflow-hidden pb-2">
      <header className="flex items-center justify-between pl-4 pr-2 pt-2 sm:pl-5">
        <h2 className="text-base font-bold">{title}</h2>
        <Link to={to} className="flex h-11 items-center gap-0.5 rounded px-2 text-muted hover:text-ink">
          {link}
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </header>
      {children}
    </section>
  );
}

function Month({ income, spent, planned, free }: ReturnType<typeof monthSummary>) {
  const month = formatMonth(currentMonth(), "name");
  const base = Math.max(income, spent + planned, 1);
  const headline = income ? (free >= 0 ? `Livre até o fim de ${month}` : `Vai faltar em ${month}`) : `Gastos em ${month}`;
  const rows = [
    { label: "Entrou", value: income, swatch: "bg-well" },
    { label: "Saiu", value: spent, swatch: "bg-ink" },
    { label: "Vai sair", value: planned, swatch: "bg-control" }
  ];
  return (
    <section aria-label="Resumo do mês" className="px-1 pb-2 pt-3">
      <h1 className="text-muted">{headline}</h1>
      <p className={`text-2xl font-extrabold ${income && free < 0 ? "text-danger" : ""}`}>{formatMoney(income ? Math.abs(free) : spent + planned)}</p>
      <div className="mt-5 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-well" aria-hidden>
        <span className="bg-ink" style={{ width: `${(spent / base) * 100}%` }} />
        <span className="bg-control" style={{ width: `${(planned / base) * 100}%` }} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {rows.map(({ label, value, swatch }) => (
          <div key={label}>
            <dt className="flex items-center gap-1.5 text-xs text-muted">
              <span aria-hidden className={`h-2 w-2 rounded-full ${swatch} ${label === "Entrou" ? "outline outline-1 outline-control" : ""}`} />
              {label}
            </dt>
            <dd className="font-bold">{formatMoney(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Responde de relance: esta tudo pago neste mes? */
function BillsStatus({ unpaid, canPay }: { unpaid: UpcomingItem[]; canPay: boolean }) {
  const month = formatMonth(currentMonth(), "name");
  const total = unpaid.reduce((sum, item) => sum + item.amountCents, 0);
  const late = unpaid.filter((item) => item.row && paymentStatus(item.row) === "overdue").length;
  if (!unpaid.length) {
    return (
      <p className="flex items-center gap-2 px-4 pb-2 text-income sm:px-5">
        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
        Tudo pago em {month}.
      </p>
    );
  }
  return (
    <div className="px-4 pb-2 sm:px-5">
      <p className="text-muted">Falta pagar <strong className="text-ink">{formatMoney(total)}</strong> até o fim de {month}.{canPay && " Toque em ✓ quando pagar."}</p>
      {late > 0 && (
        <p className="mt-1 flex items-center gap-2 font-bold text-danger">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          {late === 1 ? "1 gasto atrasado" : `${late} gastos atrasados`}
        </p>
      )}
    </div>
  );
}

export function OverviewPage() {
  const { walletId = "" } = useParams();
  const navigate = useNavigate();
  const { canEdit, openTransaction } = useWallet();
  const data = useWalletData();
  if (!data) return <div className="panel mt-3"><RowsSkeleton /></div>;

  const base = `/wallets/${walletId}`;
  const today = toDateInput();
  const goals = buildGoals(data.transactions, data.categories);
  const alerts = goals.filter((goal) => goal.level > GoalLevel.OK);
  const [thisMonth, nextMonth] = forecast(data.transactions, data.recurring, data.removed, 2);
  const unpaid = [...unpaidFromBefore(data.transactions), ...(thisMonth?.items ?? [])];
  const bills = [...unpaid, ...(nextMonth?.items ?? [])].slice(0, 5);
  const [insight] = buildInsights(analyzeMonth(data.transactions, data.categories, currentMonth()));
  const recent = data.transactions.filter((row) => toDateInput(row.occurredAt) <= today).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.createdAt.localeCompare(a.createdAt)).slice(0, 5);

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1"><Month {...monthSummary(data.transactions)} /></div>
        {canEdit && (
          <Button className="hidden lg:inline-flex" onClick={() => openTransaction()}>
            <Plus className="h-4 w-4" aria-hidden />
            Novo lançamento
          </Button>
        )}
      </div>
      {data.transactions.length > 0 && (
        <Link to={`${base}/analysis`} className="panel flex min-h-16 items-center gap-3 py-2.5 pl-4 pr-2 hover:bg-well sm:pl-5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded bg-action-soft text-action"><ChartNoAxesColumn className="h-5 w-5" aria-hidden /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold leading-snug">Análise de gastos</span>
            <span className="block text-muted">{insight?.title ?? "Veja para onde vai o dinheiro."}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        </Link>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Block title={alerts.length ? "Metas que pedem atenção" : "Metas"} to={`${base}/goals`}>
          {goals.length ? (
            <ul>
              {(alerts.length ? alerts : goals).slice(0, 3).map((goal) => (
                <li key={goal.category.id} className="flex gap-3 px-4 py-2.5 sm:px-5">
                  <CategoryIcon icon={goal.category.icon} color={goal.category.color} />
                  <div className="min-w-0 flex-1">
                    <p className="mb-1.5 flex flex-wrap justify-between gap-x-3">
                      <span>{goal.category.name}</span>
                      <span className="whitespace-nowrap text-muted"><strong className="text-ink">{formatMoney(goal.spentCents)}</strong> de {formatMoney(goal.limitCents)}</span>
                    </p>
                    <GoalBar goal={goal} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 pb-4 pt-1 text-muted sm:px-5">Escolha quanto quer gastar por mês com a casa, o cartão ou o mercado. O app avisa antes de passar.</p>
          )}
        </Block>
        <Block title="Contas a pagar" to={`${base}/upcoming`}>
          {bills.length || data.recurring.length ? (
            <>
              <BillsStatus unpaid={unpaid} canPay={canEdit} />
              <UpcomingList items={bills} categories={data.categories} canPay={canEdit} onOpen={canEdit ? (item) => (item.row ? openTransaction(item.row) : navigate(`${base}/upcoming`)) : undefined} />
            </>
          ) : (
            <p className="px-4 pb-4 pt-1 text-muted sm:px-5">Contas fixas, parcelas e gastos ainda não pagos aparecem aqui.</p>
          )}
        </Block>
        <div className="lg:col-span-2">
          <Block title="Últimos lançamentos" to={`${base}/transactions`}>
            {recent.length ? (
              <TransactionList rows={recent} categories={data.categories} showTotals={false} />
            ) : (
              <EmptyState title="Nada lançado ainda" action={canEdit && <Button onClick={() => openTransaction()}>Fazer o primeiro lançamento</Button>}>
                {canEdit ? "Comece pelo salário ou pelo último gasto." : "Quando alguém lançar algo, aparece aqui."}
              </EmptyState>
            )}
          </Block>
        </div>
      </div>
    </div>
  );
}
