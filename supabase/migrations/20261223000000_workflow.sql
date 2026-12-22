drop function dd_approve_request(uuid,uuid,text,text,text);
drop policy dd_artifacts_owner_read on storage.objects;
alter policy dd_artifacts_authorized_upload on storage.objects with check (
 bucket_id='dd-release-artifacts' and exists(select from dd_artifacts a where private_object_path=name and uploader_id=auth.uid() and validation_state='reserved' and (dd_is_platform_admin() or dd_can_read_app(app_id))));
create or replace function dd_can_read_app(app uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select from dd_applications a join dd_organization_members m using(organization_id)
 where a.id=app and dd_is_org_member(a.organization_id) and m.user_id=auth.uid() and
 (m.role in ('owner','admin') or exists(select from dd_application_members where application_id=app and user_id=auth.uid())))
$$;
alter policy dd_request_read on dd_deployment_requests using(dd_is_platform_admin() or dd_can_read_app(app_id));
alter policy dd_revision_read on dd_deployment_revisions using(exists(select from dd_deployment_requests where id=request_id));
alter policy dd_approval_read on dd_approvals using(exists(select from dd_deployment_revisions where id=revision_id));
alter policy dd_history_read on dd_release_history using(dd_is_platform_admin() or dd_can_read_app(app_id));
create policy dd_admin_log on dd_audit_log for select to authenticated using(dd_is_platform_admin());
create unique index dd_unique_package on dd_applications(package_name);
create unique index dd_unique_build on dd_artifacts(app_id,version_code) where validation_state='validated';
alter table dd_deployment_jobs add column package_name text not null;
create unique index dd_busy on dd_deployment_jobs(package_name) where state in ('PUBLISHING','UNKNOWN_STATUS');
alter table dd_deployment_requests add column build_id uuid references dd_artifacts(id);
create unique index dd_one_request on dd_deployment_requests(build_id) where state not in ('CANCELLED','REJECTED','ACTION_REQUIRED');
create function dd_submit(actor_id uuid, plan jsonb, digest_hex text) returns uuid language plpgsql set search_path=public as $$
declare q uuid; a dd_applications; f uuid:=(plan->>'artifact')::uuid;
begin
 select * into strict a from dd_applications where id=(plan->>'app')::uuid and active for update;
 if f is not null and not exists(select from dd_artifacts where id=f and app_id=a.id and uploader_id=actor_id and validation_state='validated' and sha256=plan->>'sha') then raise exception 'invalid build'; end if;
 insert into dd_deployment_requests(org_id,app_id,requested_by,action,state,current_revision,build_id)
 values(a.organization_id,a.id,actor_id,case when f is null then 'promote' else 'upload_release' end,'PENDING_APPROVAL',1,f) returning id into q;
 insert into dd_deployment_revisions(request_id,revision_no,artifact_id,existing_version_code,source_track,target_track,release_name,release_notes,rollout_fraction,provider_snapshot,manifest_hash)
 values(q,1,f,case when f is null then (plan->>'version')::bigint end,plan->>'source',plan->>'target',plan->>'name',plan->'notes',(plan->>'fraction')::numeric,plan,digest_hex);
 insert into dd_notifications(recipient_user_id,event_type,reference_id,title) select user_id,'review',q,a.name from dd_platform_admins where enabled;
 return q;
end $$;

alter table dd_approvals add column challenge_time bigint;
create unique index dd_one_decision_per_challenge on dd_approvals(approver_id,challenge_time);
create function dd_decide(qid uuid, digest_hex text, verdict text, reason text) returns uuid language plpgsql security definer set search_path=public as $$
declare q dd_deployment_requests; r dd_deployment_revisions; aid uuid;
begin
 if not dd_is_platform_admin() or (auth.jwt()->>'aal') is distinct from 'aal2' or not exists(
 select from jsonb_array_elements(auth.jwt()->'amr') m where m->>'method'='totp' and to_timestamp((m->>'timestamp')::double precision)>now()-interval '5 minutes'
 ) then raise exception 'MFA_REQUIRED'; end if;
 select * into strict q from dd_deployment_requests where id=qid and state='PENDING_APPROVAL' for update;
 select * into strict r from dd_deployment_revisions where request_id=q.id and revision_no=q.current_revision and manifest_hash=digest_hex;
 if verdict='rejected' and nullif(trim(reason),'') is null then raise exception 'reason required'; end if;
 insert into dd_approvals(revision_id,approver_id,decision,manifest_hash,comment,challenge_time) values(r.id,auth.uid(),verdict,digest_hex,reason,(select max((m->>'timestamp')::bigint) from jsonb_array_elements(auth.jwt()->'amr') m where m->>'method'='totp')) returning id into aid;
 if verdict='approved' then
 insert into dd_deployment_jobs(approved_revision_id,package_name) values(r.id,r.provider_snapshot->>'package');
 end if;
 update dd_deployment_requests set state=upper(verdict) where id=q.id;
 return aid;
end $$;

