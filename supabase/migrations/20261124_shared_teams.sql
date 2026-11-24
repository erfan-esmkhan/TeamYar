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

