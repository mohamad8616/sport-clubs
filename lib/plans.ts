import { Plan } from "./api";

type Translate = (key: string) => string;

/** Display name of a plan: the manager's name for custom plans, else the built-in translation. */
export function planLabel(t: Translate, plan: Pick<Plan, "key" | "name">): string {
  const name = (plan.name ?? "").trim();
  return name || t(`plan_${plan.key}`);
}

/** Display name for a plan key when the plan list is available. */
export function planLabelByKey(t: Translate, key: string, plans: Pick<Plan, "key" | "name">[]): string {
  const found = plans.find((p) => p.key === key);
  return found ? planLabel(t, found) : t(`plan_${key}`);
}
