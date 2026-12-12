/** Isolated T035 harness: never imported by the application server. */
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { request as forwardHttp } from "node:http";
import { createGuidedV2Postgres } from "./guided-v2-postgres.js";
import { guidedV2Fixture, guidedV2FixtureId as id, guidedV2FixtureBindings, guidedV2GuidePayload, guidedV2GuideHash, guidedV2Image, guidedV2ImageHash } from "./guided-v2-fixtures.js";
import { createPostgresGuidedLearningV2Provider, createPostgresGuidedV2AttemptService } from "../../src/providers/postgres-guided-learning-v2.js";
import { createGuidedV2HttpProvider } from "../../src/guided-learning/v2/routes.js";
import { createPostgresLearningMapProvider } from "../../src/providers/postgres-learning-map.js";
import { createStoredReviewAttemptManifest, initialAttemptResume } from "../../src/guided-learning/attempt-manifest.js";
import { hashLearningSnapshot } from "../../src/guided-learning/snapshot-hash.js";
import { buildApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config.js";
import { createPostgresGuidedLearningProvider } from "../../src/providers/postgres-guided-learning.js";
import { seedReviewCenter } from "./review-center-fixture.js";
import { navigationVideoFile, navigationVideoKey, seedLearningNavigation, seedLearningVideo } from "./learning-navigation-fixture.js";

export async function createGuidedV2Server() {
  if(process.env.NODE_ENV!=="test" || process.env.KORAZ_GUIDED_V2_TEST_SERVER!=="true") throw new Error("Explicit T035 test server required");
  const db=await createGuidedV2Postgres();
  let application:Awaited<ReturnType<typeof buildApp>>|undefined;
  try {
  let clock=new Date("2026-10-04T12:00:00Z");
  const now=()=>clock;
  const assetStorage={bucket:"test-assets",createDownloadUrl:async()=>"https://127.0.0.1:41036/fixture.png"};
  const videoDownloadPath = process.env.KORAZ_LEARNING_VIDEO_TESTS === "true" ? `/${navigationVideoKey}?ticket=${randomUUID()}` : null;
  const videoStorage = videoDownloadPath ? {
    bucket: "test-assets",
    async createDownloadUrl({ key }: { key: string }) {
      if (key !== navigationVideoKey) throw new Error("Unknown synthetic video");
      return `https://127.0.0.1:41036${videoDownloadPath}`;
    },
  } : undefined;
  const actors=new Map<string,{id:string;name:string;email:string}>();
  for(let n=1;n<=40;n++){
    const token=n===1?"editor":`student-${n}`;
    const actor={id:id(n),name:n===1?"Editor T035":`Alumno T035 ${n}`,email:`t035-${n}@example.test`};
    actors.set(token,actor);
    await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)",[actor.id,actor.name,actor.email]);
  }
  for (const [index, token] of ["xp-success", "xp-failure", "xp-success-mobile", "xp-failure-mobile"].entries()) {
    const actor = { id: id(100 + index), name: "Alumno de diagnóstico", email: `${token}@example.test` };
    actors.set(token, actor);
    await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)", [actor.id, actor.name, actor.email]);
    const event = await db.pool.query("insert into learning_events(user_id,event_type,semantic_key,payload_json,policy_version,occurred_at,local_date,timezone) values($1,'activity_completed','xp-fixture','{}','guided-v2.0',$2,'2026-10-04','UTC') returning id", [actor.id, clock]);
    await db.pool.query("insert into learning_rewards(user_id,award_key,reward_kind,xp,event_id,local_date) values($1,'xp-fixture','activity_recall',50,$2,'2026-10-04')", [actor.id, event.rows[0].id]);
  }
  if (process.env.F07_PERFORMANCE === "true") {
    for (const profile of ["desktop", "mobile"]) for (let n = 0; n < 40; n++) {
      const token = `f07-performance-${profile}-${n}`;
      const actor = { id: id(2000 + (profile === "mobile" ? 40 : 0) + n), name: "Medición sintética F07", email: `${token}@example.test` };
      actors.set(token, actor);
      await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)", [actor.id, actor.name, actor.email]);
    }
  }
  // Catalog identifiers deliberately stay outside the actor range.
  const bindings=structuredClone(guidedV2FixtureBindings);
  bindings.topicContentId=id(120);bindings.sources[0]!.sourceContentId=id(121);bindings.sources[0]!.resourceRevisionId=id(123);bindings.assets[0]!.assetId=id(124);
  await db.pool.query("insert into user_roles(user_id,role,assigned_by) values($1,'administrator',$1)",[id(1)]);
  await db.pool.query("insert into content_items(id,kind,slug,title,summary,topic,author_user_id,status,catalog_visibility,published_at,published_by) values($1,'topic','t035-topic','Tema T035','Fixture','Tema T035',$3,'published','catalog',now(),$3),($2,'guide','t035-guide','Guía T035','Fixture','Tema T035',$3,'published','catalog',now(),$3)",[id(120),id(121),id(1)]);
  await db.pool.query("update content_items set content=$2 where id=$1",[id(120),{introduction:"Contenido sintético para comprobar el software.",objectives:["Aplicar una relación sintética"],regions:["Tema T035"]}]);
  await db.pool.query("update content_items set content=$2 where id=$1",[id(121),{document:null,sections:guidedV2GuidePayload.content.sections,keyPoints:[],linkedVideoId:null,quiz:{questions:[]},regions:["Tema T035"]}]);
  await db.pool.query("insert into learning_resources(id,source_content_id,projection,adapter_key) values($1,$2,'guide','guide-adapter')",[id(122),id(121)]);
  await db.pool.query("insert into learning_resource_revisions(id,resource_id,revision_number,source_version,adapter_version,schema_version,payload_json,payload_hash) values($1,$2,1,1,1,1,$3,$4)",[id(123),id(122),guidedV2GuidePayload,guidedV2GuideHash]);
  await db.pool.query("insert into content_assets(id,content_item_id,owner_user_id,kind,storage_bucket,storage_path,original_file_name,mime_type,size_bytes,status,finalized_at) values($1,$2,$3,'image','test-assets','fixture.png','fixture.png','image/png',$4,'ready',now())",[id(124),id(120),id(1),guidedV2Image.length]);
  const editor=createPostgresGuidedLearningV2Provider(db.database,{now,assetStorage});
  const learner = createGuidedV2HttpProvider(db.database, { now, assetStorage });
  const fixtures:Record<string,{pathId:string;slug:string;versionId:string;objectives:number;activities:number}>={};
  for(const [key,count,publish] of [["small",1,true],["large",200,true],["editorial",1,false],["editorial-mobile",1,false],["admission",2,true],["upgrade",1,true]] as const){
    const pkg=guidedV2Fixture(count); if(key.startsWith("editorial")){pkg.packageKey=`t035-${key}`;pkg.route.slug=`t035-${key}`;pkg.route.title="Ruta editorial T035";}
    if (process.env.KORAZ_LEARNING_NAVIGATION_TESTS === "true" && key === "small") {
      const study = pkg.activities.find(activity => activity.key === "study-1");
      if (study?.kind === "study") study.payload.assetKey = "image";
    }
    if (key === "upgrade") {
      pkg.packageKey = pkg.route.slug = "f02-versiones";
      pkg.route.title = "Simulación de actualización";
    }
    if(key === "admission") {
      pkg.packageKey="xp-admission"; pkg.route.slug="xp-admission"; pkg.route.title="Diagnóstico y XP";
      pkg.objectives[1]!.prerequisiteKeys=["objective-1"];
      const diagnostic = pkg.assessments.find(item => item.kind === "diagnostic")!;
      diagnostic.objectiveKeys=["objective-1"];
      diagnostic.candidateActivityKeys=diagnostic.candidateActivityKeys.filter(key => pkg.activities.find(item => item.key === key)?.objectiveKey === "objective-1");
      const removed = new Set(pkg.activities.filter(item => item.objectiveKey === "objective-2" && item.use === "diagnostic").map(item => item.key));
      pkg.activities=pkg.activities.filter(item => !removed.has(item.key));
      pkg.units.forEach(unit => { unit.activityKeys=unit.activityKeys.filter(key => !removed.has(key)); });
    }
    const created=await editor.createDraft({actorUserId:id(1),canCreate:true,canEditAll:true,enforceAccess:true,package:pkg,bindings});
    if(created.status!=="success") throw new Error(JSON.stringify(created));
    let route: { pathId: string; pathVersionId: string; editVersion: number } = created.value;
    async function publishVersion() {
      for(const status of ["in_review","approved","published"] as const){
        const result = await editor.transitionPath({ actorUserId: id(1), canEdit: true, canEditAll: true, canReview: true, canPublish: true,
          pathId: route.pathId, expectedVersion: route.editVersion, status, reviewNote: "Revisión sintética para comprobar el software" });
        if (result.status !== "success") throw new Error(JSON.stringify(result));
        route = result.value;
      }
    }
    if (publish) await publishVersion();
    if (key === "upgrade") {
      for (const userId of [id(39), id(40)]) {
        const enrolled = await learner.invoke("enrollmentCreate", userId, {}, { pathId: route.pathId }, randomUUID());
        if (enrolled.status !== "success") throw new Error(JSON.stringify(enrolled));
      }
      const draft = await editor.createVersion({ actorUserId: id(1), canEdit: true, canEditAll: true,
        pathId: route.pathId, expectedVersion: route.editVersion, releaseNotes: "Segunda versión simulada" });
      if (draft.status !== "success") throw new Error(JSON.stringify(draft));
      route = draft.value;
      await publishVersion();
    }
    fixtures[key]={pathId:route.pathId,slug:pkg.route.slug,versionId:route.pathVersionId,objectives:pkg.objectives.length,activities:pkg.activities.length};
  }
  // A frozen final V1 question exercises the real response, scheduler and reward transactions.
  const question = { id: randomUUID(), optionIds: [randomUUID(), randomUUID()], prompt: "¿Qué letra precede a B?",
    options: ["Letra A", "Letra C"], correctOptionIndex: 0, explanation: "A precede a B en el alfabeto." };
  const contentId = randomUUID(), resourceId = randomUUID(), revisionId = randomUUID();
  const quiz = { questions: [question] }, payloadHash = hashLearningSnapshot(quiz);
  await db.pool.query(`insert into content_items(id,kind,slug,title,summary,topic,content,author_user_id,status,catalog_visibility,published_at,published_by)
    values($1,'quiz','repaso-f02','Repaso simulado','Recuperar el orden','Simulación',$2,$3,'published','guided_only',now(),$3)`, [contentId, quiz, id(1)]);
  await db.pool.query("insert into learning_items(id,source_content_id,item_kind) values($1,$2,'question')", [question.id, contentId]);
  await db.pool.query("insert into learning_resources(id,source_content_id,projection,adapter_key) values($1,$2,'quiz','quiz-adapter')", [resourceId, contentId]);
  await db.pool.query(`insert into learning_resource_revisions(id,resource_id,revision_number,source_version,adapter_version,schema_version,payload_json,payload_hash)
    values($1,$2,1,1,1,1,$3,$4)`, [revisionId, resourceId, quiz, payloadHash]);
  const manifest = createStoredReviewAttemptManifest([{ kind: "quiz", content: question, payloadHash, reviewStateVersion: 1,
    resourceRevisionId: revisionId, sourceContentId: contentId, objectiveIds: [], evidenceEnrollmentIds: [] }]);
  const reviews: Record<string, string> = {};
  for (const token of ["xp-success", "xp-failure", "xp-success-mobile", "xp-failure-mobile"]) {
    const userId = actors.get(token)!.id;
    reviews[token] = randomUUID();
    await db.pool.query("insert into learning_review_states(user_id,item_id,memory_version,next_due_at) values($1,$2,1,$3)", [userId, question.id, clock]);
    await db.pool.query(`insert into learning_attempts(id,user_id,client_attempt_id,purpose,projection,manifest_json,resume_json)
      values($1,$2,$3,'recall','review',$4,$5)`, [reviews[token], userId, randomUUID(), manifest, initialAttemptResume()]);
  }
  const map=createPostgresLearningMapProvider(db.database,{clock:now});
  if (process.env.KORAZ_LEARNING_NAVIGATION_TESTS === "true") {
    const users: string[] = [];
    for (const [index, token] of ["f06-desktop", "f06-mobile"].entries()) {
      const actor = { id: id(150 + index), name: "Alumno de navegación", email: `${token}@example.test` };
      actors.set(token, actor); users.push(actor.id);
      await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)", [actor.id, actor.name, actor.email]);
    }
    const seeded = await seedLearningNavigation(db, id(1), users, now);
    fixtures.navigation = { pathId: seeded.path.id, slug: seeded.path.slug, versionId: seeded.path.version.id, objectives: 30, activities: 3 };
    if (videoStorage) {
      const videoLearners: string[] = [];
      for (const [index, profile] of ["desktop", "mobile"].entries()) {
        const token = `f08-video-${profile}`;
        const actor = { id: id(152 + index), name: "Alumno de video", email: `${token}@example.test` };
        actors.set(token, actor);
        videoLearners.push(actor.id);
        await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)", [actor.id, actor.name, actor.email]);
      }
      await seedLearningVideo(db, id(1), seeded.topicId, videoLearners, now);
    }
  }
  for (const [index, token] of ["f03-desktop", "f03-mobile"].entries()) {
    const actor = { id: id(110 + index), name: "Alumno de repaso", email: `${token}@example.test` };
    actors.set(token, actor);
    await db.pool.query("insert into auth_users(id,name,email) values($1,$2,$3)", [actor.id, actor.name, actor.email]);
  }
  await seedReviewCenter(db, id(1), [id(110), id(111)], now);
  const pastPractice = createPostgresGuidedV2AttemptService(db.database, { now: () => new Date(clock.getTime() - 8 * 86_400_000) });
  for (const userId of [id(110), id(111)]) {
    const enrollment = await learner.invoke("enrollmentCreate", userId, {}, { pathId: fixtures.upgrade!.pathId }, randomUUID());
    if (enrollment.status !== "success" || !("value" in enrollment)) throw new Error(JSON.stringify(enrollment));
    const { state } = enrollment.value as { state: { enrollmentId: string; rowVersion: number } };
    for (const key of ["choice-1", "short-1", "apply-1"]) {
      const created = await pastPractice.create({ userId, enrollmentId: state.enrollmentId, expectedEnrollmentVersion: state.rowVersion,
        clientAttemptId: randomUUID(), idempotencyKey: randomUUID(), target: { kind: "activity", key } });
      if (created.status !== "success") throw new Error(JSON.stringify(created));
      const response = await pastPractice.respond({ userId, attemptId: created.value.attemptId, activityKey: key, expectedVersion: 1,
        idempotencyKey: randomUUID(), confidence: null, answer: key === "short-1" ? { kind: "short_answer", text: "respuesta" } : { kind: "single_choice", optionKey: "yes" } });
      if (response.status !== "success") throw new Error(JSON.stringify(response));
      const closed = await pastPractice.complete({ userId, attemptId: created.value.attemptId, expectedVersion: response.value.attempt.rowVersion, idempotencyKey: randomUUID() });
      if (closed.status !== "success") throw new Error(JSON.stringify(closed));
    }
  }
  const app=await buildApp(readEnvironment({NODE_ENV:"test",HOST:"127.0.0.1",PORT:"41035",DATABASE_URL:db.url,DATABASE_MIGRATIONS_ENABLED:"false",GUIDED_LEARNING_ENABLED:"true",GUIDED_LEARNING_MAP_ENABLED:"true",GUIDED_LEARNING_V2_ENABLED:"true",GUIDED_LEARNING_V2_NEW_ENROLLMENTS:"true",WEB_ORIGINS:"http://127.0.0.1:31035"}),{
    identityProvider:{getUser:async r=>actors.get(/(?:^|;\s*)t035=([^;]+)/.exec(r.cookie??"")?.[1]??"")??null,revokeSessions:async()=>{}},
    guidedLearningProvider: createPostgresGuidedLearningProvider(db.database, { clock: now, assetStorage: videoStorage }),
    guidedLearningV2Provider:learner,guidedLearningV2EditorProvider:editor,learningMapProvider:map,
  });
  application=app;
  const traces = new Map<string, { method: string; path: string; status: number; durationMs: number; bytes: number; reference?: string; requestId?: string }[]>();
  const actorFrom = (cookie?: string) => /(?:^|;\s*)t035=([^;]+)/.exec(cookie ?? "")?.[1];
  const injected = new Set<string>();
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.method !== "GET") return payload;
    const actor = actorFrom(request.headers.cookie);
    const fault = /(?:^|;\s*)f07_fault=([a-z-]+)(?:;|$)/.exec(request.headers.cookie ?? "")?.[1];
    if (!actor || !actors.has(actor) || !fault) return payload;
    const path = request.url.split("?")[0]!;
    if (fault === "identity-once" && path === "/v1/auth/me" && !injected.has(actor)
      || fault === "catalog" && path === "/v2/guided-learning/paths"
      || fault === "path" && path === "/v2/guided-learning/paths/t035-small"
      || fault === "resource" && /^\/v1\/guided-learning\/paths\/[^/]+\/resources\//.test(path)
      || fault === "attempt" && /^\/v1\/guided-learning\/attempts\/[^/]+$/.test(path)
      || fault === "progress" && /^\/v1\/guided-learning\/enrollments\/[^/]+\/progress$/.test(path)
      || fault === "state" && /^\/v2\/guided-learning\/enrollments\/[^/]+\/state$/.test(path)) {
      if (fault === "identity-once") injected.add(actor);
      reply.code(503);
      return JSON.stringify({ error: "fixture_unavailable" });
    }
    return payload;
  });
  const bytes = new WeakMap<object, number>();
  app.addHook("onSend", async (request, _reply, payload) => {
    bytes.set(request, typeof payload === "string" ? Buffer.byteLength(payload) : Buffer.isBuffer(payload) ? payload.length : 0);
    return payload;
  });
  app.addHook("onResponse", async (request, reply) => {
    if (request.url.startsWith("/__test/")) return;
    const actor = actorFrom(request.headers.cookie);
    if (!actor || !actors.has(actor)) return;
    const entries = traces.get(actor) ?? [];
    const reference = reply.getHeader("x-correlation-id");
    entries.push({ method: request.method, path: request.url, status: reply.statusCode, durationMs: reply.elapsedTime, bytes: bytes.get(request) ?? 0,
      ...(typeof reference === "string" ? { reference, requestId: request.id } : {}) });
    traces.set(actor, entries.slice(-2000));
  });
  app.get("/__test/trace/:actor", async request => traces.get((request.params as { actor: string }).actor) ?? []);
  app.post("/__test/trace/:actor", async request => { traces.delete((request.params as { actor: string }).actor); return { cleared: true }; });
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.url !== "/v1/auth/me") return payload;
    if (typeof payload === "string" && /(?:^|;\s*)f07_map=off(?:;|$)/.test(request.headers.cookie ?? "")) {
      const session = JSON.parse(payload);
      if (session.features) session.features.guidedLearningMap = false;
      return JSON.stringify(session);
    }
    const fault = /(?:^|;\s*)f02_access=(service|invalid|timeout)(?:;|$)/.exec(request.headers.cookie ?? "")?.[1];
    if (fault === "service") {
      reply.code(503);
      return JSON.stringify({ error: "fixture_unavailable" });
    }
    if (fault === "invalid") return JSON.stringify({ fixture: "invalid_identity" });
    if (fault === "timeout") await new Promise(resolve => setTimeout(resolve, 7_000));
    return payload;
  });
  const tables=(await db.pool.query<{tablename:string}>("select tablename from pg_tables where schemaname='public' and (tablename like 'learning_%' or tablename like '%reward%') and tablename <> 'learning_mutation_receipts' order by tablename")).rows.map(r=>r.tablename);
  const counts=async()=>Object.fromEntries(await Promise.all(tables.map(async t=>[t,(await db.pool.query(`select count(*)::int n from public.${t}`)).rows[0].n])));
  app.get("/__test/ready",async()=>({testOnly:true,database:db.name,fixtures,imageSha256:guidedV2ImageHash,now:clock.toISOString()}));
  app.get("/__test/counts",counts);
  app.get("/__test/review/:actor", async request => {
    const token = (request.params as { actor: string }).actor;
    const actor = actors.get(token), attemptId = reviews[token];
    if (!actor || !attemptId) throw new Error("Unknown review fixture");
    const result = await db.pool.query(`select
      (select count(*)::int from learning_responses where attempt_id=$1) as responses,
      (select sum(xp)::int from learning_rewards where user_id=$2) as xp,
      (select row_version from learning_review_states where user_id=$2 and item_id=$3) as version`,
    [attemptId, actor.id, question.id]);
    return { attemptId, ...result.rows[0] };
  });
  app.get("/__test/responses/:id",async request=>({rows:(await db.pool.query("select activity_key,assisted from learning_v2_responses where attempt_id=$1",[(request.params as {id:string}).id])).rows}));
  app.get("/__test/fixture.png",async(_request,reply)=>reply.type("image/png").send(guidedV2Image));
  app.post("/__test/clock",async request=>{
    const { days, milliseconds } = request.body as { days?: number; milliseconds?: number };
    if (milliseconds !== undefined) {
      if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 86_400_000) throw new Error("Test clock requires 1..86400000 milliseconds");
      clock = new Date(clock.getTime() + milliseconds); return { now: clock.toISOString() };
    }
    if(!Number.isInteger(days) || !days || days<1 || days>40) throw new Error("Test clock requires 1..40 days");
    clock=new Date(clock.getTime()+days*86400000);return {now:clock.toISOString()};
  });
  app.post("/__test/map/:actor",async request=>{
    const actor=actors.get((request.params as {actor:string}).actor);if(!actor) throw new Error("Unknown synthetic actor");
    const result=await map.mutate({operation:"ensure",request:{},userId:actor.id,idempotencyKey:randomUUID()});return result;
  });
  let closed=false;
  const close=async()=>{if(closed)return;closed=true;await app.close();await db.close();};
  return {app,db,fixtures,bindings,counts,close,videoDownloadPath};
  } catch(error){await application?.close();await db.close();throw error;}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const harness=await createGuidedV2Server();
  const video = harness.videoDownloadPath ? await readFile(navigationVideoFile) : null;
  // Public synthetic key/certificate are fixture data, never deployment credentials.
  const media=createServer({key:await readFile(new URL("guided-v2-tls-key.pem",import.meta.url)),cert:await readFile(new URL("guided-v2-tls-cert.pem",import.meta.url))},(request,response)=>{
    if (request.url === "/fixture.png") {
      response.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
      response.end(guidedV2Image);
      return;
    }
    if (video && request.url === harness.videoDownloadPath) {
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]), video.length - 1) : video.length - 1;
      if (start > end) {
        response.writeHead(416, { "Content-Range": `bytes */${video.length}` }).end();
        return;
      }
      response.writeHead(range ? 206 : 200, {
        "Content-Type": "video/webm", "Cache-Control": "no-store", "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${video.length}` } : {}),
      });
      response.end(video.subarray(start, end + 1));
      return;
    }
    if (process.env.F07_WEBKIT !== "true") { response.writeHead(404).end(); return; }
    // WebKit applies the production CSP upgrade to HTTP loopback assets too.
    const upstream = forwardHttp({ hostname: "127.0.0.1", port: 31035, method: request.method, path: request.url,
      headers: { ...request.headers, "x-forwarded-host": "127.0.0.1:41036", "x-forwarded-proto": "https" },
    }, incoming => {
      response.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(response);
    });
    upstream.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(upstream);
  });
  await new Promise<void>((resolve,reject)=>{media.once("error",reject);media.listen(41036,"127.0.0.1",resolve);});
  const stop=async()=>{await new Promise<void>(resolve=>media.close(()=>resolve()));await harness.close();};
  harness.app.post("/__test/stop",async()=>{setTimeout(()=>void stop().then(()=>process.exit(0)),100);return {stopped:true};});
  await harness.app.listen({host:"127.0.0.1",port:41035});
  console.log("T035 disposable PostgreSQL API ready on 127.0.0.1:41035");
  for(const signal of ["SIGINT","SIGTERM"] as const) process.once(signal,()=>{void stop().then(()=>process.exit(0));});
}
