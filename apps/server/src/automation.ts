import { localBuild, trusted } from "./local-build.js";
import { freemem, totalmem, cpus } from "node:os";
import { statfsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import {
  client,
  env,
  read,
  check,
  mode,
  authorize,
  bucket,
  hash,
  input,
} from "./core.js";
import { github } from "./github.js";
import { profile, sign } from "./sign.js";
import { download } from "./bundle.js";
import { inspect, validate } from "./providers.js";
const base = resolve(import.meta.dirname, "../../../.deploydesk");
mkdirSync(base, { recursive: true });
const sql = new DatabaseSync(resolve(base, "builds.sqlite"));
sql.exec(`pragma busy_timeout=5000;
create table if not exists agent(id integer primary key,pid integer,beat integer,metrics text);
create table if not exists cancelled(id text primary key);
create table if not exists links(app text primary key,repoId integer unique,config text);
create table if not exists jobs(id text primary key,app text,code integer,info text,unique(app,code));`);
const links = () =>
  sql
    .prepare("select config from links")
    .all()
    .map((r) => JSON.parse(String(r.config)));
const jobs = () =>
  sql
    .prepare("select info from jobs order by rowid desc")
    .all()
    .map((r) => JSON.parse(String(r.info)));
function save(job: any, state: string) {
  job.state = state;
  sql
    .prepare(
      "insert into jobs values(?,?,?,?) on conflict(id) do update set info=excluded.info",
    )
    .run(job.id, job.app, job.code, JSON.stringify(job));
}
export function nextVersion(version: string, steps: number) {
  const parts = version.split(".");
  parts.push(String(Number(parts.pop()) + steps));
  return parts.join(".");
}
async function application(db: any, link: any) {
  await read(
    db
      .from("dd_platform_admins")
      .select("enabled")
      .eq("user_id", link.actor)
      .eq("enabled", true)
      .single(),
  );
  const a = await read(
    db
      .from("dd_applications")
      .select("*,dd_tracks(*)")
      .eq("id", link.app)
      .eq("active", true)
      .single(),
  );
  await read(
    db
      .from("dd_organizations")
      .select("id")
      .eq("id", a.organization_id)
      .eq("status", "active")
      .single(),
  );
  check(
    a.dd_tracks.some(
      (t: any) => t.provider_track_id === "internal" && t.enabled,
    ),
  );
  await authorize(db, a);
  return a;
}
async function start(
  db: any,
  gh: Awaited<ReturnType<typeof github>>,
  link: any,
) {
  const app = await application(db, link);
  const src = await gh.source(link.repo, link.commit);
  if (link.local)
    check(
      src.sha === link.commit &&
        trusted(link.repoId, link.repo, link.branch) &&
        mode === "mock",
      "Local build not authorized",
    );
  check(src.pkg === app.package_name, "GitHub application package mismatch");
  const past = jobs().filter((j) => j.app === app.id);
  check(
    !past.some((j) =>
      [
        "Queued",
        "Running",
        "Dispatching",
        "Building",
        "Signing",
        "Submitting",
      ].includes(j.state),
    ),
    "GitHub build already active",
  );
  const latest = await read(
    db
      .from("dd_artifacts")
      .select("version_code,version_name")
      .eq("app_id", app.id)
      .eq("validation_state", "validated")
      .order("version_code", { ascending: false })
      .limit(1),
  );
  const tracks = await inspect(db, app);
  const maxTrack = Math.max(
    0,
    ...tracks
      .flatMap((t: any) => t.releases.flatMap((r: any) => r.versionCodes || []))
      .map(Number),
  );
  const code =
    Math.max(
      src.code,
      latest[0]?.version_code || 0,
      maxTrack,
      ...past.map((j) => j.code),
    ) + 1;
  check(code <= 2100000000);
  const base =
    latest[0]?.version_code >= src.code &&
    /^\d+(\.\d+)+$/.test(latest[0].version_name)
      ? latest[0]
      : { version_code: src.code, version_name: src.version };
  const job = {
    ...link,
    id: crypto.randomUUID(),
    mode,
    sha: src.sha,
    summary: src.summary,
    code,
    version: nextVersion(base.version_name, code - base.version_code),
    created: Date.now(),
  };
  check(link.local && mode === "mock");
  save(job, "Queued");
  return job;
}
export async function builds(db: any, user: string, method: string, body: any) {
  if (method === "GET") {
    const a = sql.prepare("select * from agent where id=1").get();
    return {
      links: links(),
      jobs: jobs().slice(0, 100),
      agent:
        a && Number(a.beat) > Date.now() - 20000
          ? JSON.parse(String(a.metrics))
          : null,
    };
  }
  if (body.action === "cancel") {
    const job = jobs().find((j) => j.id === body.job && j.local);
    check(job && ["Queued", "Running"].includes(job.state));
    sql.prepare("insert or ignore into cancelled values(?)").run(job.id);
    return {};
  }
  const gh = await github();
  const repos = await gh.list();
  if (body.action === "list") {
    const items: any[] = [];
    const queue = [...repos];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (queue.length) {
          const r = queue.shift()!;
          const detected = await gh.scan(r);
          items.push({ ...r, ...detected });
        }
      }),
    );
    const apps = await read(
      db.from("dd_applications").select("id,package_name").eq("active", true),
    );
    for (const r of items) {
      const app = apps.find((a: any) => a.package_name === r.pkg);
      r.ready =
        !!app &&
        (await profile(app.id, r.id).then(
          () => true,
          () => false,
        ));
    }
    return {
      owner: gh.login,
      connected: gh.connected,
      repos: items.sort(
        (a, b) =>
          Number(b.ready) - Number(a.ready) ||
          Number(!!b.pkg) - Number(!!a.pkg) ||
          a.repo.localeCompare(b.repo),
      ),
    };
  }
  const item = repos.find((r) => r.id === body.id);
  check(
    item && trusted(item.id, item.repo, item.branch),
    "Local repository is not enabled",
  );
  const commits = (
    await gh.api(
      "repos/" +
        item.repo +
        "/commits?per_page=30&sha=" +
        encodeURIComponent(item.branch),
    )
  ).map((c: any) => ({
    sha: c.sha,
    title: c.commit.message.split("\n")[0].slice(0, 160),
  }));
  if (body.action === "commits") return commits;
  check(
    body.action === "start" &&
      body.auto !== true &&
      commits.some((c: any) => c.sha === body.commit),
    "Local build requires a selected commit",
  );
  const link = {
    local: true,
    commit: body.commit,
    app: z.uuid().parse(body.app),
    repo: item.repo,
    repoId: item.id,
    branch: item.branch,
    actor: user,
    auto: false,
    mode,
  };
  await application(db, link);
  await profile(link.app, item.id).catch(() => {
    throw Error("Signing profile missing for this repository and application");
  });
  const existing = links().find(
    (x) => x.app === link.app || x.repoId === link.repoId,
  );
  check(
    !existing || (existing.app === link.app && existing.repoId === link.repoId),
  );
  check(
    sql
      .prepare("select 1 from agent where id=1 and beat>?")
      .get(Date.now() - 20000),
    "Local agent offline",
  );
  const result = await start(db, gh, link);
  sql
    .prepare("insert or replace into links values(?,?,?)")
    .run(link.app, item.id, JSON.stringify(link));
  return result;
}
async function submitBuild(db: any, j: any, raw: Buffer) {
  const app = await application(db, j);
  save(j, "Signing");
  const { signed, fields } = await sign(raw, app, j);
  const tracks = await inspect(db, app);
  const build = {
    repository: j.repo,
    repositoryId: j.repoId,
    commit: j.sha,
    branch: j.branch,
    runner: j.local ? "local" : "github",
    run: j.local ? null : j.run,
    unsignedHash: hash(raw),
  };
  const artifact = crypto.randomUUID();
  const plan = {
    ...input.parse({
      app: j.app,
      artifact,
      name: app.name.slice(0, 60) + " " + j.version,
      target: "internal",
      fraction: 1,
      notes: [
        { language: "en-US", text: j.summary.trim() || "Build " + j.version },
      ],
    }),
    mode,
    package: app.package_name,
    org: app.organization_id,
    connection: app.connection_id,
    cert: app.upload_cert_sha256,
    version: j.code,
    versionName: j.version,
    sha: fields.sha256,
    tracks,
    build,
  };
  validate(plan, tracks);
  save(j, "Submitting");
  const path = [app.organization_id, j.app, artifact + ".aab"].join("/");
  const f = await read(
    db
      .from("dd_artifacts")
      .insert({
        id: artifact,
        org_id: app.organization_id,
        app_id: j.app,
        uploader_id: j.actor,
        private_object_path: path,
        file_name: "build-" + j.code + ".aab",
        byte_size: signed.length,
        validation_state: "validating",
        validation_summary: build,
      })
      .select()
      .single(),
  );
  await read(
    db.storage.from(bucket).upload(path, signed, {
      contentType: "application/octet-stream",
      upsert: false,
    }),
  );
  check(hash(await download(db, f)) === fields.sha256);
  await read(
    db
      .from("dd_artifacts")
      .update({ ...fields, validation_state: "validated" })
      .eq("id", artifact)
      .select()
      .single(),
  );
  j.request = await read(
    db.rpc("dd_submit", { actor_id: j.actor, plan, digest_hex: hash(plan) }),
  );
  save(j, "Submitted for approval");
}
export function runAgent() {
  check(mode === "mock", "Local agent requires mock mode");
  const lease = sql.prepare(
    "insert into agent values(1,?,?,?) on conflict(id) do update set pid=excluded.pid,beat=excluded.beat,metrics=excluded.metrics where agent.beat < excluded.beat-20000",
  );
  const metrics = () =>
    JSON.stringify({
      free: freemem(),
      total: totalmem(),
      disk: diskFree(),
      cores: cpus().length,
      paused: env.QUEUE_PAUSED === "true",
    });
  function diskFree() {
    const s = statfsSync(base);
    return s.bavail * s.bsize;
  }
  check(
    lease.run(process.pid, Date.now(), metrics()).changes === 1,
    "Local agent already running",
  );
  for (const j of jobs())
    if (j.local && ["Running", "Signing", "Submitting"].includes(j.state))
      save(j, "Interrupted — check history");
  const owns = () =>
    sql.prepare("select 1 from agent where id=1 and pid=?").get(process.pid);
  const cancelled = (j: any) =>
    sql.prepare("select 1 from cancelled where id=?").get(j.id);
  let active: any, controller: AbortController | undefined;
  const pulse = () => {
    if (
      !sql
        .prepare("update agent set beat=?,metrics=? where id=1 and pid=?")
        .run(Date.now(), metrics(), process.pid).changes
    ) {
      controller?.abort();
      process.exitCode = 1;
      clearInterval(timer);
      return;
    }
    if (active && cancelled(active)) controller?.abort();
    if (!active && env.QUEUE_PAUSED !== "true") {
      const j = jobs()
        .reverse()
        .find((j) => j.state === "Queued" && j.local);
      if (!j) return;
      if (cancelled(j)) {
        save(j, "Cancelled");
        return;
      }
      active = j;
      controller = new AbortController();
      run(j, controller.signal)
        .catch(() =>
          save(
            j,
            cancelled(j)
              ? "Cancelled"
              : j.state === "Running"
                ? "Build failed"
                : "Review required",
          ),
        )
        .finally(() => {
          active = null;
          controller = undefined;
        });
    }
  };
  async function run(j: any, signal: AbortSignal) {
    const db = client();
    j.steps = [];
    const progress = (step: string) => {
      if (j.steps.at(-1)?.step === step) return;
      j.steps.push({ step, at: Date.now() });
      j.steps = j.steps.slice(-50);
      save(j, "Running");
    };
    progress("Verifying access and disk space");
    check(diskFree() > 3 * 1024 ** 3 && j.mode === mode && j.sha === j.commit);
    const app = await application(db, j);
    await profile(j.app, j.repoId);
    const gh = await github();
    const repo = await gh.api("repos/" + j.repo);
    check(repo.id === j.repoId && repo.default_branch === j.branch);
    const raw = await localBuild(j, app.package_name, progress, signal);
    check(owns() && !cancelled(j) && !signal.aborted);
    await submitBuild(db, j, raw);
  }
  const timer = setInterval(pulse, 2500);
  process.on("exit", () =>
    sql.prepare("delete from agent where pid=?").run(process.pid),
  );
  process.on("SIGINT", () => {
    controller?.abort();
    clearInterval(timer);
    if (!active) process.exit();
  });
  pulse();
  console.log("Local agent ready. Manual selection only. Mock mode.");
}
