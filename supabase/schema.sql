-- TeamYar database schema. Run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  avatar_path text,
  role text not null default 'user' check (role in ('user','master')),
  created_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  members text[] not null default '{}',
  description text not null default '',
  pdf_path text not null,
  created_at timestamptz not null default now()
);

create index if not exists teams_owner_id_idx on public.teams(owner_id);
create index if not exists teams_created_at_idx on public.teams(created_at desc);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''));
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_master()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'master'
  );
$$;

alter table public.profiles add column if not exists avatar_path text;

alter table public.profiles enable row level security;
alter table public.teams enable row level security;

drop policy if exists "profiles read self or master" on public.profiles;
drop policy if exists "profiles read all authenticated" on public.profiles;
create policy "profiles read all authenticated" on public.profiles
for select to authenticated using (true);

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Users may edit their own public profile fields, never their permission role.
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_path) on public.profiles to authenticated;

drop policy if exists "teams read own or master" on public.teams;
drop policy if exists "teams read all authenticated" on public.teams;
create policy "teams read all authenticated" on public.teams
for select to authenticated using (true);

drop policy if exists "teams insert own" on public.teams;
create policy "teams insert own" on public.teams
for insert to authenticated with check (owner_id = (select auth.uid()));

drop policy if exists "teams update own or master" on public.teams;
create policy "teams update own or master" on public.teams
for update to authenticated
using (owner_id = (select auth.uid()) or public.is_master())
with check (owner_id = (select auth.uid()) or public.is_master());

drop policy if exists "teams delete own or master" on public.teams;
create policy "teams delete own or master" on public.teams
for delete to authenticated using (owner_id = (select auth.uid()) or public.is_master());

-- Private PDF bucket: files are visible to signed-in users only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-pdfs', 'team-pdfs', false, 15728640, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 15728640,
  allowed_mime_types = array['application/pdf'];

drop policy if exists "team pdf upload own folder" on storage.objects;
create policy "team pdf upload own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'team-pdfs' and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "team pdf read owner or master" on storage.objects;
drop policy if exists "team pdf read all authenticated" on storage.objects;
create policy "team pdf read all authenticated" on storage.objects
for select to authenticated using (
  bucket_id = 'team-pdfs'
);

drop policy if exists "team pdf delete owner or master" on storage.objects;
create policy "team pdf delete owner or master" on storage.objects
for delete to authenticated using (
  bucket_id = 'team-pdfs' and (
    (storage.foldername(name))[1] = (select auth.uid())::text or public.is_master()
  )
);

-- IMPORTANT: create your account through the website first, then run:
-- update public.profiles set role = 'master' where id = (
--   select id from auth.users where email = 'YOUR_EMAIL@example.com'
-- );
-- Replace the email, uncomment the statement, and run it separately.
-- Never expose a Supabase service_role key in frontend code.

-- Profile picture storage bucket and access rules.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', true, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif'];

drop policy if exists "profile avatars public read" on storage.objects;
create policy "profile avatars public read" on storage.objects
for select to public using (bucket_id = 'profile-avatars');

drop policy if exists "profile avatars upload own folder" on storage.objects;
create policy "profile avatars upload own folder" on storage.objects
for insert to authenticated with check (
  bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "profile avatars update own folder" on storage.objects;
create policy "profile avatars update own folder" on storage.objects
for update to authenticated using (
  bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
) with check (
  bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "profile avatars delete own folder" on storage.objects;
create policy "profile avatars delete own folder" on storage.objects
for delete to authenticated using (
  bucket_id = 'profile-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
);


-- TeamYar uniqueness rules: one team per account, unique team name, and no person in multiple teams.
create unique index if not exists teams_one_team_per_owner_idx on public.teams(owner_id);
create unique index if not exists teams_unique_name_ci_idx on public.teams (lower(regexp_replace(btrim(name), '\s+', ' ', 'g')));

create or replace function public.enforce_team_uniqueness()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  new_people text[];
begin
  perform pg_advisory_xact_lock(74120519);
  if exists (select 1 from public.teams t where t.owner_id = new.owner_id and t.id <> new.id) then
    raise exception 'ONE_TEAM_PER_ACCOUNT' using errcode = '23505', constraint = 'teams_one_team_per_owner_idx';
  end if;
  if exists (select 1 from public.teams t where t.id <> new.id and lower(regexp_replace(btrim(t.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(new.name), '\s+', ' ', 'g'))) then
    raise exception 'TEAM_NAME_ALREADY_EXISTS' using errcode = '23505';
  end if;
  select array_agg(distinct lower(regexp_replace(btrim(person_name), '\s+', ' ', 'g'))) into new_people
  from (
    select unnest(coalesce(new.members, array[]::text[])) as person_name
    union all
    select p.full_name from public.profiles p where p.id = new.owner_id
  ) people where nullif(btrim(person_name), '') is not null;
  if exists (
    select 1 from public.teams t left join public.profiles p on p.id = t.owner_id
    where t.id <> new.id and exists (
      select 1 from (
        select unnest(coalesce(t.members, array[]::text[])) as person_name
        union all select p.full_name
      ) existing_people
      where nullif(btrim(person_name), '') is not null
        and lower(regexp_replace(btrim(person_name), '\s+', ' ', 'g')) = any(coalesce(new_people, array[]::text[]))
    )
  ) then
    raise exception 'TEAM_PERSON_ALREADY_REGISTERED' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists teams_enforce_uniqueness on public.teams;
create trigger teams_enforce_uniqueness before insert or update of owner_id, name, members on public.teams
for each row execute function public.enforce_team_uniqueness();
