-- TeamYar: allow signed-in users to browse all teams, member names and team PDFs.
-- The bucket remains private; anonymous/public visitors cannot read the files.
drop policy if exists "profiles read self or master" on public.profiles;
drop policy if exists "profiles read all authenticated" on public.profiles;
create policy "profiles read all authenticated"
on public.profiles for select to authenticated
using (true);

drop policy if exists "teams read own or master" on public.teams;
drop policy if exists "teams read all authenticated" on public.teams;
create policy "teams read all authenticated"
on public.teams for select to authenticated
using (true);

drop policy if exists "team pdf read owner or master" on storage.objects;
drop policy if exists "team pdf read all authenticated" on storage.objects;
create policy "team pdf read all authenticated"
on storage.objects for select to authenticated
using (bucket_id = 'team-pdfs');


-- Allow each team owner to delete their own team; master can delete any team.
drop policy if exists "teams delete own or master" on public.teams;
create policy "teams delete own or master"
on public.teams for delete to authenticated
using (owner_id = (select auth.uid()) or public.is_master());

 
-- Enable personal profile pictures.
alter table public.profiles add column if not exists avatar_path text;

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles
for update to authenticated using (id = (select auth.uid()))
with check (id = (select auth.uid()));

-- Users may edit their own public profile fields, never their permission role.
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_path) on public.profiles to authenticated;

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
