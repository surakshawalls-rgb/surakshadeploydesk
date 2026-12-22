import { writeFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync, readdirSync } from "node:fs";
import { hash, mode, input } from "../src/core.js";
import { publish, adapter, validate } from "../src/providers.js";
const data = Buffer.from("synthetic fixture");
const tracks = ["internal", "beta"].map((track) => ({ track, releases: [] }));
const plan = {
  mode: "mock",
  package: "example.test",
  version: 8,
  sha: hash(data),
  tracks,
  target: "internal",
  fraction: 1,
  notes: [],
  name: "Test",
};
test("immutable plan and mock edit sequence", async () => {
  assert.equal(mode, "mock");
  assert.equal(hash({ a: 1, b: 2 }), hash({ b: 2, a: 1 }));
  assert.throws(() => input.parse({ ...plan, state: "APPROVED" }));
  const api = adapter(plan.package, tracks);
  const events: string[] = [];
  assert.equal(
    await publish(plan, api, data, async (s) => {
      events.push(s);
    }),
    "MOCK_SUBMITTED",
  );
  assert.deepEqual(events, ["open", "upload", "track", "validate", "commit"]);
  await assert.rejects(publish(plan, api, Buffer.alloc(1), async () => {}));
  await assert.rejects(
    publish(plan, { ...api, list: async () => [] }, data, async () => {}),
  );
  assert.equal(
    await publish(
      plan,
      {
        ...api,
        commit: async () => {
          throw Error();
        },
      },
      data,
      async () => {},
    ),
    "UNKNOWN_STATUS",
  );
  const source = [
    {
      track: "internal",
      releases: [{ versionCodes: ["8"], status: "completed" }],
    },
    tracks[1],
  ];
  const promotion = {
    ...plan,
    tracks: source,
    source: "internal",
    target: "beta",
  };
  assert.throws(() => validate({ ...promotion, version: 9 }, source));
  events.length = 0;
  await publish(
    promotion,
    adapter(plan.package, source),
    undefined,
    async (s) => {
      events.push(s);
    },
  );
  assert.deepEqual(events, ["open", "track", "validate", "commit"]);
});
test("migrations, RLS, admin approval, atomic queue and mock history", async () => {
  assert.equal(mode, "mock");
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;grant usage on schema auth,storage to authenticated;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
 create function auth.jwt() returns jsonb language sql as $$select current_setting('test.jwt',true)::jsonb$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(name text,bucket_id text);alter table storage.objects enable row level security;`);
  const dir = "../../supabase/migrations/";
  for (const f of readdirSync(dir).sort())
    await db.exec(readFileSync(dir + f, "utf8").replace(/^\uFEFF/, ""));
  if (process.env.GENERATE_TYPES === "1") {
    const fields = (
      await db.query<any>(
        "select table_name,column_name,udt_name,is_nullable from information_schema.columns where table_schema='public' and left(table_name,3)='dd_' order by table_name,ordinal_position",
      )
    ).rows;
    const rows: Record<string, string[]> = {};
    for (const c of fields) {
      const type =
        (
          {
            int4: "number",
            int8: "number",
            numeric: "number",
            bool: "boolean",
            jsonb: "unknown",
            dd_org_role: '"owner"|"admin"|"viewer"|"developer"',
          } as Record<string, string>
        )[c.udt_name] || "string";
      (rows[c.table_name] ??= []).push(
        "    " +
          c.column_name +
          ": " +
          type +
          (c.is_nullable === "YES" ? " | null" : "") +
          ";",
      );
    }
    writeFileSync(
      "../../packages/database.ts",
      "// Generated from migrations by npm run types\nexport interface Rows {\n" +
        Object.entries(rows)
          .map(([k, v]) => "  " + k + ": {\n" + v.join("\n") + "\n  };")
          .join("\n") +
        "\n}\n",
    );
  }
  const [user, other, org, app, conn, artifact] = Array.from(
    { length: 6 },
    () => crypto.randomUUID(),
  );
  await db.exec(`insert into auth.users values ('${user}'),('${other}');
 insert into dd_platform_admins(user_id) values ('${user}');
 insert into dd_organizations(id,name,slug,created_by) values ('${org}','Demo','demo','${user}');
 insert into dd_connections(id,organization_id,display_name,secret_reference) values ('${conn}','${org}','Demo','adc');
 insert into dd_applications(id,organization_id,connection_id,package_name,name) values ('${app}','${org}','${conn}','example.test','Example');
 insert into dd_artifacts(id,org_id,app_id,uploader_id,private_object_path,file_name,byte_size,sha256,validation_state) values ('${artifact}','${org}','${app}','${user}','private','a.aab',1,'${plan.sha}','validated');`);
  const p = { ...plan, app, artifact };
  const query = async (sql: string, args: any[] = []) =>
    (await db.query<any>(sql, args)).rows;
  const [{ id }] = await query("select dd_submit($1,$2,$3) id", [
    user,
    p,
    hash(p),
  ]);
  assert.equal((await query("select (dd_claim('mock')).id"))[0].id, null);
  await db.exec(
    `set role authenticated;set test.uid='${other}'; set test.jwt='{"aal":"aal2","amr":[{"method":"totp","timestamp":${Math.floor(Date.now() / 1000)}}]}';`,
  );
  assert.equal((await query("select * from dd_deployment_requests")).length, 0);
  const approve = (h = hash(p)) =>
    query("select dd_decide($1,$2,'approved','')", [id, h]);
  await assert.rejects(approve());
  await assert.rejects(query("select dd_claim('mock')"));
  await db.exec(`set test.uid='${user}';set test.jwt='{"aal":"aal1"}'`);
  await assert.rejects(approve());
  await db.exec(
    `set test.jwt='{"aal":"aal2","amr":[{"method":"totp","timestamp":${Math.floor(Date.now() / 1000)}}]}'`,
  );
  await assert.rejects(approve("wrong"));
  await approve();
  await assert.rejects(approve());
  await db.exec("reset role; set role service_role");
  const [job] = await query("select * from dd_claim('mock')");
  assert.ok(job.id);
  assert.equal((await query("select (dd_claim('mock')).id"))[0].id, null);
  const result = await publish(
    p,
    adapter(p.package, tracks),
    data,
    async () => {},
  );
  await query("select dd_finish($1,$2,null)", [job.id, result]);
  assert.equal(
    (await query("select provider_state from dd_release_history"))[0]
      .provider_state,
    "MOCK_SUBMITTED",
  );
  await db.close();
});
