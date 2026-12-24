import { TransactionType } from "@gf/shared";
import { ChartNoAxesColumn, Plus, Search, X } from "lucide-react";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { MonthPicker } from "@/components/month-picker";
import { TransactionList } from "@/components/transaction-list";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { NO_CATEGORY } from "@/lib/analysis";
import { currentMonth, formatShortDay, toDateInput } from "@/lib/date";
import { sumSigned } from "@/lib/finance";
import { formatMoney } from "@/lib/money";

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function TransactionsPage() {
  const { canEdit, openTransaction } = useWallet();
  const data = useWalletData();
  const { walletId = "" } = useParams();
  // A analise abre esta tela ja no mes e na categoria tocada.
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => (/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get("month") ?? "") ? params.get("month")! : currentMonth()));
  const categoryId = params.get("category");
  // No mes em andamento a analise conta ate hoje; a lista aberta por ela precisa somar o mesmo valor.
  const until = categoryId && params.get("until")?.startsWith(month) ? params.get("until") : null;
  const [type, setType] = useState<"ALL" | "UNPAID" | TransactionType>("ALL");
  const [search, setSearch] = useState("");

  const names = new Map(data?.categories.map((category) => [category.id, category.name]));
  const categoryName = categoryId && (names.get(categoryId) ?? "Sem categoria");
  const query = plain(search.trim());
  const rows = (data?.transactions ?? []).filter(
    (row) =>
      row.occurredAt.startsWith(month) &&
      (type === "ALL" || (type === "UNPAID" ? row.type === TransactionType.EXPENSE && !row.paidAt : row.type === type)) &&
      (!categoryId || (row.type === TransactionType.EXPENSE && (row.categoryId && names.has(row.categoryId) ? row.categoryId : NO_CATEGORY) === categoryId)) &&
      (!until || toDateInput(row.occurredAt) <= until) &&
      (!query || plain(`${row.description} ${names.get(row.categoryId ?? "") ?? ""}`).includes(query))
  );

  return (
    <>
      <PageHeader title="Lançamentos">
        <MonthPicker month={month} onChange={setMonth} />
        <Link to={`/wallets/${walletId}/analysis`} aria-label="Análise de gastos" className="flex h-11 w-11 items-center justify-center gap-2 rounded bg-action-soft font-bold text-action sm:w-auto sm:px-3 lg:hidden">
          <ChartNoAxesColumn className="h-5 w-5" aria-hidden />
          <span className="hidden sm:inline">Análise</span>
        </Link>
        {canEdit && (
          <Button className="hidden lg:inline-flex" onClick={() => openTransaction()}>
            <Plus className="h-4 w-4" aria-hidden />
            Novo lançamento
          </Button>
        )}
      </PageHeader>
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-[1fr_24rem]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted" aria-hidden />
          <input type="search" aria-label="Buscar por descrição ou categoria" placeholder="Buscar por descrição ou categoria" className="field pl-10" value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <Segmented
          label="Mostrar"
          value={type}
          onChange={setType}
          options={[
            { value: "ALL", label: "Todos" },
            { value: TransactionType.EXPENSE, label: "Gastos" },
            { value: TransactionType.INCOME, label: "Receitas" },
            { value: "UNPAID", label: "A pagar" }
          ]}
        />
      </div>
      {categoryName && (
        <button type="button" onClick={() => setParams({}, { replace: true })} aria-label={`Tirar o filtro ${categoryName}`} className="mt-3 flex h-11 max-w-full items-center gap-2 rounded bg-action-soft px-3 font-bold text-action">
          <span className="truncate">{categoryName}{until && `, até ${formatShortDay(`${until}T12:00:00`)}`}</span>
          <X className="h-4 w-4 shrink-0" aria-hidden />
        </button>
      )}
      <div className="panel mt-4 overflow-hidden pb-1">
        {!data ? (
          <RowsSkeleton rows={8} />
        ) : rows.length ? (
          <>
            <p className="flex justify-between gap-4 border-b border-line px-4 py-3 sm:px-5" aria-live="polite">
              <span className="text-muted">{rows.length === 1 ? "1 lançamento" : `${rows.length} lançamentos`}</span>
              <strong>{formatMoney(sumSigned(rows))}</strong>
            </p>
            <TransactionList rows={rows} categories={data.categories} />
          </>
        ) : type !== "ALL" || query || categoryId ? (
          <EmptyState title="Nada encontrado" action={<Button variant="outline" onClick={() => { setType("ALL"); setSearch(""); setParams({}, { replace: true }); }}>Limpar busca</Button>}>
            Nenhum lançamento deste mês combina com a busca.
          </EmptyState>
        ) : (
          <EmptyState title="Nada lançado neste mês" action={canEdit && <Button onClick={() => openTransaction()}>Fazer um lançamento</Button>}>
            Use as setas ao lado do mês para ver outros.
          </EmptyState>
        )}
      </div>
    </>
  );
}
