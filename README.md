# Suraksha DeployDesk V1

Angular 21 and Capacitor client, Node API and background worker, Supabase Auth, PostgreSQL and private Storage. Only mock publishing is enabled by default. See [verification status](docs/setup-status.md) and [operations](docs/operational-runbook.md).

## Local verification

Use Node 24 and JDK 21 on PATH. From the repository root run npm ci, npm test, npm run types and npm run build. PowerShell installations that block npm.ps1 can use npm.cmd. Tests run against disposable PGlite with simulated auth claims and storage tables. They never use Google, hosted Supabase or a customer signing key. The generated row interfaces are in packages/database.ts.

## Database and identity

The existing project reference is ukbljqzjocentkjbjhdf. Do not reset it. With a working Docker daemon run supabase start and supabase test db locally. To use the local stack replace the public URL and key in apps/web/src/environments/environment.ts and match both server URL variables to the local API. Use the local server secret only in the server environment.

Before remote changes verify project membership and migration history with supabase migration list --remote. Review supabase db push --remote --dry-run and get explicit owner authorization for the migration. Both V1 migrations are recorded remotely. Apply only pending migrations after approval. Verify TOTP enrollment and verification are enabled, disable public signup, set the invite redirect URL and configure SMTP. Set the project file limit to accommodate the desired bucket limit (200 MiB maximum here).

Invite the initial administrator via trusted Supabase administration. Confirm the actual user UUID with the owner, then run this once in the protected SQL editor using the confirmed UUID.

```sql
insert into public.dd_platform_admins(user_id) values ('<confirmed UUID>'::uuid);
```

Sign in, set a password if necessary, and enroll an authenticator in Settings. Create the organization and select its owner UUID. Grant existing accounts access by UUID or invite new email addresses. Assign developers and viewers to an application. For the initial registration use Swarn Suraksha, in.surakshasoftware.swarnasuraksha and the upload certificate SHA-256 from the owner guide. No default administrator or production records are seeded.

## API and worker

On the configured Windows workstation, retain the existing ignored .env. DEPLOYDESK_WINDOWS_KEY=true loads the project key via Windows DPAPI under the provisioning user. For a new installation copy .env.example to the ignored root .env. Configure SUPABASE_SECRET_KEY through a server-only secret store. Set BUNDLETOOL_PATH to the absolute path of a verified bundletool-all JAR. On this workstation a verified copy is in .gradle-local/bundletool.jar. Keep mock mode and real publishing disabled. Start npm run dev:api, npm run dev:worker and npm run dev:web in separate terminals. Open http://localhost:4200. A valid backend is required even in mock mode.

Select Deploy, upload a signed AAB, check its metadata, add localized release notes and request internal testing. In Approvals review the destination, release, digest and rollout. Enter a new TOTP code for each decision. Follow the job in History. A successful simulation says MOCK_SUBMITTED. Select a completed mock version for promotion and repeat review.

For hosting, serve apps/web/dist/web/browser over HTTPS with SPA fallback. Set apiBaseUrl to the public HTTPS API before building. Run node apps/server/dist/index.js behind a TLS proxy with WEB_ORIGIN set to the web origin. Run node apps/server/dist/worker.js as a separate supervised process. Include apps/server/Verify.java and JDK 21 in the API image. Isolate validation with CPU, memory, temporary disk and request limits. Configure proxy timeouts for validation. Keep all secrets outside web artifacts. Stop and restart processes when changing runtime flags.

## Android and iOS

The Android project already exists. Set a reachable HTTPS API URL before device use. Run npm run build and npx cap sync android, then open android in Android Studio with SDK 37. Set GRADLE_USER_HOME to the absolute .gradle-local directory on D: on this machine. The development localhost API points to the device itself on mobile. On macOS install the matching @capacitor/ios version, add ios, sync, configure signing and test in Xcode. Test Safari and WebView session refresh, file picking and foreground recovery before distribution.

## Real provider safeguards

Reuse the existing Google application default credentials through the server environment or a secure mount. Never copy JSON into this repository. The adapter uses one server identity. Authorize each exact organization UUID/package pair in PLAY_PACKAGES (comma separated, slash between UUID and package). Restrict the identity in Play Console. Real inspection creates a temporary edit. Avoid concurrent Console edits. Real mode requires owner authorization, PLAY_PUBLISHING_MODE=real and REAL_PUBLISHING_ENABLED=true on both processes. Production additionally requires the exact reviewed manifest digest in PRODUCTION_MANIFEST on the worker before claiming the job. Keep the worker paused until reviewed. Clear the digest afterwards. Never use an existing mock approval for real execution. A submitted edit is not evidence of store availability.


## Local agent and GitHub repositories

No startup task is installed. Run npm run build, then start npm start, npm run dev:api, npm run dev:agent and npm run dev:worker in separate terminals. Use the same Windows account for GitHub CLI, signing and the server. The local agent accepts mock builds only. The repository owner is set by DEPLOYDESK_GITHUB_USER. GitHub Actions, a billing subscription and a workflow file are not required.

In Deploy, a Super Admin can scan the owner's accessible repositories. The scanner reads each default branch, detects standard Android modules and npm-based Capacitor projects, and matches the Android application ID. Select the correct organization. Other users retain their existing manual upload and promotion permissions. Repositories with no Android target, dynamic Gradle configuration or missing lockfiles need project setup first.

For the first build of each Android package, register the name and upload certificate SHA-256 in Deploy. Run the displayed configure-signing.ps1 command on the agent computer. Supply the keystore file path and key alias and enter passwords in the secure prompts. One signing profile pairs an application UUID with one numeric repository ID. Never reuse a package ID for unrelated applications. A signed bundle must match the registered certificate. Rescan after setup.

Select the repository. The latest scanned commit is preselected and the last 30 commits are available. Review and confirm the exact SHA. Only run reviewed code from trusted repositories. Local npm and Gradle tasks run with your Windows permissions. A clean checkout and filtered child environment do not provide a security sandbox. Choose a separate dedicated Windows account or machine when appropriate.

The agent reuses .deploydesk/sources by numeric repository ID, builds in temporary checkouts, updates the version there, runs npm ci, Angular build and Capacitor sync when applicable, then runs Gradle bundleRelease. It verifies the package and version before signing, checks the signed bundle, verifies the private upload hash, and submits a new internal request. Commit subject supplies the release note. Deployment requires separate MFA approval. Existing working copies are never updated.

Builds shows status and sanitized stage events. Cancel stops a queued or running build before signing. Retry reserves another version and requires confirmation. Check History after interruption during upload or submission. Keep .deploydesk/builds.sqlite private. Stop the agent with Ctrl+C before replacing its binary. No future commits are executed automatically.
