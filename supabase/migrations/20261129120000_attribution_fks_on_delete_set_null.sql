-- Fix: every attribution FK to auth.users (created_by/updated_by/deleted_by,
-- memberships.invited_by, audit_logs.actor_user_id) was ON DELETE NO ACTION, so
-- deleting a user who had created/updated any record or generated any audit row
-- failed with a foreign_key_violation — blocking Auth admin delete / GDPR erasure /
-- offboarding. These columns are all nullable; switch them to ON DELETE SET NULL so
-- user deletion succeeds while history is preserved (attribution becomes null).
-- Dynamic + idempotent: handles every current and future such FK uniformly.
do $$
declare r record;
begin
  for r in
    select con.conname,
           con.conrelid::regclass::text as tbl,
           att.attname as col
    from pg_constraint con
    join pg_attribute att
      on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
    where con.contype = 'f'
      and con.confrelid = 'auth.users'::regclass
      and con.confdeltype = 'a'                       -- NO ACTION
      and array_length(con.conkey, 1) = 1
      and att.attname in ('created_by','updated_by','deleted_by','invited_by','actor_user_id')
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references auth.users (id) on delete set null',
      r.tbl, r.conname, r.col);
  end loop;
end $$;
