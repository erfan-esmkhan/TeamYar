-- TeamYar: consolidate PDF upload permissions for team owners and masters.
-- Ensure the private bucket exists and accepts PDFs up to the UI's 15 MB limit.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('team-pdfs', 'team-pdfs', false, 15728640, array['application/pdf'])
on conflict (id) do update
set public = false,
    file_size_limit = 15728640,
    allowed_mime_types = array['application/pdf'];

-- Make sure authenticated users can access the metadata table.
alter table public.phase_files enable row level security;
grant select, insert, update, delete on public.phase_files to authenticated;

-- Remove old/overlapping policies; permissive policies combine with OR.
drop policy if exists "team pdf upload owner or master" on storage.objects;
drop policy if exists "team pdf upload own folder" on storage.objects;
drop policy if exists "team pdf upload own folder while open" on storage.objects;

create policy "teamyar pdf upload owner or master"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1
    from public.teams t
    where t.id::text = (storage.foldername(name))[2]
      and (
        public.is_master()
        or (
          t.owner_id = (select auth.uid())
          and substring(storage.filename(name) from '^phase-([1-5])-') is not null
          and coalesce(
            (t.phase_status ->> substring(storage.filename(name) from '^phase-([1-5])-'))::boolean,
            false
          )
        )
      )
  )
);

-- Only masters may delete stored PDFs; ordinary teams retain submitted files.
drop policy if exists "team pdf delete owner or master" on storage.objects;
drop policy if exists "team pdf delete owner while open" on storage.objects;
create policy "teamyar pdf delete master only"
on storage.objects
for delete
to authenticated
using (bucket_id = 'team-pdfs' and public.is_master());

-- Normalize phase metadata permissions. Owners can insert/replace only while open;
-- masters are exempt from phase locks.
drop policy if exists "phase files insert owner while open" on public.phase_files;
drop policy if exists "phase files insert owner or master" on public.phase_files;
drop policy if exists "phase files update owner while open" on public.phase_files;
drop policy if exists "phase files update owner or master" on public.phase_files;
drop policy if exists "phase files delete owner while open" on public.phase_files;
drop policy if exists "phase files delete owner or master" on public.phase_files;

create policy "teamyar phase file read authenticated"
on public.phase_files for select to authenticated using (true);

create policy "teamyar phase file insert owner or master"
on public.phase_files for insert to authenticated
with check (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
);

create policy "teamyar phase file update owner or master"
on public.phase_files for update to authenticated
using (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
)
with check (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false)
  )
);

create policy "teamyar phase file delete master"
on public.phase_files for delete to authenticated
using (public.is_master());

-- Uploading phase-one PDF during initial registration also updates teams.pdf_path.
grant update (pdf_path) on public.teams to authenticated;
