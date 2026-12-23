import type { CategoryDto } from "@gf/shared";
import { CategoryIcon } from "./category-icon";

/** Botoes no lugar da lista suspensa: no celular, um toque resolve. Tocar de novo desmarca. */
export function CategoryPicker({ categories, value, onChange }: { categories: CategoryDto[]; value: string; onChange: (id: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 font-bold">Categoria</legend>
      <div className="grid grid-cols-2 gap-2">
        {categories.map((category) => {
          const selected = category.id === value;
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(selected ? "" : category.id)}
              className={`flex h-12 min-w-0 items-center gap-2 rounded pl-1.5 pr-2 text-left transition-colors duration-150 ${selected ? "bg-action-soft font-bold outline outline-2 outline-action" : "bg-well hover:outline hover:outline-1 hover:outline-control"}`}
            >
              <CategoryIcon icon={category.icon} color={category.color} className="h-9 w-9 rounded-sm" />
              <span className="line-clamp-2 leading-tight">{category.name}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
