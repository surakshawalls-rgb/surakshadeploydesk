import * as google from "googleapis/build/src/apis/androidpublisher/index.js";
import { Readable } from "node:stream";
import { check, hash, mode, env, read } from "./core.js";
type Track = { track: string; releases: any[] };
export function validate(p: any, tracks: Track[]) {
  const target = tracks.find((t) => t.track === p.target);
  check(
    target && !target.releases.some((r) => r.status !== "completed"),
    "Target unavailable or rollout active",
  );
  const codes = (t: Track) =>
    t.releases.flatMap((r) => r.versionCodes || []).map(Number);
  check(
    !codes(target).some((c) => c >= p.version),
    "Target already has this or a newer version",
  );
  if (p.source)
    check(
      tracks.some(
        (t) =>
          t.track === p.source &&
          t.track !== p.target &&
          t.releases.some(
            (r) =>
              r.status === "completed" &&
              r.versionCodes?.includes(String(p.version)),
          ),
      ),
      "Invalid source version",
    );
  else
    check(
      !tracks.flatMap(codes).some((c) => c >= p.version),
      "Increase the version code",
    );
  if (p.fraction < 1)
    check(
      p.target === "production" && codes(target).length,
      "Staging needs an existing production release",
    );
}
export async function mockTracks(db: any, app: any) {
  const rows = await read(
    db
      .from("dd_release_history")
      .select("*")
      .eq("app_id", app.id)
      .eq("provider_state", "MOCK_SUBMITTED")
      .order("created_at", { ascending: false }),
  );
  return app.dd_tracks.map((t: any) => {
    const row = rows.find((r: any) => r.track === t.provider_track_id);
    return {
      track: t.provider_track_id,
      releases: row
        ? [{ versionCodes: [String(row.version_code)], status: "completed" }]
        : [],
    };
  });
}
export function adapter(pkg: string, tracks: Track[]) {
  if (mode === "mock")
    return {
      open: async () => crypto.randomUUID(),
      list: async (id: string) => tracks,
      upload: async (id: string, data: Buffer, v: number) => v,
      update: async (id: string, t: string, r: any) => {},
      validate: async (id: string) => {},
      commit: async (id: string) => {},
      close: async (id: string) => {},
    };
  const api = google.androidpublisher({
    version: "v3",
    auth: new google.auth.GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/androidpublisher"],
    }),
    retry: false,
  }).edits;
  const args = (editId: string) => ({ packageName: pkg, editId });
  return {
    open: async () => {
      const id = (await api.insert({ packageName: pkg, requestBody: {} })).data
        .id;
      check(id);
      return id;
    },
    list: async (id: string) =>
      (await api.tracks.list(args(id))).data.tracks?.map((t) => ({
        track: t.track!,
        releases: t.releases || [],
      })) || [],
    upload: async (id: string, data: Buffer, v: number) =>
      (
        await api.bundles.upload({
          ...args(id),
          media: {
            mimeType: "application/octet-stream",
            body: Readable.from([data]),
          },
        })
      ).data.versionCode,
    update: async (id: string, track: string, r: any) =>
      api.tracks.update({
        ...args(id),
        track,
        requestBody: { track, releases: [r] },
      }),
    validate: async (id: string) => api.validate(args(id)),
    commit: async (id: string) => api.commit(args(id)),
    close: async (id: string) => api.delete(args(id)),
  };
}
export async function inspect(db: any, app: any) {
  if (mode === "mock") return mockTracks(db, app);
  const active = await read(
    db
      .from("dd_deployment_jobs")
      .select("id")
      .eq("package_name", app.package_name)
      .in("state", ["PUBLISHING", "UNKNOWN_STATUS"])
      .limit(1),
  );
  check(!active.length, "Provider disabled while an edit is unresolved");
  const api = adapter(app.package_name, []);
  const id = await api.open();
  try {
    return await api.list(id);
  } finally {
    await api.close(id);
  }
}
export async function publish(
  p: any,
  api: ReturnType<typeof adapter>,
  data: Buffer | undefined,
  log: (s: string, id: string) => Promise<void>,
) {
  if (mode === "real")
    check(
      env.REAL_PUBLISHING_ENABLED === "true" &&
        (p.target !== "production" || env.PRODUCTION_MANIFEST === hash(p)),
    );
  check(p.mode === mode && (p.source ? !data : data && hash(data) === p.sha));
  const id = await api.open();
  let committing = false;
  try {
    await log("open", id);
    const tracks = await api.list(id);
    check(hash(tracks) === hash(p.tracks), "Track drift");
    validate(p, tracks);
    if (data) {
      await log("upload", id);
      check((await api.upload(id, data, p.version)) === p.version);
    }
    await log("track", id);
    await api.update(id, p.target, {
      name: p.name,
      releaseNotes: p.notes,
      versionCodes: [String(p.version)],
      ...(p.fraction === 1
        ? { status: "completed" }
        : { status: "inProgress", userFraction: p.fraction }),
    });
    await log("validate", id);
    await api.validate(id);
    await log("commit", id);
    committing = true;
    await api.commit(id);
    return mode === "mock" ? "MOCK_SUBMITTED" : "SUBMITTED_TO_PLAY";
  } catch (e) {
    if (committing) return "UNKNOWN_STATUS";
    throw e;
  } finally {
    if (!committing) await api.close(id).catch(() => {});
  }
}
