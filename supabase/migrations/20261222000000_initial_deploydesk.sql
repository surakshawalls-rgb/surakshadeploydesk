create extension if not exists pgcrypto;

create table if not exists public.dd_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null,
  status text not null default 'active' check (status in ('active','suspended')),
  created_at timestamptz not null default now()
);

create table if not exists public.dd_platform_admins (
  user_id uuid primary key references auth.users(id) on delete restrict,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create table if not exists public.dd_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  status text not null default 'active' check (status in ('active','suspended','archived')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ begin
  create type dd_org_role as enum ('owner','admin','developer','viewer');
exception
  when duplicate_object then null;
end $$;
create table if not exists public.dd_organization_members (
  organization_id uuid not null references public.dd_organizations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role dd_org_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (organization_id,user_id)
);

create table if not exists public.dd_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.dd_organizations(id) on delete restrict,
  provider text not null default 'google_play' check (provider='google_play'),
  display_name text not null,
  service_identity_email text,
  secret_reference text not null,
  status text not null default 'active' check (status in ('active','disabled','invalid')),
  validated_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.dd_applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.dd_organizations(id) on delete restrict,
  connection_id uuid not null references public.dd_connections(id) on delete restrict,
  package_name text not null,
  name text not null,
  icon_path text,
  upload_cert_sha256 text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(package_name, connection_id)
);

create table if not exists public.dd_application_members (
  application_id uuid not null references public.dd_applications(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('developer','viewer')),
  primary key(application_id,user_id)
);

create table if not exists public.dd_tracks (
  app_id uuid not null references public.dd_applications(id) on delete restrict,
  provider_track_id text not null,
  display_name text not null,
  enabled boolean not null default true,
  last_synced_at timestamptz,
  primary key(app_id,provider_track_id)
);

create table if not exists public.dd_artifacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.dd_organizations(id),
  app_id uuid not null references public.dd_applications(id),
  uploader_id uuid not null references auth.users(id),
  private_object_path text not null unique,
  file_name text not null,
  byte_size bigint not null check (byte_size>=0),
  sha256 text,
  detected_package text,
  version_code bigint,
  version_name text,
  certificate_sha256 text,
  validation_state text not null default 'reserved' check (validation_state in ('reserved','validating','validated','failed','discarded')),
  validation_summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  retention_expires_at timestamptz
);

create table if not exists public.dd_deployment_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.dd_organizations(id),
  app_id uuid not null references public.dd_applications(id),
  requested_by uuid not null references auth.users(id),
  action text not null check (action in ('upload_release','promote')),
  state text not null default 'DRAFT',
  current_revision integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dd_deployment_revisions (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.dd_deployment_requests(id) on delete restrict,
  revision_no integer not null check (revision_no>0),
  artifact_id uuid references public.dd_artifacts(id) on delete restrict,
  existing_version_code bigint,
  source_track text,
  target_track text not null,
  release_name text,
  release_notes jsonb not null default '[]'::jsonb,
  rollout_fraction numeric(5,4),
  provider_snapshot jsonb not null default '{}'::jsonb,
  manifest_hash text not null,
  created_at timestamptz not null default now(),
  unique(request_id,revision_no),
  check ((artifact_id is not null and existing_version_code is null) or (artifact_id is null and existing_version_code is not null))
);

create table if not exists public.dd_approvals (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references public.dd_deployment_revisions(id) on delete restrict,
  approver_id uuid not null references auth.users(id),
  decision text not null check (decision in ('approved','rejected')),
  manifest_hash text not null,
  comment text,
  decided_at timestamptz not null default now(),
  unique(revision_id)
);

create table if not exists public.dd_deployment_jobs (
  id uuid primary key default gen_random_uuid(),
  approved_revision_id uuid not null unique references public.dd_deployment_revisions(id),
  state text not null default 'QUEUED',
  attempt integer not null default 0,
  lease_until timestamptz,
  next_attempt_at timestamptz not null default now(),
  provider_edit_id text,
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dd_provider_attempts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.dd_deployment_jobs(id) on delete restrict,
  step text not null,
  correlation_id text,
  outcome text not null,
  sanitized_summary text,
  created_at timestamptz not null default now()
);

