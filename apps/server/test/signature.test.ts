import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
test("JAR verifier rejects unsigned and tampered entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "dd-test-"));
  const run = (exe: string, ...args: string[]) =>
    execFileSync(exe, args, {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    }).toString();
  const verify = () => run("java", resolve("Verify.java"), "test.aab");
  try {
    mkdirSync(join(dir, "base/manifest"), { recursive: true });
    writeFileSync(join(dir, "base/manifest/AndroidManifest.xml"), "test");
    writeFileSync(join(dir, "BundleConfig.pb"), "test");
    run("jar", "cf", "test.aab", "base", "BundleConfig.pb");
    assert.throws(verify);
    const pw = crypto.randomUUID();
    run(
      "keytool",
      "-genkeypair",
      "-keystore",
      "temp.p12",
      "-storepass",
      pw,
      "-alias",
      "fixture",
      "-dname",
      "CN=Fixture",
      "-keyalg",
      "RSA",
      "-validity",
      "1",
    );
    run(
      "jarsigner",
      "-keystore",
      "temp.p12",
      "-storepass",
      pw,
      "test.aab",
      "fixture",
    );
    assert.match(verify(), /^[0-9a-f]{64}$/);
    writeFileSync(join(dir, "BundleConfig.pb"), "changed");
    run("jar", "uf", "test.aab", "BundleConfig.pb");
    assert.throws(verify);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
