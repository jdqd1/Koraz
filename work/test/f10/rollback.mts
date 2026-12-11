import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium, devices, expect, type Page } from "../../../apps/web/node_modules/@playwright/test/index.mjs";
import { createRealAuthHarness } from "../t042/real-auth-server.mts";

const web = "http://127.0.0.1:31043";
const api = "http://127.0.0.1:41043";
const route = "/aprendizaje/rutas/t035-small";
const candidateWeb = fileURLToPath(new URL("../../../apps/web/", import.meta.url));
const [previousDir, reportFile] = process.argv.slice(2);
assert.ok(previousDir && reportFile, "Pass the previous build's apps/web directory and the report path");
const previousWeb = resolve(previousDir);
const buildId = async (dir: string) => (await readFile(join(dir, ".next", "BUILD_ID"), "utf8")).trim();
const [previousId, candidateId] = await Promise.all([buildId(previousWeb), buildId(candidateWeb)]);
assert.notEqual(previousId, candidateId);

async function stopWeb(process: ChildProcess) {
  if (process.exitCode !== null || process.signalCode !== null) return;
  const closed = once(process, "exit");
  process.kill();
  await closed;
}

function startWeb(dir: string) {
  return spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "31043"], {
    cwd: dir, stdio: "inherit", windowsHide: true,
    env: { ...process.env, NODE_ENV: "production", API_BASE_URL: api, NEXT_PUBLIC_SITE_URL: web },
  });
}

