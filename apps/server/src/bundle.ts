import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { bucket, read, env, hash, check } from "./core.js";
export async function download(db: any, f: any) {
  const blob = await read(
    db.storage.from(bucket).download(f.private_object_path),
  );
  check(blob.size === f.byte_size);
  const data = Buffer.from(await blob.arrayBuffer());
  if (f.sha256) check(hash(data) === f.sha256);
  return data;
}
export async function verify(data: Buffer, app: any) {
  check(env.BUNDLETOOL_PATH, "Bundletool missing");
  const dir = await mkdtemp(join(tmpdir(), "dd-"));
  const path = join(dir, "build.aab");
  const java = async (...args: string[]) =>
    (
      await promisify(execFile)("java", ["-Xmx512m", ...args], {
        timeout: 90000,
        windowsHide: true,
        env: {
          PATH: env.PATH,
          SystemRoot: env.SystemRoot,
          TEMP: dir,
          TMP: dir,
        },
      })
    ).stdout.trim();
  try {
    await writeFile(path, data, { mode: 0o600 });
    const cert = await java(
      resolve(import.meta.dirname, "../Verify.java"),
      path,
    );
    check(cert === app.upload_cert_sha256, "Wrong upload certificate");
    const tool = ["-jar", env.BUNDLETOOL_PATH];
    await java(...tool, "validate", "--bundle=" + path);
    const attr = (key: string) =>
      java(
        ...tool,
        "dump",
        "manifest",
        "--bundle=" + path,
        "--xpath=/manifest/@" + key,
      );
    const pkg = await attr("package"),
      version = Number(await attr("android:versionCode")),
      name = await attr("android:versionName");
    check(
      pkg === app.package_name &&
        Number.isInteger(version) &&
        version > 0 &&
        version <= 2100000000 &&
        name,
      "Package or version invalid",
    );
    return {
      sha256: hash(data),
      certificate_sha256: cert,
      detected_package: pkg,
      version_code: version,
      version_name: name,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
