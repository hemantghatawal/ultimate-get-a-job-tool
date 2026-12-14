-- Apply to a Supabase project. All sensitive mutation RPCs are service-role only.
create extension if not exists pgmq;
select pgmq.create('application_work');
create table public.profiles(owner_id uuid primary key references auth.users(id), data jsonb not null, updated_at timestamptz not null default now());
create table public.settings(owner_id uuid primary key references auth.users(id), data jsonb not null default '{"threshold":60,"freshnessHours":24,"dailyLimit":25,"timezone":"Asia/Kolkata"}', paused boolean not null default false, live_enabled boolean not null default false, dry_run_reviewed boolean not null default false);
create table public.sources(id uuid primary key,owner_id uuid not null references auth.users(id),data jsonb not null,unique(owner_id,id));
create table public.applications(id uuid primary key,owner_id uuid not null references auth.users(id),source_key text not null,stage text not null,data jsonb not null,created_at timestamptz not null default now(),unique(owner_id,source_key),unique(owner_id,id));
create table public.resume_versions(id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id),application_id uuid not null,content_hash text not null,storage_path text not null,created_at timestamptz not null default now(),foreign key(owner_id,application_id) references public.applications(owner_id,id),unique(owner_id,application_id,content_hash));
create table public.status_events(id bigint generated always as identity primary key,owner_id uuid not null,application_id uuid not null,stage text not null,note text not null,actor text not null,created_at timestamptz not null default now(),foreign key(owner_id,application_id) references public.applications(owner_id,id));
create table public.email_messages(id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id),provider_id text not null,application_id uuid,needs_review boolean not null default true,data jsonb not null,unique(owner_id,provider_id),foreign key(owner_id,application_id) references public.applications(owner_id,id));
create table public.worker_health(owner_id uuid primary key references auth.users(id),last_heartbeat timestamptz not null,status text not null);
create table public.submission_reservations(application_id uuid primary key,owner_id uuid not null,local_day date not null,created_at timestamptz not null default now(),foreign key(owner_id,application_id) references public.applications(owner_id,id));
create table public.connector_verifications(owner_id uuid not null references auth.users(id),source_key text not null,evidence text not null,verified_at timestamptz not null default now(),primary key(owner_id,source_key));
create table public.work_dedup(owner_id uuid not null references auth.users(id),kind text not null,entity_id text not null,message_id bigint not null,primary key(owner_id,kind,entity_id));
create table public.worker_leases(owner_id uuid primary key references auth.users(id),lease_id uuid not null,expires_at timestamptz not null);
-- Owner reads; writes are validated by authenticated dashboard endpoints and the local worker.
do $$ declare t text; begin foreach t in array array['profiles','settings','sources','applications','resume_versions','status_events','email_messages','worker_health','submission_reservations','connector_verifications','work_dedup','worker_leases'] loop execute format('alter table public.%I enable row level security',t);execute format('create policy owner_read on public.%I for select to authenticated using (owner_id = auth.uid())',t);execute format('revoke all on public.%I from anon, authenticated',t);execute format('grant select on public.%I to authenticated',t);execute format('grant all on public.%I to service_role',t);end loop;end $$;
create function public.acquire_worker(p_owner uuid,p_lease uuid) returns boolean language plpgsql security definer set search_path=public as $$ begin insert into worker_leases values(p_owner,p_lease,now()+interval '10 minutes') on conflict(owner_id) do update set lease_id=p_lease,expires_at=now()+interval '10 minutes' where worker_leases.expires_at<now() or worker_leases.lease_id=p_lease;return found;end $$;
create function public.enqueue_work(p_owner uuid,p_kind text,p_id text) returns bigint language plpgsql security definer set search_path=public,pgmq as $$ declare m bigint;begin perform pg_advisory_xact_lock(hashtextextended(p_owner::text||p_kind||p_id,0));select message_id into m from work_dedup where owner_id=p_owner and kind=p_kind and entity_id=p_id;if m is not null then return m;end if;select pgmq.send('application_work',jsonb_build_object('owner',p_owner,'kind',p_kind,'id',p_id)) into m;insert into work_dedup values(p_owner,p_kind,p_id,m);return m;end $$;
create function public.read_work() returns setof pgmq.message_record language sql security definer set search_path=public,pgmq as $$ select * from pgmq.read('application_work',600,1); $$;
create function public.ack_work(p_message bigint) returns void language plpgsql security definer set search_path=public,pgmq as $$ begin perform pgmq.archive('application_work',p_message);delete from work_dedup where message_id=p_message;end $$;
create function public.reserve_submission(p_owner uuid,p_application uuid) returns boolean language plpgsql security definer set search_path=public as $$ declare s settings; a applications; n integer; begin
 select * into s from settings where owner_id=p_owner for update;
 if not found or s.paused or not s.live_enabled or not s.dry_run_reviewed then raise exception 'Live submissions are disabled';end if;
 select * into a from applications where owner_id=p_owner and id=p_application for update;
 if not found or a.stage<>'ready' or (a.data->>'fixture')::boolean then raise exception 'Application is not ready';end if;
 if coalesce((a.data->>'score')::numeric,-1)<coalesce((s.data->>'threshold')::numeric,60) then raise exception 'Below threshold';end if;
 if a.data#>>'{job,timestampConfidence}'<>'verified' or a.data#>>'{job,postedAt}' is null or (a.data#>>'{job,postedAt}')::timestamptz>now() or (a.data#>>'{job,postedAt}')::timestamptz<now()-make_interval(hours=>coalesce((s.data->>'freshnessHours')::integer,24)) then raise exception 'Job is not fresh';end if;
 if not exists(select 1 from connector_verifications where owner_id=p_owner and source_key=a.data#>>'{job,source}') then raise exception 'Connector not verified';end if;
 if exists(select 1 from submission_reservations where application_id=p_application) then return false;end if;
 select count(*) into n from submission_reservations where owner_id=p_owner and local_day=(now() at time zone 'Asia/Kolkata')::date;
 if n>=coalesce((s.data->>'dailyLimit')::integer,25) then raise exception 'Daily application limit reached';end if;
 insert into submission_reservations values(p_application,p_owner,(now() at time zone 'Asia/Kolkata')::date,now());
 update applications set stage='submitting',data=jsonb_set(data,'{stage}','"submitting"') where id=p_application;return true;
end $$;
do $$ declare f record;begin for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('acquire_worker','enqueue_work','read_work','ack_work','reserve_submission') loop execute format('revoke all on function %s from public,anon,authenticated',f.signature);execute format('grant execute on function %s to service_role',f.signature);end loop;end $$;
insert into storage.buckets(id,name,public) values('resumes','resumes',false),('application-evidence','application-evidence',false) on conflict(id) do nothing;
create policy owner_private_files on storage.objects for select to authenticated using(bucket_id in ('resumes','application-evidence') and (storage.foldername(name))[1]=auth.uid()::text);
-- Persist application and append its timeline atomically; submitted packages are immutable.
create function public.save_application(p_owner uuid,p_data jsonb) returns void language plpgsql security definer set search_path=public as $$
declare old applications; event jsonb; existing_count integer; app_id uuid:=(p_data->>'id')::uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended(app_id::text,0));
 select * into old from applications where id=app_id for update;
 if found and old.owner_id<>p_owner then raise exception 'Application ownership mismatch';end if;
 if old.data->>'submittedAt' is not null and (old.data->'answers' is distinct from p_data->'answers' or old.data->'resumePath' is distinct from p_data->'resumePath') then raise exception 'Submitted package is immutable';end if;
 if p_data->>'stage'='submitted' and not exists(select 1 from jsonb_array_elements(p_data->'evidence') e where e->>'kind' in ('confirmation','email')) then raise exception 'Confirmation evidence required';end if;
 existing_count:=coalesce(jsonb_array_length(old.data->'timeline'),0);
 if coalesce(jsonb_array_length(p_data->'timeline'),0)<existing_count then raise exception 'Timeline cannot be truncated';end if;
 if existing_count>0 and old.data->'timeline' is distinct from (select jsonb_agg(value order by n) from jsonb_array_elements(p_data->'timeline') with ordinality as entries(value,n) where n<=existing_count) then raise exception 'Stale application history; reload before updating';end if;
 if coalesce((old.data->>'manualOverride')::boolean,false) and not coalesce((p_data->>'manualOverride')::boolean,false) then raise exception 'Manual status must be preserved';end if;
 insert into applications(id,owner_id,source_key,stage,data,created_at) values(app_id,p_owner,(p_data#>>'{job,source}')||':'||(p_data#>>'{job,id}'),p_data->>'stage',p_data,(p_data->>'createdAt')::timestamptz) on conflict(id) do update set stage=excluded.stage,data=excluded.data;
 for event in select value from jsonb_array_elements(p_data->'timeline') with ordinality as entries(value,n) where n>existing_count loop
 insert into status_events(owner_id,application_id,stage,note,actor,created_at) values(p_owner,app_id,event->>'stage',event->>'note',event->>'actor',(event->>'at')::timestamptz);
 end loop;
end $$;
revoke all on function public.save_application(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.save_application(uuid,jsonb) to service_role;

grant usage,select on all sequences in schema public to service_role;
