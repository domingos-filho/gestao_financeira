import { CategoryType, type CategoryDto } from "@gf/shared";
import { useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/field";
import { PageHeader, RowsSkeleton } from "@/components/ui/page";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { useWallet, useWalletData } from "@/components/wallet-layout";
import { api, errorMessage } from "@/lib/api";
import { CATEGORY_COLORS, CATEGORY_ICON_OPTIONS } from "@/lib/category-icons";
import { refreshCategories } from "@/lib/sync";
import { useSync } from "@/lib/sync-engine";
import { useToast } from "@/lib/toast";

function CategoryForm({ category, siblings, onClose }: { category?: CategoryDto; siblings: CategoryDto[]; onClose: () => void }) {
  const { wallet } = useWallet();
  const { runSync } = useSync();
  const toast = useToast();
  const [type, setType] = useState(category?.type ?? CategoryType.EXPENSE);
  const [name, setName] = useState(category?.name ?? "");
  const [color, setColor] = useState(category?.color ?? CATEGORY_COLORS[0]?.value ?? "#A3213F");
  const [icon, setIcon] = useState(category?.icon ?? "tag");
  const [removing, setRemoving] = useState(false);
  const [reassignTo, setReassignTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/wallets/${wallet.id}/categories${category ? `/${category.id}` : ""}`;

  const run = async (options: { method: string; body: unknown }, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(path, options);
      await refreshCategories(wallet.id);
      void runSync();
      toast(message);
      onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setBusy(false);
    }
  };

  const submit = () => {
    if (removing) return void run({ method: "DELETE", body: { reassignTo: reassignTo || null } }, "Categoria excluída.");
    if (name.trim().length < 2) return setError("Dê um nome com pelo menos 2 letras.");
    const body = { name: name.trim(), color, icon };
    void run(category ? { method: "PATCH", body } : { method: "POST", body: { ...body, type } }, category ? "Categoria salva." : "Categoria criada.");
  };

  if (removing && category) {
    return (
      <Sheet title={`Excluir ${category.name}`} onClose={onClose} onSubmit={submit} footer={<><Button type="submit" variant="danger" busy={busy}>Excluir categoria</Button><Button variant="ghost" onClick={() => setRemoving(false)}>Voltar</Button></>}>
        <Field label="Passar os lançamentos para" hint="Nenhum lançamento é apagado.">
          <select className="field" value={reassignTo} onChange={(event) => setReassignTo(event.target.value)}>
            <option value="">Sem categoria</option>
            {siblings.filter((entry) => entry.type === category.type && entry.id !== category.id && !entry.archivedAt).map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name}</option>
            ))}
          </select>
        </Field>
        <FormError>{error}</FormError>
      </Sheet>
    );
  }

  return (
    <Sheet title={category ? "Editar categoria" : "Nova categoria"} onClose={onClose} onSubmit={submit} footer={<Button type="submit" busy={busy} className="flex-1">Salvar</Button>}>
      {!category && <Segmented label="Tipo" value={type} onChange={setType} options={[{ value: CategoryType.EXPENSE, label: "Despesa" }, { value: CategoryType.INCOME, label: "Receita" }]} />}
      <Field label="Nome">
        <input className="field" autoFocus={!category} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <fieldset>
        <legend className="mb-2 font-bold">Cor</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_COLORS.map((option) => (
            <label key={option.value} title={option.label} className="grid h-10 w-10 cursor-pointer place-items-center rounded border-2 border-transparent has-[:checked]:border-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-action">
              <input type="radio" name="color" className="sr-only" aria-label={option.label} checked={color === option.value} onChange={() => setColor(option.value)} />
              <span className="h-7 w-7 rounded-sm" style={{ backgroundColor: option.value }} />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-bold">Ícone</legend>
        <div className="flex flex-wrap gap-2">
          {CATEGORY_ICON_OPTIONS.map(({ value, label, Icon }) => (
            <label key={value} title={label} className="grid h-11 w-11 cursor-pointer place-items-center rounded border border-line hover:bg-well has-[:checked]:border-2 has-[:checked]:border-ink has-[:checked]:bg-well has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-action">
              <input type="radio" name="icon" className="sr-only" aria-label={label} checked={icon === value} onChange={() => setIcon(value)} />
              <Icon className="h-5 w-5" aria-hidden />
            </label>
          ))}
        </div>
      </fieldset>
      <FormError>{error}</FormError>
      {category && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-5">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void run({ method: "PATCH", body: { archived: !category.archivedAt } }, category.archivedAt ? "Categoria de volta à lista." : "Categoria arquivada.")}>
            {category.archivedAt ? "Tirar do arquivo" : "Arquivar"}
          </Button>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => setRemoving(true)}>Excluir…</Button>
        </div>
      )}
    </Sheet>
  );
}

export function CategoriesPage() {
  const { canEdit } = useWallet();
  const data = useWalletData();
  const [form, setForm] = useState<{ category?: CategoryDto } | null>(null);
  const categories = [...(data?.categories ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  const archived = categories.filter((category) => category.archivedAt);

  const list = (rows: CategoryDto[]) => (
    <ul className="divide-y divide-line border-t border-line">
      {rows.map((category) => {
        const content = (
          <>
            <CategoryIcon icon={category.icon} color={category.color} />
            <span className="truncate text-base">{category.name}</span>
          </>
        );
        return (
          <li key={category.id}>
            {canEdit ? (
              <button type="button" aria-label={`Editar ${category.name}`} onClick={() => setForm({ category })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-well focus-visible:-outline-offset-2 sm:px-5">{content}</button>
            ) : (
              <div className="flex items-center gap-3 px-4 py-2.5 sm:px-5">{content}</div>
            )}
          </li>
        );
      })}
      {!rows.length && <li className="px-5 py-4 text-muted">Nenhuma categoria.</li>}
    </ul>
  );

  return (
    <>
      <PageHeader title="Categorias">{canEdit && <Button onClick={() => setForm({})}>Nova categoria</Button>}</PageHeader>
      {!data ? (
        <div className="panel mt-5"><RowsSkeleton /></div>
      ) : (
        <div className="mt-5 grid items-start gap-5 md:grid-cols-2">
          {[
            { type: CategoryType.EXPENSE, title: "Despesas" },
            { type: CategoryType.INCOME, title: "Receitas" }
          ].map(({ type, title }) => (
            <section key={type} className="panel overflow-hidden">
              <h2 className="px-4 py-3 text-base font-bold sm:px-5">{title}</h2>
              {list(categories.filter((category) => category.type === type && !category.archivedAt))}
            </section>
          ))}
        </div>
      )}
      {archived.length > 0 && (
        <details className="mt-6">
          <summary className="w-fit rounded py-2 font-bold">Arquivadas ({archived.length})</summary>
          <div className="panel mt-2 overflow-hidden">{list(archived)}</div>
        </details>
      )}
      {form && <CategoryForm category={form.category} siblings={categories} onClose={() => setForm(null)} />}
    </>
  );
}
