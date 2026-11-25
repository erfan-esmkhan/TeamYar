-- TeamYar: per-phase PDF submissions with server-side locking.
-- Phase status must only be changed through the master-only SECURITY DEFINER RPC.
revoke update on public.teams from authenticated;
grant update (name, members, description, pdf_path) on public.teams to authenticated;

create table if not exists public.phase_files (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  phase integer not null check (phase between 1 and 5),
  file_path text not null,
  file_name text not null,
  uploaded_at timestamptz not null default now(),
  unique (team_id, phase)
);

alter table public.phase_files enable row level security;

drop policy if exists "phase files read authenticated" on public.phase_files;
create policy "phase files read authenticated"
on public.phase_files for select to authenticated using (true);

drop policy if exists "phase files insert owner while open" on public.phase_files;
create policy "phase files insert owner while open"
on public.phase_files for insert to authenticated
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

drop policy if exists "phase files update owner while open" on public.phase_files;
create policy "phase files update owner while open"
on public.phase_files for update to authenticated
using (
  exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
)
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

drop policy if exists "phase files delete owner while open" on public.phase_files;
create policy "phase files delete owner while open"
on public.phase_files for delete to authenticated
using (
  exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

-- Preserve existing phase-one PDFs by registering them in the new table.
insert into public.phase_files (team_id, phase, file_path, file_name)
select id, 1, pdf_path, coalesce(nullif(regexp_replace(pdf_path, '^.*/', ''), ''), 'phase-1.pdf')
from public.teams
where pdf_path is not null
on conflict (team_id, phase) do nothing;

-- A team owner can upload only into their own team folder and only while that phase is open.
drop policy if exists "team pdf upload own folder" on storage.objects;
create policy "team pdf upload own folder"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.teams t
    where t.id::text = (storage.foldername(name))[2]
      and t.owner_id = (select auth.uid())
      and substring(storage.filename(name) from '^phase-([1-5])-') is not null
      and coalesce((t.phase_status ->> substring(storage.filename(name) from '^phase-([1-5])-'))::boolean, false) = true
  )
);

-- Keep the private bucket readable by signed-in users, but block deletion of submitted PDFs.
drop policy if exists "team pdf delete owner or master" on storage.objects;
create policy "team pdf delete owner or master"
on storage.objects for delete to authenticated
using (
  bucket_id = 'team-pdfs'
  and public.is_master()
);

-- The metadata table is the source of truth for phase PDFs; ordinary team edits cannot alter it.
revoke all on public.phase_files from anon;
grant select, insert, update, delete on public.phase_files to authenticated;
