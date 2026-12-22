import { spawn, execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  stat,
  lstat,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { check, env } from "./core.js";
import { parseGradle } from "./github.js";
export const localRoot = resolve(import.meta.dirname, "../../../.deploydesk");
export function trusted(repoId: number, repo: string, branch: string) {
  return (
    Number.isSafeInteger(repoId) &&
    repoId > 0 &&
    /^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/.test(repo) &&
    ![".", ".."].includes(repo.split("/")[1]) &&
    repo.split("/")[0].toLowerCase() ===
      (env.DEPLOYDESK_GITHUB_USER || "surakshawalls-rgb").toLowerCase() &&
    !!branch
  );
}
export function patchVersion(
  text: string,
  pkg: string,
  code: number,
  version: string,
) {
  const src = parseGradle(text);
  check(
    src.pkg === pkg &&
      Number.isSafeInteger(code) &&
      code > src.code &&
      code <= 2100000000 &&
      /^\d+(\.\d+)+$/.test(version),
  );
  const replace = (pattern: RegExp, value: string) => {
    let count = 0;
    text = text.replace(pattern, (_, prefix) => {
      count++;
      return prefix + value;
    });
    check(count === 1, "Expected one Android version field");
  };
  replace(/^(\s*versionCode\s*=?\s*)\d+(?=\s*(?:\/\/.*)?$)/gm, String(code));
  replace(
    /^(\s*versionName\s*=?\s*)["'][\d.]+["'](?=\s*(?:\/\/.*)?$)/gm,
    '"' + version + '"',
  );
  const result = parseGradle(text);
  check(result.code === code && result.version === version);
  return text;
}
export function buildEnv(temp: string): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const name of [
    "PATH",
    "PATHEXT",
    "SystemRoot",
    "ComSpec",
    "WINDIR",
    "USERPROFILE",
    "APPDATA",
    "LOCALAPPDATA",
    "ProgramFiles",
    "ProgramFiles(x86)",
    "JAVA_HOME",
    "ANDROID_HOME",
    "ANDROID_SDK_ROOT",
    "NUMBER_OF_PROCESSORS",
    "USERNAME",
    "HOMEDRIVE",
    "HOMEPATH",
  ])
    if (env[name]) clean[name] = env[name];
  return {
    ...clean,
    ANDROID_HOME:
      env.ANDROID_HOME || join(env.LOCALAPPDATA || "", "Android", "Sdk"),
    TEMP: temp,
    TMP: temp,
    CI: "true",
    GIT_TERMINAL_PROMPT: "0",
    NG_BUILD_MAX_WORKERS: "1",
    GOMAXPROCS: "2",
    npm_config_cache: resolve(localRoot, "../.gradle-local/npm"),
  };
}
export async function localBuild(
  j: any,
  pkg: string,
  progress: (line: string) => void,
  signal: AbortSignal,
) {
  check(trusted(j.repoId, j.repo, j.branch) && /^[a-f0-9]{40}$/.test(j.sha));
  await mkdir(localRoot, { recursive: true });
  const dir = await mkdtemp(join(localRoot, "work-"));
  const temp = join(dir, "tmp"),
    work = join(dir, "src");
  const vars = buildEnv(temp);
  const run = async (
    stage: string,
    exe: string,
    args: string[],
    cwd = work,
  ) => {
    signal.throwIfAborted();
    progress(stage);
    return new Promise<string>((ok, fail) => {
      const child = spawn(exe, args, {
        cwd,
        env: vars,
        windowsVerbatimArguments: exe.toLowerCase().endsWith("cmd.exe"),
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "",
        stopped = false;
      const stop = () => {
        if (!child.pid || stopped) return;
        stopped = true;
        execFile(
          "taskkill.exe",
          ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true },
          () => {},
        );
      };
      const timer = setTimeout(stop, 20 * 60 * 1000);
      signal.addEventListener("abort", stop, { once: true });
      const finish = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
      };
      child.stdout.on("data", (chunk) => {
        stdout = (stdout + chunk).slice(-4096);
        for (const line of String(chunk).split(/\r?\n/)) {
          if (
            /^> Task :[a-zA-Z0-9:_-]{1,110}/.test(line) &&
            line.startsWith("> Task :app:")
          )
            progress(
              line
                .split(" ")[2]
                .replace(/[^\w:-]/g, "")
                .slice(0, 110),
            );
        }
      });
      child.stderr.resume();
      child.on("error", () => {
        finish();
        fail(Error(stage));
      });
      child.on("close", (code) => {
        finish();
        if (stopped || code !== 0) fail(Error(stage));
        else ok(stdout.trim());
      });
    });
  };
  try {
    await mkdir(temp);
    const cache = join(localRoot, "sources", String(j.repoId));
    await mkdir(cache, { recursive: true });
    if (!existsSync(join(cache, "HEAD")))
      await run(
        "Initializing repository cache",
        "git",
        ["init", "--bare", "-q"],
        cache,
      );
    await run(
      "Fetching selected commit",
      "git",
      [
        "-c",
        "credential.helper=",
        "-c",
        "credential.helper=!gh auth git-credential",
        "fetch",
        "--no-tags",
        "--depth=1",
        "https://github.com/" + j.repo + ".git",
        "+" + j.sha + ":refs/heads/selected",
      ],
      cache,
    );
    await run(
      "Creating clean checkout",
      "git",
      [
        "clone",
        "--no-checkout",
        "--no-hardlinks",
        "--branch",
        "selected",
        cache,
        work,
      ],
      dir,
    );
    await run("Checking out source", "git", [
      "checkout",
      "--detach",
      "-q",
      j.sha,
    ]);
    check(
      (await run("Checking commit identity", "git", ["rev-parse", "HEAD"])) ===
        j.sha,
    );
    const cmd = vars.ComSpec || "cmd.exe";
    const capacitor = ["ts", "json", "js"].some((ext) =>
      existsSync(join(work, "capacitor.config." + ext)),
    );
    if (capacitor) {
      await run("Installing locked dependencies", cmd, [
        "/d",
        "/c",
        "npm.cmd ci --prefer-offline --no-audit --no-fund",
      ]);
      await run("Compiling web assets", cmd, ["/d", "/c", "npm.cmd run build"]);
      await run("Synchronizing Capacitor", cmd, [
        "/d",
        "/c",
        "node_modules\\.bin\\cap.cmd sync android",
      ]);
    }
    const android = existsSync(join(work, "android", "gradlew.bat"))
      ? join(work, "android")
      : work;
    const module = join(android, "app");
    const gradle = join(
      module,
      existsSync(join(module, "build.gradle"))
        ? "build.gradle"
        : "build.gradle.kts",
    );
    progress("Setting Android version");
    check((await lstat(gradle)).isFile());
    await writeFile(
      gradle,
      patchVersion(await readFile(gradle, "utf8"), pkg, j.code, j.version),
    );
    const aab = join(module, "build/outputs/bundle/release/app-release.aab");
    check(!existsSync(aab));
    await run(
      "Building Android bundle",
      cmd,
      [
        "/d",
        "/c",
        'gradlew.bat :app:bundleRelease --max-workers=1 --no-daemon -Pkotlin.compiler.execution.strategy=in-process "-Dorg.gradle.jvmargs=-Xmx900m -Xss512k -XX:ActiveProcessorCount=2 -XX:+UseSerialGC"',
      ],
      android,
    );
    signal.throwIfAborted();
    check((await lstat(aab)).isFile() && (await stat(aab)).size <= 209715200);
    return await readFile(aab);
  } finally {
    if (dir.startsWith(join(localRoot, "work-")))
      await rm(dir, {
        recursive: true,
        force: true,
        maxRetries: 4,
        retryDelay: 500,
      });
  }
}
