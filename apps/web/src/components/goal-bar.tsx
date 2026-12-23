import { GoalLevel } from "@gf/shared";
import { AlertTriangle, CheckCircle2, CircleAlert, Clock3 } from "lucide-react";
import type { Goal } from "@/lib/goals";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

const FILL = { [GoalLevel.OK]: "bg-action", [GoalLevel.NEAR]: "bg-bar-warn", [GoalLevel.WILL_PASS]: "bg-bar-warn", [GoalLevel.OVER]: "bg-bar-over" };
const TONE = { [GoalLevel.OK]: "text-muted", [GoalLevel.NEAR]: "text-warn", [GoalLevel.WILL_PASS]: "text-warn", [GoalLevel.OVER]: "text-danger" };
const ICON = { [GoalLevel.OK]: CheckCircle2, [GoalLevel.NEAR]: CircleAlert, [GoalLevel.WILL_PASS]: Clock3, [GoalLevel.OVER]: AlertTriangle };

export function goalNote({ level, limitCents, spentCents, plannedCents }: Goal) {
  const left = limitCents - spentCents - plannedCents;
  if (level === GoalLevel.OVER) return `Passou ${formatMoney(spentCents - limitCents)}`;
  if (level === GoalLevel.WILL_PASS) return `Com o que falta pagar, passa ${formatMoney(-left)}`;
  if (left === 0) return "Chegou ao limite";
  return `Restam ${formatMoney(left)}${plannedCents ? " após as contas a pagar" : ""}`;
}

/** Cheio: ja saiu. Claro: ainda vai sair neste mes. */
export function GoalBar({ goal }: { goal: Goal }) {
  const { level, limitCents, spentCents, plannedCents, category } = goal;
  const spent = Math.min(100, (spentCents / limitCents) * 100);
  const planned = Math.min(100 - spent, (plannedCents / limitCents) * 100);
  const Icon = ICON[level];
  return (
    <span className="block">
      <span className="flex h-2 overflow-hidden rounded-full bg-well" role="img" aria-label={`${category.name}: ${Math.round((spentCents / limitCents) * 100)}% da meta usada`}>
        <span className={cn("transition-[width] duration-200 ease-out", FILL[level])} style={{ width: `${spent}%` }} />
        <span className={cn("opacity-40", FILL[level])} style={{ width: `${planned}%` }} />
      </span>
      <span className={cn("mt-1.5 flex items-center gap-1.5 text-xs", TONE[level], level > GoalLevel.OK && "font-bold")}>
        {level > GoalLevel.OK && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
        {goalNote(goal)}
      </span>
    </span>
  );
}
