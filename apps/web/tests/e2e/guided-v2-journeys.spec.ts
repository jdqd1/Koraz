import { test, expect, type Page, type Locator } from "@playwright/test";

const api="http://127.0.0.1:41035";
const route="/aprendizaje/rutas/t035-small";
test.beforeAll(async({request})=>{
  test.setTimeout(420000);
  const ready=await (await request.get(api+"/__test/ready")).json();
  // Confirm the built application routes against the guarded local API.
  const warm=["/panel/rutas/nueva?mode=v2",`/panel/rutas/${ready.fixtures.editorial.pathId}`,"/api/v2/editor/learning-paths/source-catalog?limit=24&q=","/aprendizaje/rutas/t035-small","/api/v2/guided-learning/paths/t035-small","/aprendizaje/sesiones/77000000-0000-4000-8000-000000009999","/aprendizaje","/aprendizaje/mapa","/aprendizaje/repaso?motor=guided-v2&ruta=t035-small"];
  for(const path of warm){console.log(`Preparing local route ${path}`);await request.get(path,{headers:{cookie:"t035=editor"},timeout:120000});}
});
async function actor(page:Page,name:string){
  await page.context().addCookies([{name:"t035",value:name,domain:"127.0.0.1",path:"/"}]);
  await page.clock.setFixedTime(new Date("2026-10-04T12:00:00Z"));
}
async function server(page:Page,path:string){const r=await page.request.get(api+path);expect(r.ok()).toBeTruthy();return r.json();}
const fixture=async(page:Page,key="small")=>(await server(page,"/__test/ready")).fixtures[key];
async function state(page:Page){const path=await server(page,"/v2/guided-learning/paths/t035-small");return (await server(page,`/v2/guided-learning/enrollments/${path.path.enrollmentId}/state`)).state;}
async function enroll(page:Page){
  await page.goto(route);await interactive(page);await page.getByRole("button",{name:"Comenzar",exact:true}).click();
  await expect(page.getByRole("button",{name:"Continuar",exact:true}).first()).toBeVisible();
}
async function interactive(page:Page){
  await page.waitForFunction(()=>{const button=document.querySelector('[aria-label="Acción recomendada"] button');return button && Object.keys(button).some(k=>k.startsWith("__reactProps") && typeof (button as unknown as Record<string,{onClick?:unknown}>)[k]?.onClick==="function");});
}
async function waitForAdvance(page: Page, attemptId: string) {
  const end = page.getByRole("heading", { name: "Sesión completada", exact: true });
  await expect.poll(async () => !page.url().includes(`/sesiones/${attemptId}`) || await end.isVisible()).toBe(true);
  expect((await server(page, `/v2/guided-learning/attempts/${attemptId}`)).attempt.status).toBe("completed");
}
async function launch(page:Page,key?:string){
  if (page.url().includes("/aprendizaje/sesiones/")) {
    const id = page.url().split("/sesiones/")[1]!.split("?")[0]!;
    const { attempt } = await server(page, `/v2/guided-learning/attempts/${id}`);
    if (attempt.status === "open") {
      // The manifest exposes only the authorized child of a progressive case.
      if (key === "case-1") {
        expect(attempt.activeActivity.key).toBe("case-choice-1");
        expect(attempt.activeActivity.prompt).toContain("Etapa 1: ejemplo sintético");
      } else if (key) expect(attempt.activeActivity.key).toBe(key);
      return id;
    }
  }
  await page.goto(route);
  // SSR exposes the button before React attaches its event handler.
  await interactive(page);
  if(key){const current=await state(page);const branchIndex=current.maintenance.activities.findIndex((activity:{key:string})=>activity.key===key);expect(branchIndex).toBeGreaterThanOrEqual(0);
    const row = page.locator(`[id="actividad-${key}"]`);
    await row.getByRole("button", { name: "Abrir actividad", exact: true }).click();
  }else await page.getByRole("button",{name:"Continuar",exact:true}).first().click();
  await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
  await expect(page.getByRole("heading",{name:/^(Lectura|Práctica|Comprobación|Repaso)$/,exact:true})).toBeVisible();
  return page.url().split("/sesiones/")[1]!.split("?")[0]!;
}
async function feedback(page:Page|Locator){
  const button=page.getByRole("button",{name:/^(Continuar|Ver cierre de sesión)$/}).last();
  await expect(button).toBeVisible();await button.click();
}
async function clickCentered(locator:Locator){await locator.evaluate(element=>element.scrollIntoView({block:"center",inline:"nearest"}));await locator.click();}
async function hydrated(locator:Locator){await expect.poll(async()=>locator.evaluate(element=>Object.keys(element).some(key=>key.startsWith("__reactProps") && typeof (element as unknown as Record<string,{onClick?:unknown}>)[key]?.onClick==="function"))).toBe(true);}
async function finish(page:Page|Locator){const completed=page.getByRole("heading",{name:"Sesión completada",exact:true}),close=page.getByRole("button",{name:"Finalizar sesión",exact:true}).and(page.locator("button:enabled"));await expect(completed.or(close).first()).toBeVisible();if(!await completed.isVisible())await close.click();await expect(completed).toBeVisible();}
async function answer(page:Page|Locator,kind:string,wrong=false){
  if(kind==="study"){await page.getByRole("button",{name:"Guardar lectura"}).click();return;}
  if(kind==="single_choice"){await page.getByRole("radio",{name:wrong?"Respuesta B":"Respuesta A",exact:true}).check();await page.getByRole("button",{name:"Comprobar respuesta",exact:true}).click();}
  if(kind==="short_answer"){await page.getByLabel("Tu respuesta",{exact:true}).fill("respuesta");await page.getByRole("button",{name:"Comprobar respuesta",exact:true}).click();
    const rate=page.getByRole("button",{name:"Correcta",exact:true});
    await expect(rate.or(page.getByRole("button",{name:"Continuar",exact:true})).first()).toBeVisible();
    if(await rate.isVisible()) await rate.click();}
  if(kind==="constructed_response"){await page.getByLabel("Explica con tus palabras").fill("Una relación sintética.");await page.getByRole("button",{name:"Guardar mi respuesta"}).click();await expect(page.getByRole("heading",{name:"Respuesta modelo",exact:true})).toBeVisible();await page.getByRole("button",{name:"Correcta",exact:true}).click();}
  if(kind==="match"){await page.getByRole("combobox",{name:"Origen",exact:true}).selectOption("c");await clickCentered(page.getByRole("button",{name:"Comprobar relaciones"}));}
  if(kind==="sequence"){
    for (const name of ["Dos", "Uno"]) {
      const up = page.getByRole("button",{name:"Subir: "+name,exact:true});
      while (await up.isEnabled()) await clickCentered(up);
    }
    await clickCentered(page.getByRole("button",{name:"Comprobar secuencia"}));}
  if(kind==="image_target"){await page.getByText("Ajustar el punto seleccionado",{exact:true}).first().click();await expect(page.getByLabel("Horizontal (%)")).toBeEnabled();await page.getByLabel("Horizontal (%)").fill("20");await page.getByLabel("Vertical (%)").fill("20");await clickCentered(page.getByRole("button",{name:"Comprobar respuesta visual"}));}
  if(kind==="case"){await expect(page.getByText(/Etapa 2: relación sintética/)).toHaveCount(0);await answer(page,"single_choice");await expect(page.getByText(/Etapa 2: relación sintética/)).toBeVisible();await answer(page,"short_answer");return;}
  await feedback(page);
}
const student=(base:number,mobile:boolean)=>`student-${base+(mobile?10:0)}`;

