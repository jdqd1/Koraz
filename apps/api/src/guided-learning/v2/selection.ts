import type { toV2PublicUnits } from "@cediah/contracts";

/** Only public top-level activities participate. A case counts once. */
export function routeSequence(units: ReturnType<typeof toV2PublicUnits>) {
  const activities = units.flatMap(unit => (unit.activities ?? []).map(item => ({ ...item, unitKey: unit.key })));
  const required = activities.filter(item => item.required && item.phase !== "remediate");
  return { activities, plan: required.length ? required : activities };
}
