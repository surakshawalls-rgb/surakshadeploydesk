import test from "node:test";
import assert from "node:assert/strict";
import { parseGradle, unpack } from "../src/github.js";
import { nextVersion } from "../src/automation.js";
test("resolve Android applications and reserve successive versions", () => {
  const groovy =
    'applicationId "in.example.test"\n versionCode 8\n versionName "1.7"';
  const kotlin =
    'applicationId = "in.example.test"\nversionCode = 8\nversionName = "1.7"';
  for (const src of [groovy, kotlin])
    assert.deepEqual(parseGradle(src), {
      pkg: "in.example.test",
      code: 8,
      version: "1.7",
    });
  assert.throws(() => parseGradle("versionCode project.code"));
  assert.equal(nextVersion("1.9", 1), "1.10");
  assert.equal(nextVersion("2.0.1", 2), "2.0.3");
});
test("invalid GitHub artifact is rejected", async () => {
  await assert.rejects(unpack(Buffer.from("corrupt")));
});