create table if not exists public.dd_release_history (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.dd_deployment_requests(id),
  revision_id uuid references public.dd_deployment_revisions(id),
  job_id uuid references public.dd_deployment_jobs(id),
  organization_id uuid not null references public.dd_organizations(id),
  app_id uuid not null references public.dd_applications(id),
  package text not null,
  track text not null,
  version_code bigint,
  provider_state text not null,
  submitted_at timestamptz,
  availability_at timestamptz,
  external_references jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.dd_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor uuid references auth.users(id),
  organization_id uuid,
  app_id uuid,
  event_type text not null,
  request_id uuid,
  safe_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.dd_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references auth.users(id),
  event_type text not null,
  reference_id uuid,
  title text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index dd_requests_state_idx on public.dd_deployment_requests(state,org_id,app_id);
create index dd_jobs_queue_idx on public.dd_deployment_jobs(state,next_attempt_at,lease_until);
create index dd_audit_date_idx on public.dd_audit_log(created_at desc);
create index dd_artifacts_retention_idx on public.dd_artifacts(retention_expires_at);

create or replace function public.dd_is_platform_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.dd_platform_admins where user_id=auth.uid() and enabled); $$;

create or replace function public.dd_is_org_member(org uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.dd_organization_members m join public.dd_organizations o on o.id=m.organization_id where m.organization_id=org and m.user_id=auth.uid() and m.active and o.status='active'); $$;

