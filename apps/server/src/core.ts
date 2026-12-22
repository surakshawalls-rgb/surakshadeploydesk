import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";
const file = resolve(import.meta.dirname, "../../../.env");
if (!process.env.NODE_TEST_CONTEXT && existsSync(file)) process.loadEnvFile(file);
export const env = process.env;
if (process.platform === 'win32' && !process.env.NODE_TEST_CONTEXT &&
    !env.SUPABASE_SECRET_KEY && env.DEPLOYDESK_WINDOWS_KEY === 'true' &&
    env.SUPABASE_URL === 'https://ukbljqzjocentkjbjhdf.supabase.co') {
  const script = [
    "$ErrorActionPreference='Stop'",
    "$path=Join-Path $env:LOCALAPPDATA 'SurakshaDeployDesk\\ukbljqzjocentkjbjhdf.dpapi'",
    "$secure=Get-Content -LiteralPath $path | ConvertTo-SecureString",
    "[Console]::Write([System.Net.NetworkCredential]::new('', $secure).Password)"
  ].join(';');
  env.SUPABASE_SECRET_KEY = execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true, encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
}
export const mode = z
  .enum(["mock", "real"])
  .parse(env.PLAY_PUBLISHING_MODE || "mock");
export function client(token?: string) {
  return createClient(
    env.SUPABASE_URL!,
    token ? env.PUBLIC_SUPABASE_PUBLISHABLE_KEY! : env.SUPABASE_SECRET_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: token ? { headers: { Authorization: "Bearer " + token } } : {},
    },
  );
}
export function check(ok: unknown, message = "Forbidden"): asserts ok {
  if (!ok) throw new Error(message);
}
export async function read(query: PromiseLike<any>) {
  const { data, error } = await query;
  check(!error, "Database or storage operation failed");
  return data;
}
export const bucket = "dd-release-artifacts";
export function hash(value: any): string {
  return createHash("sha256")
    .update(
      Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value, (_, v) =>
            v && typeof v === "object" && !Array.isArray(v)
              ? Object.fromEntries(
                  Object.keys(v)
                    .sort()
                    .map((k) => [k, v[k]]),
                )
              : v,
          ),
    )
    .digest("hex");
}
export async function access(
  db: any,
  user: string,
  id: string,
  manage = false,
) {
  const org = await read(
    db
      .from("dd_organizations")
      .select("*")
      .eq("id", id)
      .eq("status", "active")
      .single(),
  );
  if (await read(db.rpc("dd_is_platform_admin"))) return org;
  const member = await read(
    db
      .from("dd_organization_members")
      .select("*")
      .eq("organization_id", id)
      .eq("user_id", user)
      .eq("active", true)
      .single(),
  );
  check(
    ["owner", "admin"].includes(member.role) ||
      (!manage && member.role === "developer"),
  );
  return org;
}
export async function writable(db: any, user: string, id: string) {
  const app = await read(
    db
      .from("dd_applications")
      .select("*,dd_tracks(*)")
      .eq("id", id)
      .eq("active", true)
      .single(),
  );
  await access(db, user, app.organization_id);
  if (!(await read(db.rpc("dd_is_platform_admin")))) {
    const membership = await read(
      db
        .from("dd_organization_members")
        .select("role")
        .eq("organization_id", app.organization_id)
        .eq("user_id", user)
        .single(),
    );
    if (membership.role === "developer")
      await read(
        db
          .from("dd_application_members")
          .select("*")
          .eq("application_id", id)
          .eq("user_id", user)
          .eq("role", "developer")
          .single(),
      );
  }
  return app;
}
export async function authorize(service: any, app: any) {
  const conn = await read(
    service
      .from("dd_connections")
      .select("*")
      .eq("id", app.connection_id)
      .eq("organization_id", app.organization_id)
      .eq("status", "active")
      .single(),
  );
  if (mode === "real") {
    check(
      env.REAL_PUBLISHING_ENABLED === "true" &&
        conn.secret_reference === "adc" &&
        env.PLAY_PACKAGES?.split(",").includes(
          app.organization_id + "/" + app.package_name,
        ),
      "Provider disabled",
    );
  }
}
export const input = z
  .strictObject({
    app: z.uuid(),
    artifact: z.uuid().optional(),
    version: z.number().int().positive().max(2100000000).optional(),
    source: z.string().min(1).optional(),
    target: z.string().min(1),
    name: z.string().trim().min(1).max(100),
    notes: z
      .array(
        z.strictObject({
          language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/),
          text: z.string().trim().min(1).max(500),
        }),
      )
      .min(1)
      .max(40),
    fraction: z.number().positive().max(1).multipleOf(0.0001),
  })
  .refine(
    (v) =>
      new Set(v.notes.map((n) => n.language)).size === v.notes.length &&
      (v.artifact
        ? !v.version && !v.source
        : !!v.source && !!v.version && v.source !== v.target) &&
      (v.fraction === 1 || v.target === "production"),
  );
