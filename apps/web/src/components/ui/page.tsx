import type { ReactNode } from "react";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <h1 className="text-xl font-bold">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** Tela vazia sempre diz o proximo passo. */
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="text-base font-bold">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-muted">{children}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Carregando" className="divide-y divide-line motion-safe:animate-pulse">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-4 sm:px-5">
          <div className="h-10 w-10 rounded bg-well" />
          <div className="h-4 w-2/5 rounded-sm bg-well" />
          <div className="ml-auto h-4 w-20 rounded-sm bg-well" />
        </div>
      ))}
    </div>
  );
}
