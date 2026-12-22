// Generated from migrations by npm run types
export interface Rows {
  dd_application_members: {
    application_id: string;
    user_id: string;
    role: string;
  };
  dd_applications: {
    id: string;
    organization_id: string;
    connection_id: string;
    package_name: string;
    name: string;
    icon_path: string | null;
    upload_cert_sha256: string | null;
    active: boolean;
    created_at: string;
    updated_at: string;
  };
  dd_approvals: {
    id: string;
    revision_id: string;
    approver_id: string;
    decision: string;
    manifest_hash: string;
    comment: string | null;
    decided_at: string;
    challenge_time: number | null;
  };
  dd_artifacts: {
    id: string;
    org_id: string;
    app_id: string;
    uploader_id: string;
    private_object_path: string;
    file_name: string;
    byte_size: number;
    sha256: string | null;
    detected_package: string | null;
    version_code: number | null;
    version_name: string | null;
    certificate_sha256: string | null;
    validation_state: string;
    validation_summary: unknown;
    created_at: string;
    retention_expires_at: string | null;
  };
  dd_audit_log: {
    id: string;
    actor: string | null;
    organization_id: string | null;
    app_id: string | null;
    event_type: string;
    request_id: string | null;
    safe_json: unknown;
    created_at: string;
  };
  dd_connections: {
    id: string;
    organization_id: string;
    provider: string;
    display_name: string;
    service_identity_email: string | null;
    secret_reference: string;
    status: string;
    validated_at: string | null;
    created_at: string;
  };
  dd_deployment_jobs: {
    id: string;
    approved_revision_id: string;
    state: string;
    attempt: number;
    lease_until: string | null;
    next_attempt_at: string;
    provider_edit_id: string | null;
    last_error_code: string | null;
    created_at: string;
    updated_at: string;
    package_name: string;
  };
  dd_deployment_requests: {
    id: string;
    org_id: string;
    app_id: string;
    requested_by: string;
    action: string;
    state: string;
    current_revision: number;
    created_at: string;
    updated_at: string;
    build_id: string | null;
  };
  dd_deployment_revisions: {
    id: string;
    request_id: string;
    revision_no: number;
    artifact_id: string | null;
    existing_version_code: number | null;
    source_track: string | null;
    target_track: string;
    release_name: string | null;
    release_notes: unknown;
    rollout_fraction: number | null;
    provider_snapshot: unknown;
    manifest_hash: string;
    created_at: string;
  };
  dd_notifications: {
    id: string;
    recipient_user_id: string;
    event_type: string;
    reference_id: string | null;
    title: string;
    read_at: string | null;
    created_at: string;
  };
  dd_organization_members: {
    organization_id: string;
    user_id: string;
    role: "owner"|"admin"|"viewer"|"developer";
    active: boolean;
    created_at: string;
  };
  dd_organizations: {
    id: string;
    name: string;
    slug: string;
    status: string;
    created_by: string;
    created_at: string;
    updated_at: string;
  };
  dd_platform_admins: {
    user_id: string;
    enabled: boolean;
    created_at: string;
    created_by: string | null;
  };
  dd_profiles: {
    user_id: string;
    display_name: string;
    status: string;
    created_at: string;
  };
  dd_provider_attempts: {
    id: string;
    job_id: string;
    step: string;
    correlation_id: string | null;
    outcome: string;
    sanitized_summary: string | null;
    created_at: string;
  };
  dd_release_history: {
    id: string;
    request_id: string | null;
    revision_id: string | null;
    job_id: string | null;
    organization_id: string;
    app_id: string;
    package: string;
    track: string;
    version_code: number | null;
    provider_state: string;
    submitted_at: string | null;
    availability_at: string | null;
    external_references: unknown;
    created_at: string;
  };
  dd_tracks: {
    app_id: string;
    provider_track_id: string;
    display_name: string;
    enabled: boolean;
    last_synced_at: string | null;
  };
}
