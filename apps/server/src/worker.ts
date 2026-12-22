import { client, env, mode, hash, check, read, authorize } from "./core.js";
import { adapter, publish, mockTracks } from "./providers.js";
import { download } from "./bundle.js";
import { setTimeout as sleep } from "node:timers/promises";
const db = client();
async function run() {
  const job = await read(db.rpc("dd_claim", { mode_name: mode }));
  if (!job?.id) return;
  let result = "ACTION_REQUIRED";
  try {
    const r = await read(
      db
        .from("dd_deployment_revisions")
        .select("*,dd_approvals(*),dd_deployment_requests(*)")
        .eq("id", job.approved_revision_id)
        .single(),
    );
    const p = r.provider_snapshot,
      q = r.dd_deployment_requests,
      approval = Array.isArray(r.dd_approvals)
        ? r.dd_approvals[0]
        : r.dd_approvals;
    check(
      hash(p) === r.manifest_hash &&
        approval.decision === "approved" &&
        approval.manifest_hash === r.manifest_hash &&
        q.state === "PUBLISHING" &&
        p.app === q.app_id &&
        p.org === q.org_id,
    );
    await read(
      db
        .from("dd_platform_admins")
        .select("user_id")
        .eq("user_id", approval.approver_id)
        .eq("enabled", true)
        .single(),
    );
    await read(
      db
        .from("dd_organizations")
        .select("id")
        .eq("id", p.org)
        .eq("status", "active")
        .single(),
    );
    const a = await read(
      db
        .from("dd_applications")
        .select("*,dd_tracks(*)")
        .eq("id", p.app)
        .eq("active", true)
        .single(),
    );
    check(
      a.package_name === p.package &&
        a.organization_id === p.org &&
        a.connection_id === p.connection &&
        a.upload_cert_sha256 === p.cert,
    );
    for (const t of [p.source, p.target].filter(Boolean))
      check(
        a.dd_tracks.some((x: any) => x.enabled && x.provider_track_id === t),
      );
    await authorize(db, a);
    const f = p.artifact
      ? await read(
          db
            .from("dd_artifacts")
            .select("*")
            .eq("id", p.artifact)
            .eq("validation_state", "validated")
            .eq("certificate_sha256", p.cert)
            .eq("app_id", p.app)
            .single(),
        )
      : null;
    const data = f ? await download(db, f) : undefined;
    const api = adapter(
      p.package,
      mode === "mock" ? await mockTracks(db, a) : [],
    );
    result = await publish(p, api, data, async (step, id) => {
      await read(
        db
          .from("dd_deployment_jobs")
          .update({ provider_edit_id: id })
          .eq("id", job.id)
          .eq("state", "PUBLISHING")
          .gt("lease_until", new Date().toISOString())
          .select()
          .single(),
      );
      await read(
        db.from("dd_provider_attempts").insert({
          job_id: job.id,
          step,
          correlation_id: id,
          outcome: "started",
        }),
      );
    });
  } catch {
    console.warn("Review required", job.id);
  }
  await read(
    db.rpc("dd_finish", {
      jid: job.id,
      result,
      detail: result.endsWith("REQUIRED")
        ? "CHECK_CONFIGURATION_OR_PROVIDER"
        : null,
    }),
  );
}
while (
  env.QUEUE_PAUSED !== "true" &&
  (mode === "mock" || env.REAL_PUBLISHING_ENABLED === "true")
) {
  try {
    await run();
  } catch {
    console.error(
      "Queue unavailable. Check server configuration and migrations.",
    );
  }
  await sleep(5000);
}
