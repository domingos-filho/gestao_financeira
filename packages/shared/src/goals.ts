/** Com 80% da meta gasta o app avisa: ainda da tempo de segurar. */
export const GOAL_NEAR_RATIO = 0.8;

/** A ordem importa: so avisa de novo quando o nivel sobe. */
export enum GoalLevel {
  OK = 0,
  /** Gastou 80% ou mais. */
  NEAR = 1,
  /** Ainda cabe, mas o que esta marcado para sair neste mes passa da meta. */
  WILL_PASS = 2,
  /** Ja passou. */
  OVER = 3
}

export function goalLevel({ limitCents, spentCents, plannedCents }: { limitCents: number; spentCents: number; plannedCents: number }) {
  if (spentCents > limitCents) return GoalLevel.OVER;
  if (spentCents + plannedCents > limitCents) return GoalLevel.WILL_PASS;
  if (spentCents >= limitCents * GOAL_NEAR_RATIO) return GoalLevel.NEAR;
  return GoalLevel.OK;
}

export function goalAlertText(name: string, level: GoalLevel) {
  if (level === GoalLevel.OVER) return `${name} passou da meta`;
  if (level === GoalLevel.WILL_PASS) return `${name} vai passar da meta com o que falta pagar`;
  return `${name} está perto da meta`;
}
