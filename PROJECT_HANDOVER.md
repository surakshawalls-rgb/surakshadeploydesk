# Suraksha DeployDesk — project handover

**Checkpoint · 23 December 2026**  
Workspace: `D:\All Projects\SurakshaDeployDesk`

**Resume here.** The last approved mock release was Swarn Suraksha **1.8 (9)**. The multi-repository agent and Setup Guide were added afterwards. No 1.9 request was created. The next step is to select a trusted commit in Deploy and test the new agent through approval in mock mode.

**Real Google Play publishing is disabled.** No release was published to Google Play by DeployDesk. Keep manual startup, explicit commit selection, and a separate Super Admin MFA decision for every deployment or promotion. No scheduled or push-triggered builds were enabled.

## Completed

| Area | Current state |
| --- | --- |
| Application | Angular 21, Node.js API, publishing worker, Windows build agent, Supabase and Capacitor Android project. |
| Supabase | Existing project `ukbljqzjocentkjbjhdf` reused. Both [initial](supabase/migrations/20261222000000_initial_deploydesk.sql) and [workflow](supabase/migrations/20261223000000_workflow.sql) migrations applied and verified remotely. |
| Account | Owner email confirmed, password set, Super Admin enabled, TOTP verified. Suraksha Group is active and the admin is its owner. This supersedes the pending activation note in the earlier setup report. |
| Organizations | Membership roles, app assignments, application registration, RLS and private artifact storage implemented. |
| Releases | Manual AAB upload, signature and certificate checks, package and version validation, SHA-256, localized notes, tracks, promotion, approval, rejection, cancellation and history. |
| GitHub | Connected to `surakshawalls-rgb`. Deploy discovers repositories and reads their default branches. No clone URL is needed. |
| Local agent | Manual queue, heartbeat, memory and disk status, commit verification, repository cache, clean build folders, version increment, signing, upload, progress, cancellation and retry controls. Local execution is restricted to mock mode. |
| Setup Guide | Dedicated page linked from the sidebar, Applications and Deploy. Checks registration and signing profile pairing without creating a build. |

## Repository inventory

The last scan found **15 repositories and 10 Android targets**. This is a snapshot. Rescan in Deploy for current results.

- **Configured:** `swarn_suraksha` → `in.surakshasoftware.swarnasuraksha`. The signing profile was confirmed again after the Setup Guide was added.
- **Android targets without a confirmed signing pairing:** `FARF`, `hub`, `library`, `MadadQR`, `newsgpt`, `softsteps`, `surakshawall`, `surakshawalls`, `worklog`.
- **No supported Android target detected:** `aifsolutions`, `dandata`, `Shrinathji-Developers`, `suraksha_software`, `tools`.

**Resolve before pairing:** `library` and `surakshawalls` both declare `io.suraksha.report`. Confirm which repository owns that package. Do not overwrite an existing signing pairing without reviewing it.

## Verification record

