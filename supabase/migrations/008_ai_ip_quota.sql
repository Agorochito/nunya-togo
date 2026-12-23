-- Limit anonymous AI usage by network without retaining raw IP addresses.
-- The Edge Function sends a daily HMAC fingerprint; this table is private and short-lived.
alter table private.ai_limits
  add column if not exists per_ip_daily integer not null default 100
    check (per_ip_daily between 1 and 1000),
  add column if not exists global_reserved_daily integer not null default 50
    check (global_reserved_daily between 0 and global_daily);

update private.ai_limits
set per_ip_daily = 100, global_reserved_daily = 50
where id;

create table if not exists private.ai_ip_usage (
  usage_day date not null,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  requests integer not null default 0 check (requests >= 0),
  primary key (usage_day, ip_hash)
);

alter table private.ai_ip_usage enable row level security;
revoke all on private.ai_ip_usage from public, anon, authenticated;

drop function if exists public.reserve_ai_request_for(uuid);
create function public.reserve_ai_request_for(p_user uuid, p_ip_hash text, p_usage_day date) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
  ip_requests integer;
  lim private.ai_limits;
  total integer;
begin
  if p_user is null
    or p_ip_hash is null
    or p_ip_hash !~ '^[0-9a-f]{64}$'
    or p_usage_day is distinct from (now() at time zone 'UTC')::date then
    raise exception 'invalid quota identity';
  end if;
  select * into lim from private.ai_limits where id;
  perform pg_advisory_xact_lock(hashtext('nunya-ai-global'));

  delete from private.ai_ip_usage where usage_day < p_usage_day;
  select requests into ip_requests from private.ai_ip_usage
    where usage_day = p_usage_day and ip_hash = p_ip_hash;
  if coalesce(ip_requests, 0) >= lim.per_ip_daily then
    raise exception 'IP quota reached';
  end if;

  select coalesce(sum(requests), 0) into total from public.ai_usage where usage_day = p_usage_day;
  if total >= lim.global_daily - lim.global_reserved_daily then
    raise exception 'global quota reached';
  end if;

  insert into public.ai_usage (user_id, usage_day, requests)
  values (p_user, p_usage_day, 1)
  on conflict (user_id, usage_day) do update
    set requests = public.ai_usage.requests + 1
    where public.ai_usage.requests < lim.per_user_daily
  returning requests into n;
  if n is null then
    raise exception 'daily quota reached';
  end if;

  insert into private.ai_ip_usage (usage_day, ip_hash, requests)
  values (p_usage_day, p_ip_hash, 1)
  on conflict (usage_day, ip_hash) do update
    set requests = private.ai_ip_usage.requests + 1;
  return lim.per_user_daily - n;
end $$;

revoke all on function public.reserve_ai_request_for(uuid, text, date) from public, anon, authenticated;
grant execute on function public.reserve_ai_request_for(uuid, text, date) to service_role;

drop function if exists public.release_ai_request_for(uuid);
create function public.release_ai_request_for(p_user uuid, p_ip_hash text, p_usage_day date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid quota identity';
  end if;
  perform pg_advisory_xact_lock(hashtext('nunya-ai-global'));
  update public.ai_usage set requests = requests - 1
  where user_id = p_user and usage_day = p_usage_day and requests > 0;
  update private.ai_ip_usage set requests = requests - 1
  where usage_day = p_usage_day and ip_hash = p_ip_hash and requests > 0;
end $$;

revoke all on function public.release_ai_request_for(uuid, text, date) from public, anon, authenticated;
grant execute on function public.release_ai_request_for(uuid, text, date) to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'nunya-ai-ip-usage-cleanup';
select cron.schedule('nunya-ai-ip-usage-cleanup', '12 3 * * *',
  $job$delete from private.ai_ip_usage where usage_day < (now() at time zone 'UTC')::date$job$);
