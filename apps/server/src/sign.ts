import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { check, env } from "./core.js";
import { verify } from "./bundle.js";
export async function profile(app: string, repo: number) {
  const file = join(
    env.LOCALAPPDATA || "",
    "SurakshaDeployDesk",
    app + ".signing.json",
  );
  const config = JSON.parse(
    (await readFile(file, "utf8")).replace(/^\uFEFF/, ""),
  );
  check(config.repository === repo && /^[\w.]+$/.test(config.alias));
  return { file, ...config };
}
export async function sign(bytes: Buffer, app: any, job: any) {
  const cfg = await profile(app.id, job.repoId);
  const dir = await mkdtemp(join(tmpdir(), "deploydesk-"));
  const base = {
    PATH: env.PATH,
    SystemRoot: env.SystemRoot,
    TEMP: dir,
    TMP: dir,
  };
  const run = promisify(execFile);
  try {
    const path = join(dir, "unsigned.aab");
    await writeFile(path, bytes, { mode: 0o600 });
    check(env.BUNDLETOOL_PATH);
    const java = async (...args: string[]) =>
      (
        await run("java", ["-Xmx512m", "-jar", env.BUNDLETOOL_PATH!, ...args], {
          env: base,
          timeout: 90000,
          windowsHide: true,
        })
      ).stdout.trim();
    await java("validate", "--bundle=" + path);
    const attr = (key: string) =>
      java("dump", "manifest", "--bundle=" + path, "--xpath=/manifest/@" + key);
    check(
      (await attr("package")) === app.package_name &&
        Number(await attr("android:versionCode")) === job.code &&
        (await attr("android:versionName")) === job.version,
    );
    const { stdout } = await run(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "$ErrorActionPreference='Stop'; $x=Get-Content -Raw -LiteralPath $env:DD_PROFILE | ConvertFrom-Json; foreach($p in @($x.store,$x.key)){[Console]::WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Net.NetworkCredential]::new('',($p|ConvertTo-SecureString)).Password)))}",
      ],
      {
        windowsHide: true,
        env: { ...base, DD_PROFILE: cfg.file },
        timeout: 15000,
      },
    );
    const [store, key] = stdout
      .trim()
      .split(/\s+/)
      .map((s) => Buffer.from(s, "base64").toString());
    const output = join(dir, "signed.aab");
    await run(
      "jarsigner",
      [
        "-keystore",
        cfg.keystore,
        "-storepass:env",
        "DD_STORE",
        "-keypass:env",
        "DD_KEY",
        "-signedjar",
        output,
        path,
        cfg.alias,
      ],
      {
        env: { ...base, DD_STORE: store, DD_KEY: key },
        windowsHide: true,
        timeout: 120000,
      },
    );
    const signed = await readFile(output);
    const fields = await verify(signed, app);
    check(
      fields.version_code === job.code && fields.version_name === job.version,
    );
    return { signed, fields };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