test("E01 creates a new persisted v2 draft using UI and keyboard",async({page},info)=>{
  await actor(page,"editor");await page.goto("/panel/rutas/nueva?mode=v2");
  await expect(page.locator('[data-engine-version="guided-v2"]')).toBeVisible();
  const press=async(l:Locator)=>{await l.focus();await l.press("Enter");};
  const type=async(l:Locator,value:string)=>{await l.focus();await l.pressSequentially(value);};
  await type(page.getByLabel("Título de la ruta",{exact:true}),`Creación UI T035 ${info.project.name}`);
  await press(page.getByRole("tab", { name: "Detalles" }));
  const topic = page.getByLabel("Tema del catálogo", { exact: true });
  await topic.selectOption({ label: "Tema T035" });
  await expect(page.getByLabel("Descripción",{exact:true})).toHaveValue(`Creación UI T035 ${info.project.name}`);
  await press(page.getByRole("button",{name:"Añadir fuente",exact:true}));
  const guide = page.getByLabel("Guía del catálogo", { exact: true });
  await guide.selectOption({ label: "Guía T035 · versión 1" });
  await press(page.getByRole("button", { name: "Elegir sección de la guía", exact: true }));
  const sections = page.getByRole("dialog", { name: "Secciones de la guía", exact: true });
  await press(sections.getByRole("button", { name: "Fixture", exact: true }));
  await expect(sections.getByLabel("Vista previa de la sección")).toHaveValue("Contenido sintético para comprobar el software.");
  await press(sections.getByRole("button", { name: "Usar esta sección", exact: true }));
  await press(page.getByRole("tab", { name: "Unidades" }));
  await press(page.getByRole("button", { name: "Añadir objetivo", exact: true }));
  await type(page.getByRole("textbox", { name: "Objetivo de aprendizaje", exact: true }), "Aplicar una relación sintética");
  await expect(page.getByLabel("Buscar o añadir concepto")).toHaveCount(0);
  await press(page.locator("summary").filter({ hasText: "Ajustes del objetivo" }));
  await page.getByLabel("Usar fragmento").selectOption({index:1});
  await expect(page.getByRole("textbox", { name: "Contenido de estudio", exact: true })).toHaveValue("Contenido sintético para comprobar el software.");
  await page.getByLabel("Título", {exact:true}).fill("Lee el ejemplo sintético.");
  const saved=page.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/api/v2/editor/learning-paths"));
  await page.getByRole("textbox", { name: "Explicación de la respuesta", exact: true }).fill("La lectura se registra y el dominio se comprobará con práctica.");
  const response=await saved;expect(response.status(),await response.text()).toBe(200);
  const body=await response.json();expect(body.status).toBe("draft");
  const persisted=await server(page,`/v2/editor/learning-paths/${body.pathId}`);expect(persisted.route.definition.objectives).toHaveLength(1);expect(persisted.route.definition.activities).toHaveLength(1);
  const { sources, activities } = persisted.route.definition;
  expect(sources).toHaveLength(1);
  expect(sources[0]).toMatchObject({
    locator: { heading: "Fixture" },
    excerpt: "Contenido sintético para comprobar el software.",
  });
  expect(activities[0].sourceKeys).toEqual([sources[0].key]);
  expect(activities[0].feedback.sourceKeys).toEqual([sources[0].key]);
  await expect(page).toHaveURL(new RegExp(`/panel/rutas/${body.pathId}`));await page.reload();await expect(page.getByLabel("Título de la ruta",{exact:true})).toHaveValue(`Creación UI T035 ${info.project.name}`);
  expect(persisted.route.definition.objectives[0].sourceKeys).toEqual([sources[0].key]);
});

