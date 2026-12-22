# Verification report · 23 December 2026

## Passed locally

- npm run build compiled the Node API, worker and Angular production assets. Initial client size 527 kB versus the 500 kB warning threshold. The TUS client uses a CommonJS dependency.
- npm test passed three suites. An isolated JDK test signs a temporary archive and checks unsigned and tampered inputs. The mock adapter checks ordered steps, promotion without upload, snapshot changes and ambiguous commits. PGlite executes both migrations with synthetic auth and storage schemas, tests tenant denial, AAL1 rejection, changed hashes, duplicate decisions, exclusive claim and final mock history.
- npm run types regenerates packages/database.ts using the migrated embedded schema. It contains table row types, not the full hosted Supabase API schema.
- npm run test:web uses installed Chrome and intercepts all traffic. Mock login, six screens, document width and approval passed at 360, 768 and 1440 pixels. See [phone](mock-360.png), [tablet](mock-768.png) and [desktop](mock-1440.png).
- Capacitor sync, Android debug Java compilation and :app:bundleDebug succeeded using D: for Gradle cache. npm run test:bundle with BUNDLETOOL_PATH set validated the debug bundle using bundletool 1.18.3, package in.surakshasoftware.deploydesk and version 1.0 (1). The test derives its pin from the fixture. Actual uploads require the registered certificate.
- Built browser JavaScript scan found no populated Supabase secret keys, server secret variable or private key headers.

## Required before service use

Supabase CLI 3.7.0 recognized the existing linked target ukbljqzjocentkjbjhdf. After signing in with the correct account, migration history and the remote dry run succeeded. The approved 20261223000000_workflow.sql migration was applied. Remote history matches both local migrations. Docker engine was unavailable. The owner was invited and the Super Admin role granted. Invitation acceptance and personal MFA enrollment remain pending. The local server loads a Windows user-encrypted credential. Hosted password login, API access, TOTP AAL2, private TUS upload, validation and public download denial passed with an isolated test account and Android debug bundle. Test records, object and account were removed. Public signup is currently enabled in hosted Auth. Disable it for invite-only operation.

The integration tests exercise components with mocks. Full hosted publication workflow testing remains pending. No customer AAB, physical Android device or iOS test was run. The Android bundle uses the development API URL. This workstation has limited free space on C:. A partial Gradle extraction remains in the user cache and the ignored D: cache after relocation.

No live Google mutation was attempted. The existing Google configuration has not been reverified. The adapter uses one ADC identity scoped to allowed organization/package pairs. Ambiguous commits block subsequent work for that package and require operator reconciliation. Automatic retries, automatic provider reconciliation, revision editing and cross-restart upload recovery are not implemented. Cancel and resubmit for changes. Validate the production emergency gate and provider behavior in a separately authorized test before any production use.

