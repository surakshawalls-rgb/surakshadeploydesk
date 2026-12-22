import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  localRoot,
  localBuild,
  patchVersion,
  buildEnv,
  trusted,
} from "../src/local-build.js";
import { pathToFileURL } from "node:url";
const source =
  'applicationId "in.fixture.demo"\r\n versionCode 8\r\n versionName "1.7"\r\n';
test("isolates environment and limits version changes to expected package", () => {
  assert.match(
    patchVersion(source, "in.fixture.demo", 9, "1.8"),
    /versionCode 9/,
  );
  assert.throws(() => patchVersion(source, "other.app", 9, "1.8"));
  assert.throws(() =>
    patchVersion(source + source, "in.fixture.demo", 9, "1.8"),
  );
  assert.equal(buildEnv("tmp").SUPABASE_SECRET_KEY, undefined);
  assert.equal(buildEnv("tmp").DEPLOYDESK_GITHUB_TOKEN, undefined);
  assert.equal(trusted(1, "unknown/repo", "main"), false);
});
test(
  "clean checkout fetches two selected fixture commits through the same repository cache",
  { skip: process.platform !== "win32" },
  async () => {
    mkdirSync(join(localRoot, "sources"), { recursive: true });
    const dir = mkdtempSync(join(localRoot, "fixture-"));
    const id = Date.now();
    const cache = join(localRoot, "sources", String(id));
    mkdirSync(cache);
    const git = (cwd: string, ...args: string[]) =>
      execFileSync("git", args, { cwd, windowsHide: true }).toString().trim();
    try {
      git(dir, "init", "-q");
      git(cache, "init", "--bare", "-q");
      git(
        cache,
        "config",
        "url." + pathToFileURL(dir).href + ".insteadOf",
        "https://github.com/surakshawalls-rgb/demo-fixture.git",
      );
      mkdirSync(join(dir, "app"));
      writeFileSync(join(dir, "app", "build.gradle"), source);
      writeFileSync(
        join(dir, "gradlew.bat"),
        "@echo off\r\nmkdir app\\build\\outputs\\bundle\\release\r\ntype app\\build.gradle > app\\build\\outputs\\bundle\\release\\app-release.aab\r\ntype revision >> app\\build\\outputs\\bundle\\release\\app-release.aab\r\n",
      );
      for (const revision of ["first", "second"]) {
        writeFileSync(join(dir, "revision"), revision);
        git(dir, "add", ".");
        git(
          dir,
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.invalid",
          "commit",
          "-qm",
          revision,
        );
        const job = {
          repoId: id,
          repo: "surakshawalls-rgb/demo-fixture",
          branch: "main",
          sha: git(dir, "rev-parse", "HEAD"),
          code: 9,
          version: "1.8",
        };
        const result = await localBuild(
          job,
          "in.fixture.demo",
          () => {},
          new AbortController().signal,
        );
        assert.ok(
          result.toString().includes("versionCode 9") &&
            result.toString().includes(revision),
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(cache, { recursive: true, force: true });
    }
  },
);