test("E02 editorial preview has no learner effects, then publishes with current approval",async({page},info)=>{
  await actor(page,"editor");const f=await fixture(page,info.project.name==="mobile"?"editorial-mobile":"editorial");
  await page.goto(`/panel/rutas/${f.pathId}`);
  const title = page.getByRole("textbox", { name: "Título de la ruta", exact: true });
  await title.fill(`Ruta corregida T042 ${info.project.name}`);
  await page.getByRole("button",{name:"Guardar borrador",exact:true}).click();
  await expect.poll(async()=>(await server(page,`/v2/editor/learning-paths/${f.pathId}`)).route.definition.route.title).toBe(`Ruta corregida T042 ${info.project.name}`);
  await page.reload();await expect(title).toHaveValue(`Ruta corregida T042 ${info.project.name}`);
  await page.getByRole("tab",{name:"Publicar",exact:true}).click();
  const before=await server(page,"/__test/counts");const learnerRequests:string[]=[];
  page.on("request",r=>{if(r.url().includes("/api/v2/guided-learning/"))learnerRequests.push(r.url());});
  await page.getByRole("button",{name:"Abrir vista previa",exact:true}).click();
  const preview=page.locator("[data-editor-preview]");
  async function explore(target:string,kinds:string[]){
    await preview.getByLabel("Explorar un punto de la ruta").selectOption(target);
    await preview.getByRole("button",{name:"Abrir punto seleccionado"}).click();
    for(const kind of kinds)await answer(preview,kind);
    await finish(preview);
  }
  await explore("assessment:diagnostic",["single_choice"]);
  for(const [key,kind] of [["study","study"],["constructed","constructed_response"],["choice","single_choice"],["short","short_answer"],["apply","single_choice"],["match","match"],["sequence","sequence"],["image","image_target"],["case","case"],["remediate","study"]]){
    await explore(`activity:${key}-1`,[kind!]);
  }
  await explore("assessment:gate",["single_choice","short_answer","single_choice","match","sequence"]);
  await explore("assessment:final",["single_choice"]);
  await preview.getByRole("button",{name:"Avanzar 7 días",exact:true}).click();
  await explore("assessment:retention7",["single_choice"]);
  await preview.getByRole("button",{name:"Avanzar 30 días",exact:true}).click();
  await explore("assessment:retention30",["single_choice"]);
  await preview.getByRole("button",{name:"Cerrar vista previa",exact:true}).first().click();
  expect(await server(page,"/__test/counts")).toEqual(before);expect(learnerRequests).toEqual([]);
  await page.getByRole("button",{name:"Enviar a revisión",exact:true}).click();await expect(page.getByRole("button",{name:"Aprobar revisión",exact:true})).toBeVisible();await page.getByRole("button",{name:"Aprobar revisión",exact:true}).click();await expect(page.getByRole("button",{name:"Publicar ruta",exact:true})).toBeVisible();await page.getByRole("button",{name:"Publicar ruta",exact:true}).click();await page.getByRole("button",{name:"Confirmar publicación",exact:true}).click();
  await expect(page.getByRole("button", { name: "Crear nueva versión", exact: true })).toBeEnabled();
  const published = await server(page, `/v2/guided-learning/paths/${f.slug}`);
  expect(published.path.pathVersionId).toBe(f.versionId);
});

