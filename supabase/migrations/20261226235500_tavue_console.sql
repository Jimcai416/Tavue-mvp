begin;
-- Only the server-side console can call this read-only, fixed-column lookup.
create schema if not exists tavue_private;
revoke all on schema tavue_private from public, anon, authenticated;
grant usage on schema tavue_private to service_role;
create or replace function tavue_private.console_users(
  term text default '', page_no integer default 1, account_id uuid default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with matches as (
    select u.id, u.email, p.nickname, u.created_at, u.last_sign_in_at,
      (u.email_confirmed_at is not null and coalesce(u.email,'') <> '') as verified,
      coalesce(u.banned_until > now(),false) as blocked
    from auth.users u left join public.account_profiles p on p.user_id = u.id
    where auth.uid() is null and u.deleted_at is null and u.is_anonymous is not true
      and (account_id is null or u.id = account_id)
      and (term = '' or strpos(lower(u.email), lower(term)) > 0
           or strpos(lower(p.nickname), lower(term)) > 0 or u.id::text = lower(term))
  ), batch as (
    select * from matches order by created_at desc, id
    limit 10 offset (greatest(1,least(page_no,1000000))-1)*10
  )
  select jsonb_build_object(
    'total', (select count(*) from matches),
    'users', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at desc, b.id) from batch b),'[]'::jsonb)
  )
$$;
revoke all on function tavue_private.console_users(text,integer,uuid) from public, anon, authenticated;
grant execute on function tavue_private.console_users(text,integer,uuid) to service_role;

create or replace function public.tavue_console_users(
  term text default '', page_no integer default 1, account_id uuid default null
) returns jsonb language sql stable security invoker set search_path = ''
as $$ select tavue_private.console_users(term, page_no, account_id) $$;

revoke all on function public.tavue_console_users(text,integer,uuid) from public, anon, authenticated;
grant execute on function public.tavue_console_users(text,integer,uuid) to service_role;
commit;
