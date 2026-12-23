import type { CSSProperties } from "react";
import { getCategoryIcon } from "@/lib/category-icons";
import { cn } from "@/lib/utils";

export function CategoryIcon({ icon, color, className }: { icon?: string | null; color?: string | null; className?: string }) {
  const Icon = getCategoryIcon(icon);
  return (
    <span className={cn("category-tile grid h-10 w-10 shrink-0 place-items-center rounded", className)} style={{ "--category": color ?? "#6B7280" } as CSSProperties}>
      <Icon className="h-5 w-5" aria-hidden />
    </span>
  );
}