test("E03 beginner help and CORE error are confirmed by the server",async({page},info)=>{
  await actor(page,student(2,info.project.name==="mobile"));await enroll(page);
  for(const kind of ["study","constructed_response"]){const id=await launch(page);await answer(page,kind);await waitForAdvance(page,id);}
  const attemptId=await launch(page);await expect(page.getByText("Explicación sintética confirmada.",{exact:true})).toHaveCount(0);
  await page.getByRole("button",{name:"Necesito ayuda",exact:true}).click();await expect(page.getByRole("heading",{name:"Pista",exact:true})).toBeVisible();await answer(page,"single_choice",true);await waitForAdvance(page,attemptId);
  expect((await server(page,`/__test/responses/${attemptId}`)).rows).toEqual([{activity_key:"choice-1",assisted:true}]);
  const confirmed=await state(page);expect(confirmed.objectives[0].criticalErrorOpen).toBe(true);expect(confirmed.nextAction.kind).toBe("resume");expect((await server(page,`/v2/guided-learning/attempts/${confirmed.nextAction.key}`)).attempt.activeActivity.key).toBe("remediate-1");await page.goto(route);
  await page.getByRole("button", { name: /por reforzar/ }).click();
  const reinforcement = page.getByRole("region", { name: "Refuerzo dirigido", exact: true });
  await expect(reinforcement.getByText("Confusión CORE sintética", { exact: true })).toBeVisible();
});

