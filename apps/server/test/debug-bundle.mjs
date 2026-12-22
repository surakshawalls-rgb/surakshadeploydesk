import { verify } from "../dist/bundle.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const file = "android/app/build/outputs/bundle/debug/app-debug.aab";
const cert = execFileSync("java", ["apps/server/Verify.java", file])
  .toString()
  .trim();
const result = await verify(readFileSync(file), {
  package_name: "in.surakshasoftware.deploydesk",
  upload_cert_sha256: cert,
});
assert.equal(result.version_code, 1);
assert.equal(result.version_name, "1.0");
console.log(
  "Debug AAB verified",
  result.detected_package,
  result.version_name,
  result.version_code,
);
