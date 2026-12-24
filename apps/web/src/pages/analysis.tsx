import { AlertTriangle, ChevronRight, Info, TrendingDown } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CategoryIcon } from "@/components/category-icon";
import { MonthBars } from "@/components/month-bars";
import { MonthPicker } from "@/components/month-picker";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { analyzeMonth, buildInsights, monthlyTotals, type CategoryShare, type Insight, type MonthAnalysis } from "@/lib/analysis";
import { currentMonth, formatMonth, formatShortDay, toDateInput } from "@/lib/date";
import { formatMoney } from "@/lib/money";

const heading = "px-4 pb-1 pt-4 text-base font-bold sm:px-5";
const TONES = { warn: { Icon: AlertTriangle, color: "text-warn" }, good: { Icon: TrendingDown, color: "text-income" }, info: { Icon: Info, color: "text-muted" } };

function InsightRow({ insight }: { insight: Insight }) {
  const { Icon, color } = TONES[insight.tone];
  return (
    <li className="flex gap-3 px-4 py-2.5 sm:px-5">
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${color}`} aria-hidden />
      <div className="min-w-0">
        <p className="text-base font-bold leading-snug">{insight.title}</p>
        <p className="text-muted">{insight.detail}</p>
      </div>
    </li>
  );
}

function Change({ cents }: { cents: number }) {
  return cents ? <>{formatMoney(Math.abs(cents))} {cents > 0 ? "a mais" : "a menos"}</> : <>Mesmo valor</>;
}

function Total({ analysis, averageCents }: { analysis: MonthAnalysis; averageCents: number }) {
  const { totalCents, previousCents, previousLabel, laterCents, month, isCurrent } = analysis;
  return (
    <div className="border-t border-line px-4 pb-3 pt-4 sm:px-5" aria-live="polite">
      <h2 className="text-muted">Gastos em {formatMonth(month, "name")}{isCurrent && ", até hoje"}</h2>
      <p className="text-xl font-extrabold">{formatMoney(totalCents)}</p>
      {previousCents > 0 && <p><strong><Change cents={totalCents - previousCents} /></strong><span className="text-muted">, comparando com {previousLabel}</span></p>}
      {averageCents > 0 && <p className="text-muted">Média dos meses fechados: {formatMoney(averageCents)}</p>}
      {laterCents > 0 && <p className="text-muted">Ainda há {formatMoney(laterCents)} lançados para os próximos dias.</p>}
    </div>
  );
}

function CategoryRow({ entry, to, compare }: { entry: CategoryShare; to: string; compare: boolean }) {
  return (
    <li>
      <Link to={to} aria-label={`${entry.name}: ${formatMoney(entry.totalCents)}, ${entry.share}%. Ver lançamentos`} className="flex items-center gap-3 py-2.5 pl-4 pr-2 hover:bg-well focus-visible:-outline-offset-2 sm:pl-5">
        <CategoryIcon icon={entry.category?.icon} color={entry.category?.color} />
        <span className="min-w-0 flex-1">
          <span className="flex justify-between gap-3">
            <span className="truncate text-base leading-snug">{entry.name}</span>
            <span className="whitespace-nowrap font-bold">{formatMoney(entry.totalCents)}</span>
          </span>
          <span className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-well" aria-hidden><span className="block h-full rounded-full bg-ink" style={{ width: `${entry.share}%` }} /></span>
          <span className="flex justify-between gap-3 text-xs text-muted">
            <span>{entry.share}%</span>
            {compare && <span><Change cents={entry.totalCents - entry.previousCents} /></span>}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  );
}

export function AnalysisPage() {
  const { walletId = "" } = useParams();
  const { canEdit, openTransaction } = useWallet();
  const data = useWalletData();
  const [month, setMonth] = useState(currentMonth);
  if (!data) return <><PageHeader title="Análise de gastos" /><div className="panel mt-4"><RowsSkeleton /></div></>;

  const analysis = analyzeMonth(data.transactions, data.categories, month);
  const { months, averageCents } = monthlyTotals(data.transactions, month);
  const insights = buildInsights(analysis);
  const spent = analysis.categories.filter((entry) => entry.totalCents > 0);
  const byId = new Map(data.categories.map((category) => [category.id, category]));

  return (
    <>
      <PageHeader title="Análise de gastos"><MonthPicker month={month} onChange={setMonth} max={currentMonth()} /></PageHeader>
      <section aria-label="Gastos por mês" className="panel mt-4 overflow-hidden">
        <MonthBars label="Gastos por mês" months={months} selected={month} onSelect={setMonth} />
        <Total analysis={analysis} averageCents={averageCents} />
      </section>
      {!spent.length ? (
        <div className="panel mt-4"><EmptyState title="Nenhum gasto neste período">Escolha outro mês nas barras ou nas setas.</EmptyState></div>
      ) : (
        <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {insights.length > 0 && (
            <section className="panel overflow-hidden pb-2 lg:col-span-2">
              <h2 className={heading}>Vale a pena olhar</h2>
              <ul>{insights.map((insight) => <InsightRow key={insight.title} insight={insight} />)}</ul>
            </section>
          )}
          <section className="panel overflow-hidden pb-2">
            <h2 className={heading}>Para onde foi</h2>
            {analysis.previousCents > 0 && <p className="px-4 pb-1 text-xs text-muted sm:px-5">A diferença compara com {analysis.previousLabel}.</p>}
            <ul>{spent.map((entry) => <CategoryRow key={entry.id} entry={entry} compare={analysis.previousCents > 0} to={`/wallets/${walletId}/transactions?month=${month}&category=${entry.id}${analysis.isCurrent ? `&until=${toDateInput()}` : ""}`} />)}</ul>
          </section>
          <section className="panel overflow-hidden pb-2">
            <h2 className={heading}>Maiores gastos</h2>
            <ul>
              {analysis.top.map((row) => {
                const category = byId.get(row.categoryId ?? "");
                const className = "flex w-full items-center gap-3 px-4 py-2.5 text-left sm:px-5";
                const content = (
                  <>
                    <CategoryIcon icon={category?.icon} color={category?.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base leading-snug">{row.description}</span>
                      <span className="block truncate text-xs text-muted">{formatShortDay(row.occurredAt)} · {category?.name ?? "Sem categoria"}</span>
                    </span>
                    <span className="whitespace-nowrap font-bold">{formatMoney(row.amountCents)}</span>
                  </>
                );
                return <li key={row.id}>{canEdit ? <button type="button" onClick={() => openTransaction(row)} className={`${className} hover:bg-well focus-visible:-outline-offset-2`}>{content}</button> : <div className={className}>{content}</div>}</li>;
              })}
            </ul>
          </section>
        </div>
      )}
    </>
  );
}