test("E04 all eight kinds persist through the learner UI on desktop and mobile",async({page},info)=>{
  test.setTimeout(240000);await actor(page,student(3,info.project.name==="mobile"));await enroll(page);
  for(const [key,kind] of [["study","study"],["constructed","constructed_response"],["choice","single_choice"],["short","short_answer"],["apply","single_choice"],["match","match"],["sequence","sequence"],["image","image_target"],["case","case"]]){
    const attemptId=await launch(page,`${key}-1`);
    if(info.project.name==="mobile" && kind==="match"){await page.getByRole("button",{name:"Comprobar relaciones"}).evaluate(element=>element.scrollIntoView({block:"center"}));await page.screenshot({path:info.outputPath("match-mobile.png")});}
    await answer(page,kind!);await waitForAdvance(page,attemptId);
    const rows=(await server(page,`/__test/responses/${attemptId}`)).rows;expect(rows).toHaveLength(kind==="case"?2:1);
    const width=await page.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));expect(width.scroll).toBeLessThanOrEqual(width.client+1);
  }
  const large=await fixture(page,"large");expect(large.objectives).toBe(200);await page.goto("/aprendizaje/rutas/t035-large");await expect(page.getByRole("region",{name:"Objetivo: Aplicar el ejemplo 200",exact:true})).toBeVisible();
});

test("E05 disconnect before/after commit, reload and two tabs preserve one answer",async({page,context},info)=>{
  test.setTimeout(240000);
  for(const [index,afterCommit] of [[0,false],[1,true]] as const){
    await actor(page,student(4+index,info.project.name==="mobile"));await enroll(page);const attemptId=await launch(page);
    const pattern="**/api/v2/guided-learning/attempts/*/responses";let resolve!:()=>void;const intercepted=new Promise<void>(r=>resolve=r);
    let original:{body:string|null;key:string|undefined}|undefined;
    await page.route(pattern,async r=>{original={body:r.request().postData(),key:r.request().headers()["idempotency-key"]};if(afterCommit){const response=await r.fetch();expect(response.status()).toBe(200);}await r.abort("failed");resolve();});
    await page.getByRole("button",{name:"Guardar lectura"}).click();await intercepted;
    await expect(page.getByRole("button",{name:"Reintentar solicitud pendiente",exact:true})).toBeVisible();expect((await server(page,`/__test/responses/${attemptId}`)).rows).toHaveLength(afterCommit?1:0);
    await page.unroute(pattern);await page.reload();
    const retry=page.getByRole("button",{name:"Reintentar solicitud pendiente",exact:true});await expect(retry).toBeVisible();await hydrated(retry);const confirmed=page.waitForResponse(r=>r.request().method()==="POST" && r.url().includes(`/api/v2/guided-learning/attempts/${attemptId}/responses`));await retry.click();const receipt=await confirmed;expect(receipt.status()).toBe(200);expect({body:receipt.request().postData(),key:receipt.request().headers()["idempotency-key"]}).toEqual(original);
    await waitForAdvance(page,attemptId);expect((await server(page,`/__test/responses/${attemptId}`)).rows).toHaveLength(1);
  }
  await actor(page,student(6,info.project.name==="mobile"));await enroll(page);const attemptId=await launch(page);
  const other=await context.newPage();await other.clock.setFixedTime(new Date("2026-10-04T12:00:00Z"));await other.goto(page.url());
  await hydrated(page.getByRole("button",{name:"Guardar lectura"}));await hydrated(other.getByRole("button",{name:"Guardar lectura"}));
  // The second tab replaces Save with Retry as soon as the first reserves a ticket.
  // Keep the original in flight until both tabs have submitted that ticket.
  const endpoint = `**/api/v2/guided-learning/attempts/${attemptId}/responses`;
  const retryRequest = other.waitForRequest(endpoint);
  await page.route(endpoint, async route => {
    await retryRequest;
    await route.continue();
  }, { times: 1 });
  const [first, second] = await Promise.all([
    page.waitForResponse(endpoint),
    other.waitForResponse(endpoint),
    page.getByRole("button", { name: "Guardar lectura" }).click().then(() =>
      other.getByRole("button", { name: "Reintentar solicitud pendiente", exact: true }).click()),
  ]);
  for (const response of [first, second]) {
    expect(response.request().method()).toBe("POST");
    expect([200, 409]).toContain(response.status());
  }
  const ticket = first.request().headers()["idempotency-key"];
  expect(ticket).toBeTruthy();
  expect(second.request().headers()["idempotency-key"]).toBe(ticket);
  await expect.poll(async()=>(await server(page,`/__test/responses/${attemptId}`)).rows.length).toBe(1);
  await expect.poll(async () => (await state(page)).nextAction.key).not.toBe(attemptId);
  await expect.poll(() => [page, other].some(p => !p.url().includes(attemptId))).toBe(true);
  await Promise.all([page.reload(),other.reload()]);
  for(const p of [page,other]) await expect(p.getByRole("heading",{name:/^(Sesión completada|constructed-1: actividad sintética)$/})).toBeVisible();
  await other.close();
});