async function verifyBuild(expected: string, other: string, process: ChildProcess) {
  const manifest = (id: string) => `${web}/_next/static/${id}/_buildManifest.js`;
  for (let retries = 0; retries < 50; retries++) {
    assert.equal(process.exitCode, null, "Next exited during startup");
    const response = await fetch(manifest(expected), { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (response?.ok) {
      assert.equal((await fetch(manifest(other), { signal: AbortSignal.timeout(3000) })).status, 404);
      return;
    }
    await delay(250);
  }
  throw new Error(`The running web server didn't serve the expected build ${expected}`);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${web}/acceder?${new URLSearchParams({ next: route })}`);
  await page.getByLabel("Correo", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  const signedIn = page.waitForResponse(response => response.url().endsWith("/api/auth/sign-in/email"));
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page).toHaveURL(web + route);
}

async function readState(page: Page) {
  const path = await page.request.get(`${api}/v2/guided-learning/paths/t035-small`);
  expect(path.ok()).toBe(true);
  const { enrollmentId } = (await path.json()).path;
  assert.ok(enrollmentId);
  const response = await page.request.get(`${api}/v2/guided-learning/enrollments/${enrollmentId}/state`);
  expect(response.ok()).toBe(true);
  const { state } = await response.json();
  return { enrollmentId, pathVersionId: state.pathVersionId, rowVersion: state.rowVersion,
    completedActivities: state.completedActivities, xp: state.motivation.totalXp };
}

async function finish(page: Page) {
  const completed = page.getByRole("heading", { name: "Sesión completada", exact: true });
  const finish = page.getByRole("button", { name: "Finalizar sesión", exact: true });
  await expect(completed.or(finish)).toBeVisible();
  if (await finish.isVisible()) await finish.click();
  await expect(completed).toBeVisible();
}

const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "mobile", ...devices["iPhone 13"], viewport: { width: 390, height: 844 } },
];
const harness = await createRealAuthHarness();
let server: ChildProcess | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let evidence: object | undefined;

try {
  await harness.app.listen({ host: "127.0.0.1", port: 41043 });
  browser = await chromium.launch();
  server = startWeb(previousWeb);
  await verifyBuild(previousId, candidateId, server);
  const learners = [];
  for (const { name, ...profile } of profiles) {
    const email = `f10-${randomUUID()}@example.test`;
    const password = `Aa1${randomBytes(24).toString("hex")}`;
    const signup = await harness.app.inject({ method: "POST", url: "/api/auth/sign-up/email",
      headers: { host: "127.0.0.1:41043", origin: web }, payload: { name: "Alumno de prueba F10", email, password } });
    assert.equal(signup.statusCode, 200);
    const context = await browser.newContext(profile);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await signIn(page, email, password);
    await page.getByRole("button", { name: "Comenzar", exact: true }).click();
    await page.getByRole("button", { name: "Continuar", exact: true }).first().click();
    await page.getByRole("button", { name: "Guardar lectura", exact: true }).click();
    await finish(page);
    await page.goto(web + route);
    await page.getByRole("button", { name: "Continuar", exact: true }).first().click();
    await page.getByLabel("Explica con tus palabras").fill("Una relación sintética.");
    await page.getByRole("button", { name: "Guardar mi respuesta", exact: true }).click();
    await page.getByRole("button", { name: "Comparar con el modelo", exact: true }).click();
    await page.getByRole("button", { name: "Lo recuperé", exact: true }).click();
    await page.getByRole("button", { name: "Continuar", exact: true }).last().click();
    await finish(page);
    const original = await readState(page);
    assert.equal(original.completedActivities, 2);
    assert.equal(original.xp, 0);
    await context.clearCookies();
    learners.push({ name, page, email, password, userId: signup.json().user.id as string, original });
  }

  await stopWeb(server);
  server = startWeb(candidateWeb);
  await verifyBuild(candidateId, previousId, server);
  const completed = [];
  for (const { name, page, email, password, userId, original } of learners) {
    await signIn(page, email, password);
    assert.deepEqual(await readState(page), original);
    await page.getByRole("button", { name: "Continuar", exact: true }).first().click();
    await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
    await page.getByRole("radio", { name: "Respuesta A", exact: true }).check();
    await page.getByRole("button", { name: "Comprobar respuesta", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Respuesta correcta", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Continuar", exact: true }).last().click();
    await finish(page);
    const confirmed = await readState(page);
    assert.equal(confirmed.enrollmentId, original.enrollmentId);
    assert.equal(confirmed.pathVersionId, original.pathVersionId);
    assert.equal(confirmed.completedActivities, 3);
    assert.ok(confirmed.xp > 0);
    const responses = (await harness.h.db.pool.query(
      "select grading_source, score01 from learning_v2_responses where user_id = $1 and activity_key = 'choice-1'", [userId],
    )).rows;
    assert.deepEqual(responses, [{ grading_source: "server", score01: 1 }]);
    const { xp, rewards } = (await harness.h.db.pool.query(
      "select sum(xp)::int as xp, count(*)::int as rewards from learning_rewards where user_id = $1", [userId],
    )).rows[0];
    assert.equal(xp, confirmed.xp);
    assert.ok(rewards > 0);
    completed.push({ name, page, confirmed, sessionUrl: page.url(), xp, rewards });
  }

  const before = await harness.fingerprint();
  await stopWeb(server);
  server = startWeb(previousWeb);
  await verifyBuild(previousId, candidateId, server);
  for (const { page, confirmed, sessionUrl, xp } of completed) {
    await page.reload();
    await expect(page).toHaveURL(sessionUrl);
    const session = page.getByRole("region", { name: "Sesión de aprendizaje", exact: true });
    await expect(session.getByRole("heading", { name: "Sesión completada", exact: true })).toBeVisible();
    await expect(session.getByText(`Ganaste ${xp} XP · Total: ${xp} XP`, { exact: true })).toBeVisible();
    await session.getByText("Respuestas confirmadas", { exact: true }).click();
    await expect(session.getByText("Explicación sintética confirmada.", { exact: true })).toBeVisible();
    assert.deepEqual(await readState(page), confirmed);
  }
  assert.deepEqual(await harness.fingerprint(), before);
  evidence = { status: "PASS", previousBuild: previousId, candidateBuild: candidateId, restoredBuild: previousId,
    chromium: browser.version(),
    observations: completed.map(({ name, page, confirmed, rewards }) => ({ profile: name, viewport: page.viewportSize(), preservedExistingEnrollment: true,
      serverGradedResponses: 1, completedActivities: confirmed.completedActivities, xp: confirmed.xp, rewards })),
    verifiedLearningTables: Object.keys(before), identicalFingerprint: createHash("sha256").update(JSON.stringify(before)).digest("hex"),
  };
} finally {
  try {
    await Promise.all([browser?.close(), server && stopWeb(server)]);
  } finally {
    await harness.close();
  }
}
await writeFile(reportFile, `${JSON.stringify(evidence, null, 2)}\n`);
console.log("F10: both signed learners kept their responses, XP and progress across the web rollback");
