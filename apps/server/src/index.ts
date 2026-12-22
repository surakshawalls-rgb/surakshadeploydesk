import { builds } from "./automation.js";
import express from "express";
import helmet from "helmet";
import { z } from "zod";
import {
  client,
  mode,
  env,
  access,
  writable,
  authorize,
  input,
  read,
  check,
  hash,
  bucket,
} from "./core.js";
import { verify, download } from "./bundle.js";
import { inspect, validate } from "./providers.js";
const app = express();
app.use(helmet(), express.json({ limit: "64kb" }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    [
      "http://localhost:4200",
      "https://localhost",
      "capacitor://localhost",
      env.WEB_ORIGIN,
    ].includes(origin)
  ) {
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "POST,GET,OPTIONS",
      Vary: "Origin",
    });
  }
  if (req.method === "OPTIONS") res.sendStatus(204);
  else next();
});
app.get("/", (_, res) =>
  res.redirect(env.WEB_ORIGIN || "http://localhost:4200"),
);
app.get("/healthz", (_, res) => res.json({ mode }));
const uuid = z.uuid(),
  label = z.string().trim().min(1).max(100);
app.use("/v1", async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) return void res.sendStatus(401);
  const db = client(token);
  const {
    data: { user },
  } = await db.auth.getUser(token);
  if (!user) return void res.sendStatus(401);
  const admin = await read(db.rpc("dd_is_platform_admin"));
  const service = client();
  const userId = user.id;
  const b = req.body;
  const send = (data: any) => res.json(data ?? { ok: true });
  if (req.path === "/builds" && ["GET", "POST"].includes(req.method)) {
    check(admin);
    return send(await builds(service, userId, req.method, b));
  }
  const id = uuid.safeParse(req.path.split("/")[2]).data;
  if (req.method === "GET") {
    if (req.path === "/me") return send({ admin, mode, userId });
    if (req.path === "/apps")
      return send(
        await read(db.from("dd_applications").select("*,dd_tracks(*)")),
      );
    if (id && req.path === "/apps/" + id + "/tracks") {
      const a = await writable(db, userId, id);
      await authorize(service, a);
      return send(await inspect(service, a));
    }
    if (req.path === "/history" || req.path === "/approvals/pending") {
      let q = db
        .from("dd_deployment_requests")
        .select("*,dd_deployment_revisions(*,dd_approvals(*))")
        .order("created_at", { ascending: false });
      if (req.path !== "/history") {
        check(admin);
        q = q.eq("state", "PENDING_APPROVAL");
      }
      const items = await read(q);
      for (const item of items)
        for (const r of item.dd_deployment_revisions)
          r.dd_approvals = [r.dd_approvals].flat().filter(Boolean);
      return send(items);
    }
    return next();
  }
  if (req.method !== "POST") return next();
  if (req.path === "/organizations") {
    check(admin);
    const name = label.parse(b.name);
    return send(
      await read(
        service.rpc("dd_create_org", {
          title: name,
          owner_id: uuid.parse(b.owner),
          actor_id: userId,
        }),
      ),
    );
  }
  if (req.path === "/status") {
    check(admin);
    return send(
      await read(
        service
          .from("dd_organizations")
          .update({ status: z.enum(["active", "suspended"]).parse(b.status) })
          .eq("id", uuid.parse(b.org)),
      ),
    );
  }
  if (req.path === "/members") {
    const org = uuid.parse(b.org);
    await access(db, userId, org, true);
    const role = z.enum(["admin", "developer", "viewer"]).parse(b.role);
    const uid = b.email
      ? (
          await read(
            service.auth.admin.inviteUserByEmail(z.email().parse(b.email), {
              redirectTo: env.WEB_ORIGIN,
            }),
          )
        ).user.id
      : uuid.parse(b.user);
    const existing = await read(
      service
        .from("dd_organization_members")
        .select("role")
        .eq("organization_id", org)
        .eq("user_id", uid)
        .maybeSingle(),
    );
    check(existing?.role !== "owner");
    await read(
      service.from("dd_organization_members").upsert({
        organization_id: org,
        user_id: uid,
        role,
        active: z.boolean().parse(b.active),
      }),
    );
    if (b.app) {
      await read(
        db
          .from("dd_applications")
          .select("id")
          .eq("organization_id", org)
          .eq("id", uuid.parse(b.app))
          .single(),
      );
      await read(
        service.from("dd_application_members").upsert({
          application_id: b.app,
          user_id: uid,
          role: role === "developer" ? role : "viewer",
        }),
      );
    }
    return send({ uid });
  }
  if (req.path === "/apps") {
    const org = uuid.parse(b.org);
    await access(db, userId, org, true);
    const conn = await read(
      service
        .from("dd_connections")
        .select("id")
        .eq("organization_id", org)
        .eq("status", "active")
        .single(),
    );
    const a = {
      organization_id: org,
      connection_id: conn.id,
      name: label.parse(b.name),
      package_name: z
        .string()
        .max(255)
        .regex(/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/)
        .parse(b.package),
      upload_cert_sha256: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .parse(String(b.cert).replaceAll(":", "").toLowerCase()),
    };
    await authorize(service, a);
    const tracks =
      mode === "mock"
        ? ["internal", "alpha", "beta", "production"]
        : (await inspect(service, a)).map((t: any) => t.track);
    check(tracks.length);
    return send(
      await read(
        service.rpc("dd_register", { payload: a, tracks, actor_id: userId }),
      ),
    );
  }
  if (req.path === "/uploads") {
    const a = await writable(db, userId, uuid.parse(b.app));
    const path = [a.organization_id, a.id, crypto.randomUUID() + ".aab"].join(
      "/",
    );
    await read(
      service.from("dd_artifacts").insert({
        app_id: a.id,
        org_id: a.organization_id,
        uploader_id: userId,
        private_object_path: path,
        file_name: z
          .string()
          .max(200)
          .regex(/^[^/\\]+\.aab$/i)
          .parse(b.name),
        byte_size: z
          .int()
          .positive()
          .max(Math.min(209715200, Number(env.MAX_AAB_BYTES || 209715200)))
          .parse(b.size),
      }),
    );
    return send(
      await read(
        db
          .from("dd_artifacts")
          .select("id,private_object_path")
          .eq("private_object_path", path)
          .single(),
      ),
    );
  }
  if (req.path === "/validate") {
    const a = await writable(db, userId, uuid.parse(b.app));
    const f = await read(
      service
        .from("dd_artifacts")
        .update({ validation_state: "validating" })
        .eq("id", uuid.parse(b.id))
        .eq("app_id", a.id)
        .eq("uploader_id", userId)
        .eq("validation_state", "reserved")
        .select()
        .single(),
    );
    try {
      const fields = await verify(await download(service, f), a);
      await read(
        service
          .from("dd_artifacts")
          .update({ ...fields, validation_state: "validated" })
          .eq("id", f.id),
      );
      return send({ ...fields, id: f.id });
    } catch {
      await read(
        service
          .from("dd_artifacts")
          .update({ validation_state: "failed" })
          .eq("id", f.id),
      );
      throw Error(
        "Invalid or duplicate bundle. Check signing, package, version and bundletool.",
      );
    }
  }
  if (req.path === "/requests") {
    const data = input.parse(b);
    const a = await writable(db, userId, data.app);
    await authorize(service, a);
    for (const t of [data.source, data.target].filter(Boolean))
      check(
        a.dd_tracks.some((x: any) => x.enabled && x.provider_track_id === t),
      );
    const f = data.artifact
      ? await read(
          db
            .from("dd_artifacts")
            .select("*")
            .eq("id", data.artifact)
            .eq("app_id", a.id)
            .eq("validation_state", "validated")
            .single(),
        )
      : null;
    const tracks = await inspect(service, a);
    const plan = {
      ...data,
      mode,
      package: a.package_name,
      org: a.organization_id,
      connection: a.connection_id,
      cert: a.upload_cert_sha256,
      version: f?.version_code ?? data.version,
      versionName: f?.version_name,
      sha: f?.sha256,
      tracks,
    };
    validate(plan, tracks);
    return send(
      await read(
        service.rpc("dd_submit", {
          actor_id: userId,
          plan,
          digest_hex: hash(plan),
        }),
      ),
    );
  }
  if (id && req.path === "/requests/" + id + "/cancel") {
    const q = await read(
      db.from("dd_deployment_requests").select("*").eq("id", id).single(),
    );
    if (q.requested_by !== userId) await access(db, userId, q.org_id, true);
    return send(
      await read(
        service
          .from("dd_deployment_requests")
          .update({ state: "CANCELLED" })
          .eq("id", id)
          .eq("state", "PENDING_APPROVAL")
          .select()
          .single(),
      ),
    );
  }
  if (id && req.path === "/requests/" + id + "/decision") {
    check(admin);
    return send(
      await read(
        db.rpc("dd_decide", {
          qid: id,
          digest_hex: z.string().length(64).parse(b.hash),
          verdict: z.enum(["approved", "rejected"]).parse(b.verdict),
          reason: z.string().max(500).parse(b.reason),
        }),
      ),
    );
  }
  next();
});
app.use(((err, req, res, next) => {
  const msg =
    err instanceof z.ZodError
      ? "Check required fields and formats"
      : err.message;
  res.status(msg === "Forbidden" ? 403 : 400).json({
    message:
      /^(Local |GitHub |Signing profile |Forbidden|Database or storage operation failed|Invalid or duplicate bundle|Target |Invalid source|Increase the version|Provider disabled|Staging needs)/.test(
        msg,
      )
        ? msg
        : "Check your input, access and server configuration",
  });
}) as express.ErrorRequestHandler);
app.listen(Number(env.PORT || 3000), env.HOST || "127.0.0.1");