create or replace function public.dd_can_read_app(app uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(
  select 1 from public.dd_applications a
  join public.dd_organization_members m on m.organization_id=a.organization_id
  left join public.dd_application_members am on am.application_id=a.id and am.user_id=auth.uid()
  where a.id=app and m.user_id=auth.uid() and m.active
  and (am.application_id=a.id or m.role in ('owner','admin'))
) $$;

create or replace function public.dd_approve_request(p_request uuid,p_revision uuid,p_manifest text,p_decision text,p_comment text)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_rev record; v_approval uuid;
begin
  if not public.dd_is_platform_admin() then raise exception 'FORBIDDEN'; end if;
  if coalesce(auth.jwt()->>'aal','') <> 'aal2' then raise exception 'MFA_REQUIRED'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'INVALID_DECISION'; end if;
  if p_decision='rejected' and nullif(btrim(p_comment),'') is null then raise exception 'REJECTION_REASON_REQUIRED'; end if;
  select r.*,q.org_id,q.app_id,q.state into v_rev
  from public.dd_deployment_revisions r join public.dd_deployment_requests q on q.id=r.request_id
  where r.id=p_revision and q.id=p_request for update;
  if not found or v_rev.state <> 'PENDING_APPROVAL' then raise exception 'INVALID_STATE'; end if;
  if v_rev.manifest_hash <> p_manifest then raise exception 'REVISION_CHANGED'; end if;
  insert into public.dd_approvals(revision_id,approver_id,decision,manifest_hash,comment)
  values(p_revision,auth.uid(),p_decision,p_manifest,p_comment)
  on conflict(revision_id) do nothing returning id into v_approval;
  if p_decision='approved' then
    insert into public.dd_deployment_jobs(approved_revision_id) values(p_revision)
    on conflict(approved_revision_id) do nothing;
  end if;
  update public.dd_deployment_requests set state=case when p_decision='approved' then 'APPROVED' else 'REJECTED' end,updated_at=now() where id=p_request;
  insert into public.dd_audit_log(actor,organization_id,app_id,event_type,request_id,safe_json)
  values(auth.uid(),v_rev.org_id,v_rev.app_id,'deployment.'||p_decision,p_request,jsonb_build_object('revisionId',p_revision,'manifestHash',p_manifest));
  return v_approval;
end $$;
revoke all on function public.dd_approve_request(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.dd_approve_request(uuid,uuid,text,text,text) to authenticated;

alter table public.dd_profiles enable row level security;
alter table public.dd_platform_admins enable row level security;
alter table public.dd_organizations enable row level security;
alter table public.dd_organization_members enable row level security;
alter table public.dd_connections enable row level security;
alter table public.dd_applications enable row level security;
alter table public.dd_application_members enable row level security;
alter table public.dd_tracks enable row level security;
alter table public.dd_artifacts enable row level security;
alter table public.dd_deployment_requests enable row level security;
alter table public.dd_deployment_revisions enable row level security;
alter table public.dd_approvals enable row level security;
alter table public.dd_deployment_jobs enable row level security;
alter table public.dd_provider_attempts enable row level security;
alter table public.dd_release_history enable row level security;
alter table public.dd_audit_log enable row level security;
alter table public.dd_notifications enable row level security;

do $$
declare t record;
begin
  for t in
    select tablename from pg_tables
    where schemaname='public' and tablename like 'dd_%'
  loop
    execute format('revoke all on table public.%I from anon, authenticated',t.tablename);
  end loop;
end $$;
grant select on public.dd_profiles,public.dd_organizations,public.dd_organization_members,public.dd_applications,public.dd_application_members,public.dd_tracks,public.dd_artifacts,public.dd_deployment_requests,public.dd_deployment_revisions,public.dd_approvals,public.dd_release_history,public.dd_audit_log,public.dd_notifications to authenticated;

revoke all on function public.dd_is_platform_admin() from public,anon;
revoke all on function public.dd_is_org_member(uuid) from public,anon;
revoke all on function public.dd_can_read_app(uuid) from public,anon;
grant execute on function public.dd_is_platform_admin() to authenticated;
grant execute on function public.dd_is_org_member(uuid) to authenticated;
grant execute on function public.dd_can_read_app(uuid) to authenticated;

create policy dd_profiles_read on public.dd_profiles for select to authenticated using(user_id=auth.uid() or dd_is_platform_admin());
create policy dd_platform_admin_self_read on public.dd_platform_admins for select to authenticated using(user_id=auth.uid());
create policy dd_org_read on public.dd_organizations for select to authenticated using(dd_is_platform_admin() or dd_is_org_member(id));
create policy dd_org_members_read on public.dd_organization_members for select to authenticated using(user_id=auth.uid() or dd_is_platform_admin());
create policy dd_app_read on public.dd_applications for select to authenticated using(dd_is_platform_admin() or dd_can_read_app(id));
create policy dd_app_members_read on public.dd_application_members for select to authenticated using(user_id=auth.uid() or dd_is_platform_admin());
create policy dd_track_read on public.dd_tracks for select to authenticated using(dd_is_platform_admin() or dd_can_read_app(app_id));
create policy dd_request_read on public.dd_deployment_requests for select to authenticated using(dd_is_platform_admin() or dd_is_org_member(org_id));
create policy dd_revision_read on public.dd_deployment_revisions for select to authenticated using(dd_is_platform_admin() or exists(select 1 from public.dd_deployment_requests q where q.id=request_id and dd_is_org_member(q.org_id)));
create policy dd_history_read on public.dd_release_history for select to authenticated using(dd_is_platform_admin() or dd_is_org_member(organization_id));
create policy dd_notification_own on public.dd_notifications for select to authenticated using(recipient_user_id=auth.uid());
create policy dd_artifact_read on public.dd_artifacts for select to authenticated using(dd_is_platform_admin() or dd_can_read_app(app_id));
create policy dd_approval_read on public.dd_approvals for select to authenticated using(dd_is_platform_admin() or exists(select 1 from public.dd_deployment_revisions r join public.dd_deployment_requests q on q.id=r.request_id where r.id=revision_id and dd_is_org_member(q.org_id)));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('dd-release-artifacts','dd-release-artifacts',false,209715200,array['application/octet-stream','application/vnd.android.package-archive'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create policy "dd_artifacts_owner_read"
on storage.objects for select to authenticated
using (
  bucket_id='dd-release-artifacts'
  and (
    public.dd_is_platform_admin()
    or exists (
      select 1
      from public.dd_artifacts a
      where a.private_object_path=name
        and public.dd_can_read_app(a.app_id)
    )
  )
);

create policy "dd_artifacts_authorized_upload"
on storage.objects for insert to authenticated
with check (
  bucket_id='dd-release-artifacts'
  and exists (
    select 1
    from public.dd_artifacts a
    where a.private_object_path=name
      and a.uploader_id=auth.uid()
      and a.validation_state='reserved'
      and public.dd_can_read_app(a.app_id)
  )
);
