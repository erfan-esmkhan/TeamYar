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
