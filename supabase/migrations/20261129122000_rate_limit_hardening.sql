-- Rate-limit hardening. Before: public.rl_hit(bucket, limit, window) trusted the
-- caller's limit/window, so an authenticated caller could pass an inflated limit to
-- neuter its own throttle, and the table could be flooded with distinct buckets.
-- After: the limit/window are SERVER-FIXED by bucket prefix (caller args ignored,
-- kept only for signature compatibility), and the table is hard-capped.
-- Note: because pre-auth login limiting must be callable before a session exists,
-- rl_hit remains anon-executable; the primary brute-force/DDoS control is the edge
-- WAF (docs/admin/firewall-config.json). rl_hit is defence-in-depth.
create or replace function public.rl_hit(
  p_bucket text, p_limit integer default null, p_window_secs integer default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text := split_part(p_bucket, ':', 1);
  v_limit int;
  v_window int := 60;
  v_window_start timestamptz;
  v_hits int;
  v_count bigint;
begin
  v_limit := case v_prefix
    when 'login' then 10
    when 'mfa' then 10
    when 'pw' then 5
    when 'export' then 30
    when 'data' then 120
    else 30
  end;
  v_window_start := to_timestamp(floor(extract(epoch from clock_timestamp()) / v_window) * v_window);
  insert into administration.rate_limits (bucket, window_start, hits)
    values (left(p_bucket, 160), v_window_start, 1)
    on conflict (bucket, window_start)
      do update set hits = administration.rate_limits.hits + 1
    returning hits into v_hits;
  delete from administration.rate_limits where window_start < clock_timestamp() - interval '1 day';
  select count(*) into v_count from administration.rate_limits;
  if v_count > 20000 then
    delete from administration.rate_limits
     where ctid in (select ctid from administration.rate_limits order by window_start asc limit 5000);
  end if;
  return v_hits <= v_limit;
end;
$$;
