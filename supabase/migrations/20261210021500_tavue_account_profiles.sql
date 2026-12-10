-- Optional account profile fields. A row is created only on the first profile
-- save. Auth remains the source of truth for the user's email and account ID.
begin;

create table public.account_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null default '',
  phone text,
  avatar_jpeg text,
  avatar_set boolean not null default false,
  constraint account_profiles_nickname_length check (char_length(nickname) <= 40),
  constraint account_profiles_phone_format check (phone is null or phone ~ '^[+]?[0-9]{7,15}$'),
  constraint account_profiles_avatar_set check (avatar_jpeg is null or avatar_set),
  constraint account_profiles_avatar_format check (
    avatar_jpeg is null or (
      char_length(avatar_jpeg) <= 120000
      and char_length(avatar_jpeg) % 4 = 0
      and avatar_jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$'
    )
  )
);

comment on column public.account_profiles.phone is 'Optional profile phone, not an authenticated or verified phone number.';
comment on column public.account_profiles.avatar_set is 'False means the avatar has never synced; true with a null avatar explicitly clears it.';

alter table public.account_profiles enable row level security;
revoke all on table public.account_profiles from public, anon, authenticated, service_role;
grant select, insert, update on table public.account_profiles to authenticated;

create policy account_profiles_read on public.account_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy account_profiles_create on public.account_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy account_profiles_update on public.account_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