async function completeAttempt(page: Page) {
  await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
  const attemptId=page.url().split("/sesiones/")[1]!.split("?")[0]!;
  let manifest=(await server(page,`/v2/guided-learning/attempts/${attemptId}`)).attempt;
  for(let n=0;manifest.activeActivity;n++){
    expect(n).toBeLessThan(20);
    const acceptedBefore=manifest.acceptedResponses.length;
    await answer(page,manifest.activeActivity.kind);
    await expect.poll(async()=>{
      manifest=(await server(page,`/v2/guided-learning/attempts/${attemptId}`)).attempt;
      return manifest.acceptedResponses.length;
    }).toBeGreaterThan(acceptedBefore);
    manifest=(await server(page,`/v2/guided-learning/attempts/${attemptId}`)).attempt;
  }
  await waitForAdvance(page,attemptId);
  manifest=(await server(page,`/v2/guided-learning/attempts/${attemptId}`)).attempt;
  return manifest;
}

test("E06 home, real map, route, session and review keep the pinned server state",async({page},info)=>{
  await actor(page,student(7,info.project.name==="mobile"));await enroll(page);
  const ready=await page.request.post(api+`/__test/map/${student(7,info.project.name==="mobile")}`,{data:{}});expect(ready.ok()).toBeTruthy();
  await page.goto("/aprendizaje");await expect(page).toHaveURL(/\/aprendizaje\/mapa$/);
  await page.getByRole("button",{name:"Abrir Tema T035",exact:true}).click();await expect(page.getByText("Ruta T035 pequeña",{exact:true}).first()).toBeVisible();
  for(const [key,kind] of [["study","study"],["constructed","constructed_response"],["choice","single_choice"],["short","short_answer"],["apply","single_choice"]]){const id=await launch(page,`${key}-1`);await answer(page,kind!);await waitForAdvance(page,id);}
  const confirmed=await state(page);expect(confirmed.objectives[0].firstMasteredAt).not.toBeNull();
  // Review is unavailable while automatic advancement has an open attempt.
  for (let n = 0; (await state(page)).nextAction.kind === "resume"; n++) {
    expect(n).toBeLessThan(20);
    await completeAttempt(page);
  }
  await page.request.post(api+"/__test/clock",{data:{days:1}});
  await page.goto("/aprendizaje/repaso?motor=guided-v2&ruta=t035-small");await expect(page.getByRole("heading",{name:"Repaso y práctica",exact:true})).toBeVisible();
  const current=await state(page);expect(current.pathVersionId).toBe(confirmed.pathVersionId);expect(current.objectives[0].reviewDue).toBe(true);
  await expect(page.getByText(`${current.completedActivities} de ${current.plannedRequiredActivities} actividades obligatorias completadas`, { exact: true })).toBeVisible();
  await page.getByRole("group",{name:"Grupo de repaso",exact:true}).getByRole("button",{name:"Repasar",exact:true}).first().click();await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
  const attemptId=page.url().split("/sesiones/")[1]!.split("?")[0]!;
  const manifest=(await server(page,`/v2/guided-learning/attempts/${attemptId}`)).attempt;expect(manifest.purpose).toBe("review");
  await answer(page,manifest.activeActivity.kind);await waitForAdvance(page,attemptId);expect((await server(page,`/__test/responses/${attemptId}`)).rows).toHaveLength(1);
  const reviewed=await state(page);expect(reviewed.pathVersionId).toBe(confirmed.pathVersionId);expect(reviewed.maintenance.agenda[0].dueAt).not.toBe(current.maintenance.agenda[0].dueAt);
});

