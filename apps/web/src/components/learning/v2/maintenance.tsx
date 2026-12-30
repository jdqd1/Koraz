"use client";

import { localDateInTimeZone } from "@cediah/contracts";
import { useUserTimeZone } from "../../user-time-zone";
import styles from "./maintenance.module.css";

/** Formatting only: dates and achievements always come from a confirmed DTO. */
export function formatMaintenanceDate(value: string, timeZone: string) {
  const date = new Date(value), clock = maintenanceClock(date, timeZone);
  const day = new Intl.DateTimeFormat("es-VE", { timeZone, day: "numeric", month: "long", year: "numeric" }).format(date);
  return `${day} ${clock.hour === 1 ? "a la" : "a las"} ${clock.text}`;
}

// Node and browsers use different ICU separators/day periods; assemble the clock consistently for hydration.
function maintenanceClock(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("es-VE", { timeZone, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const hour24 = Number(parts.find(part => part.type === "hour")!.value), hour = hour24 % 12 || 12;
  return { hour, text: `${hour}:${parts.find(part => part.type === "minute")!.value} ${hour24 < 12 ? "a. m." : "p. m."}` };
}

export function formatFriendlyMaintenanceDate(value: string, timeZone: string, relativeTo?: string) {
  const date = new Date(value), reference = relativeTo ? new Date(relativeTo) : null;
  const localDay = localDateInTimeZone(date, timeZone);
  const referenceDay = reference ? localDateInTimeZone(reference, timeZone) : null;
  const difference = referenceDay ? (Date.parse(`${localDay}T00:00:00Z`) - Date.parse(`${referenceDay}T00:00:00Z`)) / 86_400_000 : null;
  const sameYear = referenceDay?.slice(0, 4) === localDay.slice(0, 4);
  const parts = new Intl.DateTimeFormat("es-VE", { timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)!.value;
  const day = difference === 0 ? "hoy" : difference === 1 ? "mañana" : `el ${part("weekday")} ${part("day")} de ${part("month")}${sameYear ? "" : ` de ${part("year")}`}`;
  const clock = maintenanceClock(date, timeZone);
  return `${day} ${clock.hour === 1 ? "a la" : "a las"} ${clock.text}`;
}

export function MaintenanceDate({ value, timeZone, compact = false, friendly = false, relativeTo }: { value: string; timeZone?: string; compact?: boolean; friendly?: boolean; relativeTo?: string }) {
  const zone = useUserTimeZone(timeZone);
  const formatted = formatMaintenanceDate(value, zone);
  const full = `${formatted} (${zone})`;
  const date = new Date(value);
  const text = friendly ? formatFriendlyMaintenanceDate(value, zone, relativeTo) : compact
    ? `${new Intl.DateTimeFormat("es-VE", { timeZone: zone, day: "numeric", month: "short", year: "numeric" }).format(date)}, ${maintenanceClock(date, zone).text}` : formatted;
  return <time dateTime={value} title={full} data-time-zone={zone}>{text}</time>;
}
