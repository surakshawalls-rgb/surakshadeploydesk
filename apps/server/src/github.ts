import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fromBuffer } from "yauzl";
import { check, env, hash } from "./core.js";
const limit = 209715200;
export async function github() {
  const login = env.DEPLOYDESK_GITHUB_USER || "surakshawalls-rgb";
  check(/^[a-zA-Z0-9-]+$/.test(login));
  const token =
    env.DEPLOYDESK_GITHUB_TOKEN ||
    (
      await promisify(execFile)(
        "gh",
        [
          "auth",
          "token",
          "--hostname",
          "github.com",
          ...(login ? ["--user", login] : []),
        ],
        {
          windowsHide: true,
          timeout: 15000,
          env: {
            PATH: env.PATH,
            HOME: env.HOME,
            USERPROFILE: env.USERPROFILE,
            APPDATA: env.APPDATA,
            LOCALAPPDATA: env.LOCALAPPDATA,
            SystemRoot: env.SystemRoot,
          },
        },
      ).catch(() => {
        return { stdout: "" };
      })
    ).stdout.trim();
  async function api(path: string, method = "GET", body?: any) {
    const res = await fetch("https://api.github.com/" + path, {
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      method,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30000),
      redirect: "error",
    });
    check(res.ok, "GitHub request failed (" + res.status + ")");
    return res.status === 204 ? null : res.json();
  }
  async function list() {
    const repos = [];
    for (let page = 1; ; page++) {
      const data = await api(
        (token ? "user/repos" : "users/" + login + "/repos") +
          "?sort=updated&per_page=100&page=" +
          page,
      );
      for (const r of data)
        if (
          r.owner.login.toLowerCase() === login.toLowerCase() &&
          !r.archived &&
          !r.disabled
        )
          repos.push({
            id: r.id,
            repo: r.full_name,
            branch: r.default_branch,
            private: r.private,
            write: r.permissions?.push === true,
          });
      if (data.length < 100) return repos;
    }
  }
  async function contents(repo: string, file: string, ref: string) {
    const r = await api(
      "repos/" + repo + "/contents/" + file + "?ref=" + encodeURIComponent(ref),
    );
    return Buffer.from(r.content, "base64").toString().replaceAll("\r\n", "\n");
  }
  async function source(repo: string, branch: string) {
    const commit = await api(
      "repos/" + repo + "/commits/" + encodeURIComponent(branch),
    );
    const sha = commit.sha;
    let gradle = "";
    for (const file of [
      "android/app/build.gradle",
      "android/app/build.gradle.kts",
      "app/build.gradle",
      "app/build.gradle.kts",
    ]) {
      try {
        gradle = await contents(repo, file, sha);
        break;
      } catch (e: any) {
        if (!e.message.includes("404")) throw e;
      }
    }
    return {
      sha,
      summary: commit.commit.message.split("\n")[0].slice(0, 300),
      ...parseGradle(gradle),
    };
  }
  async function scan(item: { repo: string; branch: string }) {
    try {
      const base = "repos/" + item.repo;
      const head = await api(
        base + "/commits/" + encodeURIComponent(item.branch),
      );
      const sha = head.sha;
      const tree = await api(base + "/git/trees/" + sha + "?recursive=1");
      const paths = new Set<string>(tree.tree.map((f: any) => f.path));
      const prefix = paths.has("android/gradlew.bat") ? "android/" : "";
      const file = ["app/build.gradle", "app/build.gradle.kts"].find((f) =>
        paths.has(prefix + f),
      );
      if (!file || !paths.has(prefix + "gradlew.bat"))
        return { status: "No Android target", sha };
      const cap = ["ts", "json", "js"].some((ext) =>
        paths.has("capacitor.config." + ext),
      );
      const framework = cap ? "Capacitor" : "Android";
      if (cap && !paths.has("package-lock.json"))
        return { status: "Missing npm lockfile", sha };
      if (
        paths.has("pubspec.yaml") ||
        (!cap && paths.has("package.json") && prefix)
      )
        return { status: "Custom build required", sha };
      const gradle = await contents(item.repo, prefix + file, sha);
      return {
        status: framework,
        sha,
        title: head.commit.message.split("\n")[0].slice(0, 160),
        ...parseGradle(gradle),
      };
    } catch (e: any) {
      return {
        status: e.message?.includes("literal")
          ? "Custom Gradle configuration"
          : "Scan unavailable",
      };
    }
  }
  return { scan, login, connected: !!token, list, api, source };
}
export function parseGradle(text: string) {
  const field = (name: string) =>
    text.match(
      new RegExp(
        "^\\s*" + name + "\\s*=?\\s*[\"']?([A-Za-z0-9_.]+)[\"']?\\s*(?://.*)?$",
        "m",
      ),
    )?.[1];
  const pkg = field("applicationId"),
    code = Number(field("versionCode")),
    version = field("versionName");
  check(
    pkg &&
      Number.isSafeInteger(code) &&
      code > 0 &&
      version &&
      /^\d+(\.\d+)+$/.test(version),
    "GitHub project requires literal Android package and versions",
  );
  return { pkg, code, version };
}
export function unpack(zip: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    fromBuffer(zip, { lazyEntries: true }, (error, z) => {
      if (error || !z || z.entryCount !== 1)
        return reject(Error("Invalid build archive"));
      z.on("error", reject);
      z.on("entry", (e) => {
        if (e.fileName !== "unsigned.aab" || e.uncompressedSize > limit)
          return reject(Error("Unexpected artifact"));
        z.openReadStream(e, (error, stream) => {
          if (error || !stream) return reject(Error("Unreadable artifact"));
          const chunks: Buffer[] = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => resolve(Buffer.concat(chunks)));
        });
      });
      z.readEntry();
    }),
  );
}
