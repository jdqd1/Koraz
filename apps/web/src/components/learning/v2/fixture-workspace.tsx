"use client";
import { V2CatalogResponseSchema } from "@cediah/contracts";
import { LearningCatalog } from "../learning-home-screen";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { contextFromQuery } from "@/lib/learning-navigation";
import { useMemo } from "react";
import { AppShell } from "@/components/app-shell";
import { catalogFixture } from "./catalog-fixture";
import { studentFixture } from "./fixtures";
import { PathResources } from "./path-screen";
import { V2SessionEntry } from "./session-entry";
import { routeDesignFixture } from "./route-design-fixture";
import { maintenanceFixture } from "./maintenance-fixtures";


export function StudentV2Fixture({ mode, surface }: { mode: string; surface: string }) {
  const context = contextFromQuery(Object.fromEntries(useSearchParams()));
  if (!["route", "session"].includes(surface)) surface = "list";
  const fixture = useMemo(() => mode === "catalog" ? routeDesignFixture() : mode.startsWith("abdomen") ? routeDesignFixture(mode) : mode.startsWith("maintenance-") ? maintenanceFixture(mode.slice("maintenance-".length)) : studentFixture(mode), [mode]);
  const state = ["missing", "available", "empty", "revoked"].includes(mode) ? null : fixture.state;
  const catalog = mode === "catalog" ? V2CatalogResponseSchema.parse(catalogFixture(fixture.card, fixture.state)) : null;
  return <AppShell activeKey="learning" mainClassName="study-main" guidedLearningEnabled headerTitle="Aprendizaje guiado" viewer={{ email: "t028@example.test" }}>
    {!catalog && !mode.startsWith("abdomen") ? <nav aria-label="Superficies de prueba" style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 12 }}>{["list", "route", "session"].map(item => <Link key={item} href={`/visual-fixtures/aprendizaje-v2?surface=${item}&estado=${encodeURIComponent(mode)}`}>{item}</Link>)}</nav> : null}
    {catalog ? <LearningCatalog paths={catalog.items} states={catalog.states} unavailable={false} /> : surface === "list" ? <LearningCatalog paths={["empty", "network"].includes(mode) ? [] : [fixture.card]} states={state ? [state] : []} unavailable={mode === "network"} /> : surface === "route" ? mode === "abdomen-resources" ? <PathResources path={fixture.path} context={{ tab: "resources" }} /> : <LearningCatalog paths={[fixture.card]} states={state ? [state] : []} initialPath={fixture.path} context={context} unavailable={false} /> : surface === "session" ? <V2SessionEntry attempt={fixture.attempt} state={state} /> : null}
  </AppShell>;
}
