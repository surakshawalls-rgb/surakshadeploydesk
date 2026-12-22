# DeployDesk operational runbook

## Approval gate

Every upload and promotion requires a fresh Super Admin approval using AAL2 MFA. Approval is revision- and manifest-hash-bound. Any changed track, package, artifact, rollout, or payload requires a new revision.

## Mock testing

Keep `PLAY_PUBLISHING_MODE=mock` and `REAL_PUBLISHING_ENABLED=false` until the mock suite passes. Mock submissions and promotions must never call Google Play.

## Failed or unknown jobs

1. Reconcile provider state through read-only checks.
2. Do not blindly upload or commit again.
3. Mark `ACTION_REQUIRED` or `UNKNOWN_STATUS` when the outcome cannot be established.
4. Inspect sanitized provider attempts and audit timeline.
5. Require a fresh approval if plan data or provider snapshot changed.

## Credential rotation

Revoke or rotate the Google service account key in the approved secret manager or Google Cloud workload identity configuration. Never copy it into the repository or Angular environment.

## Emergency stop

Set server stop control or `REAL_PUBLISHING_ENABLED=false`. Existing committed releases cannot be undone through DeployDesk; reconcile and document external review state.

## Artifact retention

Unused artifacts expire after 30 days. Successful release artifacts use a 90-day proposal, subject to owner confirmation. Audit and hash metadata are retained independently.
