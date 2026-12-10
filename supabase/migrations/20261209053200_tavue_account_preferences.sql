begin;

-- Auth owns identities and email addresses. No duplicated profile or address table.
-- Only non-sensitive preferences can be written through the public Data API.
create table public.account_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  diet text not null default 'none' check (
    diet in ('none','pescatarian','vegetarian','vegan','flexitarian','lacto','ovo')
  ),
  prefer_spicy boolean not null default false
);

alter table public.account_preferences enable row level security;
revoke all on public.account_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.account_preferences to authenticated;

create policy account_preferences_read on public.account_preferences for select to authenticated
  using ((select auth.uid()) = user_id);
create policy account_preferences_create on public.account_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy account_preferences_update on public.account_preferences for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy account_preferences_remove on public.account_preferences for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Refuse guest, deleted, and stale-auth sessions. No user-id argument: the
-- caller can never select another account. Cascade removes its synced data.
create function public.delete_tavue_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
begin
  if account_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  delete from auth.users where id = account_id;
  if not found then
    raise exception 'Account not found' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.delete_tavue_account() from public, anon, authenticated;
grant execute on function public.delete_tavue_account() to authenticated;
commit;
