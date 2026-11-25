-- TeamYar: masters are exempt from phase locks when uploading/replacing PDFs.
drop policy if exists "phase files insert owner while open" on public.phase_files;
create policy "phase files insert owner or master"
on public.phase_files for insert to authenticated
with check (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

drop policy if exists "phase files update owner while open" on public.phase_files;
create policy "phase files update owner or master"
on public.phase_files for update to authenticated
using (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
)
with check (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

drop policy if exists "phase files delete owner while open" on public.phase_files;
create policy "phase files delete owner or master"
on public.phase_files for delete to authenticated
using (
  public.is_master()
  or exists (
    select 1 from public.teams t
    where t.id = team_id
      and t.owner_id = (select auth.uid())
      and coalesce((t.phase_status ->> phase::text)::boolean, false) = true
  )
);

drop policy if exists "team pdf upload own folder" on storage.objects;
create policy "team pdf upload owner or master"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'team-pdfs'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.teams t
    where t.id::text = (storage.foldername(name))[2]
      and (t.owner_id = (select auth.uid()) or public.is_master())
      and substring(storage.filename(name) from '^phase-([1-5])-') is not null
      and (
        public.is_master()
        or coalesce((t.phase_status ->> substring(storage.filename(name) from '^phase-([1-5])-'))::boolean, false) = true
      )
  )
);
