begin;
select plan(5);
select ok(not has_function_privilege('authenticated','dd_claim(text)','execute'),'only worker claims jobs');
select ok(not has_table_privilege('authenticated','dd_platform_admins','insert'),'no self promotion');
select ok(not has_table_privilege('authenticated','dd_deployment_jobs','insert'),'no direct queue writes');
select ok(not has_function_privilege('anon','dd_decide(uuid,text,text,text)','execute'),'anonymous cannot decide');
select ok(exists(select from storage.buckets where id='dd-release-artifacts' and not public),'private bucket');
select * from finish();
rollback;