create function dd_claim(mode_name text) returns dd_deployment_jobs language plpgsql set search_path=public as $$
declare j dd_deployment_jobs;
begin
 perform pg_advisory_xact_lock(112939);
 with expired as (update dd_deployment_jobs set state='UNKNOWN_STATUS' where state='PUBLISHING' and lease_until<now() returning approved_revision_id)
 update dd_deployment_requests set state='UNKNOWN_STATUS' where id in(select request_id from dd_deployment_revisions join expired on approved_revision_id=id);
 select b.* into j from dd_deployment_jobs b join dd_deployment_revisions r on r.id=b.approved_revision_id join dd_approvals a on a.revision_id=r.id join dd_deployment_requests q on q.id=r.request_id
 where b.state='QUEUED' and q.state='APPROVED' and r.revision_no=q.current_revision and a.decision='approved' and a.manifest_hash=r.manifest_hash and r.provider_snapshot->>'mode'=mode_name
 and not exists(select from dd_deployment_jobs x where x.package_name=b.package_name and x.state in ('PUBLISHING','UNKNOWN_STATUS'))
 order by b.created_at limit 1 for update of b skip locked;
 if found then
 update dd_deployment_jobs set state='PUBLISHING',lease_until=now()+interval '30 minutes',attempt=attempt+1 where id=j.id returning * into j;
 update dd_deployment_requests set state='PUBLISHING' where id=(select request_id from dd_deployment_revisions where id=j.approved_revision_id);
 end if;
 return j;
end $$;

create function dd_finish(jid uuid,result text,detail text) returns void language plpgsql set search_path=public as $$
declare j dd_deployment_jobs; r dd_deployment_revisions; q dd_deployment_requests;
begin
 update dd_deployment_jobs set state=result,last_error_code=detail,updated_at=now() where id=jid and state='PUBLISHING' returning * into strict j;
 select * into strict r from dd_deployment_revisions where id=j.approved_revision_id;
 update dd_deployment_requests set state=result where id=r.request_id returning * into strict q;
 insert into dd_release_history(request_id,revision_id,job_id,organization_id,app_id,package,track,version_code,provider_state,submitted_at)
 values(q.id,r.id,j.id,q.org_id,q.app_id,j.package_name,r.target_track,(r.provider_snapshot->>'version')::bigint,result,case when result like '%SUBMITTED%' then now() end);
end $$;

create function dd_event() returns trigger language plpgsql security definer set search_path=public as $$
begin
 insert into dd_audit_log(actor,organization_id,app_id,event_type,request_id) values(coalesce(auth.uid(),case when tg_op='INSERT' then new.requested_by end),new.org_id,new.app_id,new.state,new.id);
 insert into dd_notifications(recipient_user_id,event_type,reference_id,title) values(new.requested_by,new.state,new.id,new.state);
 new.updated_at=now();
 return new;
end $$;
create trigger request_events before insert or update on dd_deployment_requests for each row execute function dd_event();
do $$ declare f record; begin
 for f in select oid::regprocedure signature from pg_proc where pronamespace='public'::regnamespace and proname in ('dd_submit','dd_claim','dd_finish','dd_decide','dd_event') loop
 execute format('revoke all on function %s from public,anon,authenticated',f.signature);
 execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
grant execute on function dd_decide(uuid,text,text,text) to authenticated;
do $$ declare t record; begin
for t in select tablename from pg_tables where schemaname='public' and left(tablename,3)='dd_' loop
 execute format('grant select,insert,update on public.%I to service_role',t.tablename);
end loop; end $$;
revoke update,delete on dd_audit_log,dd_deployment_revisions,dd_approvals from service_role;

create function dd_create_org(title text,owner_id uuid,actor_id uuid) returns uuid language plpgsql set search_path=public as $$
declare org uuid;
begin
 if not exists(select from dd_platform_admins where user_id=actor_id and enabled) then raise exception 'forbidden'; end if;
 insert into dd_organizations(name,slug,created_by) values(title,gen_random_uuid()::text,actor_id) returning id into org;
 insert into dd_organization_members(organization_id,user_id,role) values(org,owner_id,'owner');
 insert into dd_connections(organization_id,display_name,secret_reference) values(org,'Google Play','adc');
 insert into dd_audit_log(actor,organization_id,event_type) values(actor_id,org,'ORG_CREATED');
 return org;
end $$;
create function dd_register(payload jsonb,tracks text[],actor_id uuid) returns uuid language plpgsql set search_path=public as $$
declare app uuid; org uuid:=(payload->>'organization_id')::uuid;
begin
 insert into dd_applications(organization_id,connection_id,name,package_name,upload_cert_sha256)
 values(org,(payload->>'connection_id')::uuid,payload->>'name',payload->>'package_name',payload->>'upload_cert_sha256') returning id into app;
 insert into dd_tracks(app_id,provider_track_id,display_name) select app,t,t from unnest(tracks) t;
 insert into dd_audit_log(actor,organization_id,app_id,event_type) values(actor_id,org,app,'APP_REGISTERED');
 return app;
end $$;
revoke all on function dd_create_org(text,uuid,uuid),dd_register(jsonb,text[],uuid) from public,anon,authenticated;
grant execute on function dd_create_org(text,uuid,uuid),dd_register(jsonb,text[],uuid) to service_role;