test("E07 corrected and published route completes diagnosis, final and delayed review with reload",async({page},info)=>{
  // E02 published this same synthetic draft through the UI; this test consumes that exact version.
  await actor(page,student(8,info.project.name==="mobile"));
  const f=await fixture(page,info.project.name==="mobile"?"editorial-mobile":"editorial");
  const href=`/aprendizaje/rutas/${f.slug}`;
  const confirmed=async()=>{
    const path=await server(page,`/v2/guided-learning/paths/${f.slug}`);
    return (await server(page,`/v2/guided-learning/enrollments/${path.path.enrollmentId}/state`)).state;
  };
  await page.goto(href);await interactive(page);await page.getByRole("button",{name:"Comenzar",exact:true}).click();
  await expect(page.getByRole("button",{name:"Continuar",exact:true}).first()).toBeVisible();
  await page.getByRole("button", { name: "Prueba de conocimientos", exact: true }).click();
  const diagnostic = page.getByRole("dialog", { name: "Prueba de conocimientos" });
  await diagnostic.getByRole("button",{name:"Comenzar prueba",exact:true}).click();
  const sessions:{attemptId:string;purpose:string;status:string;acceptedKeys:string[]}[]=[];
  async function consume(){
    const manifest = await completeAttempt(page);
    const attemptId = manifest.attemptId;
    sessions.push({attemptId,purpose:manifest.purpose,status:manifest.status,acceptedKeys:manifest.acceptedResponses.map((r:{activityKey:string})=>r.activityKey)});
    return manifest;
  }
  await consume();expect((await confirmed()).maintenance.diagnostic.status).toBe("completed");
  const actions:string[]=[];
  for(let n=0;!(await confirmed()).completedAt;n++){
    expect(n).toBeLessThan(20);
    const before=await confirmed();actions.push(before.nextAction.kind);
    expect(before.nextAction.kind).toBe("resume");
    await consume();
  }
  const completed=await confirmed();expect(completed.pathVersionId).toBe(f.versionId);
  expect(sessions.some(s=>s.purpose==="assessment" && s.status==="completed" && s.acceptedKeys.includes("final-1"))).toBe(true);
  expect(completed.masteredAt).not.toBeNull();expect(completed.consolidatedAt).toBeNull();
  expect(completed.maintenance.gates.every((g:{passed:boolean})=>g.passed)).toBe(true);
  await page.goto(href);await page.reload();expect(await confirmed()).toEqual(completed);
  await page.request.post(api+"/__test/clock",{data:{days:7}});
  await page.goto(href);await interactive(page);
  const due=await confirmed();expect(due.nextAction.kind).toBe("retention");
  await page.getByRole("region",{name:"Acción recomendada"}).getByRole("button",{name:"Repasar",exact:true}).click();
  const retained=await consume();expect(retained.purpose).toBe("assessment");
  const after=await confirmed();expect(after.maintenance.agenda[0].retention7.acceptedAt).not.toBeNull();
  await page.goto(href);await page.reload();expect(await confirmed()).toEqual(after);
  await info.attach("complete-published-journey.json",{body:JSON.stringify({pathVersionId:f.versionId,actions,sessions,completed,after}),contentType:"application/json"});
});