| Test | Outcome |
| --- | --- |
| Hosted Supabase | Temporary account passed password login, TOTP AAL2, private resumable AAB upload and validation. Public download was denied. Temporary data was removed. |
| DeployDesk Android | Capacitor sync, Java compilation and debug AAB build passed. Bundletool verified the debug package and version. |
| Swarn Suraksha 1.7 (8) | Signed locally, uploaded privately, approved by Super Admin. Internal mock worker completed in one attempt with `MOCK_SUBMITTED`. |
| Swarn Suraksha 1.8 (9) | GitHub Actions was blocked by billing. Built locally from [commit 08ce418](https://github.com/surakshawalls-rgb/swarn_suraksha/commit/08ce418f08f1a80d2ee4118fb17e59065a304c15), signed and validated, uploaded privately, approved and recorded as `MOCK_SUBMITTED` in one attempt. |
| Multi-repository agent | Seven tests passed, including two fixture commits through the same cache, version changes, signing checks, approval and mock publishing. The complete new agent path has not yet run against a customer app. |
| Web UI | Angular production build passed. Mocked Chrome tests passed at 360, 768 and 1440 px, including commit selection, approval and the Setup Guide. Bundle-size and CommonJS warnings remain. |

The GitHub Actions workflow was committed only to Swarn Suraksha. Its [initial run](https://github.com/surakshawalls-rgb/swarn_suraksha/actions/runs/51165570231) was blocked before execution. The local agent does not depend on GitHub Actions or its billing status.

## Start again on this Windows PC

Use the same Windows account that configured GitHub CLI, the encrypted server key and signing profile. Node 24, JDK 21, Android SDK, Gradle and bundletool were used on this PC. Do not replace the existing ignored `.env` with the example.

From the project root, rebuild after code changes. Use `npm.cmd ci` first only if dependencies need restoring.

```powershell
Set-Location 'D:\All Projects\SurakshaDeployDesk'
npm.cmd run build
```

Run each command in its own terminal from that folder. Skip processes already running. The agent uses compiled server code, so rebuild and restart it after changes.

| Process | Command |
| --- | --- |
| Web | `npm.cmd start` |
| API | `npm.cmd run dev:api` |
| Local build agent | `npm.cmd run dev:agent` |
| Mock publishing worker | `npm.cmd run dev:worker` |

Check [API health](http://localhost:3000/healthz) for mock mode and [Builds](http://localhost:4200/builds) for the agent heartbeat. No Windows startup task was installed.

## Next session checklist

1. Open [Setup Guide](http://localhost:4200/setup-guide) and select Suraksha Group. Confirm the expected signing profile. Each additional app requires one-time registration, its upload certificate SHA-256 and a local keystore pairing.
2. In [Deploy](http://localhost:4200/deploy), choose a repository and review the selected SHA. The latest scanned commit is preselected. Only run trusted code. A temporary checkout is not a security sandbox.
3. When ready, click **Build & request approval**. Follow the stages in [Builds](http://localhost:4200/builds). Check the proposed version rather than assuming the next number is available.
4. In [Approvals](http://localhost:4200/approvals), verify the commit, application, version, release notes, digest, internal track and mock mode. The Super Admin must personally approve with MFA.
5. Confirm `MOCK_SUBMITTED` in [History](http://localhost:4200/history). Verify the new agent path before considering live publishing.
6. Before production use, verify invite-only Auth settings. Public signup was enabled at the last check. Test physical Android and iOS devices, review failure recovery and confirm available disk space. The earlier Windows build needed low-memory Gradle settings.
7. Only with separate owner authorization, plan a controlled real **internal** test. Recheck Google Play access, current track versions and package allowlist. Real Play mutations, production distribution and automatic provider reconciliation remain unverified or unfinished.

## Files and safeguards

- [README](README.md) · [Operational runbook](docs/operational-runbook.md) · [Earlier verification report](docs/setup-status.md)
- [Local build logic](apps/server/src/local-build.ts) · [Queue and submission](apps/server/src/automation.ts) · [Signing setup](apps/server/configure-signing.ps1) · [Publishing worker](apps/server/src/worker.ts)
- [Deploy page](apps/web/src/app/pages/deploy.ts) · [Repository picker](apps/web/src/app/pages/builds.ts) · [Setup Guide](apps/web/src/app/pages/setup-guide.ts)
- Preserve the local `.deploydesk/builds.sqlite` queue and mappings. Repository caches are in `.deploydesk/sources`. Supabase stores release requests, approvals, history and private bundles.
- Keep passwords, OTPs, authenticator secrets, API tokens, keystores and Google credential files out of Git and chat. Windows-encrypted credentials are tied to the provisioning account.
- Repeat checks with `npm.cmd test`, `npm.cmd run test:web` after building, and `npm.cmd run test:bundle` when the debug AAB and bundletool are available.
