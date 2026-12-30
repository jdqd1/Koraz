"use client";
import { LearningCatalog } from "../learning-home-screen";
import Link from "next/link";
import { useMemo } from "react";
import { AppShell } from "@/components/app-shell";
import { studentFixture } from "./fixtures";
import { V2PathScreen } from "./path-screen";
import { V2SessionEntry } from "./session-entry";
import { routeDesignFixture } from "./route-design-fixture";
import { maintenanceFixture } from "./maintenance-fixtures";


export function StudentV2Fixture({ mode, surface }: { mode: string; surface: string }) {
  if (!["route", "session"].includes(surface)) surface = "list";
  const fixture = useMemo(() => mode.startsWith("abdomen") ? routeDesignFixture(mode) : mode.startsWith("maintenance-") ? maintenanceFixture(mode.slice("maintenance-".length)) : studentFixture(mode), [mode]);
  const state = ["missing", "available", "empty", "revoked"].includes(mode) ? null : fixture.state;
  return <AppShell activeKey="learning" mainClassName="study-main" guidedLearningEnabled headerTitle="Aprendizaje guiado" viewer={{ email: "t028@example.test" }}>
    {!mode.startsWith("abdomen") ? <nav aria-label="Superficies de prueba" style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 12 }}>{["list", "route", "session"].map(item => <Link key={item} href={`/visual-fixtures/aprendizaje-v2?surface=${item}&estado=${encodeURIComponent(mode)}`}>{item}</Link>)}</nav> : null}
    {surface === "list" ? <LearningCatalog paths={["empty", "network"].includes(mode) ? [] : [fixture.card]} states={state ? [state] : []} unavailable={mode === "network"} /> : surface === "route" ? <V2PathScreen context={mode === "abdomen-resources" ? { tab: "resources" } : undefined} path={fixture.path} state={state} /> : surface === "session" ? <V2SessionEntry attempt={fixture.attempt} state={state} /> : null}
  </AppShell>;
}
