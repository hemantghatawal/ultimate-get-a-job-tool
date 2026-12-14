create table public.portal_recipes (
 id uuid primary key, owner_id uuid not null references auth.users(id), source_key text not null,
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 submit_selector text not null, confirmation_selector text not null, confirmation_text text not null,
 reviewed_application_id uuid not null, verified_at timestamptz not null, expires_at timestamptz not null,
 revoked boolean not null default false,
 foreign key(owner_id,reviewed_application_id) references public.applications(owner_id,id),
 unique(owner_id,source_key,fingerprint)
);
alter table public.portal_recipes enable row level security;
create policy owner_read on public.portal_recipes for select to authenticated using(owner_id=auth.uid());
revoke all on public.portal_recipes from anon,authenticated;
grant select on public.portal_recipes to authenticated;
grant all on public.portal_recipes to service_role;
-- Existing installations must explicitly review and activate the new workflow.
update public.settings set live_enabled=false,dry_run_reviewed=false;
create or replace function public.reserve_submission(p_owner uuid,p_application uuid) returns boolean language plpgsql security definer set search_path=public as $$
declare s settings;a applications;n integer;begin
 select * into s from settings where owner_id=p_owner for update;
 if not found or s.paused or not s.live_enabled or not s.dry_run_reviewed then raise exception 'Live submissions are disabled';end if;
 select * into a from applications where owner_id=p_owner and id=p_application for update;
 if not found or a.stage<>'ready' or coalesce((a.data->>'fixture')::boolean,true) then raise exception 'Application is not ready';end if;
 if coalesce((a.data->>'score')::numeric,-1)<coalesce((s.data->>'threshold')::numeric,60) then raise exception 'Below threshold';end if;
 if coalesce((a.data#>>'{job,baseline}')::boolean,true) or coalesce((a.data#>>'{job,repost}')::boolean,true) then raise exception 'Baseline or repost cannot auto-submit';end if;
 if a.data#>>'{job,timestampConfidence}'<>'verified' or a.data#>>'{job,postedAt}' is null or (a.data#>>'{job,postedAt}')::timestamptz>now() or (a.data#>>'{job,postedAt}')::timestamptz<now()-make_interval(hours=>coalesce((s.data->>'freshnessHours')::integer,24)) then raise exception 'Job is not fresh';end if;
 if not exists(select 1 from portal_recipes r where r.owner_id=p_owner and not r.revoked and r.expires_at>now() and r.fingerprint=a.data#>>'{preparation,fingerprint}' and split_part(regexp_replace(a.data#>>'{job,url}','^https://',''),'/',1)||'/'||split_part(regexp_replace(a.data#>>'{job,url}','^https://',''),'/',2)=r.source_key) then raise exception 'No approved employer form recipe';end if;
 if coalesce(jsonb_array_length(a.data#>'{preparation,missing}'),1)<>0 then raise exception 'Required fields unresolved';end if;
 if exists(select 1 from submission_reservations where application_id=p_application) then return false;end if;
 select count(*) into n from submission_reservations where owner_id=p_owner and local_day=(now() at time zone 'Asia/Kolkata')::date;
 if n>=coalesce((s.data->>'dailyLimit')::integer,25) then raise exception 'Daily application limit reached';end if;
 insert into submission_reservations values(p_application,p_owner,(now() at time zone 'Asia/Kolkata')::date,now());
 update applications set stage='submitting',data=jsonb_set(data,'{stage}','"submitting"') where id=p_application;return true;
end $$;
create function public.save_profile(p_owner uuid,p_data jsonb) returns void language plpgsql security definer set search_path=public as $$ begin
 insert into settings(owner_id) values(p_owner) on conflict do nothing;
 perform 1 from settings where owner_id=p_owner for update;
 update settings set live_enabled=false,dry_run_reviewed=false where owner_id=p_owner;
 insert into profiles(owner_id,data) values(p_owner,p_data) on conflict(owner_id) do update set data=excluded.data,updated_at=now();
end $$;
create function public.activate_live(p_owner uuid) returns void language plpgsql security definer set search_path=public as $$ declare s settings;begin
 select * into s from settings where owner_id=p_owner for update;
 if not found or not s.dry_run_reviewed then raise exception 'A reviewed dry run is required';end if;
 if not exists(select 1 from portal_recipes r join applications a on a.id=r.reviewed_application_id and a.owner_id=r.owner_id where r.owner_id=p_owner and not r.revoked and r.expires_at>now() and a.data#>>'{preparation,reviewedAt}' is not null) then raise exception 'No approved current recipe';end if;
 update settings set live_enabled=true,paused=false where owner_id=p_owner;
end $$;
revoke all on function public.reserve_submission(uuid,uuid),public.save_profile(uuid,jsonb),public.activate_live(uuid) from public,anon,authenticated;
grant execute on function public.reserve_submission(uuid,uuid),public.save_profile(uuid,jsonb),public.activate_live(uuid) to service_role;
